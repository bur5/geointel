"""Command line: ``python -m geointel.risk fetch|build``."""

import argparse
import json
import sys
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from geointel.risk.model import TypeHistory
from geointel.risk.taxonomy import EventType


def load_histories(
    raw_dir: Path, reference_year: int, extras: dict | None = None
) -> tuple[dict[EventType, TypeHistory | None], list[dict], list[dict]]:
    """Parse whatever sources were fetched successfully; failures stay unavailable.

    Returns event-type histories, source status records and located hazard events.
    """
    from geointel.risk.sources import (
        advisories,
        coups,
        elections,
        exposure,
        fcdo,
        fts,
        gdacs,
        gdacs_tracks,
        gdelt,
        metaculus,
        migration,
        ncei_tsunami,
        newswire,
        outlook,
        polymarket,
        sentinel,
        trade,
        ucdp_acd,
        usgs,
        views,
        worldbank,
    )

    extras = extras if extras is not None else {}

    manifest_path = raw_dir / "manifest.json"
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}
    histories: dict[EventType, TypeHistory | None] = {}
    sources: list[dict] = []
    hazard_events: list[dict] = []

    def ucdp(path: Path) -> None:
        version = manifest["ucdp_acd"].get("version")
        internal, interstate = ucdp_acd.parse(
            ucdp_acd.read_csv_bytes(path.read_bytes()), version=version
        )
        histories[EventType.INTERNAL_ARMED_CONFLICT] = internal
        histories[EventType.INTERSTATE_CONFLICT] = interstate
        text = ucdp_acd.read_csv_bytes(path.read_bytes())
        extras["dyads"] = ucdp_acd.dyad_years(text)
        extras["ucdp_last_year"] = interstate.end_year
        extras["war_intensity"] = ucdp_acd.latest_intensity(text)
        extras["active_interstate"] = {
            code
            for code, years in interstate.years_with_event.items()
            if interstate.end_year in years
        }

    def coup(path: Path) -> None:
        text = path.read_bytes().decode("utf-8", errors="replace")
        histories[EventType.COUP_ATTEMPT] = coups.parse_any(text, reference_year)

    def quakes(path: Path) -> None:
        text = path.read_text()
        histories[EventType.MAJOR_EARTHQUAKE] = usgs.parse(text, reference_year)
        hazard_events.extend(usgs.events(text))

    def gdacs_alerts(path: Path) -> None:
        payload = json.loads(path.read_text())
        features = payload.get("features", [])
        extras["hazard_alerts"] = gdacs.current_alerts(features, datetime.now(UTC).date())
        events = gdacs.normalize_all(features)
        # A last-good snapshot (source down today) is labelled with its date and lowers
        # confidence; see docs/gdacs-fallback.md.
        histories.update(gdacs.histories(events, reference_year, payload.get("fallback")))
        hazard_events.extend(events)

    def storm_tracks(path: Path) -> None:
        extras["storm_tracks"] = json.loads(path.read_text()).get("storms", {})

    def tsunamis(path: Path) -> None:
        events = ncei_tsunami.normalize_all(json.loads(path.read_text()))
        histories[EventType.TSUNAMI] = ncei_tsunami.history(events, reference_year)
        hazard_events.extend(events)

    def economy(path: Path) -> None:
        payload = json.loads(path.read_text())
        histories[EventType.ECONOMIC_CRISIS] = worldbank.history(
            payload.get(worldbank.GDP_GROWTH), payload.get(worldbank.INFLATION)
        )

    def humanitarian(path: Path) -> None:
        payload = {int(k): v for k, v in json.loads(path.read_text()).items()}
        histories[EventType.HUMANITARIAN_CRISIS] = fts.history(payload)

    def travel(path: Path) -> None:
        extras["advisories"], _ = advisories.parse(json.loads(path.read_text()))

    def structure(path: Path) -> None:
        extras["profiles"] = exposure.latest(json.loads(path.read_text()))

    def imf(path: Path) -> None:
        extras["outlook"] = outlook.imf_outlook(json.loads(path.read_text()), reference_year)

    def democracy(path: Path) -> None:
        extras["democracy"] = outlook.owid_latest(path.read_text())

    def severity(path: Path) -> None:
        from geointel.risk.sources import inform_severity

        extras["severity"] = inform_severity.parse(path.read_bytes())
        top = sorted(extras["severity"].items(), key=lambda kv: -kv[1]["score"])[:8]
        print("[severity] " + ", ".join(f"{k}:{v['score']} {v['crisis'][:30]}" for k, v in top))

    def ged(path: Path) -> None:
        extras["ged"] = json.loads(path.read_text())

    def ministries(path: Path) -> None:
        from geointel.risk.sources import advisories_extra as ax

        answer = json.loads(path.read_text())
        payloads = answer.get("payloads", {})
        # Two ministries in one file: which of them did not answer today (source_gaps).
        extras["ministry_parts"] = {
            key: "copy" if payloads.get(key) else "failed" for key in answer.get("errors") or {}
        }
        parsed = {
            "ca": ax.parse_canada(payloads.get("ca") or {}),
            "de": ax.parse_germany(payloads.get("de") or {}, answer.get("texts")),
        }
        for line in ax.german_log(payloads.get("de") or {}, answer.get("texts")):
            print(f"[advisories] de {line}")
        merged: dict[str, dict] = {}
        for key, items in parsed.items():
            for iso3, item in items.items():
                merged.setdefault(iso3, {})[key] = item
        extras["ministries"] = merged

    def regimes(path: Path) -> None:
        extras["regimes"] = outlook.owid_regime_latest(path.read_text())

    def gpr(path: Path) -> None:
        columns, months = outlook.read_gpr_xls(path.read_bytes())
        extras["gpr"] = outlook.gpr_country_series(columns, months)

    def votes(path: Path) -> None:
        extras["elections"] = elections.parse(json.loads(path.read_text()))

    def uk_travel(path: Path) -> None:
        parsed = {}
        pages = json.loads(path.read_text())
        newest = max((str(p.get(fcdo.READ_AT) or "")[:10] for p in pages), default="")
        for page in pages:
            code, entry = fcdo.parse_country(page)
            if code and entry:
                read = str(page.get(fcdo.READ_AT) or "")[:10]
                if read and read < newest:
                    entry["as_of"] = read  # this page did not open today: an earlier copy
                parsed[code] = entry
        extras["fcdo"] = parsed

    def defence(path: Path) -> None:
        extras["milex"] = trade.milex_summary(trade.owid_series(path.read_text()))

    def markets(path: Path) -> None:
        extras["markets"] = polymarket.markets(json.loads(path.read_text())["responses"])

    def displaced(path: Path) -> None:
        payload = json.loads(path.read_text())
        extras["displacement"] = migration.displacement(
            migration.merge_pages(payload["pages"]), payload["year"]
        )

    def asylum(path: Path) -> None:
        extras["asylum"] = migration.asylum_trend(
            migration.jsonstat_series(json.loads(path.read_text()))
        )

    def bilateral(path: Path) -> None:
        payload = json.loads(path.read_text())
        codes = {int(k): v for k, v in payload["codes"].items()}
        exports = trade.exports_by_partner(payload["responses"], codes)
        extras["trade"] = trade.trade_links(exports)
        periods = [r.get("period") for r in payload["responses"] if r.get("period")]
        extras["trade_year"] = max(set(periods), key=periods.count) if periods else None

    def events_news(path: Path) -> None:
        extras["gdelt_new"] = json.loads(path.read_text()).get("days", {})

    def gps(path: Path) -> None:
        extras["gps_files"] = json.loads(path.read_text()).get("files", {})

    def community(path: Path) -> None:
        extras["community"] = metaculus.questions(json.loads(path.read_text())["payloads"])

    def radar(path: Path) -> None:
        payload = json.loads(path.read_text())
        extras["radar"] = {
            key: sentinel.series(response) for key, response in payload.get("sites", {}).items()
        }

    def early_raw(key: str, kind: str = "json") -> Callable[[Path], None]:
        def load(path: Path) -> None:
            from geointel.risk.sources import early as early_src

            raw = extras.setdefault("early_raw", {})
            if kind == "food":
                raw[key] = early_src.food_prices(path.read_text(errors="replace"))
                return
            payload = json.loads(path.read_text())
            raw[key] = {
                "ioda": lambda p: p.get("countries", {}),
                "firms": lambda p: p.get("days", {}),
                "military": lambda p: p.get("counts", {}),
                "media": lambda p: p.get("series", {}),
                "fx": lambda p: p.get("days", {}),
                "telegram": lambda p: p.get("channels", {}),
            }[key](payload)

        return load

    def news(path: Path) -> None:
        extras["news_new"] = json.loads(path.read_text()).get("entries", [])

    def mass_protests(path: Path) -> None:
        from geointel.risk.sources import protests, vdem_mob

        payload = json.loads(path.read_text())
        from geointel.risk.sources import protest_history

        checked = _load(_cache_dirs()[0] / protest_history.FILE) or None
        vdem = vdem_mob.load(_cache_dirs()[0] / vdem_mob.FILE)
        if isinstance(checked, dict) and protest_history.usable(checked):
            payload = protest_history.extend(payload, checked)
            print(f"[protests] extended to {payload['last']} from {checked.get('source')}")
        elif vdem:
            score = vdem_mob.scores(vdem)
            check = vdem_mob.calibrate(score, payload["years"], payload["covered"])
            extras["protest_proxy"] = check
            print(f"[protests] V-Dem stand-in after {payload['last']}: {check}")
            if check.get("usable"):
                payload = vdem_mob.extend(payload, score, check["threshold"])
        histories[EventType.MASS_PROTEST] = protests.history(payload)

    def diaspora(path: Path) -> None:
        extras["diaspora"] = json.loads(path.read_text())["countries"]

    def irregular(path: Path) -> None:
        extras["irregular"] = migration.irregular_found(
            migration.jsonstat_series(json.loads(path.read_text()))
        )

    def radar_outages(path: Path) -> None:
        extras.setdefault("early_raw", {})["radar"] = json.loads(path.read_text())["outages"]

    def war_risk(path: Path) -> None:
        extras.setdefault("early_raw", {})["jwc"] = json.loads(path.read_text())

    def czib(path: Path) -> None:
        extras.setdefault("early_raw", {})["easa"] = json.loads(path.read_text())["bulletins"]

    def views_forecasts(path: Path) -> None:
        extras["views"] = json.loads(path.read_text())

    def cities(path: Path) -> None:
        from geointel.risk.sources import geonames

        extras["cities"] = geonames.parse(path.read_bytes())

    def volcano_list(path: Path) -> None:
        from geointel.risk.sources import gvp

        extras["volcanoes"] = gvp.parse(json.loads(path.read_text()))

    def admin_regions(path: Path) -> None:
        from geointel.risk.regions import RegionIndex, annotate

        index = RegionIndex.from_bytes(path.read_bytes())
        extras["region_index"] = index
        annotate(hazard_events, index)
        counts = gdacs_tracks.place(hazard_events, extras.get("storm_tracks") or {}, index)
        print(f"[regional] storms by their whole path: {counts}")
        # One alert is listed under every country it affects: place each once.
        alerts = {a["id"]: a for x in (extras.get("hazard_alerts") or {}).values() for a in x}
        gdacs_tracks.place(alerts.values(), extras.get("storm_tracks") or {}, index)

    loaders: list[tuple[str, str, Callable[[Path], None]]] = [
        ("ucdp_acd", ucdp_acd.SOURCE, ucdp),
        ("coups", coups.CLINE_SOURCE + " / Powell & Thyne", coup),
        ("usgs", usgs.SOURCE, quakes),
        ("gdacs", gdacs.SOURCE, gdacs_alerts),
        ("gdacs_tracks", gdacs_tracks.SOURCE, storm_tracks),
        ("tsunami", ncei_tsunami.SOURCE, tsunamis),
        ("worldbank", worldbank.SOURCE, economy),
        ("fts", fts.SOURCE, humanitarian),
        ("advisories", advisories.SOURCE, travel),
        ("exposure", exposure.SOURCE, structure),
        ("imf", outlook.IMF_SOURCE, imf),
        ("vdem", outlook.VDEM_SOURCE, democracy),
        ("regimes", outlook.REGIME_SOURCE, regimes),
        ("ged", "UCDP GED and Candidate events", ged),
        ("inform_severity", "INFORM Severity Index (EC JRC)", severity),
        ("views", views.SOURCE, views_forecasts),
        ("easa", "EASA Conflict Zone Information Bulletins", czib),
        ("jwc", "Joint War Committee Listed Areas", war_risk),
        ("radar", "Cloudflare Radar Outage Center", radar_outages),
        ("undesa", "UN DESA International Migrant Stock 2024", diaspora),
        ("protests", "Mass Mobilization (Clark & Regan)", mass_protests),
        ("irregular", migration.IRREGULAR_SOURCE, irregular),
        ("advisories_extra", "Global Affairs Canada; Auswärtiges Amt travel advice", ministries),
        ("gpr", outlook.GPR_SOURCE, gpr),
        ("elections", elections.SOURCE, votes),
        ("fcdo", fcdo.SOURCE, uk_travel),
        ("milex", trade.MILEX_SOURCE, defence),
        ("markets", polymarket.SOURCE, markets),
        ("unhcr", migration.UNHCR_SOURCE, displaced),
        ("eurostat", migration.EUROSTAT_SOURCE, asylum),
        ("trade", trade.TRADE_SOURCE, bilateral),
        ("gdelt", gdelt.SOURCE, events_news),
        ("gpsjam", "GPSJam.org (ADS-B navigation accuracy)", gps),
        ("metaculus", metaculus.SOURCE, community),
        ("sentinel", sentinel.SOURCE, radar),
        ("newswire", newswire.SOURCE, news),
        ("ioda", "IODA internet outages (Georgia Tech)", early_raw("ioda")),
        ("firms", "NASA FIRMS fire detections (VIIRS)", early_raw("firms")),
        ("military", "Military aircraft (ADS-B: adsb.lol, airplanes.live)", early_raw("military")),
        ("media", "GDELT DOC Russian-language media volume", early_raw("media")),
        ("fx", "ExchangeRate-API daily rates", early_raw("fx")),
        ("food", "WFP Global Market Monitor (HDX)", early_raw("food", "food")),
        ("telegram", "Public Telegram channels", early_raw("telegram")),
        ("geonames", "GeoNames cities15000 (CC BY 4.0)", cities),
        ("volcanoes", "Smithsonian GVP Holocene volcanoes", volcano_list),
        ("regions", "Natural Earth admin-1 regions", admin_regions),  # must stay last
    ]
    for key, name, loader in loaders:
        info = manifest.get(key, {})
        path = raw_dir / info.get("file", "")
        error = None
        if info.get("status") == "ok" and path.is_file():
            try:
                loader(path)
            except Exception as exc:  # noqa: BLE001
                error = f"parse error: {type(exc).__name__}: {exc}"
        else:
            error = "; ".join(info.get("errors", [])) or "not fetched"
        sources.append(
            {
                "key": key,
                "name": name,
                "url": info.get("url"),
                "version": info.get("version"),
                "retrieved_at": info.get("retrieved_at"),
                "status": "failed" if error else "ok",
                "error": error,
                **({"fallback": info["fallback"]} if info.get("fallback") and not error else {}),
                **(
                    {"parts": extras["ministry_parts"]}
                    if key == "advisories_extra" and extras.get("ministry_parts")
                    else {}
                ),
            }
        )
    return histories, sources, hazard_events


