"""UCDP Georeferenced Event Dataset (annual) and UCDP Candidate events (monthly): where
fighting and attacks with deaths happen, aggregated to 0.1° cells for the regional layer.

Licence: UCDP data are free to use with citation (Sundberg & Melander 2013; Davies et al.).
"""

import csv
import io
import re
import zipfile
from collections import defaultdict
from collections.abc import Iterable, Mapping
from datetime import date

from geointel.risk.countries import resolve_country_name

DOWNLOADS = "https://ucdp.uu.se/downloads/"
SOURCE = "UCDP GED and UCDP Candidate Events"
YEARS_KEPT = 3


def links(html: str) -> dict[str, str | None]:
    """Newest annual GED CSV, the cumulative Candidate file and the latest monthly one."""
    hrefs = re.findall(r'href="([^"]+)"', html)
    ged = sorted(
        (h for h in hrefs if re.search(r"/ged/ged(\d+)-csv\.zip$", h)),
        key=lambda h: int(re.search(r"ged(\d+)-csv", h).group(1)),
    )
    cumulative = [h for h in hrefs if re.search(r"GEDEvent_v\d+_01_\d+_\d+\.csv$", h)]
    monthly = sorted(
        (h for h in hrefs if re.search(r"GEDEvent_v\d+_0_\d+\.csv$", h, re.I)),
        key=lambda h: [int(x) for x in re.findall(r"\d+", h.rsplit("/", 1)[-1])],
    )
    return {
        "ged": ged[-1] if ged else None,
        "candidate_cumulative": cumulative[-1] if cumulative else None,
        "candidate_latest": monthly[-1] if monthly else None,
    }


CELLS_VERSION = 6  # 6: events in international waters are marked "sea" (1.24.0);
# 3: country-centroid events left out (1.18.1); 4: kept as "imprecise" rows;
# 5: the monthly conflict model table (1.22.0)
# GED where_prec: 1 exact place … 4 first-level region, 5 estimated region, 6 country,
# 7 international waters or air space. Events of precision 6–7 carry the coordinates of the
# country's centre, which piled every unlocated death in Ukraine into Cherkasy (72,885 in 12
# months); they are not placed in any region.
MAX_PRECISION = 5
WATERS = 7
STATE_BASED = 1  # 1 state-based, 2 non-state (e.g. cartels fighting each other), 3 one-sided


def cells(text: str, min_year: int, seen: set | None = None) -> list[dict]:
    """Deaths by country, 0.1° cell, month and UCDP type of violence (events from
    ``min_year`` on). ``seen`` collects event ids so that an event present in two files
    (the cumulative and the latest Candidate release) is counted once."""
    acc: dict[tuple, float] = defaultdict(float)
    for row in csv.DictReader(io.StringIO(text)):
        try:
            year = int(row.get("year") or str(row.get("date_start", ""))[:4])
            lat, lon = float(row["latitude"]), float(row["longitude"])
            deaths = float(row.get("best") or 0)
        except (KeyError, TypeError, ValueError):
            continue
        if year < min_year:
            continue
        try:
            precision = int(row.get("where_prec") or 1)
        except ValueError:
            precision = 1
        imprecise = precision > MAX_PRECISION
        event_id = str(row.get("id") or "").strip()
        if seen is not None and event_id:
            if event_id in seen:
                continue
            seen.add(event_id)
        month = str(row.get("date_start") or "")[:7] or f"{year}-01"
        code = resolve_country_name(str(row.get("country") or ""))
        if not code:
            continue
        try:
            kind = int(row.get("type_of_violence") or STATE_BASED)
        except ValueError:
            kind = STATE_BASED
        if imprecise:
            # Located only to the country: never placed in a region (1.18.1), but kept so
            # that the country total and the share of such events can be checked.
            acc[(code, None, None, month, kind, precision == WATERS)] += deaths
        else:
            acc[(code, round(lat, 1), round(lon, 1), month, kind, False)] += deaths
    out = []
    for (c, la, lo, m, k, sea), d in acc.items():
        row = {"iso3": c, "lat": la, "lon": lo, "month": m, "type": k, "deaths": round(d, 1)}
        if la is None:
            row["imprecise"] = True
        if sea:
            row["sea"] = True
        out.append(row)
    return out


