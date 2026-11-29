"""Monthly conflict model on the past (docs/backtest-rules.md, "Monthly conflict model").

Event: at least one death in state-based fighting (UCDP GED type 1) in the country in the
calendar month. A forecast for month m is issued at its start with GED months up to m - 2.
The state is the number of state-based deaths in months m - 4 .. m - 2 (0, 1-24, 25-99,
100+). The forecast is the world rate of the event by state, shrunk towards the country's own
record in that state with a fixed prior weight. Everything is counted from earlier calendar
years only.
"""

from __future__ import annotations

from collections.abc import Mapping

from geointel.risk.backtest_base import brier, calibration, skill_interval

PRIOR_MONTHS = 24.0  # fixed in the rule, not tuned
START_YEAR = 1990  # GED starts in 1989; the first state needs earlier months
STATES = ("0", "1-24", "25-99", "100+")


def _shift(year: int, month: int, back: int) -> tuple[int, int]:
    index = year * 12 + (month - 1) - back
    return index // 12, index % 12 + 1


def state_of(deaths: float) -> str:
    if deaths < 0.5:
        return "0"
    if deaths < 25:
        return "1-24"
    if deaths < 100:
        return "25-99"
    return "100+"


def rows(
    monthly: Mapping[str, Mapping[tuple[int, int], float]],
    countries: Mapping[str, int | None],
    first_year: int,
    last_year: int,
) -> list[dict]:
    """One row per country-month from START_YEAR to last_year with its state, the yearly state
    of the last known year and the outcome."""
    out = []
    for iso3, born in countries.items():
        deaths = monthly.get(iso3, {})
        yearly = {}
        for (y, _m), d in deaths.items():
            yearly[y] = yearly.get(y, 0.0) + d
        for year in range(max(START_YEAR, born or START_YEAR), last_year + 1):
            for month in range(1, 13):
                recent = sum(deaths.get(_shift(year, month, back), 0.0) for back in (2, 3, 4))
                out.append(
                    {
                        "iso3": iso3,
                        "year": year,
                        "month": month,
                        "state": state_of(recent),
                        "year_state": "war" if yearly.get(year - 1, 0.0) >= 25 else "peace",
                        "y": int(deaths.get((year, month), 0.0) >= 0.5),
                    }
                )
    return [r for r in out if r["year"] >= START_YEAR and r["year"] <= last_year]


def forecasts(all_rows: list[dict], years: list[int], prior: float = PRIOR_MONTHS) -> list[dict]:
    """Model and references for the rows of the given years, each from earlier years only."""
    by_year: dict[int, list[dict]] = {}
    for r in all_rows:
        by_year.setdefault(r["year"], []).append(r)
    world: dict[str, list[int]] = {}  # state -> [events, months]
    world_year: dict[str, list[int]] = {}
    country: dict[tuple[str, str], list[int]] = {}
    out = []
    wanted = set(years)
    for year in sorted(by_year):
        chunk = by_year[year]
        if year in wanted and world:
            for r in chunk:
                ev, n = world.get(r["state"], [0, 0])
                p_world = ev / n if n else None
                yev, yn = world_year.get(r["year_state"], [0, 0])
                if p_world is None or not yn:
                    continue
                cev, cn = country.get((r["iso3"], r["state"]), [0, 0])
                p = (cev + prior * p_world) / (cn + prior)
                out.append({**r, "p": p, "world_state": p_world, "base": yev / yn})
        for r in chunk:  # learn from this year only after forecasting it
            for table, key in (
                (world, r["state"]),
                (world_year, r["year_state"]),
                (country, (r["iso3"], r["state"])),
            ):
                cell = table.setdefault(key, [0, 0])
                cell[0] += r["y"]
                cell[1] += 1
    return out


def check(
    monthly: Mapping[str, Mapping[tuple[int, int], float]],
    countries: Mapping[str, int | None],
    periods: Mapping[str, tuple[int, int]],
    site_yearly: Mapping[tuple[str, int], float] | None = None,
    samples: int = 300,
) -> dict:
    """Scores per period: skill against the year-state rate (primary), the month-state world
    rate and the site's current split, observed / expected, calibration, by state."""
    years = [y for lo, hi in periods.values() for y in range(lo, hi + 1)]
    records = forecasts(rows(monthly, countries, START_YEAR, max(years)), years)
    if site_yearly:
        for r in records:
            p_year = site_yearly.get((r["iso3"], r["year"]))
            if p_year is not None:
                r["site"] = 1 - (1 - p_year) ** (1 / 12)
    out: dict = {"prior_months": PRIOR_MONTHS}
    for name, (lo, hi) in periods.items():
        chunk = [r for r in records if lo <= r["year"] <= hi]
        if not chunk:
            continue
        expected = sum(r["p"] for r in chunk)
        observed = sum(r["y"] for r in chunk)
        part = {
            "months": len(chunk),
            "events": observed,
            "expected": round(expected, 1),
            "observed_to_expected": round(observed / expected, 3) if expected else None,
            "brier": round(brier([(r["p"], r["y"]) for r in chunk]), 6),
            "bss_vs_year_state": list(skill_interval(chunk, "base", samples=samples) or []),
            "bss_vs_month_state_world": list(
                skill_interval(chunk, "world_state", samples=samples) or []
            ),
            "calibration": calibration([(r["p"], r["y"]) for r in chunk], bins=10),
            "by_state": {},
        }
        with_site = [r for r in chunk if "site" in r]
        if with_site:
            part["bss_vs_site_split"] = list(
                skill_interval(with_site, "site", samples=samples) or []
            )
            part["site_rows"] = len(with_site)
        for state in STATES:
            sub = [r for r in chunk if r["state"] == state]
            if sub:
                exp = sum(r["p"] for r in sub)
                part["by_state"][state] = {
                    "months": len(sub),
                    "events": sum(r["y"] for r in sub),
                    "expected": round(exp, 1),
                }
        out[name] = part
    return out


def decision(result: Mapping) -> dict:
    """The adoption rule written before the run."""
    tuning = result.get("tuning", {}).get("bss_vs_year_state") or []
    validation = result.get("validation", {}).get("bss_vs_year_state") or []
    ratio = result.get("validation", {}).get("observed_to_expected")
    ok_t = len(tuning) == 3 and tuning[1] > 0
    ok_v = len(validation) == 3 and validation[1] > 0
    ok_c = ratio is not None and 0.8 <= ratio <= 1.25
    return {
        "tuning_lower_above_zero": ok_t,
        "validation_lower_above_zero": ok_v,
        "validation_calibration_ok": ok_c,
        "adopted": ok_t and ok_v and ok_c,
    }
