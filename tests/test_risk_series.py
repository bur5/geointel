"""Events in series, conditions "30 days in a row" and the US guarantees market (1.25.0)."""

import math
from datetime import UTC, date, datetime

import pytest

from geointel.risk import accuracy, scenarios, series
from geointel.risk.resolution import scenario_resolution
from geointel.risk.scenario_profile import base_annual, month_weights
from geointel.risk.sources import polymarket

DAY = date(2026, 12, 24)
NOW = datetime(2026, 12, 24, 9, tzinfo=UTC)
BY_KEY = {s.key: s for s in scenarios.CATALOGUE}


def _build(now=NOW, markets=None):
    result = scenarios.build_scenarios(
        dyads={frozenset(("IRN", "ISR")): {2024, 2025}},
        last_conflict_year=2025,
        active_interstate=set(),
        markets=markets,
        milex={},
        gpr={},
        generated_at=now,
    )
    return {s["key"]: s for s in result["scenarios"]}


def test_two_event_months_make_a_scenario_serial(monkeypatch):
    monkeypatch.setattr(series, "EVENTS", {"k": (("2026-12-20", "u2"), ("2026-12-02", "u1"))})
    assert series.state("k", DAY) is None  # two strikes, one month
    monkeypatch.setattr(series, "EVENTS", {"k": (("2026-12-20", "u2"), ("2025-03-01", "u1"))})
    found = series.state("k", DAY)
    assert found["last"] == "2026-12-20" and found["last_url"] == "u2"
    assert (found["months_since"], found["event_months"]) == (1, 2) and not found["stale"]
    # what happened after the forecast day is not known on it
    assert series.state("k", date(2026, 12, 1)) is None
    # outside the 24 months the old event no longer counts
    assert series.state("k", date(2027, 4, 1)) is None
    # a scenario that is not a cross-border strike or clash is never serial
    assert series.state("sahel_coups", DAY) is None


@pytest.mark.parametrize(
    ("last", "months", "row"),
    [
        ("2026-12-24", 1, 0),
        ("2026-11-24", 1, 0),
        ("2026-11-20", 2, 1),
        ("2026-08-01", 5, 2),
        ("2026-03-01", 10, 3),
        ("2025-10-01", 15, 4),
    ],
)
def test_the_share_depends_on_the_time_since_the_last_event(monkeypatch, last, months, row):
    events = {"k": ((last, "u"), ("2025-02-01", "u"))}
    monkeypatch.setattr(series, "EVENTS", events)
    found = series.state("k", DAY)
    assert found["months_since"] == months
    assert found["share"] == series.TABLE[row][1] and found["year"] == series.TABLE[row][2]


def test_table_fades_and_stays_above_the_even_split():
    shares = [share for _, (share, _, _), _ in series.TABLE]
    years = [p for _, _, (p, _, _) in series.TABLE]
    assert shares == sorted(shares, reverse=True) and min(shares) > 1 / 12
    assert years == sorted(years, reverse=True)
    for _, share, year in series.TABLE:
        assert share[1] < share[0] < share[2] < 1 and year[1] < year[0] < year[2] < 1
    assert [bins for bins, _, _ in series.TABLE] == [(1, 1), (2, 3), (4, 6), (7, 12), (13, 24)]


def test_listed_events_have_sources_and_belong_to_real_scenarios():
    for key, events in series.EVENTS.items():
        assert key in BY_KEY and BY_KEY[key].polarity > 0 and not BY_KEY[key].hold_days
        for day, url in events:
            assert date.fromisoformat(day) <= date.fromisoformat(series.CHECKED)
            assert url.startswith("https://")
    serial = {k for k in BY_KEY if series.state(k, DAY)}
    assert serial == {"iran_strikes", "us_iran", "iraq_strikes", "israel_hezbollah"}
    # the outcomes scored on the accuracy page count too
    assert series.state("iraq_strikes", DAY)["last"] == "2026-12-21"
    # a US strike on Iran is also an exchange between Iran and the US
    both = series.state("iran_strikes", date(2026, 9, 10)), series.state("us_iran", DAY)
    assert both[0]["last"] == both[1]["last"] == "2026-09-01"


