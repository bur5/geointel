import json

import httpx
import pytest

from geointel.risk import fetch


def test_newswire_sends_real_key_and_survives_rate_limits(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test-value")
    monkeypatch.setattr(fetch.time, "sleep", lambda _s: None)
    seen_keys = []
    calls = {"doc": 0}

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.anthropic.com":
            seen_keys.append(request.headers.get("x-api-key"))
            body = {"content": [{"type": "text", "text": "[]"}], "usage": {"input_tokens": 5}}
            return httpx.Response(200, json=body)
        calls["doc"] += 1
        if calls["doc"] % 3 == 1:
            return httpx.Response(429, text="Please limit requests")
        if calls["doc"] % 3 == 2:
            return httpx.Response(200, text="not json")
        article = {
            "title": f"Headline {calls['doc']}",
            "url": f"https://example.org/{calls['doc']}",
            "seendate": "20261125T120000Z",
        }
        return httpx.Response(200, json={"articles": [article]})

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        payload, _url, version = fetch._newswire(client, 2026)

    assert seen_keys and set(seen_keys) == {"sk-test-value"}
    assert json.loads(payload)["headlines"] > 0
    assert "headlines" in version


def test_newswire_stops_fetching_after_time_budget(monkeypatch):
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-test-value")
    monkeypatch.setattr(fetch.time, "sleep", lambda _s: None)
    clock = iter(range(0, 10_000, 200))
    monkeypatch.setattr(fetch.time, "monotonic", lambda: next(clock))
    doc_calls = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == "api.anthropic.com":
            return httpx.Response(200, json={"content": [], "usage": {}})
        if request.url.host == "api.gdeltproject.org":
            doc_calls.append(request.url)
        return httpx.Response(200, json={"articles": []})

    # No headlines from GDELT or the feeds: a failed fetch, so yesterday's signs stay.
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(RuntimeError, match="no headlines"):
            fetch._newswire(client, 2026)

    assert 0 < len(doc_calls) < 5


def test_grouped_queries_cover_every_term_and_stay_short():
    from geointel.risk.sources import newswire

    merged = newswire.grouped_queries()
    assert len(merged) < len(newswire.QUERIES)
    joined = " ".join(merged.values())
    for query in newswire.QUERIES.values():
        for term in query.strip("()").split(") (")[0].split(" OR "):
            assert term.strip() in joined
    for query in merged.values():
        assert len(query) <= newswire.MAX_QUERY_CHARS


def test_rotation_starts_with_a_different_query_each_day():
    from geointel.risk.sources import newswire

    queries = newswire.grouped_queries()
    firsts = {next(iter(newswire.rotated(queries, day))) for day in range(len(queries))}
    assert firsts == set(queries)
    assert set(newswire.rotated(queries, 7)) == set(queries)


def test_feed_headlines_from_rss_rdf_and_atom():
    from geointel.risk.sources import newswire

    rss = (
        "<rss><channel><item><title>Troops massed near border</title>"
        "<link>https://a.example/1</link><pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate>"
        "</item><item><title>Old story</title><link>https://a.example/2</link>"
        "<pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>"
    )
    rdf = (
        '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" '
        'xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">'
        "<item><title>Ceasefire talks resume</title><link>https://dw.example/x</link>"
        "<dc:date>2026-12-08T06:00:00Z</dc:date></item></rdf:RDF>"
    )
    atom = (
        '<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Mass protests</title>'
        '<link href="https://c.example/y"/><updated>2026-12-08T01:00:00Z</updated></entry></feed>'
    )
    bomb = (
        '<!DOCTYPE x [<!ENTITY a "aaaa">]>'
        "<rss><channel><item><title>&a;</title></item></channel></rss>"
    )
    got = newswire.rss_headlines(
        [
            ("https://www.a.example/feed", rss),
            ("https://dw.example/rdf", rdf),
            ("https://c.example/atom", atom),
            ("https://bad.example", bomb),
        ],
        "2026-12-06",
    )
    assert [h["title"] for h in got] == [
        "Ceasefire talks resume",
        "Mass protests",
        "Troops massed near border",
    ]
    assert got[2]["domain"] == "a.example" and got[2]["date"] == "2026-12-07"