def _cache_dirs() -> tuple[Path, Path]:
    import os

    return (
        Path(os.environ.get("GEOINTEL_CACHE_DIR", "data/cache")),
        Path(os.environ.get("GEOINTEL_CACHE_OUT", "data/cache-out")),
    )


def _load(path: Path) -> dict | list:
    try:
        return json.loads(path.read_text()) if path.is_file() else {}
    except ValueError:
        return {}


STALE_DAYS = 3  # a daily source that has not answered for this long is shown as outdated


def source_freshness(previous: dict, sources: list[dict], now) -> dict:
    """Last successful download per source, kept across runs, and whether it is stale."""
    result = {}
    for source in sources:
        key = source["key"]
        last_ok = (previous.get(key) or {}).get("last_ok")
        if source.get("status") == "ok":
            last_ok = source.get("retrieved_at") or now.isoformat()
        age = None
        if last_ok:
            age = (now - datetime.fromisoformat(last_ok)).total_seconds() / 86400
        result[key] = {
            "status": source.get("status"),
            "last_ok": last_ok,
            "age_days": None if age is None else round(age, 1),
            "stale": age is None or age > STALE_DAYS,
        }
    return result


# elite_split is broader than the definition (it includes public calls and army-government
# rifts), so it stays a warning sign and is not counted as a crisis event; coup attempts come
# from the coup data.
POLITICAL_CRISIS_SIGNS = ("leader_exit", "snap_election", "impeachment", "emergency_rule")


