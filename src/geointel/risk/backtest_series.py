"""Month and year for events that come in series, on the past (docs/backtest-rules.md, "Month and
year for events that come in series", written before this code).

Units are pairs of states that fight each other, or a government fighting a group outside its
own country. A unit-month is "serial" if the unit had two or more event-months in the last 24.
The question: given the same yearly probability, is the coming month better forecast by the even
split or by a share of the year that depends on how long ago the last events were?
"""

from __future__ import annotations

import math
import random
import re
from collections import defaultdict
from collections.abc import Callable, Iterable, Mapping

from geointel.risk.countries import resolve_country_name
from geointel.risk.series import WINDOW, decay_hazards, first_month_share

PERIODS = {"tuning": (2000, 2015), "validation": (2016, 2020)}
PRIOR = 24.0  # fixed in the rule, not tuned
SERIAL_MIN = 2
SINCE = ((1, 1), (2, 3), (4, 6), (7, 12), (13, 24))
COUNTS = ((2, 3), (4, 8), (9, 24))
HALF_LIFE = 15.0  # scenarios.history_component
FIRST_YEAR = 1989
EPS = 1e-6
_ALIASES = {"Macedonia, FYR": "MKD"}


# ---------------------------------------------------------------------------- events


def _governments(side: str) -> list[str]:
    found = []
    for part in re.split(r",\s*(?=Government of )", side or ""):
        if part.startswith("Government of "):
            name = part.removeprefix("Government of ").strip()
            found.append(resolve_country_name(name) or name)
    return found


def units(rows: Iterable[Mapping]) -> dict[str, set[int]]:
    """Unit -> months (year * 12 + month - 1) with a deadly state-based event across a border.
    ``rows``: side_a, side_b, country, year, month, deaths (state-based events only)."""
    out: dict[str, set[int]] = defaultdict(set)
    for r in rows:
        if float(r["deaths"]) < 1:
            continue
        month = int(r["year"]) * 12 + int(r["month"]) - 1
        a, b = _governments(r["side_a"]), _governments(r["side_b"])
        place = _ALIASES.get(r["country"]) or resolve_country_name(r["country"]) or r["country"]
        if a and b:
            for x in a:
                for y in b:
                    out["-".join(sorted((x, y)))].add(month)
        else:
            for x in a or b:
                if x != place:
                    out[f"{x}>{place}"].add(month)
    return dict(out)


def from_ged_csv(text: str, last_year: int = 2020) -> list[dict]:
    """State-based events of the official GED file up to ``last_year`` (the control period
    stays closed)."""
    import csv
    import io

    out = []
    for row in csv.DictReader(io.StringIO(text)):
        start = str(row.get("date_start") or "")
        try:
            if int(row.get("type_of_violence") or 0) != 1:
                continue
            year, month = int(start[:4]), int(start[5:7])
            deaths = float(row.get("best") or 0)
        except ValueError:
            continue
        if year <= last_year:
            out.append(
                {
                    "side_a": str(row.get("side_a") or ""),
                    "side_b": str(row.get("side_b") or ""),
                    "country": str(row.get("country") or ""),
                    "year": year,
                    "month": month,
                    "deaths": deaths,
                }
            )
    return out


def issue_rows(series: Mapping[str, set[int]], first: int, last_known: int) -> list[dict]:
    """One row per unit-month with its past (ages of event-months in the last 24) and outcomes.
    ``last_known`` is the last month with data; outcomes beyond it are None."""
    out = []
    for unit, months in sorted(series.items()):
        for t in range(first, last_known + 1):
            ages = tuple(k for k in range(1, WINDOW + 1) if t - k in months)
            if not ages:
                continue
            out.append(
                {
                    "iso3": unit,  # the name the shared bootstrap code uses for the cluster
                    "t": t,
                    "year": t // 12,
                    "ages": ages,
                    "y1": int(t in months),
                    "y12": (
                        int(any(t + k in months for k in range(12)))
                        if t + 11 <= last_known
                        else None
                    ),
                }
            )
    return out


def _bin(value: int, bins: tuple[tuple[int, int], ...]) -> int:
    return next(i for i, (lo, hi) in enumerate(bins) if lo <= value <= hi)


# ---------------------------------------------------------------------------- methods


def _hazard(p: float) -> float:
    return -math.log(1 - min(max(p, EPS), 1 - EPS))


