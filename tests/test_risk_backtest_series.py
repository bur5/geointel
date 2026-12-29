import math
import random

from geointel.risk import backtest_series as bs
from geointel.risk.series import decay_hazards, first_month_share


def _event(a, b, country, year, month, deaths=1):
    return {
        "side_a": a,
        "side_b": b,
        "country": country,
        "year": year,
        "month": month,
        "deaths": deaths,
    }


def test_units_are_pairs_of_states_or_a_government_abroad():
    found = bs.units(
        [
            _event("Government of India", "Government of Pakistan", "India", 2016, 9),
            _event("Government of Israel", "Hezbollah", "Lebanon", 2006, 7, 30),
            _event("Government of Israel", "Hezbollah", "Israel", 2006, 7, 30),  # at home
            _event("Government of Turkey", "PKK", "Iraq", 2008, 2, 0),  # nobody killed
            _event(
                "Government of Australia, Government of United Kingdom",
                "Government of Iraq",
                "Iraq",
                2003,
                3,
            ),
        ]
    )
    assert found["IND-PAK"] == {2016 * 12 + 8}
    assert found["ISR>LBN"] == {2006 * 12 + 6}
    assert set(found) == {"IND-PAK", "ISR>LBN", "AUS-IRQ", "GBR-IRQ"}


def test_rows_know_only_the_past_and_open_outcomes_are_not_scored():
    series = {"A-B": {100, 103, 130}}
    rows = {r["t"]: r for r in bs.issue_rows(series, 90, 135)}
    assert 100 not in rows  # nothing in the 24 months before
    assert rows[103]["ages"] == (3,) and rows[103]["y1"] == 1 and rows[103]["y12"] == 1
    assert rows[104]["ages"] == (1, 4) and rows[104]["y1"] == 0 and rows[104]["y12"] == 0
    assert rows[125]["y12"] is None
    assert rows[125]["ages"] == (22,)


def test_an_event_in_the_future_changes_no_earlier_forecast():
    rng = random.Random(1)
    series = {f"U{i}": {t for t in range(23880, 24240) if rng.random() < 0.2} for i in range(6)}
    poisoned = {u: m | {24200 + k for k in range(30)} for u, m in series.items()}
    cut = 24192  # January 2016

    def early(s):
        rows = bs.issue_rows(s, 1989 * 12 + 24, 24240)
        return [
            (r["iso3"], r["t"], r["even"], r["T"], r["H"], r["history"])
            for r in bs.forecasts(rows, s, range(2014, 2017))
            if r["t"] <= cut
        ]

    assert early(series) and early(series) == early(poisoned)


def test_constant_risk_gives_the_even_split_and_bursts_do_not():
    rng = random.Random(3)
    flat = {f"F{i}": {t for t in range(23880, 24253) if rng.random() < 0.15} for i in range(40)}
    bursty = {}
    for i in range(40):
        months, active = set(), False
        for t in range(23880, 24253):
            active = rng.random() < (0.8 if active else 0.03)
            if active and rng.random() < 0.7:
                months.add(t)
        bursty[f"B{i}"] = months
    calm = bs.check(flat, 24251, samples=100)
    wild = bs.check(bursty, 24251, samples=100)
    assert not calm["decision"]["month"]["adopted"]
    shares = [row["share"] for row in calm["parameters"]["table"]]
    assert all(abs(s - 1 / 12) < 0.03 for s in shares)
    assert wild["decision"]["month"]["adopted"]
    assert wild["parameters"]["table"][0]["share"] > 0.2


def test_decay_fades_to_the_constant_part():
    params = {"mu": 0.05, "alpha": 0.4, "beta": 0.5}
    hazards = decay_hazards((1,), params)
    assert math.isclose(hazards[0], 0.45) and math.isclose(hazards[1], 0.25)
    assert hazards == sorted(hazards, reverse=True)
    assert first_month_share(hazards) > first_month_share(decay_hazards((12,), params)) > 1 / 12


def test_official_file_stops_before_the_control_period():
    text = (
        "type_of_violence,date_start,side_a,side_b,country,best\n"
        "1,2019-02-26 00:00:00.000,Government of India,Government of Pakistan,Pakistan,1\n"
        "1,2021-02-26 00:00:00.000,Government of India,Government of Pakistan,Pakistan,1\n"
        "2,2019-02-26 00:00:00.000,Government of India,X,Pakistan,1\n"
    )
    assert bs.units(bs.from_ged_csv(text)) == {"IND-PAK": {2019 * 12 + 1}}