def political_crisis_now(news: list[dict], today, days: int = 60) -> dict[str, dict]:
    """Countries where news reports a political crisis event (definition, 5 points) recently.

    Detection only: an event already happened. Reported in the media, classified by the
    language model with quote and country checks; not a forecast.
    """
    out: dict[str, dict] = {}
    for entry in news:
        if entry.get("sign") not in POLITICAL_CRISIS_SIGNS:
            continue
        from geointel.risk.sources.newswire import rejected_by_rules

        # Entries classified before the rule checks existed are filtered here too.
        if rejected_by_rules(entry["sign"], str(entry.get("headline") or "")):
            continue
        if (today - date.fromisoformat(entry["date"])).days > days:
            continue
        item = out.setdefault(entry["country"], {"events": [], "domains": set()})
        item["domains"].add(entry.get("domain"))
        if len(item["events"]) < 5:
            item["events"].append(
                {
                    k: entry.get(k)
                    for k in ("date", "sign", "summary_ru", "summary_en", "url", "domain")
                }
            )
    return {
        code: {
            "events": item["events"],
            "outlets": len({d for d in item["domains"] if d}),
            "confirmed": len({d for d in item["domains"] if d}) >= 2,
        }
        for code, item in out.items()
    }


def build_signal_layer(
    snapshot: dict, extras: dict, sources: list[dict], now, silent: list[dict] | None = None
) -> tuple[dict, dict]:
    """Merge daily caches, compute warning signs per country and inputs for scenarios.

    ``silent``: sources without today's data (``source_gaps.gaps``)."""
    from geointel.risk import source_gaps
    from geointel.risk.scenarios import CATALOGUE
    from geointel.risk.sources import gdelt, gpsjam, newswire, sentinel
    from geointel.risk.warning_signs import build_signals

    cache_in, cache_out = _cache_dirs()
    cache_out.mkdir(parents=True, exist_ok=True)
    today = now.date()
    status = {s["key"]: s["status"] for s in sources}
    freshness = source_freshness(_load(cache_in / "freshness.json"), sources, now)
    (cache_out / "freshness.json").write_text(json.dumps(freshness, separators=(",", ":")))

    # GDELT
    days = gdelt.merge_days(
        _load(cache_in / "gdelt.json").get("days", {}), extras.get("gdelt_new", {}), today
    )
    (cache_out / "gdelt.json").write_text(json.dumps({"days": days}, separators=(",", ":")))
    gdelt_z = gdelt.zscores(days, today) if days else None
    pairs = set()
    for scenario in CATALOGUE:
        for a in scenario.side_a:
            for e in scenario.exposures:
                if e.role in ("party", "frontline"):
                    pairs |= {(a, c) for c in e.countries if c != a}
    dyad_trend = gdelt.dyad_trend(days, sorted(pairs), today) if days else {}
    print(f"[signals] gdelt days={len(days)} countries_with_z={len(gdelt_z or {})}")

    # GPS interference
    gps_days = _load(cache_in / "gpsjam.json").get("days", {})
    index = extras.get("region_index")
    if extras.get("gps_files") and index is not None:
        try:
            import h3

            parsed = {
                day: gpsjam.parse_day(text, index.country_of, h3.cell_to_latlng)
                for day, text in extras["gps_files"].items()
            }
            gps_days = gpsjam.merge_days(gps_days, parsed, today)
        except Exception as exc:  # noqa: BLE001 - GPS data is optional
            print(f"[signals] gpsjam parse failed: {type(exc).__name__}: {exc}")
    (cache_out / "gpsjam.json").write_text(json.dumps({"days": gps_days}, separators=(",", ":")))
    gps = gpsjam.summary(gps_days, today) if gps_days else None
    print(f"[signals] gps days={len(gps_days)} countries={len(gps or {})}")

    # Travel advice history
    history = _load(cache_in / "advisories.json").get("countries", {})
    stamp = today.isoformat()
    for country in snapshot["countries"]:
        us, uk = country.get("advisory") or {}, country.get("advisory_uk") or {}
        text = str(us.get("summary") or "").lower()
        departure = "ordered departure" in text or "authorized departure" in text
        rows = [r for r in history.get(country["iso3"], []) if r[0] != stamp]
        rows.append([stamp, us.get("level"), uk.get("level"), departure])
        history[country["iso3"]] = [
            r for r in rows if (today - date.fromisoformat(r[0])).days <= 180
        ]
    (cache_out / "advisories.json").write_text(
        json.dumps({"countries": history}, separators=(",", ":"))
    )

    # News-classified signs
    news = newswire.merge(
        _load(cache_in / "news.json").get("entries", []),
        extras.get("news_new", []),
        (today - timedelta(days=60)).isoformat(),
    )
    (cache_out / "news.json").write_text(json.dumps({"entries": news}, ensure_ascii=False))
    from geointel.risk.sources import migration as migration_src

    policy = migration_src.policy_journal(
        _load(cache_in / "migration_policy.json").get("entries", []),
        extras.get("news_new", []),
        (today - timedelta(days=400)).isoformat(),
    )
    (cache_out / "migration_policy.json").write_text(
        json.dumps({"entries": policy}, ensure_ascii=False)
    )
    extras["migration_policy"] = migration_src.policy_summary(policy, today)
    print(f"[signals] migration policy entries={len(policy)}")

    # Satellite radar
    satellite: dict[str, list[dict]] = {}
    for site in sentinel.SITES:
        result = sentinel.change(extras.get("radar", {}).get(site.key, []))
        if result is None:
            continue
        print(f"[signals] radar {site.key}: x{result['ratio']} last={result['last']}")
        for code in (*site.countries, site.actor):
            satellite.setdefault(code, []).append(
                {"name_ru": site.name_ru, "name_en": site.name_en, **result}
            )

    from geointel.risk import early_signals
    from geointel.risk.warning_signs import apply_persistence, make_sign

    conflict = {
        c["iso3"]
        for c in snapshot["countries"]
        for key in ("internal_armed_conflict", "interstate_conflict")
        if (c["risks"].get(key) or {}).get("active")
    }
    extra, notes = early_signals.build(
        raw=extras.get("early_raw", {}),
        cache_in=cache_in,
        cache_out=cache_out,
        today=today,
        locate=index.country_of if index is not None else None,
        conflict_countries=conflict,
    )
    print(f"[signals] early sources: {notes}")
    signals = build_signals(
        snapshot,
        today=today,
        gdelt_z=gdelt_z,
        gps=gps,
        advisory_history=history,
        milex=extras.get("milex"),
        hazard_alerts=extras.get("hazard_alerts"),
        satellite=satellite,
        news_entries=news,
        extra_signs=extra,
        status=status,
        generated_at=now,
    )
    signals["political_crisis"] = political_crisis_now(news, today)
    print(f"[signals] political crisis events in {len(signals['political_crisis'])} countries")
    trends = early_signals.persistence(
        cache_in / "signals_history.json",
        cache_out / "signals_history.json",
        signals["countries"],
        today,
        source_gaps.unobserved_signs(silent or []),
    )
    by_iso = {c["iso3"]: c for c in snapshot["countries"]}
    for code, entry in list(signals["countries"].items()):
        trend = trends.get(code) or {}
        signals["countries"][code] = apply_persistence(
            by_iso[code], entry, set(trend.get("persistent", [])), trend.get("recent5", {})
        )
        signals["countries"][code]["trend"] = trends.get(code, {})
    named = source_gaps.explain_signs(
        signals["countries"],
        silent or [],
        _load(cache_in / "signals_history.json").get("countries", {}),
        today,
        make_sign,
    )
    print(f"[signals] shown as 'the source did not answer': {named}")
    signals["source_gaps"] = silent or []
    signals["dyads"] = dyad_trend
    signals["freshness"] = freshness
    top = sorted(signals["countries"].items(), key=lambda kv: -kv[1]["max_factor"])[:15]
    print("[signals] top: " + ", ".join(f"{k} x{v['max_factor']:.2f}" for k, v in top))
    for code, item in top[:12]:
        keys = [s["key"] for s in item["signs"] if s["status"] == "active"]
        print(f"[signals]   {code}: {', '.join(keys)}")
    country_signs = {k: v["signs"] for k, v in signals["countries"].items()}
    return signals, {
        "country_signs": country_signs,
        "dyad_trend": dyad_trend,
        "community": extras.get("community"),
    }


