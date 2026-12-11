"""GDACS: short timeouts, and the last good snapshot when the source does not answer."""

import json
from datetime import UTC, datetime, timedelta

import pytest

from geointel.risk.snapshot import build_snapshot
from geointel.risk.sources import gdacs
from geointel.risk.taxonomy import EventType

try:  # the fetch tests need httpx; the snapshot test below does not
    import httpx

    from geointel.risk import fetch
except ImportError:  # pragma: no cover - httpx is a dev dependency in CI
    httpx = fetch = None

needs_httpx = pytest.mark.skipif(httpx is None, reason="httpx not installed")

FEATURE = {
    "properties": {
        "eventid": 7,
        "eventtype": "TC",
        "alertlevel": "Red",
        "fromdate": "2026-09-01T00:00:00",
        "todate": "2026-09-03T00:00:00",
        "name": "Test",
        "iso3": "PHL",
    }
}


def _cache(tmp_path, monkeypatch, age_days: float | None, **extra) -> None:
    payload = {"features": [FEATURE], "failures": [], **extra}
    if age_days is not None:
        payload["retrieved_at"] = (datetime.now(UTC) - timedelta(days=age_days)).isoformat()
    (tmp_path / "gdacs.json").write_text(json.dumps(payload))
    monkeypatch.setenv("GEOINTEL_CACHE_DIR", str(tmp_path))


def _run_failing_fetch(tmp_path, monkeypatch):
    def hanging(_client, _year):
        raise TimeoutError("no answer within 480 s")

    monkeypatch.setattr(fetch, "_gdacs", hanging)
    monkeypatch.setenv("GEOINTEL_SOURCES", "gdacs")
    raw = tmp_path / "raw"
    return fetch.fetch_all(raw, 2026)["gdacs"], raw


@needs_httpx
def test_success_uses_short_timeout_and_stamps_the_file(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOINTEL_CACHE_DIR", str(tmp_path))  # empty cache: full fetch
    timeouts = []

    def handler(request):
        timeouts.append(request.extensions.get("timeout", {}).get("read"))
        return httpx.Response(200, json={"features": [FEATURE]})

    with httpx.Client(transport=httpx.MockTransport(handler), timeout=120) as client:
        payload, url, _version = fetch._gdacs(client, 2026)
    data = json.loads(payload)
    assert url == gdacs.API
    assert data["features"] and "fallback" not in data
    assert datetime.fromisoformat(data["retrieved_at"]) <= datetime.now(UTC)
    assert set(timeouts) == {30.0}


@needs_httpx
def test_hanging_source_gives_up_quickly_with_retries(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOINTEL_CACHE_DIR", str(tmp_path))
    pauses = []
    monkeypatch.setattr(fetch.time, "sleep", pauses.append)
    calls = []

    def handler(request):
        calls.append(request.url)
        raise httpx.ReadTimeout("timed out", request=request)

    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        with pytest.raises(RuntimeError, match="GDACS is not answering"):
            fetch._gdacs(client, 2026)
    per_request = fetch.GDACS_RETRIES + 1
    assert len(calls) == fetch.GDACS_MAX_FAILURES_IN_ROW * per_request
    assert pauses[:2] == [3.0, 6.0]  # exponential backoff


@needs_httpx
def test_timeout_falls_back_to_recent_snapshot(tmp_path, monkeypatch):
    _cache(tmp_path, monkeypatch, age_days=1)
    entry, raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "ok"
    assert "TimeoutError" in entry["errors"][0]
    fb = entry["fallback"]
    assert fb["age_days"] == pytest.approx(1, abs=0.1)
    assert fb["note_ru"].startswith("данные за ") and "временно недоступен" in fb["note_ru"]
    assert entry["retrieved_at"] == fb["as_of"]  # provenance: the snapshot's own time
    data = json.loads((raw / "gdacs.json").read_text())
    assert data["fallback"] == fb and data["features"] == [FEATURE]


@needs_httpx
def test_stale_snapshot_is_rejected(tmp_path, monkeypatch):
    _cache(tmp_path, monkeypatch, age_days=4)
    entry, raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "failed"
    assert "not used" in entry["errors"][0]
    assert not (raw / "gdacs.json").exists()  # unavailable, never an empty (zero) file


@needs_httpx
def test_age_limit_is_configurable(tmp_path, monkeypatch):
    _cache(tmp_path, monkeypatch, age_days=4)
    monkeypatch.setenv("GEOINTEL_GDACS_FALLBACK_DAYS", "7")
    entry, _raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "ok" and entry["fallback"]["max_days"] == 7


@needs_httpx
def test_undated_snapshot_uses_freshness_or_is_rejected(tmp_path, monkeypatch):
    _cache(tmp_path, monkeypatch, age_days=None)
    entry, _raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "failed" and "no date" in entry["errors"][0]

    last_ok = (datetime.now(UTC) - timedelta(days=2)).isoformat()
    (tmp_path / "freshness.json").write_text(json.dumps({"gdacs": {"last_ok": last_ok}}))
    entry, _raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "ok" and entry["fallback"]["as_of"] == last_ok


@needs_httpx
def test_fallback_of_a_fallback_keeps_the_original_date(tmp_path, monkeypatch):
    old = (datetime.now(UTC) - timedelta(days=3.5)).isoformat()
    _cache(tmp_path, monkeypatch, age_days=None, retrieved_at=old, fallback={"as_of": old})
    entry, _raw = _run_failing_fetch(tmp_path, monkeypatch)
    assert entry["status"] == "failed"  # 3.5 days > 3: the chain of fallbacks ends


def test_fallback_lowers_confidence_and_labels_the_source():
    events = gdacs.normalize_all([FEATURE])
    fresh = gdacs.histories(events, 2027)
    fallback = {"as_of": "2026-12-09T05:00:00+00:00", "note_ru": "данные за 2026-12-09, x"}
    stale = gdacs.histories(events, 2027, fallback)
    order = {"low": 0, "medium": 1, "high": 2}
    a = build_snapshot(fresh, [])
    b = build_snapshot(stale, [])
    key = EventType.TROPICAL_CYCLONE.value
    entry = next(e for e in b["event_types"] if e["key"] == key)
    assert entry["fallback"] == fallback and "данные за 2026-12-09" in entry["source"]
    assert "fallback" not in next(e for e in a["event_types"] if e["key"] == key)
    ra = {c["iso3"]: c["risks"] for c in a["countries"]}
    rb = {c["iso3"]: c["risks"] for c in b["countries"]}
    pairs = [(ra[c][key]["confidence"], rb[c][key]["confidence"]) for c in ra if key in ra[c]]
    assert pairs
    for before, after in pairs:
        assert order[after] == max(0, order[before] - 1)
    # Only the label changes; the numbers come from the same snapshot.
    assert ra["PHL"][key]["horizons"] == rb["PHL"][key]["horizons"]
