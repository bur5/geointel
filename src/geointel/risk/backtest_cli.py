"""``python -m geointel.risk backtest-base``: download the histories the base model uses and
run the time machine (docs/backtest-rules.md). Data loading lives here, never in
``backtest_base`` (the model side reads only what it is given)."""

import json
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path

SOURCES = "ucdp_acd,ucdp_term,coups,protests,usgs,tsunami,worldbank,fts,regimes"


def _experiment_data(raw_dir: Path) -> tuple[dict, dict, dict, list, list]:
    """GED country-year deaths (experiment B) and strategic rivalries (experiment C).
    Failures leave the experiment out; they never stop the run."""
    import httpx

    from geointel.risk import backtest_series
    from geointel.risk.sources import rivalries, ucdp_ged

    violence: dict = {}
    rivals: dict = {}
    monthly: dict = {}
    cells: list = []
    fights: list = []
    with httpx.Client(timeout=120, follow_redirects=True) as client:
        try:
            urls = ucdp_ged.links(client.get(ucdp_ged.DOWNLOADS).text)
            text = ucdp_ged.read_zip_csv(client.get(urls["ged"]).content)
            violence = ucdp_ged.country_year(text)
            monthly = ucdp_ged.country_month_state(text)
            cells = ucdp_ged.cells(text, 1989)
            fights = backtest_series.from_ged_csv(text)
            print(f"[backtest] GED country-years: {len(violence)} countries from {urls['ged']}")
        except Exception as exc:  # noqa: BLE001
            print(f"[backtest] GED for experiment B failed: {type(exc).__name__} {exc}")
        try:
            for name, url in (("riv.rda", rivalries.DATA), ("states.rda", rivalries.STATES)):
                (raw_dir / name).write_bytes(client.get(url).content)
            rivals = rivalries.load(str(raw_dir / "riv.rda"), str(raw_dir / "states.rda"))
            print(f"[backtest] rivalries: {len(rivals)} countries")
        except Exception as exc:  # noqa: BLE001
            print(f"[backtest] rivalries for experiment C failed: {type(exc).__name__} {exc}")
    return violence, rivals, monthly, cells, fights


def _event_series(fights: list) -> dict | None:
    """Do strikes come in series (month and year after an event)? Tuning and validation only;
    the official file here overrides the incomplete copy the rule was first run on."""
    from geointel.risk import backtest_series

    if not fights:
        return None
    result = backtest_series.check(backtest_series.units(fights), 2020 * 12 + 11)
    for name in backtest_series.PERIODS:
        part = result[name]
        print(
            f"[backtest] event series {name}: rows={part['rows_month']} units={part['units']} "
            f"month skill={part['month_skill']} year skill={part['year_skill']} "
            f"observed/expected even={part['month']['even']['observed_to_expected']} "
            f"{result['chosen']}={part['month'][result['chosen']]['observed_to_expected']}"
        )
    print(f"[backtest] event series decision: {result['decision']}")
    print(f"[backtest] event series parameters (series.TABLE): {result['parameters']}")
    return result


def _regional(cells: list, periods: dict) -> tuple[dict, dict]:
    """Regional check (backtest_regional): Natural Earth regions and the GHSL population
    grid from the published cache. Failures leave the check out."""
    import httpx

    from geointel.risk import backtest_regional
    from geointel.risk.popgrid import PopGrid
    from geointel.risk.regions import URL, RegionIndex, region_list

    grid_url = "https://raw.githubusercontent.com/bur5/geointel/risk-data/cache/popgrid.json"
    try:
        with httpx.Client(timeout=180, follow_redirects=True) as client:
            index = RegionIndex.from_bytes(client.get(URL).content)
            grid = PopGrid(client.get(grid_url).json())
        regions = {iso3: [r["code"] for r in region_list(index, iso3)] for iso3 in index.by_country}
        deaths = backtest_regional.region_years(cells, index.locate, range(1989, 2026))
        print(
            f"[backtest] regional: {len(regions)} countries, {len(deaths)} region-years with deaths"
        )
        vs_rule = backtest_regional.against_last_year(deaths, regions, grid.regions, periods)
        print(f"[backtest] regional levels vs 'fighting last year': {vs_rule}")
        return backtest_regional.check(deaths, regions, grid.regions, periods), vs_rule
    except Exception as exc:  # noqa: BLE001
        print(f"[backtest] regional check failed: {type(exc).__name__} {exc}")
        return {}, {}