def run_backtest_real(out: Path, only: list[str]) -> int:
    import os
    import time

    import httpx

    from geointel.risk import backtest_real
    from geointel.risk.sources import gdelt, sentinel

    cases = [c for c in backtest_real.CASES if not only or c.key in only]
    cache: dict[str, dict] = {}
    results = []
    watch_all = {
        pair for c in cases if c.actor for pair in ((c.actor, c.target), (c.target, c.actor))
    }
    with httpx.Client(timeout=180, follow_redirects=True) as client:
        token = None
        cid, secret = os.environ.get("CDSE_CLIENT_ID"), os.environ.get("CDSE_CLIENT_SECRET")
        if cid and secret:
            try:
                response = client.post(
                    sentinel.TOKEN_URL,
                    data={
                        "grant_type": "client_credentials",
                        "client_id": cid,
                        "client_secret": secret,
                    },
                )
                response.raise_for_status()
                token = response.json()["access_token"]
            except Exception as exc:  # noqa: BLE001 - radar is optional
                print(f"[backtest] Copernicus token failed: {type(exc).__name__}")
        for case in cases:
            started = time.monotonic()
            days: dict[str, dict] = {}
            if case.monthly:
                for month in backtest_real.months_needed(case):
                    key = f"m{month}"
                    if key not in cache:
                        try:
                            payload = client.get(backtest_real.V1_MONTHLY.format(month=month))
                            payload.raise_for_status()
                            cache[key] = _monthly_days(payload.content, watch_all)
                        except Exception as exc:  # noqa: BLE001 - a missing month is skipped
                            print(f"[backtest] {month}: {type(exc).__name__}")
                            cache[key] = {}
                    days.update(cache[key])
            else:
                for day in backtest_real.days_needed(case):
                    key = day.isoformat()
                    if key not in cache:
                        try:
                            url = gdelt.V1_DAILY.format(day=day.strftime("%Y%m%d"))
                            payload = client.get(url)
                            payload.raise_for_status()
                            text = gdelt.read_export(payload.content)
                            cache[key] = gdelt.aggregate([text], watch_all)
                        except Exception as exc:  # noqa: BLE001 - a missing day is skipped
                            print(f"[backtest] {key}: {type(exc).__name__}")
                            cache[key] = {}
                    if cache[key]:
                        days[key] = cache[key]
            radar = None
            if token and case.sites:
                radar = {}
                event = date.fromisoformat(case.event)
                for site in sentinel.SITES:
                    if site.key not in case.sites:
                        continue
                    try:
                        response = client.post(
                            sentinel.STATS_URL,
                            json=sentinel.request(site, event, days=800),
                            headers={"Authorization": f"Bearer {token}"},
                        )
                        response.raise_for_status()
                        radar[site.key] = sentinel.series(response.json())
                    except Exception as exc:  # noqa: BLE001 - one site failing is fine
                        print(f"[backtest] radar {site.key}: {type(exc).__name__}: {exc}")
            result = backtest_real.evaluate(case, days, radar)
            results.append(result)
            peak = max(result["points"], key=lambda p: p["factor"]) if result["points"] else {}
            print(
                f"[backtest] {case.key}: days={len(days)} lead={result['lead_days']}d "
                f"max_factor={result['max_factor']} brier={result['brier']} "
                f"(base {result['brier_base']}) peak={peak.get('date')} "
                f"{time.monotonic() - started:.0f}s"
            )
            for p in result["points"][-8:]:
                print(f"[backtest]   {p['date']} x{p['factor']} p1m={p['p1m']} {p['signs']}")
    out.parent.mkdir(parents=True, exist_ok=True)
    report = backtest_real.report(results, datetime.now(UTC).isoformat())
    out.write_text(json.dumps(report, ensure_ascii=False, separators=(",", ":")))
    return 0