# Events GED places on or next to land although public sources put them in international
# waters: (iso3, month, at least this many deaths in one cell, source). Added by hand, one by
# one, with a source; never to change a level that looks wrong for another reason.
AT_SEA_BY_SOURCE: tuple[tuple[str, str, float, str], ...] = (
    # The Iranian frigate IRIS Dena, sunk by a US submarine about 40 nautical miles off Galle.
    (
        "LKA",
        "2026-03",
        80.0,
        "https://www.aljazeera.com/news/2026/3/4/"
        "at-least-100-missing-after-iranian-military-ship-sinks-off-sri-lanka-coast",
    ),
)


def mark_sea(items: Iterable[dict], at_sea) -> list[dict]:
    """The same rows, those more than 12 nautical miles from land marked "sea". A ship sunk
    off Sri Lanka is not fighting in Sri Lanka (4 March 2026)."""
    known: dict[tuple, bool] = {}
    out = []
    for item in items:
        if item.get("lat") is not None and not item.get("sea"):
            place = (item["iso3"], item["lat"], item["lon"])
            if place not in known:
                known[place] = at_sea(*place)
            if known[place] or any(
                item["iso3"] == iso3 and item["month"] == month and item["deaths"] >= deaths
                for iso3, month, deaths, _source in AT_SEA_BY_SOURCE
            ):
                item = {**item, "sea": True}
        out.append(item)
    return out


def home_state_months(items: Iterable[Mapping]) -> dict[str, dict[tuple[int, int], float]]:
    """ISO3 -> (year, month) -> deaths in state-based fighting, events at sea left out."""
    acc: dict[str, dict[tuple[int, int], float]] = defaultdict(lambda: defaultdict(float))
    for item in items:
        if item.get("sea") or int(item.get("type", STATE_BASED)) != STATE_BASED:
            continue
        month = (int(item["month"][:4]), int(item["month"][5:7]))
        acc[item["iso3"]][month] += float(item["deaths"])
    return {c: dict(v) for c, v in acc.items()}


def country_totals(items: Iterable[Mapping], today: date) -> dict[str, dict[str, float]]:
    """iso3 -> deaths in the last 12 months (all events), those located only to the country,
    and state-based ones (for the current intensity of a conflict). Deaths at sea are not on
    the country's territory and are counted apart (``sea_12m``)."""
    out: dict[str, dict[str, float]] = defaultdict(
        lambda: {"deaths_12m": 0.0, "imprecise": 0.0, "state_12m": 0.0, "sea_12m": 0.0}
    )
    for item in items:
        y, m = int(item["month"][:4]), int(item["month"][5:7])
        age = (today.year - y) * 12 + today.month - m
        if age >= 12 or age < 0:
            continue
        deaths = float(item["deaths"])
        if item.get("sea"):
            out[item["iso3"]]["sea_12m"] += deaths
            continue
        out[item["iso3"]]["deaths_12m"] += deaths
        if int(item.get("type", STATE_BASED)) == STATE_BASED:
            out[item["iso3"]]["state_12m"] += deaths
        if item.get("imprecise"):
            out[item["iso3"]]["imprecise"] += deaths
    return dict(out)


