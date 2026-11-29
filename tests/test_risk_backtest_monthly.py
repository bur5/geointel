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


def test_experiment_d_levels_and_decision():
    from geointel.risk import backtest_danger as bd
    from geointel.risk.taxonomy import EventType

    internal = EventType.INTERNAL_ARMED_CONFLICT
    records = {
        internal: [
            {"iso3": "WAR", "year": 2001, "state": "continuation", "p": 0.9, "y": 1},
            {"iso3": "MIN", "year": 2001, "state": "continuation", "p": 0.7, "y": 1},
            {"iso3": "PEA", "year": 2001, "state": "onset", "p": 0.01, "y": 0},
            {"iso3": "RSK", "year": 2001, "state": "onset", "p": 0.10, "y": 0},
        ]
    }
    violence = {
        "WAR": {2000: (5000.0, 0.0), 2001: (4000.0, 0.0)},
        "MIN": {2000: (100.0, 0.0), 2001: (80.0, 0.0)},
        "RSK": {2001: (0.0, 40.0)},
    }
    cells = bd.levels(records, violence)
    assert cells[("WAR", 2001)]["level"] == 4
    assert cells[("MIN", 2001)]["level"] == 2 and cells[("MIN", 2001)]["minor_internal"]
    assert cells[("PEA", 2001)]["level"] == 1 and cells[("PEA", 2001)]["y"] == 0
    assert cells[("RSK", 2001)]["level"] == 3 and cells[("RSK", 2001)]["y"] == 1
    out = bd.check(records, violence, {"tuning": (2000, 2015), "validation": (2016, 2020)})
    assert out["tuning"]["minor_internal_at_2"]["n"] == 1
    assert "minor_internal_to_3" in out["decision"]


def test_regional_levels_against_last_year_rule():
    from geointel.risk import backtest_regional as br

    deaths = {
        ("AAA", "r1", y): {"s12": 100.0, "s90": 30.0, "o12": 0.0, "o90": 0.0}
        for y in range(1999, 2021)
    }
    regions = {"AAA": ["r1", "r2"]}
    out = br.against_last_year(
        deaths, regions, None, {"tuning": (2000, 2015), "validation": (2016, 2020)}
    )
    assert out["tuning"]["region_years"] > 0 and "bss_levels_vs_rule" in out["validation"]


def test_group_label_check():
    from geointel.risk import backtest_danger as bd
    from geointel.risk.taxonomy import EventType

    recs = []
    for year in range(2000, 2016):
        for i in range(10):
            hot = i < 2
            recs.append(
                {
                    "iso3": f"C{i}",
                    "year": year,
                    "p": 0.2 if hot else 0.02,
                    "y": int(hot and year % 2 == 0),
                }
            )
    out = bd.group_label_check({EventType.COUP_ATTEMPT: recs}, {"tuning": (2000, 2015)})
    part = out["coup_attempt"]["tuning"]
    assert part["elevated"]["n"] == 32 and part["background"]["events"] == 0
    assert part["label_holds"] is False  # background rate 0: ratio undefined
