from geointel.risk import backtest_monthly as bm


def test_state_and_lag():
    assert bm.state_of(0) == "0" and bm.state_of(3) == "1-24"
    assert bm.state_of(30) == "25-99" and bm.state_of(150) == "100+"
    # Deaths in March 2000 are known for a May forecast (m - 2), not for an April one.
    monthly = {"AAA": {(2000, 3): 30.0}}
    rows = {(r["year"], r["month"]): r for r in bm.rows(monthly, {"AAA": None}, 1990, 2000)}
    assert rows[(2000, 4)]["state"] == "0"
    assert rows[(2000, 5)]["state"] == "25-99"
    assert rows[(2000, 3)]["y"] == 1 and rows[(2000, 4)]["y"] == 0
    assert rows[(2001 - 1, 1)]["year_state"] == "peace"


def test_forecasts_use_only_earlier_years():
    # A country fighting every month from 1995 on; another always at peace.
    monthly = {"WAR": {(y, m): 50.0 for y in range(1995, 2003) for m in range(1, 13)}}
    countries = {"WAR": None, "PEA": None}
    all_rows = bm.rows(monthly, countries, 1990, 2002)
    out = bm.forecasts(all_rows, [2000])
    war = [r for r in out if r["iso3"] == "WAR"]
    peace = [r for r in out if r["iso3"] == "PEA"]
    assert war and peace
    assert all(r["p"] > 0.9 for r in war if r["state"] == "25-99")
    assert all(r["p"] < 0.05 for r in peace)
    assert not [r for r in out if r["year"] != 2000]


def test_decision_rule():
    good = {
        "tuning": {"bss_vs_year_state": [0.1, 0.05, 0.15]},
        "validation": {"bss_vs_year_state": [0.1, 0.02, 0.2], "observed_to_expected": 1.1},
    }
    assert bm.decision(good)["adopted"]
    bad = {
        "tuning": {"bss_vs_year_state": [0.1, -0.01, 0.15]},
        "validation": {"bss_vs_year_state": [0.1, 0.02, 0.2], "observed_to_expected": 1.1},
    }
    assert not bm.decision(bad)["adopted"]
    off = {
        "tuning": {"bss_vs_year_state": [0.1, 0.05, 0.15]},
        "validation": {"bss_vs_year_state": [0.1, 0.02, 0.2], "observed_to_expected": 1.4},
    }
    assert not bm.decision(off)["adopted"]
