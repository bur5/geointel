"""Every country with a page at a foreign ministry gets its level (site audit, 24 Dec 2026)."""

import json
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest

from geointel.risk import fetch, last_good
from geointel.risk.countries import resolve_country_name, resolve_ministry_label, universe_codes
from geointel.risk.sources import advisories, fcdo
from geointel.risk.warning_signs import automated_signs

LABELS = json.loads(
    (Path(__file__).parent / "fixtures" / "risk" / "ministry_labels.json").read_text()
)


def test_every_country_of_the_us_table_is_recognised():
    codes = {resolve_ministry_label(name) for name, _ in LABELS["us_table"]}
    assert universe_codes() - codes == {"USA"}


def test_every_country_with_a_uk_page_is_recognised():
    codes = set()
    for title in LABELS["uk_titles"]:
        code, entry = fcdo.parse_country(
            {"title": f"{title} travel advice", "details": {"alert_status": []}}
        )
        assert (code is None) == (entry is None)
        codes.add(code)
    assert universe_codes() - codes == {"GBR"}


@pytest.mark.parametrize(
    "name",
    ["Aruba", "Hong Kong", "French Polynesia", "Jerusalem", "Greenland", "Western Sahara",
     "Vatican City (Holy See)", "St Martin and St Barthélemy", "Macao (SAR of China)", ""],
)  # fmt: skip
def test_territories_are_not_countries(name):
    assert resolve_ministry_label(name) is None


def test_other_datasets_keep_the_strict_resolver():
    # A wider match there would move event counts, and with them probabilities.
    assert resolve_country_name("The Kyrgyz Republic") is None
    assert resolve_country_name("Naoero") is None
    assert resolve_ministry_label("The Kyrgyz Republic") == "KGZ"


def _item(title, link="", summary=""):
    return {"Title": title, "Link": link, "Summary": summary, "Updated": "2026-05-29"}


@pytest.mark.parametrize(
    ("item", "code", "level"),
    [
        (_item("The Kyrgyz Republic - Level 1: Exercise Normal Precautions"), "KGZ", 1),
        (_item("The Bahamas – Level 2: Exercise Increased Caution"), "BHS", 2),
        (_item("São Tomé and Príncipe - Level 2: Exercise Increased Caution"), "STP", 2),
        (_item("Naoero Travel Advisory - Level 1: Exercise Normal Precautions"), "NRU", 1),
        (_item("Guinea-Bissau - Level 3: Reconsider Travel"), "GNB", 3),
        (_item("Mexico - Exercise Increased Caution"), "MEX", 2),
        (_item("Mexico", summary="<p>Level 2 - Exercise increased caution</p>"), "MEX", 2),
        (
            _item(
                "Mexico - See State Summaries",
                summary="<p><b>Exercise increased caution in Mexico due to terrorism, crime, and "
                "kidnapping.</b></p><p>Do not travel to Colima state due to crime.</p>",
            ),
            "MEX",
            2,
        ),
        # An unforeseen spelling: the code in the page address.
        (_item("Kirghizia - Level 1: X", "https://travel.state.gov/x/destination.kgz.html"),
         "KGZ", 1),
        (_item("Kosova - Level 2: X", "https://travel.state.gov/x/destination.xks.html"),
         "XKX", 2),
    ],
)  # fmt: skip
def test_unusual_titles(item, code, level):
    parsed, _ = advisories.parse([item])
    assert {c: e["level"] for c, e in parsed.items()} == {code: level}


@pytest.mark.parametrize(
    "summary",
    [
        "Do not travel to: Colima state due to crime. Reconsider travel to: Jalisco state.",
        "Exercise increased caution in Mexico City due to crime.",
        "",
    ],
)
def test_advice_about_a_part_is_not_the_level_of_the_country(summary):
    parsed, _ = advisories.parse([_item("Mexico - See State Summaries", summary=summary)])
    assert parsed == {}
    assert "MEX" in advisories.missing(parsed)


def test_a_territory_does_not_outvote_the_country():
    link = "https://travel.state.gov/x/destination.isr.html"
    parsed, _ = advisories.parse(
        [
            _item("Jerusalem - Level 4: Do Not Travel", link),
            _item("Israel - Level 3: Reconsider Travel", link),
        ]
    )
    assert parsed["ISR"]["level"] == 3