def _fresh_fighting(cells: list, first_years: dict) -> dict | None:
    """Fresh fighting at home on tuning and validation, events at sea left out."""
    import httpx

    from geointel.risk import backtest_base, backtest_danger
    from geointel.risk.regions import URL, RegionIndex
    from geointel.risk.sources import ucdp_ged

    if not cells:
        return None
    try:
        with httpx.Client(timeout=180, follow_redirects=True) as client:
            index = RegionIndex.from_bytes(client.get(URL).content)
    except Exception as exc:  # noqa: BLE001
        print(f"[backtest] fresh fighting failed: {type(exc).__name__} {exc}")
        return None
    rows = ucdp_ged.mark_sea(cells, index.at_sea)
    sea: dict[str, float] = {}
    for r in rows:
        if r.get("sea"):
            sea[r["iso3"]] = sea.get(r["iso3"], 0.0) + r["deaths"]
    top = dict(sorted(sea.items(), key=lambda x: -x[1])[:15])
    print(f"[backtest] deaths at sea since 1989 (not at home): {top}")
    periods = {k: v for k, v in backtest_base.PERIODS.items() if k != "holdout"}
    result = backtest_danger.check_fresh_fighting(
        ucdp_ged.home_state_months(rows), first_years, periods
    )
    print(f"[backtest] fresh fighting: {result}")
    return result


def _months(
    raw_dir: Path, manifest: dict, histories: dict, events: list, ged_monthly: dict
) -> dict:
    """Event months per type for the monthly check: quakes and tsunami from the dated
    catalogues, coups from the Cline Center file, conflict onset months from GED."""
    from geointel.risk.sources import coups, ucdp_ged
    from geointel.risk.taxonomy import EventType

    months: dict = {}
    for code, key in (("EQ", EventType.MAJOR_EARTHQUAKE), ("TS", EventType.TSUNAMI)):
        by: dict = {}
        for e in events:
            if (
                e.get("hazard") == code
                and e.get("source") in ("usgs", "ncei")
                and e.get("year")
                and e.get("month")
            ):
                for iso3 in e.get("countries") or []:
                    by.setdefault(iso3, set()).add((int(e["year"]), int(e["month"])))
        if by:
            months[key] = by
    info = manifest.get("coups") or {}
    if info.get("status") == "ok":
        text = (raw_dir / info["file"]).read_bytes().decode("utf-8", errors="replace")
        by = coups.cline_months(text)
        if by:
            months[EventType.COUP_ATTEMPT] = by
    internal = histories.get(EventType.INTERNAL_ARMED_CONFLICT)
    if internal is not None and ged_monthly:
        onset_years = {
            iso3: {y for y in ys if (y - 1) not in ys}
            for iso3, ys in internal.years_with_event.items()
        }
        months[EventType.INTERNAL_ARMED_CONFLICT] = ucdp_ged.onset_months(ged_monthly, onset_years)
    print(
        "[backtest] monthly event sets:",
        {k.value: sum(map(len, v.values())) for k, v in months.items()},
    )
    return months


def _mfa_history() -> dict:
    """Archived ministry levels (cache/mfa_history.json on risk-data); empty if missing."""
    import httpx

    url = "https://raw.githubusercontent.com/bur5/geointel/risk-data/cache/mfa_history.json"
    try:
        payload = httpx.get(url, timeout=120, follow_redirects=True).json()
    except Exception as exc:  # noqa: BLE001
        print(f"[backtest] ministry archive not available: {type(exc).__name__}")
        return {}
    out = {k: payload.get(k) or {} for k in ("us", "uk") if payload.get(k)}
    print(f"[backtest] ministry archive: { {k: len(v) for k, v in out.items()} }")
    return out


MONTHLY_MODEL_FROM = "2026-12-01"  # first experiment of December (docs/backtest-rules.md)


