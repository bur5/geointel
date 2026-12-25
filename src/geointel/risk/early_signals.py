"""Turn the early-warning sources into per-country signs, keeping daily caches between runs."""

import json
from collections.abc import Callable, Mapping
from datetime import date, timedelta
from pathlib import Path

from geointel.risk.sources import early, keywords, telegram
from geointel.risk.warning_signs import _ru, make_sign

KEYWORD_SIGNS = {
    "military": "kw_military",
    "emergency": "kw_emergency",
    "coup": "kw_coup",
    "unrest": "kw_unrest",
    "hybrid": "kw_hybrid",
}


def _load(path: Path) -> dict:
    try:
        return json.loads(path.read_text()) if path.is_file() else {}
    except ValueError:
        return {}


def _save(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")))


def build(
    *,
    raw: Mapping[str, object],
    cache_in: Path,
    cache_out: Path,
    today: date,
    locate: Callable[[float, float], str | None] | None,
    conflict_countries: set[str],
) -> tuple[dict[str, list[dict]], dict[str, str]]:
    """Returns signs per country and a short status note per source."""
    signs: dict[str, list[dict]] = {}
    notes: dict[str, str] = {}

    def add(code: str, sign: dict) -> None:
        signs.setdefault(code, []).append(sign)

    # Internet outages (IODA): today's 7-day summary vs the country's own past summaries.
    ioda_days = _load(cache_in / "ioda.json").get("days", {})
    if raw.get("ioda"):
        ioda_days[today.isoformat()] = raw["ioda"]
    ioda_days = early.merge_series(ioda_days, {}, 90, today)
    _save(cache_out / "ioda.json", {"days": ioda_days})
    latest = ioda_days.get(today.isoformat(), {})
    for code, value in latest.items():
        past = [
            d[code]["score"]
            for day, d in ioda_days.items()
            if day < today.isoformat() and code in d
        ]
        base = sum(past) / len(past) if past else None
        strong = value["score"] > 0 and (
            base is None
            and value["events"] >= 3
            or base is not None
            and value["score"] >= 3 * max(base, 1)
        )
        add(
            code,
            make_sign(
                "internet_outage",
                "active" if strong else "normal",
                f"оценка {value['score']:.0f}, событий {value['events']} за 7 дней",
                f"score {value['score']:.0f}, {value['events']} events in 7 days",
                source="IODA (Georgia Tech)",
            ),
        )
    notes["ioda"] = f"{len(latest)} countries" if latest else "no data today"

    # Fires (NASA FIRMS): daily counts per country, signal only where a conflict is under way.
    firms_days = _load(cache_in / "firms.json").get("days", {})
    new_cells = raw.get("firms") or {}
    if locate is not None:
        cell_country: dict[str, str | None] = {}
        for day, cells in new_cells.items():
            counts: dict[str, int] = {}
            for cell, n in cells.items():
                if cell not in cell_country:
                    lat, lon = map(float, cell.split(","))
                    cell_country[cell] = locate(lat, lon)
                code = cell_country[cell]
                if code:
                    counts[code] = counts.get(code, 0) + n
            firms_days[day] = counts
    # A day with no detections anywhere is a failed day (Suomi NPP stopped in 2026 and its
    # empty answers were stored as zero fires): drop it so missing data never reads as zero.
    firms_days = {d: v for d, v in firms_days.items() if v}
    firms_days = early.merge_series(firms_days, {}, 60, today)
    _save(cache_out / "firms.json", {"days": firms_days})
    for code in conflict_countries:
        series = {d: float(v.get(code, 0)) for d, v in firms_days.items()}
        stats = early.ratio_to_baseline(series, today, recent_days=7, min_base=14)
        if not stats:
            add(
                code,
                make_sign(
                    "fires_anomaly",
                    "no_data",
                    "нет данных со спутника",
                    "no satellite data",
                    source="NASA FIRMS (VIIRS)",
                ),
            )
        else:
            active = stats["ratio"] >= 1.8 and stats["recent"] >= 20
            add(
                code,
                make_sign(
                    "fires_anomaly",
                    "active" if active else "normal",
                    f"{stats['recent']:.0f} в день (норма {stats['baseline']:.0f})",
                    f"{stats['recent']:.0f} a day (normal {stats['baseline']:.0f})",
                    source="NASA FIRMS (VIIRS)",
                ),
            )
    notes["firms"] = f"{len(firms_days)} days"

    # Military aircraft per watched region.
    mil_days = _load(cache_in / "military.json").get("days", {})
    if raw.get("military"):
        mil_days[today.isoformat()] = raw["military"]
    mil_days = early.merge_series(mil_days, {}, 60, today)
    _save(cache_out / "military.json", {"days": mil_days})
    # Flights follow the time of day, and GitHub starts the daily run anywhere between
    # 02:00 and 23:00 UTC: compare only snapshots taken within three hours of today's
    # (2026-12-08; a daytime run against a night-time baseline read as a build-up).
    comparable = early.same_time_of_day(mil_days, today)
    for box, (ru, en, _bbox) in early.WATCH_BOXES.items():
        series = {d: float(v.get(box, 0)) for d, v in comparable.items()}
        stats = early.ratio_to_baseline(series, today, recent_days=3, min_base=10)
        if not stats:
            for code in early.BOX_COUNTRIES[box]:
                add(
                    code,
                    make_sign(
                        "military_air",
                        "no_data",
                        f"{ru}: мало дней наблюдений",
                        f"{en}: too few days observed",
                        source="ADS-B (adsb.lol, airplanes.live)",
                    ),
                )
            continue
        active = stats["ratio"] >= 1.6 and stats["recent"] >= 5
        for code in early.BOX_COUNTRIES[box]:
            add(
                code,
                make_sign(
                    "military_air",
                    "active" if active else "normal",
                    f"{ru}: {stats['recent']:.0f} военных бортов (норма {stats['baseline']:.0f})",
                    f"{en}: {stats['recent']:.0f} military aircraft "
                    f"(normal {stats['baseline']:.0f})",
                    source="ADS-B (adsb.lol, airplanes.live)",
                ),
            )
    notes["military"] = f"{len(mil_days)} days"

    # Russian-language media on mobilisation and martial law (GDELT DOC, 90-day series).
    # The series are cached so a day when GDELT refuses the request (429) keeps the last
    # good timeline; a stale timeline simply has no recent week and gives no sign.
    media_cache = _load(cache_in / "media.json").get("series", {})
    for key, values in ((raw.get("media") or {}) or {}).items():
        media_cache[key] = {**media_cache.get(key, {}), **values}
    keep_from = (today - timedelta(days=150)).isoformat()
    media_cache = {
        k: {d: v for d, v in sorted(series.items()) if d >= keep_from}
        for k, series in media_cache.items()
    }
    _save(cache_out / "media.json", {"series": media_cache})
    for key, sign in (("mobilization", "media_mobilization"), ("martial_law", "media_martial_law")):
        series = media_cache.get(key) or {}
        stats = early.ratio_to_baseline(series, today, recent_days=7, min_base=30)
        if stats:
            add(
                "RUS",
                make_sign(
                    sign,
                    "active" if stats["z"] >= 2.5 else "normal",
                    f"{stats['recent']:.0f} статей в день (норма {stats['baseline']:.0f}), "
                    f"z = {stats['z']:+.1f}",
                    f"{stats['recent']:.0f} articles a day (normal {stats['baseline']:.0f}), "
                    f"z = {stats['z']:+.1f}",
                    source="GDELT DOC",
                ),
            )

    # Exchange rates (daily snapshots).
    fx_days = {**_load(cache_in / "fx.json").get("days", {}), **(raw.get("fx") or {})}
    fx_days = early.merge_series(fx_days, {}, 120, today)
    _save(cache_out / "fx.json", {"days": fx_days})
    for code, currency in early._CURRENCIES.items():  # noqa: SLF001 - module table
        change = early.fx_change(fx_days, currency, today)
        if change is None:
            continue
        add(
            code,
            make_sign(
                "currency_crash",
                "active" if change["change30"] >= 0.15 else "normal",
                f"{currency}: {_ru(change['change30'] * 100, '+.1f')}% к доллару за 30 дней "
                "(рост = обесценивание)",
                f"{currency}: {change['change30'] * 100:+.1f}% per dollar in 30 days (up = weaker)",
                source="ExchangeRate-API",
            ),
        )
    notes["fx"] = f"{len(fx_days)} days"

    # Food prices (WFP Global Market Monitor).
    for code, item in (raw.get("food") or {}).items():
        if (today - date.fromisoformat(item["date"][:10])).days > 120:
            continue
        change, alert = item.get("change_1m"), str(item.get("alert") or "").lower()
        # 10%+ rise of the staple basket in a month, or a WFP ALPS price alert or crisis.
        active = (change is not None and change >= 10) or alert in (
            "high",
            "severe",
            "alert",
            "crisis",
        )
        add(
            code,
            make_sign(
                "food_price_spike",
                "active" if active else "normal",
                f"{item['date']}: изменение за месяц {_ru(change, '+.1f')}%"
                if change is not None
                else f"{item['date']}: {alert}",
                f"{item['date']}: 1-month change {change:+.1f}%"
                if change is not None
                else f"{item['date']}: {alert}",
                source="WFP Global Market Monitor",
            ),
        )

    # Telegram keyword categories per country: share of posts in each category vs the country's
    # own baseline (90 days kept between runs).
    tg = telegram.merge(
        _load(cache_in / "telegram.json").get("channels", {}),
        raw.get("telegram") or {},
        today - timedelta(days=90),
    )
    _save(cache_out / "telegram.json", {"channels": tg})
    recent_from = (today - timedelta(days=3)).isoformat()
    for code, days in telegram.country_tallies(tg).items():
        for category, sign_key in KEYWORD_SIGNS.items():
            series = keywords.share_series(days, category)
            stats = early.ratio_to_baseline(series, today, recent_days=3, min_base=14)
            if not stats:
                continue
            hits = sum(c.get(category, 0) for d, c in days.items() if d >= recent_from)
            active = stats["z"] >= 2.5 and stats["ratio"] >= 1.3 and hits >= 3
            add(
                code,
                make_sign(
                    sign_key,
                    "active" if active else "normal",
                    f"{hits} постов за 3 дня; доля {stats['recent'] * 100:.0f}% "
                    f"(норма {stats['baseline'] * 100:.0f}%)",
                    f"{hits} posts in 3 days; share {stats['recent'] * 100:.0f}% "
                    f"(normal {stats['baseline'] * 100:.0f}%)",
                    source="Telegram (public channels, keywords)",
                ),
            )
    notes["telegram"] = f"{len(tg)} channels"
    # Cloudflare Radar verified outages: a second source next to IODA. A government-directed
    # shutdown or an outage from military action in the last 7 days lights the sign.
    outage_records = raw.get("radar")
    if isinstance(outage_records, list):
        from geointel.risk.countries import universe
        from geointel.risk.sources import radar

        iso2 = {c.iso2: c.iso3 for c in universe()}
        for code, items in radar.by_country(outage_records, iso2, today).items():
            hot = [i for i in items if radar.political(i["cause"])]
            shown = (hot or items)[0]
            add(
                code,
                make_sign(
                    "internet_outage",
                    "active" if hot else "normal",
                    f"Cloudflare Radar: отключение с {shown['start']}"
                    + (f", причина: {shown['cause'].lower()}" if shown["cause"] else ""),
                    f"Cloudflare Radar: outage since {shown['start']}"
                    + (f", cause: {shown['cause'].lower()}" if shown["cause"] else ""),
                    source=radar.SOURCE,
                    url=shown.get("url"),
                ),
            )
        notes["radar"] = f"{len(outage_records)} outages in 28 days"

    # Joint War Committee listed areas: listed = shown; newly listed (first seen in our own
    # archive within 60 days) = active. The first run has no history, so nothing is "new".
    listed = raw.get("jwc")
    if isinstance(listed, dict) and listed.get("areas"):
        from geointel.risk.sources import jwc

        state = jwc.with_first_seen(listed, _load(cache_in / "jwc.json") or None, today)
        _save(cache_out / "jwc.json", state)
        for code, item in state["areas"].items():
            first = state["first_seen"].get(code)
            new = bool(first) and (today - date.fromisoformat(first)).days <= 60
            part_ru = " (только часть вод)" if item["partial"] else ""
            part_en = " (some waters only)" if item["partial"] else ""
            add(
                code,
                make_sign(
                    "war_risk_listed",
                    "active" if new else "normal",
                    f"{state.get('circular') or 'JWC'}{part_ru}"
                    + (f", впервые в списке {first}" if new else ""),
                    f"{state.get('circular') or 'JWC'}{part_en}"
                    + (f", newly listed {first}" if new else ""),
                    source=jwc.SOURCE,
                    url=jwc.URL,
                ),
            )
        notes["jwc"] = f"{len(state['areas'])} listed countries ({state.get('circular')})"

    # EASA conflict zone bulletins: an active bulletin is shown; a new or revised one in the
    # last 30 days is marked active. Observation only (multiplier 1).
    bulletins = raw.get("easa")
    if isinstance(bulletins, list):
        from geointel.risk.sources import easa

        for code, item in easa.current(bulletins, today).items():
            part_ru = " (часть страны)" if item["partial"] else ""
            part_en = " (part of the country)" if item["partial"] else ""
            when = item["latest"]
            add(
                code,
                make_sign(
                    "airspace_warning",
                    "active" if item["fresh"] else "normal",
                    f"{item['number']}{part_ru}, обновлён {when}"
                    + (" — новый или пересмотрен за 30 дней" if item["fresh"] else ""),
                    f"{item['number']}{part_en}, updated {when}"
                    + (" — new or revised in 30 days" if item["fresh"] else ""),
                    source=easa.SOURCE,
                    url=easa.URL,
                ),
            )
        notes["easa"] = f"{sum(1 for b in bulletins if b.get('active'))} active bulletins"
    return signs, notes


CONFIRM_WINDOW = 5  # days in which a sign must be confirmed
LOOK_BACK = 10  # …and how far back to look when some of them had no observation


def _seen(row: list, key: str) -> bool:
    """Somebody looked at this sign on that day (its source answered)."""
    return key not in (row[3] if len(row) > 3 else ())


def last_known_active(rows: list[list]) -> set[str]:
    """Signs active in the latest record, or, for a sign whose source failed on that day, in the
    latest record with an answer: its return is not a new event."""
    if not rows:
        return set()
    rows = sorted(rows, key=lambda r: r[0])
    active = set(rows[-1][2])
    for key in rows[-1][3] if len(rows[-1]) > 3 else ():
        known = next((r for r in reversed(rows[:-1]) if _seen(r, key)), None)
        if known and key in known[2]:
            active.add(key)
    return active


def persistence(
    history_path_in: Path,
    history_path_out: Path,
    countries: Mapping[str, dict],
    today: date,
    unobserved: set[str] | None = None,
) -> dict[str, dict]:
    """Daily record of each country's factor and active signs; returns trends.

    A sign active on most of the last two weeks is a stronger signal than a one-day spike, so
    persistent automated signs get strength × 1.25 (applied by the caller).

    ``unobserved``: signs whose source failed today. Such a day is recorded as "not looked at"
    and does not count as a day without the sign (missing is not zero).
    """
    history = _load(history_path_in).get("countries", {})
    stamp = today.isoformat()
    for code, item in countries.items():
        rows = [r for r in history.get(code, []) if r[0] != stamp]
        active = sorted(s["key"] for s in item["signs"] if s["status"] == "active")
        blind = sorted((unobserved or set()) - set(active))
        rows.append([stamp, item["max_factor"], active, *([blind] if blind else [])])
        history[code] = [r for r in rows if (today - date.fromisoformat(r[0])).days <= 180]
    _save(history_path_out, {"countries": history})
    trends: dict[str, dict] = {}
    for code, rows in history.items():
        by_day = {r[0]: r for r in rows}

        def factor_at(days: int, by_day=by_day) -> float | None:
            row = by_day.get((today - timedelta(days=days)).isoformat())
            return row[1] if row else None

        last14 = [r for r in rows if 0 < (today - date.fromisoformat(r[0])).days <= 14]
        counts: dict[str, int] = {}
        for r in last14:
            for key in r[2]:
                counts[key] = counts.get(key, 0) + 1
        recent5: dict[str, int] = {}
        ages = [((today - date.fromisoformat(r[0])).days, r) for r in rows]
        window = [r for age, r in sorted(ages, key=lambda x: x[0]) if 0 <= age < LOOK_BACK]
        blind_days = {k for r in window[:CONFIRM_WINDOW] for k in (r[3] if len(r) > 3 else ())}
        for key in {k for r in window for k in r[2]}:
            if key in blind_days:
                # The last five days on which the source answered, up to ten days back.
                days = [r for r in window if _seen(r, key)][:CONFIRM_WINDOW]
            else:
                days = [r for age, r in ages if 0 <= age < CONFIRM_WINDOW]
            if n := sum(1 for r in days if key in r[2]):
                recent5[key] = n
        trends[code] = {
            "recent5": recent5,
            "factor_7d": factor_at(7),
            "factor_30d": factor_at(30),
            "persistent": sorted(k for k, n in counts.items() if n >= 10),
            "series": [[r[0], r[1]] for r in rows[-90:]],
        }
    return trends
