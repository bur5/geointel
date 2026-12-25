import json
from datetime import UTC, datetime, timedelta

import pytest

from geointel.risk import danger, fetch, last_good
from geointel.risk.countries import universe
from geointel.risk.sources import advisories_extra as ax
from geointel.risk.sources import fcdo

NOW = datetime.now(UTC).replace(microsecond=0)


def _stamp(days_ago: float) -> int:
    return int((NOW - timedelta(days=days_ago)).timestamp())


def test_canada_levels_and_partial():
    payload = {
        "data": {
            "AF": {
                "country-iso": "AF",
                "advisory-state": 3,
                "has-regional-advisory": 0,
                "eng": {"url-slug": "afghanistan", "advisory-text": "Avoid all travel"},
                "date-published": {"date": "2026-11-25 14:19:24"},
            },
            "FR": {"country-iso": "FR", "advisory-state": 1, "has-regional-advisory": 1, "eng": {}},
            "ZZ": {"country-iso": "ZZ", "advisory-state": 0},
            "IT": {"country-iso": "IT", "eng": {}},  # no level given
        }
    }
    parsed = ax.parse_canada(payload)
    assert parsed["AFG"]["level"] == 4 and parsed["AFG"]["url"].endswith("afghanistan")
    assert parsed["FRA"] == {**parsed["FRA"], "level": 2, "partial": True}
    assert "ZZ" not in parsed and "ITA" not in parsed and len(parsed) == 2


def _entry(iso3: str, title: str, days_ago: float = 30, **flags) -> dict:
    return {
        "iso3CountryCode": iso3,
        "title": f"{title}: Reise- und Sicherheitshinweise",
        "countryName": title,
        "lastModified": _stamp(days_ago),
        **{k: False for k in ("warning", "partialWarning", "situationWarning")},
        **flags,
    }


def _text(text: str, days_ago: float = 30) -> dict:
    return {"modified": _stamp(days_ago), "text": text, "format": ax.TEXT_FORMAT}


GERMANY = {
    "response": {
        "lastModified": 1,
        "1": _entry("UKR", "Ukraine", warning=True),
        "2": _entry("TUR", "Türkei", partialWarning=True),
        "3": _entry("SWE", "Schweden"),
        "4": _entry("XXX", "Nirgendwo", warning=True),
        "5": _entry("BHR", "Bahrain"),
        "6": _entry("NGA", "Nigeria", partialWarning=True),
        "7": _entry("OMN", "Oman"),
    }
}
TEXTS = {
    "3": _text("#2 Sicherheit\nDie Lage ist ruhig."),
    "5": _text("#2 Aktuelles\nVon Reisen nach Bahrain wird dringend abgeraten."),
    "6": _text("#2 Sicherheit\nVon Reisen in alle anderen Gebiete Nigerias wird abgeraten."),
    "7": _text("#2 Sicherheit\nVon Reisen in die Exklave Musandam wird abgeraten."),
}


def test_germany_flags_and_text():
    parsed = ax.parse_germany(GERMANY, TEXTS)
    levels = {k: (v["level"], v["partial"], v["basis"]) for k, v in parsed.items()}
    assert levels == {
        "UKR": (4, False, "flag"),
        "TUR": (2, True, "flag"),
        "SWE": (1, False, "text"),
        "BHR": (3, False, "text"),
        "NGA": (3, True, "text"),
        "OMN": (2, True, "text"),
    }
    assert parsed["BHR"]["quote"] == "Von Reisen nach Bahrain wird dringend abgeraten."


def test_germany_without_a_text_and_without_a_flag_is_no_data():
    parsed = ax.parse_germany(GERMANY)
    assert parsed["SWE"]["level"] is None and parsed["BHR"]["level"] is None
    assert parsed["UKR"]["level"] == 4 and parsed["TUR"]["level"] == 2
    log = "\n".join(ax.german_log(GERMANY, {"3": TEXTS["3"]}))
    assert "no level: BHR, OMN" in log