def _monthly_model(ged_monthly: dict, histories: dict, first_years: dict) -> dict | None:
    """The monthly conflict model on tuning and validation, from 1 December 2026 on."""
    from geointel.risk import backtest_base, backtest_monthly
    from geointel.risk.taxonomy import EventType

    if not ged_monthly or datetime.now(UTC).date().isoformat() < MONTHLY_MODEL_FROM:
        return None
    periods = {k: v for k, v in backtest_base.PERIODS.items() if k != "holdout"}
    years = [y for lo, hi in periods.values() for y in range(lo, hi + 1)]
    site_yearly = {}
    internal = histories.get(EventType.INTERNAL_ARMED_CONFLICT)
    if internal is not None:
        records = backtest_base.run_type(
            EventType.INTERNAL_ARMED_CONFLICT,
            internal,
            first_years,
            True,
            years,
            None,
            {"lag": backtest_base.SITE_LAG},
        )
        site_yearly = {(r["iso3"], r["year"]): r["p"] for r in records}
    result = backtest_monthly.check(ged_monthly, first_years, periods, site_yearly)
    result["decision"] = backtest_monthly.decision(result)
    for name, part in result.items():
        if isinstance(part, dict) and "months" in part:
            print(
                f"[backtest] monthly model {name}: months={part['months']} "
                f"events={part['events']} obs/exp={part['observed_to_expected']} "
                f"vs year state={part['bss_vs_year_state']} "
                f"vs month state world={part['bss_vs_month_state_world']} "
                f"vs site split={part.get('bss_vs_site_split')} by state={part['by_state']}"
            )
    print(f"[backtest] monthly model decision: {result['decision']}")
    return result


def _danger_broad(violence: dict, histories: dict, first_years: dict) -> dict | None:
    """Experiment D: the country level against 25+ deaths of any type (from 1 December)."""
    from geointel.risk import backtest_base, backtest_danger

    if not violence or datetime.now(UTC).date().isoformat() < MONTHLY_MODEL_FROM:
        return None
    periods = {k: v for k, v in backtest_base.PERIODS.items() if k != "holdout"}
    years = [y for lo, hi in periods.values() for y in range(lo, hi + 1)]
    records = {
        key: backtest_base.run_type(
            key, h, first_years, True, years, None, {"lag": backtest_base.SITE_LAG}
        )
        for key, h in histories.items()
        if key in backtest_base.CLASS_A and h is not None
    }
    result = backtest_danger.check(records, violence, periods, backtest_base.SITE_LAG)
    for name in periods:
        part = result.get(name) or {}
        print(
            f"[backtest] danger vs any violence {name}: violations={part.get('order_violations')} "
            f"events at 1-2={part.get('share_of_events_at_1_2')} "
            f"minor internal at 2={part.get('minor_internal_at_2')} "
            + "; ".join(
                f"L{k} {v['events']}/{v['n']}={v['rate']}"
                for k, v in (part.get("levels") or {}).items()
            )
        )
    print(f"[backtest] danger vs any violence decision: {result['decision']}")
    rule_a = backtest_danger.check_rule_a(records, violence, periods, backtest_base.SITE_LAG)
    for attempt in rule_a["tried"]:
        print(
            f"[backtest] rule (a) steps={attempt['steps']} rising={attempt['rising']} "
            + " | ".join(
                f"{name}: "
                + "; ".join(
                    f"L{k} {v['events']}/{v['n']}={v['rate']}"
                    for k, v in (attempt[name].get("levels") or {}).items()
                )
                for name in periods
            )
        )
    print(f"[backtest] rule (a) adopted={rule_a['adopted']} steps={rule_a['steps']}")
    result["rule_a"] = rule_a
    return result


