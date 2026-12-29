"""Calibration of the yearly internal-conflict probability (docs/backtest-rules.md, written
2026-12-24 before the run). A report only: nothing in the model is tuned on it."""

from __future__ import annotations

import math
import random
from collections.abc import Callable, Mapping

from geointel.risk.backtest_base import EPS
from geointel.risk.backtest_danger import _wilson

BANDS = (0.0, 0.01, 0.02, 0.05, 0.10, 0.20, 0.50, 0.80, 0.95, 1.0)
SAMPLES = 1000


def _log(p: float, y: int) -> float:
    return -math.log(min(max(p if y else 1 - p, EPS), 1.0))


def scores(records: list[dict], samples: int = SAMPLES, seed: int = 20261224) -> dict:
    """Brier, log loss and observed / expected for the model and the primary reference, 95%
    intervals from countries and years resampled together."""
    if not records:
        return {"n": 0}
    codes = sorted({r["iso3"] for r in records})
    years = sorted({r["year"] for r in records})
    items = [
        (
            codes.index(r["iso3"]),
            years.index(r["year"]),
            (r["p"] - r["y"]) ** 2,
            _log(r["p"], r["y"]),
            (r["base"] - r["y"]) ** 2,
            _log(r["base"], r["y"]),
            r["p"],
            r["y"],
        )
        for r in records
    ]

    def totals(wc: list[int] | None, wy: list[int] | None) -> dict | None:
        acc = [0.0] * 6
        n = 0
        for c, t, *values in items:
            w = (wc[c] if wc else 1) * (wy[t] if wy else 1)
            if w:
                n += w
                for i, v in enumerate(values):
                    acc[i] += w * v
        if not n:
            return None
        brier, log, ref_brier, ref_log, expected, observed = acc
        return {
            "brier": brier / n,
            "log_loss": log / n,
            "reference_brier": ref_brier / n,
            "reference_log_loss": ref_log / n,
            "brier_minus_reference": (brier - ref_brier) / n,
            "log_loss_minus_reference": (log - ref_log) / n,
            "observed_to_expected": observed / expected if expected else None,
        }

    point = totals(None, None)
    rng = random.Random(seed)
    draws: dict[str, list[float]] = {k: [] for k in point}
    for _ in range(samples):
        wc, wy = [0] * len(codes), [0] * len(years)
        for _ in codes:
            wc[rng.randrange(len(codes))] += 1
        for _ in years:
            wy[rng.randrange(len(years))] += 1
        for k, v in (totals(wc, wy) or {}).items():
            if v is not None:
                draws[k].append(v)
    out: dict = {
        "n": len(records),
        "events": sum(r["y"] for r in records),
        "expected": round(sum(r["p"] for r in records), 1),
    }
    for k, v in point.items():
        d = sorted(draws[k])
        if v is None or not d:
            out[k] = None
            continue
        lo, hi = d[int(0.025 * len(d))], d[min(len(d) - 1, int(0.975 * len(d)))]
        out[k] = [round(v, 5), round(lo, 5), round(hi, 5)]
    return out


def cell(records: list[dict]) -> dict | None:
    """Mean forecast against the observed share, with the reading fixed in the rules."""
    if not records:
        return None
    n, k = len(records), sum(r["y"] for r in records)
    mean = sum(r["p"] for r in records) / n
    low, high = _wilson(k, n)
    return {
        "n": n,
        "events": k,
        "forecast": round(mean, 4),
        "observed": round(k / n, 4),
        "low": round(low, 4),
        "high": round(high, 4),
        "reading": "over" if mean > high else "under" if mean < low else "ok",
    }


def reliability(records: list[dict]) -> dict[str, dict]:
    out = {}
    for lo, hi in zip(BANDS, BANDS[1:], strict=False):
        part = cell([r for r in records if lo <= r["p"] < hi or (hi == 1.0 and r["p"] == 1.0)])
        if part:
            out[f"{lo * 100:g}-{hi * 100:g}%"] = part
    return out


def _split(records: list[dict], key: Callable[[dict], str]) -> dict[str, dict]:
    by: dict[str, list[dict]] = {}
    for r in records:
        by.setdefault(key(r), []).append(r)
    return {k: cell(v) for k, v in sorted(by.items())}


def check(
    records: list[dict],
    event_years: Mapping[str, frozenset[int]],
    periods: Mapping[str, tuple[int, int]],
    samples: int = SAMPLES,
) -> dict:
    """``records``: backtest_base.run_type rows of internal conflict in the site-like setup;
    ``event_years``: ISO3 -> years with an internal conflict (for the time since the last)."""

    def since(r: dict) -> str:
        past = [y for y in event_years.get(r["iso3"], ()) if y < r["year"]]
        if not past:
            return "none since 1990"
        return "1-5 years ago" if r["year"] - 1 - max(past) <= 5 else "longer ago"

    out: dict = {}
    for name, (lo, hi) in periods.items():
        chunk = [r for r in records if lo <= r["year"] <= hi]
        onset = [r for r in chunk if r["state"] == "onset"]
        war = [r for r in chunk if r["state"] == "continuation"]
        out[name] = {
            "scores": {
                "together": scores(chunk, samples),
                "onset": scores(onset, samples),
                "continuation": scores(war, samples),
            },
            "reliability": {
                "together": reliability(chunk),
                "onset": reliability(onset),
                "continuation": reliability(war),
            },
            "by_year": {
                "onset": _split(onset, lambda r: str(r["year"])),
                "continuation": _split(war, lambda r: str(r["year"])),
            },
            "onset_by_history": _split(onset, since),
        }
    return out
