from geointel.risk import backtest_views as bv


def test_issue_runs_and_targets():
    runs = [
        "fatalities001_2022_00_t01",
        "fatalities001_2023_03_t01",
        "fatalities002_2023_04_t01",
        "fatalities002_2023_09_t01",
        "fatalities002_2023_09_t02",
        "fatalities003_2023_09_t01",
        "escwa_2021_02_01",
    ]
    out = bv.issue_runs(runs)
    assert (2022, 0) not in out
    assert out[(2023, 9)] == "fatalities003_2023_09_t01"
    assert bv.target_month(2023, 12) == (2024, 1) and bv.target_month(2024, 5) == (2024, 6)
    assert bv.probability({"sc_cm_sb_dich_main": 0.3}) == 0.3
    assert bv.probability({"main_dich": 0.7}) == 0.7


def test_compare_scores_both_on_the_same_rows():
    monthly = {"WAR": {(y, m): 40.0 for y in range(1995, 2025) for m in range(1, 13)}}
    countries = {"WAR": None, "PEA": None}
    views = {}
    for y in (2022, 2023, 2024):
        for m in range(1, 13):
            views[("WAR", y, m)] = 0.9
            views[("PEA", y, m)] = 0.05
    out = bv.compare(monthly, countries, views, samples=20)
    assert out["any_death"]["rows"] == 72
    assert "views_vs_geointel" in out["any_death"] and "show_views" in out["decision"]
