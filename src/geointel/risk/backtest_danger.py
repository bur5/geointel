"""Danger level against a broad truth (docs/backtest-rules.md, "Experiment D"; Fable round 6,
3.9). The country level is checked against 25+ deaths of any UCDP type (state-based,
non-state, one-sided) in the target year, with the live mapping of ongoing conflicts:
war intensity (1,000+ state-based deaths in the last known year) gives 4, a minor ongoing
internal conflict 2, a minor interstate one 3; otherwise the class-A onset probability
(bands 2/5/20%, capped at 3; interstate onset sets no level)."""

from __future__ import annotations

import math
from collections.abc import Mapping

from geointel.risk.taxonomy import EventType

BROAD_DEATHS = 25
WAR_DEATHS = 1000


def _wilson(k: int, n: int) -> tuple[float, float]:
    if not n:
        return 0.0, 1.0
    z, p = 1.96, k / n
    centre = (p + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    return max(0.0, centre - half), min(1.0, centre + half)


def levels(
    records_by_type: Mapping[EventType, list[dict]],
    violence: Mapping[str, Mapping[int, tuple[float, float]]],
    lag: int = 1,
    minor_internal: int = 2,
    other_steps: tuple[tuple[float, int], ...] = (),
) -> dict[tuple[str, int], dict]:
    from geointel.risk.danger import ONSET_CAP, THRESHOLDS

    lows = THRESHOLDS["A"]
    cells: dict[tuple[str, int], dict] = {}
    for key in (EventType.INTERNAL_ARMED_CONFLICT, EventType.INTERSTATE_CONFLICT):
        for r in records_by_type.get(key, []):
            cell = cells.setdefault(
                (r["iso3"], r["year"]), {"level": 1, "minor_internal": False, "y": 0}
            )
            known = (violence.get(r["iso3"]) or {}).get(r["year"] - lag, (0.0, 0.0))
            if r["state"] == "continuation":
                war = known[0] >= WAR_DEATHS
                if key == EventType.INTERNAL_ARMED_CONFLICT:
                    level = 4 if war else minor_internal
                    cell["minor_internal"] = cell["minor_internal"] or not war
                else:
                    level = 4 if war else 3
                cell["level"] = max(cell["level"], level)
            elif key == EventType.INTERNAL_ARMED_CONFLICT:
                level = min(1 + sum(1 for x in lows if r["p"] >= x), ONSET_CAP)
                cell["level"] = max(cell["level"], level)
            target = (violence.get(r["iso3"]) or {}).get(r["year"], (0.0, 0.0))
            cell["y"] = int(target[0] + target[1] >= BROAD_DEATHS)
    for (iso3, year), cell in cells.items():
        # Rule (a), written 2026-12-09: other deadly violence in the last known year.
        other = (violence.get(iso3) or {}).get(year - lag, (0.0, 0.0))[1]
        for deaths, level in other_steps:
            if other >= deaths:
                cell["level"] = max(cell["level"], level)
    return cells


def table(cells: Mapping[tuple[str, int], dict], lo: int, hi: int) -> dict:
    by: dict[int, list[int]] = {}
    minor: list[int] = []
    for (_iso3, year), c in cells.items():
        if lo <= year <= hi:
            by.setdefault(c["level"], []).append(c["y"])
            if c["minor_internal"] and c["level"] == 2:
                minor.append(c["y"])
    out: dict = {"levels": {}}
    for level, ys in sorted(by.items()):
        low, high = _wilson(sum(ys), len(ys))
        out["levels"][level] = {
            "n": len(ys),
            "events": sum(ys),
            "rate": round(sum(ys) / len(ys), 4),
            "low": round(low, 4),
            "high": round(high, 4),
        }
    keys = sorted(out["levels"])
    out["order_violations"] = [
        [a, b]
        for a, b in zip(keys, keys[1:], strict=False)
        if out["levels"][a]["low"] > out["levels"][b]["high"]
    ]
    events = sum(v["events"] for v in out["levels"].values())
    low_events = sum(v["events"] for k, v in out["levels"].items() if k <= 2)
    out["share_of_events_at_1_2"] = round(low_events / events, 3) if events else None
    low, high = _wilson(sum(minor), len(minor))
    out["minor_internal_at_2"] = {
        "n": len(minor),
        "events": sum(minor),
        "rate": round(sum(minor) / len(minor), 4) if minor else None,
        "low": round(low, 4),
        "high": round(high, 4),
    }
    return out


def check(
    records_by_type: Mapping[EventType, list[dict]],
    violence: Mapping[str, Mapping[int, tuple[float, float]]],
    periods: Mapping[str, tuple[int, int]],
    lag: int = 1,
) -> dict:
    cells = levels(records_by_type, violence, lag)
    out = {name: table(cells, lo, hi) for name, (lo, hi) in periods.items()}
    out["decision"] = decision(out)
    return out


RULE_A_STEPS = ((25.0, 2), (250.0, 3))


def _rising(part: Mapping) -> bool:
    rates = [v["rate"] for _k, v in sorted((part.get("levels") or {}).items())]
    return all(b > a for a, b in zip(rates, rates[1:], strict=False))


def check_rule_a(
    records_by_type: Mapping[EventType, list[dict]],
    violence: Mapping[str, Mapping[int, tuple[float, float]]],
    periods: Mapping[str, tuple[int, int]],
    lag: int = 1,
) -> dict:
    """Rule (a) with decision (b) (docs/backtest-rules.md, written 2026-12-09): adopted if
    the share with 25+ deaths of any type rises with the level in both periods; otherwise
    the 250+ step is dropped and the check repeated once."""
    tried = []
    for steps in (RULE_A_STEPS, RULE_A_STEPS[:1]):
        cells = levels(records_by_type, violence, lag, minor_internal=3, other_steps=steps)
        parts = {name: table(cells, lo, hi) for name, (lo, hi) in periods.items()}
        rising = all(_rising(part) for part in parts.values())
        tried.append({"steps": [list(x) for x in steps], "rising": rising, **parts})
        if rising:
            return {"adopted": True, "steps": [list(x) for x in steps], "tried": tried}
    return {"adopted": False, "steps": [], "tried": tried}


def decision(result: Mapping) -> dict:
    """The rule written before the run."""
    tuning = result.get("tuning") or {}
    validation = result.get("validation") or {}
    ordered = not tuning.get("order_violations") and not validation.get("order_violations")
    minor = tuning.get("minor_internal_at_2") or {}
    level3 = (tuning.get("levels") or {}).get(3) or {}
    raise_minor = bool(minor.get("n")) and bool(level3) and minor["low"] >= level3["low"]
    return {
        "order_holds": ordered,
        "country_level_takes_all_violence": not ordered,
        "minor_internal_to_3": raise_minor,
    }


def group_label_check(
    records_by_type: Mapping[EventType, list[dict]],
    periods: Mapping[str, tuple[int, int]],
    elevated_ratio: float = 2.0,
) -> dict:
    """Does "elevated" mean what it says? (Fable round 7, #8; written before the run in
    docs/backtest-rules.md.) For coups and economic crises each country-year is "elevated" when
    its forecast is at least twice that year's mean forecast, as on the site; the event rate in
    the elevated and background groups is compared."""
    out: dict = {}
    for key in (EventType.COUP_ATTEMPT, EventType.ECONOMIC_CRISIS):
        records = records_by_type.get(key) or []
        if not records:
            continue
        means: dict[int, float] = {}
        for year in {r["year"] for r in records}:
            ps = [r["p"] for r in records if r["year"] == year]
            means[year] = sum(ps) / len(ps)
        out[key.value] = {}
        for name, (lo, hi) in periods.items():
            groups: dict[str, list[int]] = {"elevated": [], "background": []}
            for r in records:
                if lo <= r["year"] <= hi:
                    g = "elevated" if r["p"] >= elevated_ratio * means[r["year"]] else "background"
                    groups[g].append(int(r["y"]))
            part = {}
            for g, ys in groups.items():
                low, high = _wilson(sum(ys), len(ys))
                part[g] = {
                    "n": len(ys),
                    "events": sum(ys),
                    "rate": round(sum(ys) / len(ys), 4) if ys else None,
                    "low": round(low, 4),
                    "high": round(high, 4),
                }
            e, b = part["elevated"], part["background"]
            part["ratio"] = round(e["rate"] / b["rate"], 2) if e["rate"] and b["rate"] else None
            # The label holds if the elevated rate is at least twice the background rate and
            # the two intervals do not overlap.
            part["label_holds"] = bool(
                part["ratio"] is not None and part["ratio"] >= 2.0 and e["low"] > b["high"]
            )
            out[key.value][name] = part
    return out
