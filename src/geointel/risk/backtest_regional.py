"""Regional conflict levels on the past (docs/backtest-rules.md, regional check).

For every year Y from 1990, each first-level region gets the level the live rules would give
from UCDP GED events of year Y (12 months, and October–December as the "last 90 days"). The
check is whether regions at higher levels more often see fighting (25+ deaths of any type)
in year Y+1. Two rule sets are compared: the current one (absolute and per-100,000
thresholds, armed-group violence capped at 4; 1.13.0) and the absolute-only one before it.
The model side reads only what it is given (no files, no network).
"""

from __future__ import annotations

import math
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping

from geointel.risk.sources.ucdp_ged import STATE_BASED, conflict_level

FIGHTING = 25  # deaths of any type in the next year


def region_years(
    cells: Iterable[Mapping], locate: Callable, years: range
) -> dict[tuple[str, str, int], dict[str, float]]:
    """(iso3, region, year) -> deaths: state 12m / 90d, other 12m / 90d, all 12m."""
    where: dict[tuple, str | None] = {}
    acc: dict[tuple[str, str, int], dict[str, float]] = defaultdict(
        lambda: {"s12": 0.0, "s90": 0.0, "o12": 0.0, "o90": 0.0}
    )
    for c in cells:
        if c.get("imprecise"):
            continue
        y, m = int(c["month"][:4]), int(c["month"][5:7])
        if y not in years:
            continue
        key = (c["iso3"], c["lat"], c["lon"])
        if key not in where:
            found = locate(c["iso3"], c["lat"], c["lon"])
            where[key] = found[2] if found else None
        region = where[key]
        if region is None:
            continue
        a = acc[(c["iso3"], region, y)]
        state = int(c.get("type", STATE_BASED)) == STATE_BASED
        a["s12" if state else "o12"] += c["deaths"]
        if m >= 10:
            a["s90" if state else "o90"] += c["deaths"]
    return dict(acc)


def absolute_level(a: Mapping[str, float]) -> int:
    """The 1.9.0–1.12.0 rule: absolute thresholds, all types together, 5 from state-based."""
    r, total = a["s90"] + a["o90"], a["s12"] + a["o12"]
    if a["s90"] >= 250:
        return 5
    if r >= 50 or total >= 150 or r >= 250:
        return 4
    if total >= 25:
        return 3
    if total >= 5:
        return 2
    return 1


def _wilson(k: int, n: int) -> tuple[float, float]:
    if not n:
        return 0.0, 1.0
    z, p = 1.96, k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, centre - half), min(1.0, centre + half)


def check(
    deaths: Mapping[tuple[str, str, int], Mapping[str, float]],
    regions: Mapping[str, Iterable[str]],
    population: Mapping[str, Mapping[str, int]] | None,
    periods: Mapping[str, tuple[int, int]],
) -> dict:
    """Share of region-years with fighting next year, by level, for both rule sets."""
    out: dict = {}
    zero = {"s12": 0.0, "s90": 0.0, "o12": 0.0, "o90": 0.0}
    for name, (lo, hi) in periods.items():
        result = {}
        for rules in ("current", "absolute"):
            by_level: dict[int, list[int]] = defaultdict(list)
            for iso3, codes in regions.items():
                for code in codes:
                    for year in range(lo - 1, hi):
                        a = deaths.get((iso3, code, year), zero)
                        if rules == "current":
                            pop = ((population or {}).get(iso3) or {}).get(code) or None
                            level = conflict_level(a["s90"], a["s12"], a["o90"], a["o12"], pop) or 1
                        else:
                            level = absolute_level(a)
                        nxt = deaths.get((iso3, code, year + 1), zero)
                        by_level[level].append(int(nxt["s12"] + nxt["o12"] >= FIGHTING))
            levels = {}
            for level, ys in sorted(by_level.items()):
                lo_i, hi_i = _wilson(sum(ys), len(ys))
                levels[level] = {
                    "n": len(ys),
                    "events": sum(ys),
                    "rate": round(sum(ys) / len(ys), 4),
                    "low": round(lo_i, 4),
                    "high": round(hi_i, 4),
                }
            keys = sorted(levels)
            violations = [
                [a, b]
                for a, b in zip(keys, keys[1:], strict=False)
                if levels[a]["low"] > levels[b]["high"]
            ]
            result[rules] = {"levels": levels, "order_violations": violations}
        out[name] = result
    return out


def against_last_year(
    deaths: Mapping[tuple[str, str, int], Mapping[str, float]],
    regions: Mapping[str, Iterable[str]],
    population: Mapping[str, Mapping[str, int]] | None,
    periods: Mapping[str, tuple[int, int]],
) -> dict:
    """Do the current levels say more than the plain rule "25+ deaths in the region last
    year"? (Fable round 6, finding 6.) Next-year fighting rates per level and per rule group
    are counted on tuning and applied to tuning and validation; Brier skill of the levels
    with the rule as the reference, interval over countries and years."""
    from geointel.risk.backtest_base import skill_interval

    zero = {"s12": 0.0, "s90": 0.0, "o12": 0.0, "o90": 0.0}
    rows: list[dict] = []
    for iso3, codes in regions.items():
        for code in codes:
            pop = ((population or {}).get(iso3) or {}).get(code) or None
            for name, (lo, hi) in periods.items():
                for year in range(lo - 1, hi):
                    a = deaths.get((iso3, code, year), zero)
                    nxt = deaths.get((iso3, code, year + 1), zero)
                    rows.append(
                        {
                            "iso3": iso3,
                            "year": year,
                            "period": name,
                            "level": conflict_level(a["s90"], a["s12"], a["o90"], a["o12"], pop)
                            or 1,
                            "rule": int(a["s12"] + a["o12"] >= FIGHTING),
                            "y": int(nxt["s12"] + nxt["o12"] >= FIGHTING),
                        }
                    )
    fit = [r for r in rows if r["period"] == "tuning"]
    if not fit:
        return {}

    def rates(key: str) -> dict:
        acc: dict = defaultdict(lambda: [0, 0])
        for r in fit:
            acc[r[key]][0] += r["y"]
            acc[r[key]][1] += 1
        return {k: (e + 0.5) / (n + 1) for k, (e, n) in acc.items()}

    by_level, by_rule = rates("level"), rates("rule")
    out: dict = {
        "rule_rates": {str(k): round(v, 4) for k, v in sorted(by_rule.items())},
        "level_rates": {str(k): round(v, 4) for k, v in sorted(by_level.items())},
    }
    for name in periods:
        chunk = [
            {**r, "p": by_level.get(r["level"], 0.0), "base": by_rule[r["rule"]]}
            for r in rows
            if r["period"] == name and r["level"] in by_level
        ]
        if chunk:
            out[name] = {
                "region_years": len(chunk),
                "events": sum(r["y"] for r in chunk),
                "bss_levels_vs_rule": list(skill_interval(chunk, "base", samples=300) or []),
            }
    return out
