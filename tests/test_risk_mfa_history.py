from datetime import date
from pathlib import Path

from geointel.risk.sources import mfa_history as mh

FIXTURES = Path(__file__).parent / "fixtures"


def _read(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def test_dates_in_every_table_layout():
    assert mh.parse_date("2018-01-10") == date(2018, 1, 10)
    assert mh.parse_date("February 14, 2021") == date(2021, 2, 14)
    assert mh.parse_date("Sept. 3, 2020") == date(2020, 9, 3)
    assert mh.parse_date("01/13/2025") == date(2025, 1, 13)
    assert mh.parse_date("13 January 2025") == date(2025, 1, 13)
    assert mh.parse_date("Caution") is None
    assert mh.parse_date("February 30, 2021") is None


def test_us_table_2018_layout():
    rows, unresolved = mh.parse_us_table(_read("mfa_us_2018.html"))
    assert rows["AFG"] == (4, date(2018, 1, 10))
    assert rows["ISR"] == (2, date(2018, 1, 10))
    assert rows["MLI"] == (4, date(2018, 1, 18))
    assert "Hong Kong" in unresolved  # a territory outside the country universe


def test_us_table_2021_layout_skips_rows_without_a_level():
    rows, unresolved = mh.parse_us_table(_read("mfa_us_2021.html"))
    assert rows["MMR"] == (4, date(2021, 2, 14))
    assert rows["AFG"] == (4, date(2021, 1, 25))
    assert rows["MLI"] == (4, date(2020, 9, 3))
    assert "Worldwide Caution" not in unresolved  # no level, so not a country row
    assert len(rows) == 3


def test_us_table_2025_layout():
    rows, _ = mh.parse_us_table(_read("mfa_us_2025.html"))
    assert rows == {"AFG": (4, date(2025, 1, 13)), "UKR": (4, date(2025, 6, 26))}


def test_us_monthly_uses_issue_dates_and_bridges_only_equal_levels():
    months = mh.month_list("2018-01", "2018-08")
    observations = [
        # Snapshot on 1 Feb: level 2 since 10 Jan -> covers 1 Feb, not 1 Jan.
        (date(2018, 2, 1), {"AFG": (2, date(2018, 1, 10)), "MLI": (3, date(2018, 1, 10))}),
        # Snapshot on 2 Mar: MLI reissued on 20 Feb at the same level (1 Mar covered directly);
        # AFG raised to 4 on 15 Feb.
        (date(2018, 3, 2), {"AFG": (4, date(2018, 2, 15)), "MLI": (3, date(2018, 2, 20))}),
        # Snapshot on 10 May: AFG reissued on 5 May at level 4 -> 1 Apr and 1 May are bridged;
        # MLI changed to 4 on 25 April -> 1 Apr is unknown (3 or 4), 1 May is covered.
        (date(2018, 5, 10), {"AFG": (4, date(2018, 5, 5)), "MLI": (4, date(2018, 4, 25))}),
        # An issue date after the snapshot (a typo) only covers the snapshot day.
        (date(2018, 7, 1), {"AFG": (4, date(2019, 1, 1))}),
    ]
    series, counts = mh.us_monthly(observations, months)
    assert series["AFG"] == {
        "2018-02": 2,
        "2018-03": 4,
        "2018-04": 4,
        "2018-05": 4,
        "2018-06": 4,
        "2018-07": 4,
    }
    assert "2018-01" not in series["AFG"]  # no data is not level 1
    assert series["MLI"] == {"2018-02": 3, "2018-03": 3, "2018-05": 4}
    assert counts["bridged"] == 3  # AFG 2018-04, 2018-05, 2018-06


def test_uk_partial_and_rest_of_country():
    result = mh.uk_level(_read("mfa_uk_mali_2018.html"), "MLI")
    # all travel to some provinces, all but essential travel to "the rest of Mali"
    assert result == {"level": 3, "covid": False}


def test_uk_whole_country_banner_and_script_ignored():
    assert mh.uk_level(_read("mfa_uk_mali_2025.html"), "MLI") == {"level": 4, "covid": False}


def test_uk_covid_wording_is_flagged_and_lifted_advice_ignored():
    result = mh.uk_level(_read("mfa_uk_covid_2020.html"), "MLI")
    assert result == {"level": 3, "covid": True}


def test_uk_page_without_warnings_is_level_one_and_other_pages_are_unknown():
    assert mh.uk_level(_read("mfa_uk_quiet.html"), "FRA") == {"level": 1, "covid": False}
    assert mh.uk_level("<html><body>Service unavailable</body></html>", "FRA") is None


def test_uk_whole_country_detection():
    names = ["Ukraine"]
    assert mh._is_whole_country("Ukraine.", "UKR", names)
    assert mh._is_whole_country("the whole of Ukraine due to fighting", "UKR", names)
    assert mh._is_whole_country("all other regions of Ukraine", "UKR", names)
    assert mh._is_whole_country("the rest of the country", "UKR", names)
    assert not mh._is_whole_country("Crimea", "UKR", names)
    assert not mh._is_whole_country("within 10km of the border with Russia", "UKR", names)
    assert not mh._is_whole_country("", "UKR", names)


def test_resolve_series_fetches_sparsely_and_bisects_changes():
    dates = [date(2018 + i // 12, i % 12 + 1, 1) for i in range(24)]
    truth = [2] * 10 + [4] * 14
    truth_with_gap = list(truth)
    fetched: list[int] = []

    def fetch(i: int):
        fetched.append(i)
        if i == 12:
            return None  # an unreadable snapshot
        return {"level": truth_with_gap[i], "covid": False}

    states, count = mh.resolve_series(dates, fetch, step=6)
    assert count == len(set(fetched)) < 24
    levels = [s["level"] if s else None for s in states]
    assert levels[:10] == [2] * 10
    assert levels[10:12] == [4, 4] and levels[13:] == [4] * 11
    assert levels[12] == 4 and states[12]["inferred"]
    assert not states[9]["inferred"] and not states[10]["inferred"]  # change found exactly


def test_resolve_series_does_not_bridge_long_gaps():
    dates = [date(2018, 1, 1), date(2019, 6, 1), date(2019, 7, 1)]
    states, _ = mh.resolve_series(dates, lambda i: {"level": 1, "covid": False}, step=3)
    assert [s["inferred"] for s in states] == [False, False, False]  # all fetched


def test_uk_monthly_needs_agreement_on_both_sides():
    states = [
        (date(2018, 1, 15), {"level": 2}),
        (date(2018, 2, 20), {"level": 2}),
        (date(2018, 3, 1), {"level": 3, "covid": True}),
        (date(2018, 4, 10), {"level": 4}),
        (date(2018, 12, 1), {"level": 4}),
    ]
    series, covid = mh.uk_monthly(states, mh.month_list("2018-01", "2018-12"), max_gap=120)
    assert series == {"2018-02": 2, "2018-03": 3, "2018-12": 4}
    assert covid == ["2018-03"]


def test_uk_order_puts_severe_countries_first():
    current = {f"C{i:02d}": 1 for i in range(50)} | {"AFG": 4, "MLI": 4, "UKR": 3, "EGY": 2}
    order, subset = mh.uk_order(current)
    assert subset[:3] == ["AFG", "MLI", "UKR"]
    assert len(subset) == 3 + mh.UK_RANDOM_OTHERS
    assert sorted(order) == sorted(current) and order[: len(subset)] == subset
    assert mh.uk_order(current) == (order, subset)  # fixed seed


def test_cdx_grouping_and_combine():
    rows = [["timestamp", "statuscode"], ["20180201071343", "200"], ["20180203000000", "200"]]
    assert mh.cdx_by_month(rows) == {"2018-02": ["20180201071343", "20180203000000"]}
    result = mh.combine(
        {"us": {"AFG": {"2018-02": 4}}, "coverage": {"countries": 1}, "notes": ["a"]},
        {"uk": {"MLI": {"2018-02": 3}}, "uk_covid": {}, "coverage": {}, "notes": ["b"]},
        date(2026, 11, 28),
    )
    assert result["version"] == 1 and result["built"] == "2026-11-28"
    assert result["us"]["AFG"]["2018-02"] == 4 and result["uk"]["MLI"]["2018-02"] == 3
    assert result["notes"] == ["a", "b"]
    assert mh.change_points({"2018-02": 4, "2018-03": 4, "2018-05": 3}) == "2018-02:4 2018-05:3?"


def test_month_list_bounds():
    months = mh.month_list()
    assert months[0] == "2018-01" and months[-1] == "2025-12" and len(months) == 96
