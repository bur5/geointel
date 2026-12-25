"""War at home without a yearly record (docs/backtest-rules.md, written 2026-12-24 before any
run): do 1,000+ deaths in state-based fighting on the country's own territory in the last 12
known months mean war in the next 12 months when the yearly UCDP release lists no conflict?

A row is a country-month issued at the start of month m. It knows GED months up to m - 2 and the
yearly release (UCDP/PRIO ACD) of year Y - 1 from July, Y - 2 before. The outcome is 1,000+
deaths in state-based fighting at home in months m .. m + 11."""

from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping

from geointel.risk.backtest_danger import _cluster_interval, _wilson
from geointel.risk.backtest_monthly import _shift

MINOR, WAR = 25.0, 1000.0
Month = tuple[int, int]
# First and last issue month: the 12-month outcome ends inside the period, so the validation
# rows read nothing after December 2020 and the control period stays closed.
PERIODS: dict[str, tuple[Month, Month]] = {
    "tuning": ((2000, 1), (2015, 1)),
    "validation": ((2016, 1), (2020, 1)),
}
EARLIER = ((1992, 1), (1999, 1))  # for information, cannot adopt the rule
LAST_MONTH = "2020-12"  # later deaths are dropped before anything is counted
MIN_COUNTRIES = {"tuning": 5, "validation": 3}
BAND_LEVEL_4 = 0.20  # lower edge of the level-4 band (danger.THRESHOLDS["A"][2])
LIMITS = (500.0, 1000.0, 2000.0)
PACE_DEATHS = 250.0  # in the last three known months
GROUPS = ("quiet", "fresh_minor", "fresh_war", "minor", "raised", "war", "abroad")
NOT_LISTED = frozenset({"quiet", "fresh_minor", "fresh_war"})


def months_by_country(items: Iterable[Mapping], state_only: bool) -> dict[str, dict[Month, float]]:
    """ISO3 -> month -> deaths at home (events at sea left out)."""
    out: dict[str, dict[Month, float]] = {}
    for item in items:
        if item.get("sea") or (state_only and int(item.get("type", 1)) != 1):
            continue
        month = (int(item["month"][:4]), int(item["month"][5:7]))
        cell = out.setdefault(item["iso3"], {})
        cell[month] = cell.get(month, 0.0) + float(item["deaths"])
    return out


def group_of(listed: Mapping[str, int] | None, recent: float, recent_all: float) -> str:
    """The live model's reading: ``listed`` is the yearly intensity by kind of conflict (1
    minor, 2 war), ``recent`` state-based and ``recent_all`` all deaths at home in 12 months."""
    if not listed:
        return "fresh_war" if recent >= WAR else "fresh_minor" if recent >= MINOR else "quiet"
    abroad = "interstate" in listed and recent_all < MINOR
    if listed.get("internal", 0) >= 2 or (listed.get("interstate", 0) >= 2 and not abroad):
        return "war"
    if recent >= WAR:
        return "raised"
    return "abroad" if abroad and "internal" not in listed else "minor"


