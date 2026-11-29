"""GeoIntel's monthly conflict model against the ViEWS archive (docs/backtest-rules.md,
"Comparison with ViEWS"). Runs only in the protected holdout job: it uses 2022-2025."""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping

from geointel.risk import backtest_monthly
from geointel.risk.backtest_base import brier, skill_interval
from geointel.risk.sources.views import API

RUN_RE = re.compile(r"^fatalities(\d{3})_(\d{4})_(\d{2})_t01$")
PROBABILITY_FIELDS = ("main_dich", "sc_cm_sb_dich_main")
FIRST_YEAR, LAST_YEAR = 2022, 2025


def issue_runs(runs: Iterable[str]) -> dict[tuple[int, int], str]:
    """(year, month) of issue -> the newest model generation's run; month 00 is skipped."""
    best: dict[tuple[int, int], tuple[int, str]] = {}
    for run in runs:
        match = RUN_RE.match(str(run))
        if not match:
            continue
        gen, year, month = int(match.group(1)), int(match.group(2)), int(match.group(3))
        if not 1 <= month <= 12:
            continue
        key = (year, month)
        if key not in best or gen > best[key][0]:
            best[key] = (gen, str(run))
    return {k: v[1] for k, v in sorted(best.items())}


def target_month(year: int, month: int) -> tuple[int, int]:
    return (year + 1, 1) if month == 12 else (year, month + 1)


def probability(row: Mapping) -> float | None:
    for field in PROBABILITY_FIELDS:
        value = row.get(field)
        if value is not None:
            return float(value)
    return None


def fetch_archive(client) -> dict[tuple[str, int, int], float]:
    """(iso3, year, month) -> ViEWS probability for the first month after each issue month."""
    runs = client.get(API + "/", timeout=60).json()
    runs = runs.get("runs", runs) if isinstance(runs, Mapping) else runs
    out: dict[tuple[str, int, int], float] = {}
    for (year, month), run in issue_runs(runs).items():
        ty, tm = target_month(year, month)
        if not FIRST_YEAR <= ty <= LAST_YEAR:
            continue
        last_day = 28 if tm == 2 else 30 if tm in (4, 6, 9, 11) else 31
        params = {
            "date_start": f"{ty:04d}-{tm:02d}-01",
            "date_end": f"{ty:04d}-{tm:02d}-{last_day:02d}",
            "pagesize": 1000,
        }
        try:
            body = client.get(f"{API}/{run}/cm/sb", params=params, timeout=120).json()
        except Exception as exc:  # noqa: BLE001 - a missing run leaves its month out
            print(f"[views] {run}: {type(exc).__name__}")
            continue
        for row in body.get("data") or []:
            iso3 = str(row.get("isoab") or "").upper()
            p = probability(row)
            if (
                len(iso3) == 3
                and p is not None
                and int(row.get("year") or 0) == ty
                and int(row.get("month") or 0) == tm
            ):
                out[(iso3, ty, tm)] = p
    return out


def compare(
    monthly: Mapping[str, Mapping[tuple[int, int], float]],
    countries: Mapping[str, int | None],
    views: Mapping[tuple[str, int, int], float],
    samples: int = 300,
) -> dict:
    years = list(range(FIRST_YEAR, LAST_YEAR + 1))
    covered = {y for (y, _m) in (k for c in monthly.values() for k in c)}
    years = [y for y in years if y in covered]
    if not years or not views:
        return {"note": "no rows (GED or ViEWS archive missing)"}
    all_rows = backtest_monthly.rows(monthly, countries, backtest_monthly.START_YEAR, max(years))
    records = backtest_monthly.forecasts(all_rows, years)
    rows = []
    for r in records:
        v = views.get((r["iso3"], r["year"], r["month"]))
        if v is None:
            continue
        deaths = (monthly.get(r["iso3"]) or {}).get((r["year"], r["month"]), 0.0)
        rows.append({**r, "views": min(max(v, 0.0), 1.0), "y25": int(deaths >= 25)})
    if not rows:
        return {"note": "no overlapping rows"}

    def block(chunk: list[dict], y: str) -> dict:
        data = [{**r, "y": r[y]} for r in chunk]
        views_as_p = [{**r, "p": r["views"]} for r in data]
        geo_as_base = [{**r, "p": r["views"], "base": r["p"]} for r in data]
        observed = sum(r["y"] for r in data)
        return {
            "rows": len(data),
            "events": observed,
            "geointel": {
                "brier": round(brier([(r["p"], r["y"]) for r in data]), 6),
                "obs_exp": round(observed / sum(r["p"] for r in data), 3),
                "bss_vs_reference": list(skill_interval(data, "base", samples=samples) or []),
            },
            "views": {
                "brier": round(brier([(r["views"], r["y"]) for r in data]), 6),
                "obs_exp": round(observed / max(sum(r["views"] for r in data), 1e-9), 3),
                "bss_vs_reference": list(skill_interval(views_as_p, "base", samples=samples) or []),
            },
            "views_vs_geointel": list(skill_interval(geo_as_base, "base", samples=samples) or []),
        }

    out = {
        "years": years,
        "countries": len({r["iso3"] for r in rows}),
        "any_death": block(rows, "y"),
        "deaths_25": block(rows, "y25"),
    }
    skill = out["any_death"]["views_vs_geointel"]
    out["decision"] = {"show_views": len(skill) == 3 and skill[1] > 0}
    return out
