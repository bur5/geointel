"""War at home without a yearly record: the check follows the rule written on 2026-12-24."""

from geointel.risk import backtest_calibration as bc
from geointel.risk import backtest_war_home as bw
from geointel.risk.sources import ucdp_acd


def _cells(iso3, months, deaths, kind=1, **extra):
    return [
        {"iso3": iso3, "lat": 1.0, "lon": 1.0, "month": f"{y:04d}-{m:02d}", "type": kind}
        | {"deaths": deaths}
        | extra
        for y, m in months
    ]


def _span(first, last):
    return [
        (i // 12, i % 12 + 1) for i in range(first[0] * 12 + first[1] - 1, last[0] * 12 + last[1])
    ]


def _row(rows, iso3, year, month):
    return next(r for r in rows if (r["iso3"], r["year"], r["month"]) == (iso3, year, month))


def test_yearly_list_reads_locations_and_sides_like_the_live_model():
    text = (
        "year,type_of_conflict,location,side_a,side_b,intensity_level\n"
        "2005,3,Chad,Government of Chad,Rebels,1\n"
        "2005,4,Chad,Government of Chad,Others,2\n"
        "2005,2,Eritrea,Government of Ethiopia,Government of Eritrea,2\n"
        "2005,4,United States of America,Government of United States of America,al-Qaida,1\n"
        "2006,1,Somewhere,Government of France,Independence,2\n"
    )
    listed = ucdp_acd.intensity_by_year(text)
    assert listed["TCD"] == {2005: {"internal": 2}}
    assert listed["ETH"] == {2005: {"interstate": 2}} and listed["ERI"] == listed["ETH"]
    assert "USA" not in listed and "FRA" not in listed


def test_groups_follow_the_live_levels():
    assert bw.group_of(None, 10, 5000) == "quiet"  # only other violence: rule (a), not this one
    assert bw.group_of(None, 999, 999) == "fresh_minor"
    assert bw.group_of(None, 1000, 1000) == "fresh_war"
    assert bw.group_of({"internal": 1}, 30, 30) == "minor"
    assert bw.group_of({"internal": 1}, 1500, 1500) == "raised"
    assert bw.group_of({"internal": 2}, 0, 0) == "war"
    assert bw.group_of({"interstate": 2}, 0, 3) == "abroad"
    assert bw.group_of({"interstate": 2}, 30, 30) == "war"


def test_a_row_knows_only_what_was_published():
    # 500 deaths a month from January to June 2010; the yearly list of 2010 appears in July 2011.
    state = bw.months_by_country(_cells("AAA", _span((2010, 1), (2010, 6)), 500.0), True)
    listed = {"AAA": {2010: {"internal": 2}}}
    rows = bw.rows(state, state, listed, {"AAA": None}, (2009, 1), (2012, 1))
    assert _row(rows, "AAA", 2010, 3)["group"] == "fresh_minor"  # January only
    assert _row(rows, "AAA", 2010, 4)["group"] == "fresh_war"  # January and February
    assert _row(rows, "AAA", 2011, 6)["group"] == "fresh_war"  # May and June 2010 still count
    assert _row(rows, "AAA", 2011, 7)["group"] == "war"  # now listed
    assert _row(rows, "AAA", 2010, 4)["y"] == 1  # April, May and June 2010 follow
    assert _row(rows, "AAA", 2010, 6)["y"] == 0  # only June: 500
    assert [_row(rows, "AAA", 2009, m)["y"] for m in (2, 3)] == [0, 1]
    assert (
        not [r for r in bw.rows(state, state, {}, {"AAA": 2011}, (2010, 1), (2011, 2))][0]["year"]
        < 2011
    )


def _world(wars_t, wars_v):
    """Unlisted wars of three years in the given numbers of countries, and quiet countries."""
    cells, countries = [], {f"Q{i:02d}": None for i in range(60)}
    for i in range(wars_t):
        cells += _cells(f"Q{i:02d}", _span((2004, 1), (2006, 12)), 300.0)
    for i in range(30, 30 + wars_v):
        cells += _cells(f"Q{i:02d}", _span((2016, 1), (2019, 12)), 300.0)
    for i in range(50, 55):  # small fighting that never becomes a war
        cells += _cells(f"Q{i:02d}", _span((2000, 1), (2019, 12)), 10.0)
    return cells, countries


def test_decision_needs_all_four_conditions_in_both_periods():
    cells, countries = _world(8, 6)
    out = bw.check(cells, {}, countries)
    assert out["adopted"] and not out["too_few_cases"]
    assert out["periods"]["tuning"]["groups"]["fresh_war"]["episodes"] == 8
    cells, countries = _world(8, 1)
    out = bw.check(cells, {}, countries)
    assert not out["adopted"] and out["too_few_cases"] == ["validation"]
    # Wars that end at once: the 12-month sum stays high, the outcome does not follow.
    burst = [c for i in range(8) for c in _cells(f"Q{i:02d}", [(2004, 1)], 1500.0)]
    burst += [c for i in range(8) for c in _cells(f"Q{i:02d}", [(2017, 1)], 1500.0)]
    out = bw.check(burst, {}, countries)
    tuning = out["periods"]["tuning"]
    assert not out["adopted"] and not tuning["verdict"]["fewer_errors"]
    assert tuning["rules"]["proposed"]["false_alarms"] == 8 * 12
    assert tuning["pace"]["false_alarms"] == 8 * 3


def test_the_control_period_is_never_read():
    cells, countries = _world(8, 6)
    later = [c for i in range(60) for c in _cells(f"Q{i:02d}", _span((2021, 1), (2025, 12)), 9e9)]
    assert bw.check(cells + later, {}, countries) == bw.check(cells, {}, countries)
    assert all(last[0] * 12 + last[1] + 11 <= 2020 * 12 + 12 for _f, last in bw.PERIODS.values())


def test_sea_and_other_violence_stay_outside_the_rule():
    countries = {"AAA": None, "BBB": None}
    cells = _cells("AAA", _span((2004, 1), (2004, 12)), 200.0, sea=True)
    cells += _cells("BBB", _span((2004, 1), (2004, 12)), 200.0, kind=3)
    at_home = [{k: v for k, v in c.items() if k != "sea"} for c in cells]
    part = bw.check(cells, {}, countries, {"sea_at_home": at_home})["periods"]["tuning"]
    assert part["groups"]["fresh_war"]["months"] == 0
    assert part["variants"]["sea_at_home"]["countries"] == 1
    assert [x["iso3"] for x in part["other_violence"]] == ["BBB"]


def test_current_list_leaves_out_listed_countries():
    totals = {
        c: {"state_12m": n, "deaths_12m": n, "sea_12m": 0.0}
        for c, n in (("LBN", 4600.0), ("UKR", 90000.0), ("TCD", 600.0), ("SAU", 40.0))
    }
    now = bw.current(totals, {"UKR"})
    assert list(now) == ["LBN", "TCD"]
    assert now["LBN"]["meets_rule"] and not now["TCD"]["meets_rule"]


def _records(factor):
    """Forecasts of 3%, 15% and 60%; exactly ``factor`` times that share comes true."""
    out = []
    for p in (0.03, 0.15, 0.6):
        for i in range(1000):
            y = int((i * 7) % 1000 < p * factor * 1000)
            out.append(
                {"iso3": f"C{i % 80:02d}", "year": 2016 + i % 5, "state": "onset"}
                | {"p": p, "y": y, "base": 0.26}
            )
    return out


def test_calibration_report_finds_an_overestimate():
    periods = {"validation": (2016, 2020)}
    good = bc.check(_records(1.0), {}, periods, samples=100)["validation"]
    ratio, low, high = good["scores"]["onset"]["observed_to_expected"]
    assert low < 1 < high and abs(ratio - 1) < 0.1
    assert {v["reading"] for v in good["reliability"]["onset"].values()} == {"ok"}
    assert good["scores"]["onset"]["brier_minus_reference"][2] < 0
    high_model = bc.check(_records(0.5), {}, periods, samples=100)["validation"]
    assert high_model["scores"]["onset"]["observed_to_expected"][2] < 1
    assert {v["reading"] for v in high_model["reliability"]["onset"].values()} == {"over"}
    assert good["scores"]["continuation"] == {"n": 0}
    assert set(good["onset_by_history"]) == {"none since 1990"}