def _shrunk(rows: list[dict], key: str, label: Callable[[dict], int], n: int) -> list[float]:
    """Share of rows with the outcome by class, shrunk to all rows with weight PRIOR."""
    world = sum(r[key] for r in rows) / len(rows)
    out = []
    for i in range(n):
        chunk = [r[key] for r in rows if label(r) == i]
        out.append((sum(chunk) + PRIOR * world) / (len(chunk) + PRIOR))
    return out


def by_count(r: dict) -> int:
    return _bin(len(r["ages"]), COUNTS)


def by_since(r: dict) -> int:
    return _bin(r["ages"][0], SINCE)


def _minimise(f: Callable[[list[float]], float], x: list[float], steps: int = 400) -> list[float]:
    """Nelder-Mead without dependencies; enough for three smooth parameters."""
    simplex = [list(x)] + [[v + (0.7 if i == j else 0) for j, v in enumerate(x)] for i in range(3)]
    scored = sorted((f(p), p) for p in simplex)
    for _ in range(steps):
        if scored[-1][0] - scored[0][0] < 1e-7:
            break
        centre = [sum(p[j] for _, p in scored[:-1]) / 3 for j in range(3)]
        worst = scored[-1][1]

        def at(k: float, centre=centre, worst=worst) -> tuple[float, list[float]]:
            p = [c + k * (c - w) for c, w in zip(centre, worst, strict=True)]
            return f(p), p

        new = at(1.0)
        if new[0] < scored[0][0]:
            new = min(new, at(2.0))
        elif new[0] >= scored[-2][0]:
            new = min(new, at(-0.5)) if new[0] < scored[-1][0] else at(-0.5)
            if new[0] >= scored[-1][0]:
                best = scored[0][1]
                scored = [scored[0]] + [
                    (f(q), q)
                    for q in (
                        [b + 0.5 * (v - b) for b, v in zip(best, p, strict=True)]
                        for _, p in scored[1:]
                    )
                ]
                scored.sort()
                continue
        scored[-1] = new
        scored.sort()
    return scored[0][1]


def fit_decay(rows: list[dict], start: tuple[float, float, float] | None = None) -> dict:
    """Maximum likelihood of μ, α, β on one-month outcomes; hazard μ + Σ α·β^(age - 1)."""
    grouped: dict[tuple[int, ...], list[int]] = defaultdict(lambda: [0, 0])
    for r in rows:
        grouped[r["ages"]][r["y1"]] += 1
    patterns = [(ages, n0, n1) for ages, (n0, n1) in grouped.items()]

    def loss(x: list[float]) -> float:
        mu, alpha = math.exp(min(x[0], 3)), math.exp(min(x[1], 3))
        beta = 1 / (1 + math.exp(-x[2]))
        power = [beta**k for k in range(WINDOW)]
        total = 0.0
        for ages, n0, n1 in patterns:
            h = mu + alpha * sum(power[a - 1] for a in ages)
            total += n0 * h - n1 * math.log(max(1 - math.exp(-h), EPS))
        return total / len(rows)

    mu, alpha, beta = start or (0.05, 0.1, 0.7)
    x = _minimise(loss, [math.log(mu), math.log(alpha), math.log(beta / (1 - beta))])
    return {
        "mu": math.exp(min(x[0], 3)),
        "alpha": math.exp(min(x[1], 3)),
        "beta": 1 / (1 + math.exp(-x[2])),
    }