def test_advice_that_was_not_counted_is_logged():
    texts = {"5": _text("#2 Sicherheit\nVon Fahrten nach Bahrain wird abgeraten.")}
    assert "not counted: BHR: Von Fahrten nach Bahrain wird abgeraten." in ax.german_log(
        GERMANY, texts
    )


def test_missing_level_is_named_and_does_not_enter_the_median():
    parsed = ax.parse_germany(GERMANY)
    country = {
        "iso3": "BHR",
        "risks": {},
        "advisory": {"level": 3},
        "advisory_uk": {"level": 3},
        "advisories": {"ca": {"level": 1}, "de": parsed["BHR"]},
    }
    found = danger.add_travel(danger.country_danger(country))
    assert [m["key"] for m in found["ministries"]] == ["us", "uk", "ca"]
    assert found["ministries_missing"] == ["de"]
    assert found["travel"]["level"] == 3 and found["travel"]["ministries"] == 3
    # The false "normal" gave 1 here, and so did two calm ministries out of four.
    country["advisories"]["de"] = {"level": 1}
    assert danger.add_travel(danger.country_danger(country))["travel"]["level"] == 1
    # A ministry has no page about its own country: nothing is missing there.
    own = danger.country_danger({"iso3": "DEU", "risks": {}, "advisory": {"level": 2}})
    assert own["ministries_missing"] == ["uk", "ca"]


def test_uk_page_without_the_field_gives_no_level():
    page = {"title": "France travel advice", "details": {"alert_status": []}}
    assert fcdo.parse_country(page)[1]["level"] == 1
    assert fcdo.parse_country({**page, "details": {}}) == ("FRA", None)
    unknown = {**page, "details": {"alert_status": ["a_new_mark"]}}
    assert fcdo.parse_country(unknown) == ("FRA", None)


class _Germany:
    """The open data server: a list of countries and a page for each."""

    def __init__(self, listing: dict, pages: dict[str, object]):
        self.listing, self.pages, self.asked = listing, pages, []

    def get(self, _client, url, **_kw):
        if url == ax.CANADA_URL:
            return self._answer({"data": {str(i): {} for i in range(ax.MIN_COUNTRIES)}})
        if url == ax.GERMANY_URL:
            return self._answer(self.listing)
        key = url.rsplit("/", 1)[-1].split("?")[0]
        self.asked.append(key)
        page = self.pages.get(key)
        if page is None:
            raise RuntimeError("503")
        return self._answer({"response": {key: page}})

    @staticmethod
    def _answer(payload):
        return type("Answer", (), {"json": lambda self: payload})()


def _listing(**entries) -> dict:
    """The list as the ministry gives it, about 200 countries; the ones that do not matter here
    carry a warning, so that no text is needed for them."""
    named = {e["iso3CountryCode"] for e in entries.values()}
    rows = {
        f"9{i}": _entry(c.iso3, c.iso3, warning=True)
        for i, c in enumerate(universe())
        if c.iso3 not in named
    }
    return {"response": {**rows, **{k.lstrip("k"): v for k, v in entries.items()}}}


def _page(text: str, days_ago: float) -> dict:
    return {
        "lastModified": _stamp(days_ago),
        "content": f"<h2>Sicherheit</h2><p>{text}</p><h2>Reiseinfos</h2><p>Fahrrad</p>",
    }