def _group_labels(histories: dict, first_years: dict, regime_series: dict) -> dict:
    """Does "elevated" (2x the mean) hold on history for coups and economic crises?"""
    from geointel.risk import backtest_base, backtest_danger
    from geointel.risk.taxonomy import EventType

    periods = {k: v for k, v in backtest_base.PERIODS.items() if k != "holdout"}
    years = [y for lo, hi in periods.values() for y in range(lo, hi + 1)]
    records = {
        key: backtest_base.run_type(key, h, first_years, False, years, regime_series or None)
        for key, h in histories.items()
        if key in (EventType.COUP_ATTEMPT, EventType.ECONOMIC_CRISIS) and h is not None
    }
    result = backtest_danger.group_label_check(records, periods)
    print(f"[backtest] group labels: {result}")
    return result


def _views_comparison(ged_monthly: dict, first_years: dict) -> dict | None:
    """GeoIntel's monthly model against the ViEWS archive, 2022-2025 (holdout job only)."""
    import httpx

    from geointel.risk import backtest_views

    try:
        with httpx.Client(follow_redirects=True) as client:
            views = backtest_views.fetch_archive(client)
        print(f"[backtest] ViEWS archive: {len(views)} country-months")
        result = backtest_views.compare(ged_monthly, first_years, views)
    except Exception as exc:  # noqa: BLE001
        print(f"[backtest] ViEWS comparison failed: {type(exc).__name__} {exc}")
        return None
    print(f"[backtest] ViEWS comparison: {result}")
    return result