def rows(
    state: Mapping[str, Mapping[Month, float]],
    every: Mapping[str, Mapping[Month, float]],
    listed: Mapping[str, Mapping[int, Mapping[str, int]]],
    countries: Mapping[str, int | None],
    first: Month,
    last: Month,
    listed_by_ged: bool = False,
) -> list[dict]:
    out = []
    for iso3, born in countries.items():
        s, e = state.get(iso3) or {}, every.get(iso3) or {}
        yearly: dict[int, float] = {}
        for (y, _m), d in s.items():
            yearly[y] = yearly.get(y, 0.0) + d

        def total(deaths: Mapping[Month, float], at: Month, lo: int, hi: int) -> float:
            return sum(deaths.get(_shift(*at, back), 0.0) for back in range(lo, hi))

        for index in range(first[0] * 12 + first[1] - 1, last[0] * 12 + last[1]):
            at = (index // 12, index % 12 + 1)
            if born and at[0] < born:
                continue
            known_year = at[0] - (1 if at[1] >= 7 else 2)
            if listed_by_ged:
                d = yearly.get(known_year, 0.0)
                known = {"internal": 2 if d >= WAR else 1} if d >= MINOR else None
            else:
                known = (listed.get(iso3) or {}).get(known_year)
            recent, recent_all = total(s, at, 2, 14), total(e, at, 2, 14)
            ahead, ahead_all = total(s, at, -11, 1), total(e, at, -11, 1)
            out.append(
                {
                    "iso3": iso3,
                    "index": index,
                    "year": at[0],
                    "month": at[1],
                    "group": group_of(known, recent, recent_all),
                    "recent": recent,
                    "recent_all": recent_all,
                    "last3": total(s, at, 2, 5),
                    "ahead": ahead,
                    "y": int(ahead >= WAR),
                    "y25": int(ahead >= MINOR),
                    "y_all": int(ahead_all >= WAR),
                }
            )
    return out


def episodes(chunk: Iterable[dict]) -> list[list[dict]]:
    """Runs of consecutive months of one country."""
    out: list[list[dict]] = []
    for r in sorted(chunk, key=lambda r: (r["iso3"], r["index"])):
        if out and out[-1][-1]["iso3"] == r["iso3"] and out[-1][-1]["index"] == r["index"] - 1:
            out[-1].append(r)
        else:
            out.append([r])
    return out


def describe(chunk: list[dict]) -> dict:
    """Share followed by the outcome, with both intervals of the rule."""
    n = len(chunk)
    runs = episodes(chunk)
    hits = sum(run[0]["y"] for run in runs)
    low, high = _cluster_interval(chunk)
    e_low, e_high = _wilson(hits, len(runs))
    return {
        "months": n,
        "countries": len({r["iso3"] for r in chunk}),
        "events": sum(r["y"] for r in chunk),
        "rate": round(sum(r["y"] for r in chunk) / n, 4) if n else None,
        "low": round(low, 4),
        "high": round(high, 4),
        "episodes": len(runs),
        "episode_events": hits,
        "episode_low": round(e_low, 4),
        "episode_high": round(e_high, 4),
        "rate_25": round(sum(r["y25"] for r in chunk) / n, 4) if n else None,
        "rate_all_types": round(sum(r["y_all"] for r in chunk) / n, 4) if n else None,
    }


def errors(chunk: Iterable[dict], level_4: Callable[[dict], bool]) -> dict:
    """False alarms and misses of a rule over the rows without a yearly record."""
    hit = false = miss = 0
    for r in chunk:
        if r["group"] not in NOT_LISTED:
            continue
        if level_4(r):
            hit += r["y"]
            false += 1 - r["y"]
        else:
            miss += r["y"]
    return {
        "hits": hit,
        "false_alarms": false,
        "misses": miss,
        "errors": false + miss,
        "precision": round(hit / (hit + false), 4) if hit + false else None,
        "recall": round(hit / (hit + miss), 4) if hit + miss else None,
    }


RULES: dict[str, Callable[[dict], bool]] = {
    "now": lambda r: False,
    "proposed": lambda r: r["recent"] >= WAR,
    "simple": lambda r: r["recent"] >= MINOR,
}


def period_table(chunk: list[dict]) -> dict:
    by: dict[str, list[dict]] = {g: [] for g in GROUPS}
    for r in chunk:
        by[r["group"]].append(r)
    out: dict = {"groups": {g: describe(v) for g, v in by.items()}}
    out["level_3"] = describe(by["fresh_minor"] + by["minor"])
    out["level_4"] = describe(by["raised"] + by["war"])
    out["rules"] = {name: errors(chunk, rule) for name, rule in RULES.items()}
    out["limits"] = {}
    for limit in LIMITS:
        picked = [r for r in chunk if r["group"] in NOT_LISTED and r["recent"] >= limit]
        out["limits"][str(int(limit))] = {
            **describe(picked),
            **errors(chunk, lambda r, limit=limit: r["recent"] >= limit),
        }
    slow = lambda r: r["recent"] >= WAR and r["last3"] >= PACE_DEATHS  # noqa: E731
    out["pace"] = {
        **describe([r for r in chunk if r["group"] in NOT_LISTED and slow(r)]),
        **errors(chunk, slow),
    }
    return out


def verdict(part: Mapping, min_countries: int) -> dict:
    """The four conditions written before the run, for one period."""
    fresh, rules = part["groups"]["fresh_war"], part["rules"]
    low = min(fresh["low"], fresh["episode_low"]) if fresh["months"] else 0.0
    level_3 = part["level_3"]["rate"]
    enough = fresh["countries"] >= min_countries
    band = bool(fresh["months"]) and low >= BAND_LEVEL_4
    order = bool(fresh["months"]) and level_3 is not None and low > level_3
    fewer = (
        rules["proposed"]["errors"] < rules["now"]["errors"]
        and rules["proposed"]["errors"] < rules["simple"]["errors"]
    )
    return {
        "lower_bound": round(low, 4),
        "enough_cases": enough,
        "band": band,
        "order": order,
        "fewer_errors": fewer,
        "passes": enough and band and order and fewer,
    }


def _name(r: Mapping) -> str:
    return f"{r['year']:04d}-{r['month']:02d}"


def episode_list(chunk: Iterable[dict]) -> list[dict]:
    """Every episode by name: months, deaths known at its first month, what followed."""
    return [
        {
            "iso3": run[0]["iso3"],
            "from": _name(run[0]),
            "to": _name(run[-1]),
            "months": len(run),
            "months_followed": sum(r["y"] for r in run),
            "deaths_known_at_start": round(run[0]["recent"]),
            "deaths_next_12": round(run[0]["ahead"]),
            "last3_at_end": round(run[-1]["last3"]),
        }
        for run in episodes(chunk)
    ]


def other_violence(chunk: Iterable[dict]) -> list[dict]:
    """Not listed, 1,000+ deaths of all types, under 1,000 of them state-based."""
    picked = [
        r
        for r in chunk
        if r["group"] in NOT_LISTED and r["recent_all"] >= WAR and r["recent"] < WAR
    ]
    return [
        {
            "iso3": run[0]["iso3"],
            "from": _name(run[0]),
            "to": _name(run[-1]),
            "months": len(run),
            "followed_state_1000": sum(r["y"] for r in run),
            "followed_any_1000": sum(r["y_all"] for r in run),
        }
        for run in episodes(picked)
    ]


def missed(chunk: Iterable[dict]) -> dict[str, int]:
    """Months without a yearly record, under the limit, that were followed by 1,000+ deaths."""
    out: dict[str, int] = {}
    for r in chunk:
        if r["group"] in NOT_LISTED and r["group"] != "fresh_war" and r["y"]:
            out[r["iso3"]] = out.get(r["iso3"], 0) + 1
    return dict(sorted(out.items(), key=lambda x: -x[1]))


def check(
    cells: Iterable[Mapping],
    listed: Mapping[str, Mapping[int, Mapping[str, int]]],
    countries: Mapping[str, int | None],
    variants: Mapping[str, Iterable[Mapping]] | None = None,
) -> dict:
    """``cells``: GED cells with events at sea marked; ``listed``: ISO3 -> year -> yearly
    intensity by kind; ``variants``: the same cells with another reading of sea and lakes."""

    def deaths(items: Iterable[Mapping]) -> tuple[dict, dict]:
        kept = [r for r in items if r["month"] <= LAST_MONTH]
        return months_by_country(kept, True), months_by_country(kept, False)

    main = deaths(cells)
    out: dict = {"last_month_read": LAST_MONTH, "periods": {}}
    for name, (first, last) in PERIODS.items():
        chunk = rows(*main, listed, countries, first, last)
        fresh = [r for r in chunk if r["group"] == "fresh_war"]
        part = period_table(chunk)
        part["verdict"] = verdict(part, MIN_COUNTRIES[name])
        part["episodes"] = episode_list(fresh)
        part["raised_episodes"] = episode_list(r for r in chunk if r["group"] == "raised")
        part["other_violence"] = other_violence(chunk)
        part["missed"] = missed(chunk)
        by_ged = rows(*main, listed, countries, first, last, listed_by_ged=True)
        picked = [r for r in by_ged if r["group"] == "fresh_war"]
        part["listed_by_ged"] = {
            **describe(picked),
            **errors(by_ged, RULES["proposed"]),
            "list": episode_list(picked),
        }
        part["variants"] = {}
        for label, items in (variants or {}).items():
            other = rows(*deaths(items), listed, countries, first, last)
            before = {(r["iso3"], r["index"]): r["group"] for r in chunk}
            changed: dict[str, int] = {}
            for r in other:
                was = before[(r["iso3"], r["index"])]
                if was != r["group"]:
                    key = f"{r['iso3']} {was} -> {r['group']}"
                    changed[key] = changed.get(key, 0) + 1
            picked = [r for r in other if r["group"] == "fresh_war"]
            part["variants"][label] = {**describe(picked), "months_changed": changed}
        out["periods"][name] = part
    chunk = rows(*main, listed, countries, *EARLIER)
    part = period_table(chunk)
    part["episodes"] = episode_list(r for r in chunk if r["group"] == "fresh_war")
    out["earlier_for_information"] = part
    out["adopted"] = all(p["verdict"]["passes"] for p in out["periods"].values())
    out["too_few_cases"] = [
        n for n, p in out["periods"].items() if not p["verdict"]["enough_cases"]
    ]
    return out


def current(
    totals: Mapping[str, Mapping[str, float]], active: Iterable[str], floor: float = 500.0
) -> dict[str, dict]:
    """Countries without a yearly record near or above the limit on today's data (no outcomes
    are used). ``totals`` is ucdp_ged.country_totals, ``active`` the countries listed now."""
    listed = set(active)
    return {
        iso3: {
            "deaths_12m": round(t["state_12m"]),
            "all_types_12m": round(t["deaths_12m"]),
            "at_sea_12m": round(t["sea_12m"]),
            "meets_rule": t["state_12m"] >= WAR,
        }
        for iso3, t in sorted(totals.items(), key=lambda x: -x[1]["state_12m"])
        if iso3 not in listed and t["state_12m"] >= floor
    }