TABLE = """<table><tr><th>Destination</th><th>Level</th><th>Date Issued</th></tr>
<tr><td>Mexico</td><td>Level 2: Exercise increased caution</td><td>05/29/2026</td></tr>
<tr><td>The Kyrgyz Republic</td><td>Level 1: Exercise normal precautions</td><td>01/02/2026</td>
</tr><tr><td>China</td><td>Other</td><td>01/02/2026</td></tr>
<tr><td>Belarus</td><td>Level 4: Do not travel</td><td>01/02/2026</td></tr></table>"""


def test_the_summary_table_fills_only_what_the_api_lacks():
    api = [_item("Belarus - Level 3: Reconsider Travel"), _item("Mexico - See State Summaries")]
    absent = advisories.missing(advisories.parse(api)[0])
    rows = advisories.table_items(TABLE, absent)
    assert sorted(r["Title"].split(" - ")[0] for r in rows) == ["Kyrgyzstan", "Mexico"]
    parsed, _ = advisories.parse([*rows, *api])
    assert parsed["MEX"]["level"] == 2 and parsed["MEX"]["updated"] == "2026-05-29"
    assert parsed["MEX"]["url"] == advisories.TABLE_URL
    assert parsed["BLR"]["level"] == 3  # the API goes first
    assert "CHN" not in parsed  # "Other": no country level, so none is invented


def test_a_failed_summary_table_leaves_the_api_data(monkeypatch):
    class Answer:
        def __init__(self, data):
            self.data = data

        def json(self):
            return self.data

    def get(_client, url, **_kw):
        if url == advisories.URL:
            return Answer([_item("Belarus - Level 4: Do Not Travel")])
        raise RuntimeError("403")

    monkeypatch.setattr(fetch, "_get", get)
    payload, _url, version = fetch._advisories(None, 2026)
    assert set(advisories.parse(json.loads(payload))[0]) == {"BLR"}
    assert "0 from the summary table" in version


def test_a_uk_page_that_did_not_open_keeps_its_last_text(tmp_path, monkeypatch):
    now = datetime.now(UTC)
    base = "https://www.gov.uk/api/content/foreign-travel-advice/"

    def page(slug, title, read):
        return {
            "title": f"{title} travel advice",
            "base_path": f"/foreign-travel-advice/{slug}",
            "details": {"alert_status": []},
            fcdo.READ_AT: read.isoformat(),
        }

    earlier = [
        page("north-korea", "Korea, DPR (North Korea)", now - timedelta(days=2)),
        page("peru", "Peru", now - timedelta(days=9)),
    ]
    monkeypatch.setenv("GEOINTEL_LAST_GOOD_DIR", str(tmp_path))
    record = {"url": "u", "version": "v", "retrieved_at": (now - timedelta(days=1)).isoformat()}
    last_good.store(tmp_path, "fcdo", json.dumps(earlier).encode(), record)

    class Answer:
        def __init__(self, data):
            self.data = data

        def json(self):
            return self.data

    def get(_client, url, **_kw):
        if url == fcdo.INDEX_URL:
            slugs = ("france", "north-korea", "peru")
            return Answer({"links": {"children": [{"api_url": base + s} for s in slugs]}})
        if url.endswith("/france"):
            return Answer({"title": "France travel advice", "details": {"alert_status": []}})
        raise RuntimeError("503")

    monkeypatch.setattr(fetch, "_get", get)
    payload, _url, version = fetch._fcdo(None, 2026)
    codes = {fcdo.parse_country(p)[0] for p in json.loads(payload)}
    assert codes == {"FRA", "PRK"}  # Peru's copy is older than five days: no data, not level 1
    assert "1 earlier copies, 1 pages missing" in version


def _raised(rows):
    signs = automated_signs(
        "BHS", {}, today=date(2027, 1, 20), gdelt_z=None, gps=None, advisory_history={"BHS": rows},
        milex=None, hazard_alerts=[], satellite=[],
    )  # fmt: skip
    return next(s["status"] for s in signs if s["key"] == "advisory_raised") == "active"


def test_a_level_that_became_known_is_not_a_raise():
    old, new = "2026-12-01", "2027-01-18"
    assert not _raised([[old, None, None, False], [new, 2, 1, False]])  # the page is now read
    assert not _raised([[old, None, 1, False], [new, 2, 1, False]])
    assert not _raised([[old, 2, None, False], [new, None, 3, False]])  # not comparable
    assert _raised([[old, 2, 1, False], [new, 3, 1, False]])
    assert _raised([[old, 2, None, False], [new, 3, 1, False]])
    assert not _raised([[old, 1, 2, False], [new, 2, 2, False]])  # the higher of two, as before