def run(out: Path, raw_dir: Path) -> int:
    from geointel.risk import MODEL_VERSION, backtest_base
    from geointel.risk.__main__ import load_histories
    from geointel.risk.countries import universe
    from geointel.risk.fetch import fetch_all
    from geointel.risk.sources import outlook
    from geointel.risk.taxonomy import EVENT_TYPES

    os.environ["GEOINTEL_SOURCES"] = SOURCES
    manifest = fetch_all(raw_dir)
    print("[backtest] fetched:", {k: v["status"] for k, v in manifest.items()})
    year = datetime.now(UTC).year
    histories, _sources, hazard_events = load_histories(raw_dir, year, {})
    wanted = {k: h for k, h in histories.items() if k in backtest_base.LAG and h is not None}
    regime_series = {}
    regimes = manifest.get("regimes") or {}
    if regimes.get("status") == "ok":
        regime_series = outlook.owid_regime_series((raw_dir / regimes["file"]).read_text())
    persistent = {spec.key: spec.persistent_state for spec in EVENT_TYPES}
    first_years = {c.iso3: c.first_year for c in universe()}
    holdout = os.environ.get("GEOINTEL_HOLDOUT_APPROVED") == "1"
    termination = {}
    term = manifest.get("ucdp_term") or {}
    if term.get("status") == "ok":
        from geointel.risk.sources import ucdp_term

        termination = ucdp_term.episodes((raw_dir / term["file"]).read_text("utf-8-sig"))
        print(f"[backtest] conflict endings: {len(termination)} countries, {term.get('version')}")
    violence, rivals, ged_monthly, ged_cells, fights = _experiment_data(raw_dir)
    months = _months(raw_dir, manifest, wanted, hazard_events, ged_monthly)
    mfa = _mfa_history()
    result = backtest_base.run(
        wanted,
        first_years,
        persistent,
        regime_series,
        holdout,
        termination,
        violence,
        rivals,
        months,
        mfa,
    )
    try:
        commit = subprocess.run(
            ["git", "rev-parse", "HEAD"], capture_output=True, text=True, check=False
        ).stdout.strip()
    except OSError:
        commit = ""
    result["monthly_model"] = _monthly_model(ged_monthly, wanted, first_years)
    result["danger_broad"] = _danger_broad(violence, wanted, first_years)
    result["fresh_fighting"] = _fresh_fighting(ged_cells, first_years)
    result["event_series"] = _event_series(fights)
    result["group_labels"] = _group_labels(wanted, first_years, regime_series)
    if holdout:
        result["views_comparison"] = _views_comparison(ged_monthly, first_years)
    result["regional"], result["regional_vs_last_year"] = _regional(
        ged_cells, {k: v for k, v in backtest_base.PERIODS.items() if k != "holdout"}
    )
    result.update(
        {
            "schema": "geointel-backtest-base-v1",
            "generated_at": datetime.now(UTC).isoformat(),
            "model_version": MODEL_VERSION,
            "commit": commit,
            "holdout_opened": holdout,
            "sources": {k: v.get("version") for k, v in manifest.items()},
        }
    )
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False))
    for key, item in result["types"].items():
        for period, states in item["periods"].items():
            for state, s in states.items():
                print(
                    f"[backtest] {key} {period} {state}: n={s['n']} events={s['events']} "
                    f"brier={s['brier']} BSS vs reference={s.get('bss_vs_base')} "
                    f"vs world={s['bss_vs_world']} vs last year={s['bss_vs_last_year']}"
                )
    for label, periods in (result.get("coup_variants") or {}).items():
        for period, s in periods.items():
            print(
                f"[backtest] coups [{label}] {period}: BSS vs world={s['bss_vs_world']} "
                f"brier={s['brier']} log={s['log_score']} auc_pr={s['auc_pr']}"
            )
    for label, periods in (result.get("conflict_variants") or {}).items():
        for period, states in periods.items():
            for state, s in states.items():
                print(
                    f"[backtest] conflict [{label}] {period} {state}: n={s['n']} "
                    f"events={s['events']} brier={s['brier']} log={s['log_score']}"
                )
    for label, periods in (result.get("termination_variants") or {}).items():
        for period, s in periods.items():
            print(
                f"[backtest] onset [{label}] {period}: n={s['n']} events={s['events']} "
                f"BSS vs world={s['bss_vs_world']} brier={s['brier']} log={s['log_score']}"
            )
    exps = result.get("experiments") or {}
    for key, periods in (exps.get("site_lag") or {}).items():
        for period, states in periods.items():
            for state, s in states.items():
                print(
                    f"[backtest] site-lag {key} {period} {state}: n={s['n']} events={s['events']} "
                    f"brier={s['brier']} BSS vs reference={s.get('bss_vs_base')}"
                )
    for key, periods in (exps.get("site_lag_onsets") or {}).items():
        for period, items in periods.items():
            print(
                f"[backtest] site-lag onsets {key} {period}: {len(items)}, repeats "
                f"{sum(1 for x in items if x['repeat'])}"
            )
    for name in ("A_continuation_world", "B_subthreshold_violence", "C_rivalries"):
        for period, r in (exps.get(name) or {}).items():
            print(
                f"[backtest] experiment {name} {period}: current brier={r['current']['brier']} "
                f"vs ref={r['current'].get('bss_vs_base')}; variant brier={r['variant']['brier']} "
                f"vs ref={r['variant'].get('bss_vs_base')}; variant vs current="
                f"{r['variant_vs_current']}"
            )
    for label in ("monthly", "monthly_clustered"):
        for key, periods in (result.get(label) or {}).items():
            for period, m in periods.items():
                print(
                    f"[backtest] {label} {key} {period}: months={m['months']} events={m['events']} "
                    f"expected={m['expected']} obs/exp={m['observed_to_expected']} "
                    f"BSS vs reference={m['bss_vs_base']}"
                )
    for period, r in (result.get("regional") or {}).items():
        for rules, item in r.items():
            print(
                f"[backtest] regional {period} {rules}: violations={item['order_violations']} "
                + "; ".join(
                    f"L{lvl} {v['events']}/{v['n']}={v['rate']}"
                    for lvl, v in item["levels"].items()
                )
            )
    if result.get("mfa_rule"):
        print(f"[backtest] ministry rule: {result['mfa_rule']}")
    for period, d in result["danger"].items():
        print(
            f"[backtest] danger {period}: levels={d['levels']} violations="
            f"{d.get('order_violations')} bands={d.get('bands')}"
        )
        print(f"[backtest] danger {period} events at levels 1-2: {d.get('events_at_levels_1_2')}")
    for key, periods in (result.get("onset_lists") or {}).items():
        for period, items in periods.items():
            repeats = [f"{x['iso3']}{x['year']}" for x in items if x["repeat"]]
            print(
                f"[backtest] onsets {key} {period}: {len(items)}, repeats {len(repeats)}: "
                + " ".join(f"{x['iso3']}{x['year']}" for x in items)
            )
    return 0