def _monthly_days(payload: bytes, watch: set) -> dict[str, dict]:
    """Stream a zipped GDELT monthly file into per-day aggregates."""
    import io
    import zipfile

    from geointel.risk.sources import gdelt

    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        with archive.open(archive.namelist()[0]) as handle:
            lines = io.TextIOWrapper(handle, encoding="utf-8", errors="replace")
            return gdelt.aggregate_by_day(lines, watch)


def _print_summary(snapshot: dict) -> None:
    for entry in snapshot["event_types"]:
        if not entry["available"]:
            continue
        key = entry["key"]
        ranked = sorted(
            (
                (c["risks"][key]["horizons"]["1y"]["p"], c["iso3"], c["risks"][key]["question"])
                for c in snapshot["countries"]
                if key in c["risks"]
            ),
            reverse=True,
        )
        top = ", ".join(
            f"{iso3} {p:.2f}{'*' if q == 'active_at_end' else ''}" for p, iso3, q in ranked[:12]
        )
        print(f"[summary] {key} ({len(ranked)} countries) 1y top: {top}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m geointel.risk")
    sub = parser.add_subparsers(dest="command", required=True)
    fetch_cmd = sub.add_parser("fetch", help="download public datasets")
    fetch_cmd.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    build_cmd = sub.add_parser("build", help="build the risk snapshot JSON")
    build_cmd.add_argument("--raw-dir", type=Path, default=Path("data/raw"))
    build_cmd.add_argument("--out", type=Path, default=Path("data/site/risk.json"))
    build_cmd.add_argument("--previous", type=Path, default=None)
    build_cmd.add_argument("--min-available-types", type=int, default=1)
    build_cmd.add_argument(
        "--hold-critical",
        action="store_true",
        help="stop (exit 3) when the conflict data are missing and there is no recent copy",
    )
    bt_cmd = sub.add_parser("backtest-real", help="replay archived data through the signals")
    bt_cmd.add_argument("--out", type=Path, default=Path("data/site/backtest-real.json"))
    bt_cmd.add_argument("--cases", default="")
    acc_cmd = sub.add_parser("accuracy", help="score past scenario forecasts")
    acc_cmd.add_argument("--history-dir", type=Path, default=Path("data/history"))
    acc_cmd.add_argument("--today", type=Path, default=Path("data/site/scenarios.json"))
    acc_cmd.add_argument("--out", type=Path, default=Path("data/site/accuracy.json"))
    notify_cmd = sub.add_parser("notify", help="send the Telegram digest if configured")
    notify_cmd.add_argument("--scenarios", type=Path, default=Path("data/site/scenarios.json"))
    notify_cmd.add_argument("--signals", type=Path, default=Path("data/site/signals.json"))
    notify_cmd.add_argument("--history-dir", type=Path, default=Path("data/history"))
    notify_cmd.add_argument(
        "--signals-history", type=Path, default=Path("data/cache-out/signals_history.json")
    )
    notify_cmd.add_argument("--force", action="store_true", help="send even if nothing changed")
    notify_cmd.add_argument(
        "--always", action="store_true", help="build a digest even on a quiet day"
    )
    notify_cmd.add_argument(
        "--no-send",
        action="store_true",
        help="only write digest.json (the Worker sends it at a fixed time)",
    )
    notify_cmd.add_argument("--sent-log", type=Path, default=Path("data/cache/digest_sent.json"))
    train_cmd = sub.add_parser("train", help="validate and fit the trained base models")
    train_cmd.add_argument("--out", type=Path, default=Path("data/site/trained.json"))
    train_cmd.add_argument("--raw-dir", type=Path, default=Path("data/raw-train"))
    bb_cmd = sub.add_parser("backtest-base", help="time machine for the base model")
    bb_cmd.add_argument("--out", type=Path, default=Path("data/site/backtest_base.json"))
    bb_cmd.add_argument("--raw-dir", type=Path, default=Path("data/raw-backtest"))
    args = parser.parse_args(argv)

    if args.command == "backtest-base":
        from geointel.risk.backtest_cli import run as run_backtest_base

        return run_backtest_base(args.out, args.raw_dir)

    if args.command == "train":
        from geointel.risk.train_cli import run as run_training

        return run_training(args.out, args.raw_dir)

    if args.command == "notify":
        from geointel.risk import notify

        today = datetime.now(UTC).date()
        earlier = sorted(
            p for p in args.history_dir.glob("*-scenarios.json") if p.name[:10] < today.isoformat()
        )
        built = notify.build(
            notify.load(args.scenarios) or {},
            notify.load(earlier[-1]) if earlier else None,
            notify.load(args.signals) or {},
            (notify.load(args.signals_history) or {}).get("countries", {}),
            today,
            force=args.force,
            health=notify.source_health(notify.load(args.signals) or {}),
            sent=(notify.load(args.sent_log) or {}).get("sent") or {},
            always=args.always,
        )
        if built is None:
            print("[notify] nothing material changed")
            return 0
        # Log of reported items (three weeks), so tomorrow's digest does not repeat them.
        log = {
            k: v
            for k, v in ((notify.load(args.sent_log) or {}).get("sent") or {}).items()
            if v >= (today - timedelta(days=21)).isoformat()
        }
        log.update({f: built["date"] for f in built.pop("sent", [])})
        out_dir = _cache_dirs()[1]
        out_dir.mkdir(parents=True, exist_ok=True)
        out_dir.joinpath("digest_sent.json").write_text(
            json.dumps({"sent": log}, ensure_ascii=False), encoding="utf-8"
        )
        # Items for the "more information" button: the bot reads them from risk-data. The build
        # time lets the Worker tell a late digest from a stale one (worker/morning.mjs).
        built["generated_at"] = datetime.now(UTC).isoformat(timespec="seconds")
        args.signals.parent.joinpath("digest.json").write_text(
            json.dumps(built, ensure_ascii=False), encoding="utf-8"
        )
        print(f"[notify] digest of {len(built['text'])} characters, {len(built['items'])} items")
        if args.no_send:
            print("[notify] written; the Worker sends it at the fixed morning time")
            return 0
        sent = notify.send(built["text"], more=built["date"] if built["items"] else None)
        return 0 if sent or not args.force else 1

    if args.command == "backtest-real":
        return run_backtest_real(args.out, [c for c in args.cases.split(",") if c])

    if args.command == "accuracy":
        from geointel.risk import accuracy

        today = datetime.now(UTC).date()
        history = accuracy.load_history(args.history_dir)
        if args.today.is_file():
            history[today.isoformat()] = json.loads(args.today.read_text(encoding="utf-8"))
        result = accuracy.build(history, today)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
        print(f"[accuracy] days={result['history_days']} status={result['status']}")
        return 0

    if args.command == "fetch":
        from geointel.risk.fetch import fetch_all

        manifest = fetch_all(args.raw_dir)
        print(json.dumps(manifest, indent=2))
        return 0

    from geointel.risk import backtest
    from geointel.risk.hazards import build_hazard_details
    from geointel.risk.links import build_links
    from geointel.risk.scenarios import build_scenarios
    from geointel.risk.snapshot import build_snapshot

    now = datetime.now(UTC)
    if args.hold_critical:
        from geointel.risk import last_good

        fetched = _load(args.raw_dir / "manifest.json")
        missing = last_good.missing_critical(fetched if isinstance(fetched, dict) else {})
        if missing:
            print(
                f"::error::no data and no recent copy for {', '.join(missing)}: conflict levels "
                "would be wrong for dozens of countries; yesterday's site stays up"
            )
            return 3
    extras: dict = {}
    histories, sources, hazard_events = load_histories(args.raw_dir, now.year, extras)
    previous = None
    if args.previous and args.previous.is_file():
        previous = json.loads(args.previous.read_text())
    snapshot = build_snapshot(
        histories, sources, generated_at=now, previous=previous, extras=extras
    )
    from geointel.risk.snapshot import apply_cluster, cluster_factor

    k_tsunami = cluster_factor(hazard_events, "TS", ("ncei",))
    print(
        f"[monthly] tsunami cluster factor {k_tsunami:.2f}, "
        f"{apply_cluster(snapshot, 'tsunami', k_tsunami)} countries"
    )
    available = sum(1 for t in snapshot["event_types"] if t["available"])
    _print_summary(snapshot)
    from geointel.risk import MODEL_VERSION
    from geointel.risk.trained import apply_trained

    trained_path = args.raw_dir.parent / "trained.json"
    if trained_path.is_file():
        switched = apply_trained(snapshot, json.loads(trained_path.read_text()))
        print(f"[trained] switched on: {switched or 'none'}")
    from geointel.risk.sources import views

    blended = views.apply_views(
        snapshot, extras.get("views"), now.date(), "internal_armed_conflict"
    )
    print(f"[views] blended for {blended} countries (blend on: {views.BLEND_ENABLED})")
    snapshot["model_version"] = MODEL_VERSION
    from geointel.risk import source_gaps
    from geointel.risk.snapshot import refresh_changes

    # The tsunami month split, trained models and ViEWS run after build_snapshot: compare the
    # final numbers, or every day shows the same 18% -> 14% tsunami "change" (site audit 10 Dec).
    refresh_changes(snapshot, previous)
    # Which of today's differences come from a source that did not answer, not from an event.
    freshness = source_freshness(_load(_cache_dirs()[0] / "freshness.json"), sources, now)
    silent = source_gaps.gaps(sources, (previous or {}).get("sources"), freshness)
    snapshot["source_gaps"] = silent
    source_gaps.mark_changes(
        snapshot["changes"], silent, ((previous or {}).get("model_version"), MODEL_VERSION)
    )
    print(f"[sources] no data of today: {[(r['key'], r['state']) for r in silent] or 'none'}")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")))
    if extras.get("storm_tracks"):
        out_dir = _cache_dirs()[1]
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "gdacs_tracks.json").write_text(
            json.dumps({"storms": extras["storm_tracks"]}, separators=(",", ":"))
        )
    details = build_hazard_details(hazard_events, now)
    (args.out.parent / "hazards.json").write_text(
        json.dumps(details, ensure_ascii=False, separators=(",", ":"))
    )
    signals, scenario_inputs = build_signal_layer(snapshot, extras, sources, now, silent)
    signals["model_version"] = MODEL_VERSION
    regional = {}
    home_deaths = None
    conflict_levels: dict = {}
    ged_totals: dict = {}
    monthly_conflict: dict = {}
    if extras.get("region_index") is not None:
        from geointel.risk import popgrid as popgrid_mod
        from geointel.risk.regional import build_regional
        from geointel.risk.regions import simplified_geojson

        grid = popgrid_mod.load(_cache_dirs()[0] / popgrid_mod.FILE)
        print(f"[regional] population grid: {'GHSL' if grid else 'missing, cities used'}")
        ged_payload = extras.get("ged")
        if ged_payload:
            from geointel.risk.sources import ucdp_ged

            cache_out = _cache_dirs()[1]
            cache_out.mkdir(parents=True, exist_ok=True)
            (cache_out / "ged_cells.json").write_text(
                json.dumps(
                    {
                        "ged_url": ged_payload.get("ged_url"),
                        "version": ged_payload.get("version"),
                        "annual": ged_payload.get("annual", []),
                        "monthly_table": ged_payload.get("monthly_table") or {},
                    },
                    separators=(",", ":"),
                )
            )
            ged_rows = ucdp_ged.mark_sea(
                [*ged_payload.get("annual", []), *ged_payload.get("candidate", [])],
                extras["region_index"].at_sea,
            )
            conflict_levels = ucdp_ged.region_levels(
                ged_rows,
                extras["region_index"].locate,
                now.date(),
                grid.regions if grid else None,
            )
            ged_totals = ucdp_ged.country_totals(ged_rows, now.date())
            at_sea = {c: round(v["sea_12m"]) for c, v in ged_totals.items() if v["sea_12m"] >= 5}
            print(f"[ged] deaths at sea in 12 months, not counted at home: {at_sea or 'none'}")
            if ged_payload.get("monthly_table"):
                monthly_conflict = ucdp_ged.monthly_forecast(
                    ged_payload["monthly_table"],
                    [*ged_payload.get("annual", []), *ged_payload.get("candidate", [])],
                    now.date(),
                )
                print(f"[monthly] conflict model for {len(monthly_conflict)} countries")
            home_deaths = {
                code: float(sum(r.get("deaths_12m", 0) for r in regions.values()))
                for code, regions in conflict_levels.items()
            }
            print(
                f"[regional] conflict regions: "
                f"{sum(len(v) for v in conflict_levels.values())} in {len(conflict_levels)} "
                f"countries; level 5: "
                + ", ".join(
                    f"{c}:{sum(1 for x in v.values() if x['level'] == 5)}"
                    for c, v in sorted(conflict_levels.items())
                    if any(x["level"] == 5 for x in v.values())
                )[:400]
            )
        regional = build_regional(
            extras["region_index"],
            hazard_events,
            extras.get("hazard_alerts"),
            extras.get("cities"),
            extras.get("volcanoes"),
            now.year - 1,
            conflict_levels,
            grid,
        )
        (args.out.parent / "regional.json").write_text(
            json.dumps(
                {
                    "generated_at": now.isoformat(),
                    "model_version": MODEL_VERSION,
                    "countries": regional,
                },
                ensure_ascii=False,
                separators=(",", ":"),
            )
        )
        shapes = args.out.parent / "regions"
        shapes.mkdir(exist_ok=True)
        for code in regional:
            (shapes / f"{code}.json").write_text(
                json.dumps(
                    simplified_geojson(extras["region_index"], code),
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
            )
        print(
            f"[regional] countries={len(regional)} with population="
            f"{sum(1 for c in regional.values() if c['population_known'])} "
            f"alerts={sum(1 for c in regional.values() if c['level_max'] > 1)}"
        )
        for code in ("USA", "JPN", "IDN", "PHL", "ITA", "CHL"):
            c = regional.get(code)
            if c:
                print(
                    f"[regional] {code}: median {c['level_median']} max {c['level_max']} "
                    + "; ".join(
                        f"{h}: " + ", ".join(f"{r['code']}={r['p_year']}" for r in v["regions"][:3])
                        for h, v in list(c["hazards"].items())[:3]
                    )
                )
    from geointel.risk.danger import apply_danger

    # Conflict intensity: the latest UCDP yearly release, raised to war (2) where GED shows
    # 1,000+ state-based deaths in the last 12 months, so a war that flared up this year is not
    # read as minor (Fable round 7, #3). Deaths on the territory count all events, including
    # those located only to the country.
    intensity = {k: dict(v) for k, v in (extras.get("war_intensity") or {}).items()}
    for code, total in ged_totals.items():
        if total.get("state_12m", 0) >= 1000:
            for kind in ("internal", "interstate"):
                intensity.setdefault(code, {})[kind] = 2
        elif total.get("state_12m", 0) >= 25:
            for kind in ("internal", "interstate"):
                intensity.setdefault(code, {}).setdefault(kind, 1)
    if ged_totals:
        home_deaths = {code: float(t.get("deaths_12m", 0)) for code, t in ged_totals.items()}
    # 1.22.1: the monthly model (adopted on the time machine on 1 December 2026) answers its
    # own question, "at least one death in state-based fighting in the country this month",
    # internal or interstate, so it is published on its own line, not as the 1-month number of
    # internal conflict onset (1.22.0 put it there: Ukraine read "internal conflict will start
    # within a month: 98%"). The old 1-month split of the yearly number is withdrawn.
    for country in snapshot.get("countries", []):
        forecast = monthly_conflict.get(country["iso3"])
        risk = (country.get("risks") or {}).get("internal_armed_conflict")
        if forecast and risk:
            country["monthly_conflict"] = forecast
            hidden = risk.setdefault("hidden_horizons", [])
            if "1m" not in hidden:
                hidden.append("1m")
    other_deaths = (
        {
            c: max(t.get("deaths_12m", 0.0) - t.get("state_12m", 0.0), 0.0)
            for c, t in ged_totals.items()
        }
        if ged_totals
        else None
    )
    fresh = {c: float(t.get("state_12m", 0.0)) for c, t in ged_totals.items()}
    histogram = apply_danger(
        snapshot,
        signals,
        intensity,
        regional,
        home_deaths,
        other_deaths,
        fresh or None,
    )
    prev_signals_path = args.raw_dir.parent / "previous-signals.json"
    previous_signals = _load(prev_signals_path)
    previous_signals = previous_signals if isinstance(previous_signals, dict) else {}
    causes = source_gaps.mark_levels(
        signals, previous_signals, silent, previous_signals.get("model_version") == MODEL_VERSION
    )
    print(f"[danger] map colours that changed, with the cause: {causes or 'none'}")
    raised = {
        code: x["deaths"]
        for code, entry in signals["countries"].items()
        for x in (entry.get("danger") or {}).get("drivers", [])
        if x["risk"] == "fresh_fighting"
    }
    print(f"[danger] fresh fighting at home (deaths in 12 months): {raised or 'none'}")
    print(f"[danger] levels: {histogram}")
    # Share of a country's conflict deaths (12 months) that UCDP locates only to the country:
    # they are in no region, so regional levels may be too low (Ukraine ~90% in Nov 2026).
    for code, total in ged_totals.items():
        d = signals["countries"].get(code, {}).get("danger")
        if d and d.get("regional") and total.get("deaths_12m", 0) >= 25:
            d["regional"]["unplaced_share"] = round(total["imprecise"] / total["deaths_12m"], 3)
    for code in ("RUS", "UKR", "USA", "IND", "SDN", "NOR", "ISR", "MEX"):
        d = signals["countries"].get(code, {}).get("danger")
        if d:
            print(
                f"[danger] {code}: {d['level']} (model {d['model_level']}, "
                f"MFA {d['ministry_median']}) "
                + ", ".join(f"{x['risk']}:{x['level']}" for x in d["drivers"][:4])
            )
    from geointel.risk import anomalies

    findings = anomalies.check(
        snapshot,
        signals,
        previous,
        json.loads(prev_signals_path.read_text()) if prev_signals_path.is_file() else None,
        extras.get("regimes"),
        conflict_levels,
        ged_totals,
    )
    from geointel.risk import source_checks

    manifest_now = _load(args.raw_dir / "manifest.json")
    manifest_before = _load(args.raw_dir.parent / "previous-manifest.json")
    checks = source_checks.check(
        snapshot,
        manifest_now if isinstance(manifest_now, dict) else {},
        manifest_before if isinstance(manifest_before, dict) else None,
    )
    signals["source_checks"] = checks
    for key, item in checks.items():
        for problem in item["problems"]:
            findings.append(
                {"kind": "source_failed", "ru": f"{key}: {problem}", "en": f"{key}: {problem}"}
            )
    print(f"[sources] checks: {checks or 'all fine'}")
    signals["anomalies"] = {
        "generated_at": now.isoformat(),
        "summary": anomalies.summary(findings),
        "items": findings[:200],
    }
    print(f"[anomalies] {anomalies.summary(findings)}")
    for item in findings[:40]:
        print(f"[anomalies] {item['kind']} {item.get('iso3', '')}: {item['en']}")
    (args.out.parent / "signals.json").write_text(
        json.dumps(signals, ensure_ascii=False, separators=(",", ":"))
    )
    (args.out.parent / "backtest.json").write_text(
        json.dumps(backtest.run(), ensure_ascii=False, separators=(",", ":"))
    )
    scenarios = build_scenarios(
        dyads=extras.get("dyads"),
        last_conflict_year=extras.get("ucdp_last_year"),
        active_interstate=extras.get("active_interstate", set()),
        markets=extras.get("markets"),
        milex=extras.get("milex", {}),
        gpr=extras.get("gpr", {}),
        generated_at=now,
        **scenario_inputs,
    )
    for item in scenarios["scenarios"]:
        horizons = " ".join(f"{h}={v['p']:.3f}" for h, v in item["horizons"].items())
        parts = " ".join(f"{c['kind']}={c['annual']:.3f}" for c in item["components"])
        print(
            f"[scenario] {item['key']} {horizons} | {parts} | x{item['indicator_factor']} "
            f"| market={item['market_status']}"
        )
        print(
            "[scenario]   signs: "
            + ", ".join(f"{i['key']}x{i['lr']}" for i in item["indicators"] if i.get("lr"))
        )
        for component in item["components"]:
            if component["kind"] == "history":
                print(f"[scenario]   history: {component['detail_en'][:220]}")
        for candidate in item["market_candidates"]:
            print(
                f"[scenario]   candidate {candidate['p']:.3f} {candidate['end']} "
                f"${candidate['volume']:.0f} {candidate['question'][:100]}"
            )
    links = build_links(
        trade=extras.get("trade"),
        trade_year=extras.get("trade_year"),
        displacement=extras.get("displacement"),
        asylum=extras.get("asylum"),
        profiles=extras.get("profiles"),
        diaspora=extras.get("diaspora"),
        irregular=extras.get("irregular"),
        policy=extras.get("migration_policy"),
        universe=[c["iso3"] for c in snapshot["countries"]],
        sources=[
            s
            for s in sources
            if s["key"] in ("trade", "unhcr", "eurostat", "milex", "undesa", "irregular")
        ],
        generated_at=now,
    )
    for code, value in (extras.get("milex") or {}).items():
        links["countries"].setdefault(code, {})["milex"] = value
    from geointel.risk.network import apply_network
    from geointel.risk.scenarios import CATALOGUE as SCENARIO_CATALOGUE

    apply_network(scenarios, SCENARIO_CATALOGUE, links)
    for item in scenarios["scenarios"]:
        top = ", ".join(
            f"{n['iso3']}:{n['involve']:.2f}/{n['econ']:.2f}" for n in item.get("network", [])[:6]
        )
        print(f"[network] {item['key']}: {top}")
    scenarios["model_version"] = MODEL_VERSION
    from geointel.risk.scenarios import consistency as scenario_consistency

    scenarios["consistency"] = scenario_consistency(scenarios["scenarios"])
    print(f"[scenarios] consistency problems: {scenarios['consistency'] or 'none'}")
    (args.out.parent / "scenarios.json").write_text(
        json.dumps(scenarios, ensure_ascii=False, separators=(",", ":"))
    )
    # Daily invariants on what is published (Fable round 7, 3.4): into signals.json and the
    # oddity list, which reaches the owner's Telegram digest.
    from geointel.risk import invariants

    before = _load(prev_signals_path)
    checks_inv = invariants.check(
        snapshot, signals, scenarios, before if isinstance(before, dict) else None
    )
    signals["invariants"] = checks_inv
    broken = invariants.findings(checks_inv)
    jump = next(r for r in checks_inv if r["key"] == "level_jump")
    print(f"[levels] {jump['note']}: {invariants.moved_levels(signals, before) or 'none'}")
    if broken:
        signals["anomalies"]["items"] = (broken + signals["anomalies"]["items"])[:200]
        signals["anomalies"]["summary"] = anomalies.summary(signals["anomalies"]["items"])
    print(
        f"[invariants] {[(r['key'], r['count']) for r in checks_inv if not r['ok']] or 'all hold'}"
    )
    # Published files carry only the numbers the site shows (owner's decision 2026-11-29 on
    # Fable round 7, #1). The full model output goes to internal/ for the forward check.
    from geointel.risk.snapshot import public_signals, public_snapshot

    internal = args.out.parent / "internal"
    internal.mkdir(parents=True, exist_ok=True)
    (internal / "risk-full.json").write_text(
        json.dumps(snapshot, ensure_ascii=False, separators=(",", ":"))
    )
    (internal / "signals-full.json").write_text(
        json.dumps(signals, ensure_ascii=False, separators=(",", ":"))
    )
    args.out.write_text(
        json.dumps(public_snapshot(snapshot), ensure_ascii=False, separators=(",", ":"))
    )
    (args.out.parent / "signals.json").write_text(
        json.dumps(public_signals(signals, snapshot), ensure_ascii=False, separators=(",", ":"))
    )
    (args.out.parent / "links.json").write_text(
        json.dumps(links, ensure_ascii=False, separators=(",", ":"))
    )
    print(
        f"[links] countries={len(links['countries'])} "
        f"trade={sum(1 for c in links['countries'].values() if 'trade' in c)} "
        f"migration={sum(1 for c in links['countries'].values() if 'migration' in c)}"
    )
    print(
        json.dumps(
            {
                "out": str(args.out),
                "available_types": available,
                "changes": len(snapshot["changes"]),
                "hazard_countries": len(details["countries"]),
                "sources": sources,
            },
            indent=2,
        )
    )
    return 0 if available >= args.min_available_types else 1


if __name__ == "__main__":
    sys.exit(main())