@pytest.fixture
def server(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOINTEL_LAST_GOOD_DIR", str(tmp_path))
    monkeypatch.setattr(fetch, "GERMAN_PAUSE_SECONDS", 0)
    monkeypatch.setattr(fetch, "GERMAN_REST_SECONDS", 0)

    def run(listing: dict, pages: dict) -> tuple[dict, list[str], str]:
        fake = _Germany(listing, pages)
        monkeypatch.setattr(fetch, "_get", fake.get)
        payload, url, version = fetch._advisories_extra(None, 2026)
        record = {"url": url, "version": version, "retrieved_at": datetime.now(UTC).isoformat()}
        last_good.store(tmp_path, "advisories_extra", payload, record)
        return json.loads(payload), fake.asked, version

    return run


def _level(out: dict, iso3: str) -> int | None:
    return ax.parse_germany(out["payloads"]["de"], out["texts"])[iso3]["level"]


def test_only_changed_german_pages_are_downloaded(server):
    bahrain, sweden = _entry("BHR", "Bahrain", 20), _entry("SWE", "Schweden", 40)
    pages = {
        "5": _page("Von Reisen nach Bahrain wird dringend abgeraten.", 20),
        "3": _page("Die Lage ist ruhig.", 40),
    }
    out, asked, version = server(_listing(k5=bahrain, k3=sweden), pages)
    assert sorted(asked) == ["3", "5"]  # countries with a formal warning need no text
    assert (_level(out, "BHR"), _level(out, "SWE")) == (3, 1)
    assert "2 texts (2 new, 0 failed, 0 still to load)" in version
    assert "Fahrrad" not in json.dumps(out["texts"])

    out, asked, _ = server(_listing(k5=bahrain, k3=sweden), pages)
    assert asked == [] and _level(out, "BHR") == 3

    # The ministry changed Bahrain's page: only that one is read again.
    pages["5"] = _page("Die Lage ist ruhig.", 1)
    out, asked, _ = server(_listing(k5=_entry("BHR", "Bahrain", 1), k3=sweden), pages)
    assert asked == ["5"] and _level(out, "BHR") == 1


def test_a_page_that_does_not_open_keeps_its_earlier_text_for_five_days(server):
    pages = {"5": _page("Von Reisen nach Bahrain wird dringend abgeraten.", 20)}
    server(_listing(k5=_entry("BHR", "Bahrain", 20)), pages)
    out, _, _ = server(_listing(k5=_entry("BHR", "Bahrain", 2)), {})
    entry = ax.parse_germany(out["payloads"]["de"], out["texts"])["BHR"]
    assert entry["level"] == 3
    assert entry["updated"] == (NOW - timedelta(days=20)).date().isoformat()  # its own date
    out, _, version = server(_listing(k5=_entry("BHR", "Bahrain", 6)), {})
    assert _level(out, "BHR") is None and "1 still to load" in version


def test_an_old_copy_of_a_page_or_an_empty_page_is_not_todays_text(server):
    listing = _listing(k5=_entry("BHR", "Bahrain", 1), k3=_entry("SWE", "Schweden", 1))
    out, _, version = server(listing, {"5": _page("Alles ruhig.", 90), "3": {"content": ""}})
    assert out["texts"] == {} and "2 failed, 2 still to load" in version
    assert _level(out, "BHR") is None and _level(out, "SWE") is None


def test_loading_stops_when_the_server_is_down_also_after_a_rest(server):
    codes = [c for c in universe() if c.iso3 != "DEU"][:20]
    down = {f"k{i}": _entry(c.iso3, c.iso3) for i, c in enumerate(codes)}
    _, asked, _ = server(_listing(**down), {})
    assert len(asked) == 2 * fetch.GERMAN_MAX_FAILURES_IN_ROW


def test_texts_loaded_before_a_failure_are_kept_and_the_rest_comes_with_the_next_run(server):
    codes = [c for c in universe() if c.iso3 != "DEU"][:14]
    listing = _listing(**{f"k{i}": _entry(c.iso3, c.iso3, 30 + i) for i, c in enumerate(codes)})
    pages = {str(i): _page("Die Lage ist ruhig.", 30 + i) for i in range(len(codes))}
    out, _, version = server(listing, {k: v for k, v in pages.items() if int(k) < 3})
    assert len(out["texts"]) == 3 and "11 still to load" in version
    out, asked, version = server(listing, pages)
    assert len(asked) == 11 and "14 texts (11 new, 0 failed, 0 still to load)" in version


def test_an_empty_answer_instead_of_the_list_is_a_failure(server):
    pages = {"5": _page("Von Reisen nach Bahrain wird dringend abgeraten.", 20)}
    server(_listing(k5=_entry("BHR", "Bahrain", 20)), pages)
    out, asked, version = server({}, pages)  # what the open data returns on an error
    assert "de" in out["errors"] and "de (copy of" in version
    assert asked == [] and _level(out, "BHR") == 3