def read_zip_csv(payload: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        name = next(n for n in archive.namelist() if n.lower().endswith(".csv"))
        return archive.read(name).decode("utf-8-sig")


def _per100k(deaths: float, population: int | None) -> float | None:
    return deaths * 100_000 / population if population else None


def _at_least(rate: float | None, threshold: float) -> bool:
    """Per-capita condition; without population data only the absolute count decides."""
    return rate is None or rate >= threshold


def conflict_level(
    state_90d: float,
    state_12m: float,
    other_90d: float,
    other_12m: float,
    population: int | None,
) -> int:
    """Region level from deaths (1.12.0, Fable round 4, 3.2).

    State-based fighting (UCDP type 1): 5 = 250+ deaths in 90 days and 2+ per 100,000 in
    90 days; 4 = 50+ in 90 days and 0.5+ per 100,000, or 150+ in 12 months and 2+ per
    100,000. Violence between armed groups (type 2, e.g. cartels) and against civilians
    (type 3) stops at 4, and reaches 4 only at 10+ deaths per 100,000 a year (and 150+).
    All types together: 3 = 25+ in 12 months, 2 = 5+ in 12 months.
    """

    def rate(deaths: float) -> float | None:
        return _per100k(deaths, population)

    level = 0
    if state_90d >= 250 and _at_least(rate(state_90d), 2.0):
        level = 5
    elif (state_90d >= 50 and _at_least(rate(state_90d), 0.5)) or (
        state_12m >= 150 and _at_least(rate(state_12m), 2.0)
    ):
        level = 4
    if level < 4 and other_12m >= 150 and _at_least(rate(other_12m), 10.0):
        level = 4
    total_12m = state_12m + other_12m
    if level < 3 and total_12m >= 25:
        level = 3
    if level < 2 and total_12m >= 5:
        level = 2
    return level


def region_levels(
    items: Iterable[Mapping],
    locate,
    today: date,
    population: Mapping[str, Mapping[str, int]] | None = None,
) -> dict[str, dict[str, dict]]:
    """iso3 -> region code -> level with a reason, deaths and the 0.25° cells with deaths.

    ``population``: iso3 -> region code -> people (population grid); without it the
    per-capita conditions are skipped.
    """
    from geointel.risk.popgrid import cell_of

    acc: dict[tuple[str, str], dict[str, float]] = defaultdict(
        lambda: {"s90": 0.0, "s12": 0.0, "o90": 0.0, "o12": 0.0}
    )
    hot: dict[tuple[str, str], set] = defaultdict(set)
    for item in items:
        y, m = int(item["month"][:4]), int(item["month"][5:7])
        # Months back from the current one: 0..11 is twelve months, 0..2 three months
        # (the windows were one month too long before 1.10.0, Fable round 4 #6).
        age = (today.year - y) * 12 + today.month - m
        if age >= 12 or age < 0 or item.get("imprecise") or item.get("sea"):
            continue
        found = locate(item["iso3"], item["lat"], item["lon"])
        if not found:
            continue
        key = (item["iso3"], found[2])
        state = int(item.get("type", STATE_BASED)) == STATE_BASED
        deaths = float(item["deaths"])
        a = acc[key]
        a["s12" if state else "o12"] += deaths
        if age < 3:
            a["s90" if state else "o90"] += deaths
        if deaths > 0:
            hot[key].add(cell_of(item["lat"], item["lon"]))
    out: dict[str, dict[str, dict]] = defaultdict(dict)
    for key, a in acc.items():
        pop = ((population or {}).get(key[0]) or {}).get(key[1]) or None
        level = conflict_level(a["s90"], a["s12"], a["o90"], a["o12"], pop)
        if not level:
            continue
        r = a["s90"] + a["o90"]
        deaths = a["s12"] + a["o12"]
        armed_groups = a["o12"] > a["s12"]
        what_ru = (
            "погибших в насилии вооружённых групп и нападениях на мирных жителей"
            if armed_groups
            else "погибших в боях и нападениях"
        )
        what_en = (
            "deaths in violence by armed groups and attacks on civilians"
            if armed_groups
            else "deaths in fighting and attacks"
        )
        rate_ru = rate_en = ""
        if pop:
            per = round(deaths * 100_000 / pop, 1)
            rate_ru = f", {str(per).replace('.', ',')} на 100 тыс. жителей за год"
            rate_en = f", {per} per 100,000 people a year"
        out[key[0]][key[1]] = {
            "level": level,
            "deaths_90d": round(r),
            "deaths_12m": round(deaths),
            "state_based_12m": round(a["s12"]),
            "armed_groups": armed_groups,
            "hot_cells": sorted(hot[key]),
            "reason_ru": f"{what_ru}: {round(r)} за 3 месяца, {round(deaths)} за 12 месяцев"
            f"{rate_ru} (UCDP)",
            "reason_en": f"{what_en}: {round(r)} in 3 months, {round(deaths)} in 12 months"
            f"{rate_en} (UCDP)",
        }
    return dict(out)


def country_year(text: str, min_year: int = 1989) -> dict[str, dict[int, tuple[float, float]]]:
    """ISO3 -> year -> (deaths in state-based fighting, deaths in other violence: non-state
    and one-sided), from the annual GED file. Used by the time machine (experiment B)."""
    acc: dict[str, dict[int, list[float]]] = defaultdict(lambda: defaultdict(lambda: [0.0, 0.0]))
    for row in csv.DictReader(io.StringIO(text)):
        try:
            year = int(row.get("year") or 0)
            deaths = float(row.get("best") or 0)
            kind = int(row.get("type_of_violence") or STATE_BASED)
        except (TypeError, ValueError):
            continue
        if year < min_year:
            continue
        code = resolve_country_name(str(row.get("country") or ""))
        if not code:
            continue
        acc[code][year][0 if kind == STATE_BASED else 1] += deaths
    return {c: {y: (v[0], v[1]) for y, v in years.items()} for c, years in acc.items()}


def country_month_state(text: str, min_year: int = 1989) -> dict[str, dict[tuple[int, int], float]]:
    """ISO3 -> (year, month) -> deaths in state-based fighting (GED type 1), by start date.
    Used by the monthly time machine to date the month a conflict year reached 25 deaths."""
    acc: dict[str, dict[tuple[int, int], float]] = defaultdict(lambda: defaultdict(float))
    for row in csv.DictReader(io.StringIO(text)):
        try:
            if int(row.get("type_of_violence") or STATE_BASED) != STATE_BASED:
                continue
            start = str(row.get("date_start") or "")
            year, month = int(start[:4]), int(start[5:7])
            deaths = float(row.get("best") or 0)
        except (TypeError, ValueError):
            continue
        if year < min_year:
            continue
        code = resolve_country_name(str(row.get("country") or ""))
        if code:
            acc[code][(year, month)] += deaths
    return {c: dict(v) for c, v in acc.items()}


def onset_months(
    monthly: dict[str, dict[tuple[int, int], float]], onset_years: dict[str, set[int]]
) -> dict[str, set[tuple[int, int]]]:
    """For each onset year (a UCDP conflict year after a year without one), the month in
    which GED state-based deaths of that year reached 25; if they never did, the first month
    with any such deaths; if none, the year is left out."""
    out: dict[str, set[tuple[int, int]]] = {}
    for iso3, years in onset_years.items():
        deaths = monthly.get(iso3, {})
        for year in years:
            total, first_any, hit = 0.0, None, None
            for month in range(1, 13):
                d = deaths.get((year, month), 0.0)
                if d > 0 and first_any is None:
                    first_any = month
                total += d
                if total >= 25:
                    hit = month
                    break
            month = hit or first_any
            if month:
                out.setdefault(iso3, set()).add((year, month))
    return out


def monthly_table(text: str, codes: Iterable[str]) -> dict:
    """The monthly conflict model's counts from the full GED (1.22.0; adopted on the time
    machine on 1 December 2026): for each state (state-based deaths in the three months
    before the last one) the world's and each country's months and months with a death."""
    from geointel.risk import backtest_monthly as bm

    monthly = country_month_state(text)
    last = max((y for v in monthly.values() for (y, _m) in v), default=0)
    world: dict[str, list[int]] = {}
    countries: dict[str, dict[str, list[int]]] = {}
    for r in bm.rows(monthly, {c: None for c in codes}, bm.START_YEAR, last):
        for table, key in ((world, r["state"]), (countries.setdefault(r["iso3"], {}), r["state"])):
            cell = table.setdefault(key, [0, 0])
            cell[0] += r["y"]
            cell[1] += 1
    return {
        "prior_months": bm.PRIOR_MONTHS,
        "to_year": last,
        "world": world,
        "countries": countries,
    }


def monthly_forecast(table: Mapping, cell_rows: Iterable[Mapping], today: date) -> dict:
    """ISO3 -> the probability of at least one death in state-based fighting this month, from
    the deaths in months m-2 .. m-4 (GED and Candidate cells) and ``monthly_table``."""
    from geointel.risk import backtest_monthly as bm
    from geointel.risk.model import BetaPrior, Counts, posterior

    wanted = {
        f"{y:04d}-{m:02d}" for y, m in (bm._shift(today.year, today.month, b) for b in (2, 3, 4))
    }
    recent: dict[str, float] = defaultdict(float)
    for item in cell_rows:
        if item.get("month") in wanted and int(item.get("type", STATE_BASED)) == STATE_BASED:
            recent[item["iso3"]] += float(item.get("deaths") or 0)
    prior = float(table.get("prior_months") or bm.PRIOR_MONTHS)
    out = {}
    for iso3, own in (table.get("countries") or {}).items():
        state = bm.state_of(recent.get(iso3, 0.0))
        ev, n = (table.get("world") or {}).get(state, [0, 0])
        if not n:
            continue
        rate = min(max(ev / n, 1e-4), 1 - 1e-4)
        cev, cn = own.get(state, [0, 0])
        est = posterior(BetaPrior(prior * rate, prior * (1 - rate)), Counts(float(cev), float(cn)))
        out[iso3] = {
            "p": round(est.mean, 4),
            "low": round(est.low, 4),
            "high": round(est.high, 4),
            "state": state,
            "deaths_m2_m4": round(recent.get(iso3, 0.0)),
        }
    return out