def history_annual(months: set[int], year: int) -> float:
    """What the site does now with a pair's past: share of years with an event, recent years
    weighing more (scenarios.history_component), known up to the year before ``year``."""
    years = {m // 12 for m in months if m // 12 < year}
    s = n = 0.0
    for y in range(FIRST_YEAR, year):
        w = 0.5 ** ((year - 1 - y) / HALF_LIFE)
        n += w
        s += w * (y in years)
    return (0.5 + s) / (1 + n)


def forecasts(rows: list[dict], series: Mapping[str, set[int]], years: range) -> list[dict]:
    """Every method's month and year for the serial rows of ``years``, each issue year from
    rows whose twelve-month outcome ended before it began."""
    serial = [r for r in rows if len(r["ages"]) >= SERIAL_MIN]
    out = []
    params = None
    for year in years:
        train = [r for r in serial if r["t"] + 11 < year * 12 and r["y12"] is not None]
        if len(train) < 100:
            continue
        p1 = _shrunk(train, "y1", by_since, len(SINCE))
        p12 = _shrunk(train, "y12", by_since, len(SINCE))  # the yearly number all methods share
        by_n = _shrunk(train, "y12", by_count, len(COUNTS))  # reported only
        params = fit_decay(train, tuple(params.values()) if params else None)
        for r in serial:
            if r["year"] != year:
                continue
            k = by_since(r)
            hazards = decay_hazards(r["ages"], params)
            share = {
                "even": 1 / 12,
                "T": _hazard(p1[k]) / _hazard(p12[k]),
                "H": first_month_share(hazards),
            }
            unaware = by_n[by_count(r)]
            out.append(
                {
                    **r,
                    **{m: 1 - math.exp(-_hazard(p12[k]) * s) for m, s in share.items()},
                    **{f"{m}_n": 1 - math.exp(-_hazard(unaware) * s) for m, s in share.items()},
                    "count12": unaware,
                    "T12": p12[k],
                    "H12": 1 - math.exp(-sum(hazards)),
                    "history": history_annual(series[r["iso3"]], year),
                    "params": params,
                }
            )
    return out


# ---------------------------------------------------------------------------- scores


def _loss(kind: str, p: float, y: int) -> float:
    if kind == "brier":
        return (p - y) ** 2
    return -math.log(min(max(p if y else 1 - p, EPS), 1.0))


def skill(
    rows: list[dict], new: str, ref: str, y: str, kind: str, samples: int = 1000, seed: int = 7
) -> list[float]:
    """1 - loss(new) / loss(ref) with a 95% interval; units and years are resampled together,
    as in ``backtest_base.skill_interval``."""
    cells: dict[tuple[str, int], list[float]] = defaultdict(lambda: [0.0, 0.0])
    for r in rows:
        cell = cells[(r["iso3"], r["year"])]
        cell[0] += _loss(kind, r[new], r[y])
        cell[1] += _loss(kind, r[ref], r[y])

    def value(wu: Mapping[str, int] | None, wy: Mapping[int, int] | None) -> float | None:
        a = b = 0.0
        for (u, year), (x, z) in cells.items():
            w = 1 if wu is None or wy is None else wu.get(u, 0) * wy.get(year, 0)
            a += w * x
            b += w * z
        return 1 - a / b if b else None

    codes, years = sorted({u for u, _ in cells}), sorted({v for _, v in cells})
    rng = random.Random(seed)
    draws = []
    for _ in range(samples if samples else 0):
        wu: dict[str, int] = defaultdict(int)
        wy: dict[int, int] = defaultdict(int)
        for _ in codes:
            wu[rng.choice(codes)] += 1
        for _ in years:
            wy[rng.choice(years)] += 1
        v = value(wu, wy)
        if v is not None:
            draws.append(v)
    point = value(None, None) or 0.0
    if not draws:
        return [round(point, 4)]
    draws.sort()
    lo, hi = draws[int(0.025 * len(draws))], draws[min(len(draws) - 1, int(0.975 * len(draws)))]
    return [round(point, 4), round(lo, 4), round(hi, 4)]


def _ratio(rows: list[dict], p: str, y: str) -> float | None:
    expected = sum(r[p] for r in rows)
    return round(sum(r[y] for r in rows) / expected, 3) if expected else None


def _mean_loss(rows: list[dict], p: str, y: str, kind: str) -> float:
    return round(sum(_loss(kind, r[p], r[y]) for r in rows) / len(rows), 5)


def _summary(rows: list[dict], p: str, y: str) -> dict:
    return {
        "brier": _mean_loss(rows, p, y, "brier"),
        "log_loss": _mean_loss(rows, p, y, "log"),
        "observed_to_expected": _ratio(rows, p, y),
    }


def check(series: Mapping[str, set[int]], last_known: int, samples: int = 1000) -> dict:
    """Both decisions of the rule and what it asks to report."""
    rows = issue_rows(series, FIRST_YEAR * 12 + WINDOW, last_known)
    lo, hi = PERIODS["tuning"][0], PERIODS["validation"][1]
    records = forecasts(rows, series, range(lo, hi + 1))
    out: dict = {"units": len(series), "event_months": sum(len(m) for m in series.values())}
    chunks = {}
    for name, (a, b) in PERIODS.items():
        month = [r for r in records if a <= r["year"] <= b]
        year = [r for r in month if r["y12"] is not None]
        chunks[name] = (month, year)
        out[name] = {
            "rows_month": len(month),
            "rows_year": len(year),
            "units": len({r["iso3"] for r in month}),
            "events_month": sum(r["y1"] for r in month),
            "events_year": sum(r["y12"] for r in year),
            "month": {m: _summary(month, m, "y1") for m in ("even", "T", "H")},
            "month_year_by_count": {m: _summary(month, f"{m}_n", "y1") for m in ("even", "T", "H")},
            "year": {m: _summary(year, m, "y12") for m in ("history", "count12", "T12", "H12")},
        }
    tuning = out["tuning"]["month"]
    chosen = "T" if tuning["T"]["log_loss"] <= tuning["H"]["log_loss"] else "H"
    own_year = f"{chosen}12"
    out["chosen"] = chosen
    for name, (month, year) in chunks.items():
        part = out[name]
        part["month_skill"] = {
            kind: skill(month, chosen, "even", "y1", kind, samples) for kind in ("brier", "log")
        }
        part["year_skill"] = {
            kind: skill(year, own_year, "history", "y12", kind, samples)
            for kind in ("brier", "log")
        }
        size: dict[str, int] = defaultdict(int)
        for r in month:
            size[r["iso3"]] += 1
        top = sorted(size, key=lambda u: (-size[u], u))[:2]
        rest = [r for r in month if r["iso3"] not in top]
        part["largest_units"] = top
        part["month_skill_without_largest"] = {
            kind: skill(rest, chosen, "even", "y1", kind, 0)[0] for kind in ("brier", "log")
        }
        part["by_months_since"] = [
            {
                "since": list(SINCE[i]),
                "rows": len(sub),
                "observed": round(sum(r["y1"] for r in sub) / len(sub), 3),
                "even": round(sum(r["even"] for r in sub) / len(sub), 3),
                "chosen": round(sum(r[chosen] for r in sub) / len(sub), 3),
                "chosen_year_by_count": round(sum(r[f"{chosen}_n"] for r in sub) / len(sub), 3),
            }
            for i in range(len(SINCE))
            if (sub := [r for r in month if by_since(r) == i])
        ]
        part["one_event_month"] = _single(rows, *PERIODS[name])
    out["decision"] = decision(out)
    out["parameters"] = parameters(rows)
    return out


def _single(rows: list[dict], first: int, last: int) -> dict | None:
    """Information only: units with exactly one event-month in 24. Does the even split of
    their yearly rate hold? The yearly rate is counted on the same rows."""
    sub = [
        r
        for r in rows
        if len(r["ages"]) == 1 and first <= r["year"] <= last and r["y12"] is not None
    ]
    if not sub:
        return None
    year = sum(r["y12"] for r in sub) / len(sub)
    return {
        "rows": len(sub),
        "year_observed": round(year, 3),
        "month_observed": round(sum(r["y1"] for r in sub) / len(sub), 4),
        "month_even_split": round(1 - (1 - year) ** (1 / 12), 4),
    }


def parameters(rows: list[dict]) -> dict:
    """What the site would use: the same estimates from all serial rows with a full outcome."""
    train = [r for r in rows if len(r["ages"]) >= SERIAL_MIN and r["y12"] is not None]
    p1 = _shrunk(train, "y1", by_since, len(SINCE))
    p12 = _shrunk(train, "y12", by_since, len(SINCE))
    return {
        "rows": len(train),
        "table": [
            {
                "since": list(SINCE[i]),
                "p1": round(p1[i], 4),
                "p12": round(p12[i], 4),
                "share": round(_hazard(p1[i]) / _hazard(p12[i]), 4),
            }
            for i in range(len(SINCE))
        ],
        "decay": {k: round(v, 5) for k, v in fit_decay(train).items()},
    }


def decision(result: Mapping) -> dict:
    """The adoption rule written before the run."""

    def above(name: str, block: str, kinds: tuple[str, ...]) -> bool:
        return all(len(v := result[name][block][k]) == 3 and v[1] > 0 for k in kinds)

    def calibrated(block: str, method: str) -> bool:
        ratio = result["validation"][block][method]["observed_to_expected"]
        return ratio is not None and 0.8 <= ratio <= 1.25

    chosen = result["chosen"]
    month = {
        "brier_both_periods": all(
            above(n, "month_skill", ("brier",)) for n in ("tuning", "validation")
        ),
        "log_both_periods": all(
            above(n, "month_skill", ("log",)) for n in ("tuning", "validation")
        ),
        "calibration": calibrated("month", chosen),
        "without_largest": all(
            v > 0 for v in result["validation"]["month_skill_without_largest"].values()
        ),
    }
    year = {
        "brier_both_periods": all(
            above(n, "year_skill", ("brier",)) for n in ("tuning", "validation")
        ),
        "calibration": calibrated("year", f"{chosen}12"),
    }
    return {
        "month": {**month, "adopted": all(month.values())},
        "year": {**year, "adopted": all(year.values())},
    }