def test_serial_month_takes_its_share_and_the_year_keeps_its_sum():
    items = _build()
    iran = items["iran_strikes"]
    assert [c["kind"] for c in iran["components"]] == ["series", "expert"]
    assert iran["components"][0]["weight"] == 0.35
    base = -math.log(1 - base_annual(iran))
    # no signs in this build: the profile only spreads the pooled yearly number
    assert iran["indicator_factor"] == 1.0
    spread = [-math.log(1 - r["p"]) for r in iran["profile"]]
    assert math.isclose(sum(spread), base, rel_tol=2e-3)
    assert math.isclose(spread[0] / base, series.TABLE[0][1][0], rel_tol=2e-3)
    assert iran["profile"][1]["p"] < iran["profile"][0]["p"]
    month, year = iran["horizons"]["1m"], iran["horizons"]["1y"]
    assert month["low"] < month["p"] < month["high"] < year["high"]
    assert "22 декабря 2026 года" in iran["profile"][0]["why_ru"][0]
    assert "22 December 2026" in iran["components"][0]["detail_en"]
    # signs move the month against the usual month of the same scenario, not the even split
    assert iran["alert"]["ratio"] == 1.0


def test_other_scenarios_keep_the_even_split():
    items = _build()
    for key in ("india_pakistan", "russia_nato", "korea", "sahel_coups"):
        item = items[key]
        assert item["series"] is None
        assert "series" not in {c["kind"] for c in item["components"]}
        assert month_weights(item, BY_KEY[key])[0] == [1.0] * 12


def test_an_unchecked_list_falls_back_to_the_even_split(monkeypatch):
    monkeypatch.setattr(series, "CHECKED", "2026-11-01")
    monkeypatch.setattr(series, "RESOLUTIONS_CHECKED", "2026-11-05")
    iran = _build()["iran_strikes"]
    assert iran["series"]["stale"]
    assert [c["kind"] for c in iran["components"]] == ["history", "expert"]
    assert month_weights(iran, BY_KEY["iran_strikes"])[0] == [1.0] * 12
    assert "не проверялся" in iran["profile"][0]["why_ru"][0]


def test_thirty_days_in_a_row_cannot_end_within_the_first_month():
    items = _build()
    for key in ("ukraine_ceasefire", "hormuz_reopening"):
        scenario, item = BY_KEY[key], items[key]
        assert scenario.hold_days == 30 and scenario.hold_since is None
        first, second = item["profile"][0]["p"], item["profile"][1]["p"]
        assert 0 < first < second / 20
        resolution = scenario_resolution(key, DAY)
        assert "30-й день подряд" in resolution["source_ru"]
        assert "30th day in a row" in resolution["source_en"]
        shown = item["display"]["horizons"]["1m"]
        assert 0 < shown["low"] <= shown["high"] < 0.01  # small, never shown as zero
    held = scenarios.replace(BY_KEY["ukraine_ceasefire"], hold_since="2026-12-10")
    assert month_weights(items["ukraine_ceasefire"], held)[0] == [1.0] * 12


def test_us_guarantee_ignores_markets_about_other_countries():
    def market(question):
        return {"question": question, "p": 0.1, "end": "2027-12-31", "volume": 2e5, "slug": "s"}

    other = _build(markets=[market("Will any country leave NATO by December 31, 2027?")])
    assert other["us_guarantee"]["market_status"] == "no_match"
    assert [c["kind"] for c in other["us_guarantee"]["components"]] == ["expert"]
    own = _build(markets=[market("Will US withdraw from NATO by December 31, 2027?")])
    assert own["us_guarantee"]["market_status"] == "matched"
    groups = BY_KEY["us_guarantee"].market_groups
    assert not polymarket.matches("Will Belarus leave a NATO dialogue?", groups)


def test_published_set_is_coherent():
    items = _build()
    assert scenarios.consistency(items.values()) == []
    for h in scenarios.HORIZON_ORDER:
        assert items["us_iran"]["horizons"][h]["p"] <= items["iran_strikes"]["horizons"][h]["p"]


def test_accuracy_and_series_read_the_same_outcomes(monkeypatch):
    monkeypatch.setitem(accuracy.RESOLUTIONS, "korea", [("2026-12-20", "https://x")])
    assert series.state("korea", DAY) is None
    monkeypatch.setitem(
        accuracy.RESOLUTIONS, "korea", [("2026-12-20", "https://x"), ("2026-10-20", "https://y")]
    )
    assert series.state("korea", DAY)["event_months"] == 2
