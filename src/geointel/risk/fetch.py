"""Download public datasets for the risk snapshot (run in CI, not in tests).

Every source is fetched independently; a failure is recorded in ``manifest.json`` and makes
only that source's event types unavailable.
"""

import json
import os
import time
from collections.abc import Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import httpx

from geointel.risk import last_good, regions
from geointel.risk.sources import (
    advisories,
    early,
    elections,
    exposure,
    fcdo,
    fts,
    gdacs,
    gdacs_tracks,
    gdelt,
    gpsjam,
    metaculus,
    migration,
    ncei_tsunami,
    newswire,
    outlook,
    polymarket,
    sentinel,
    trade,
    usgs,
    worldbank,
)

UCDP_ACD_VERSIONS = ("26.1", "25.1", "24.1")
COUPS_URLS = (
    "https://www.uky.edu/~clthyn2/coup_data/powell_thyne_coups_final.txt",
    "http://www.uky.edu/~clthyn2/coup_data/powell_thyne_coups_final.txt",
)
USER_AGENT = (
    "Mozilla/5.0 (compatible; GeoIntel-risk-snapshot/0.2; +https://github.com/bur5/geointel)"
)


def ucdp_acd_urls() -> list[tuple[str, str]]:
    override = os.environ.get("GEOINTEL_UCDP_ACD_URL")
    if override:
        return [(override, os.environ.get("GEOINTEL_UCDP_ACD_VERSION", "custom"))]
    return [
        (
            "https://ucdp.uu.se/downloads/ucdpprio/"
            f"ucdp-prio-acd-{version.replace('.', '')}-csv.zip",
            version,
        )
        for version in UCDP_ACD_VERSIONS
    ]


def _get(
    client: httpx.Client,
    url: str,
    retries: int = 2,
    timeout=httpx.USE_CLIENT_DEFAULT,
    backoff: Callable[[int], float] | None = None,
) -> httpx.Response:
    """GET with retries. ``backoff(attempt)`` gives the pause before the next attempt
    (default 2, 4, 6 s); ``timeout`` overrides the client's timeout for this request."""
    pause = backoff or (lambda attempt: 2 * (attempt + 1))
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            response = client.get(url, timeout=timeout)
            if response.status_code in (429, 502, 503, 504) and attempt < retries:
                time.sleep(pause(attempt))
                continue
            response.raise_for_status()
            return response
        except httpx.HTTPError as exc:
            last = exc
            if attempt < retries:
                time.sleep(pause(attempt))
    raise last or RuntimeError("request failed")


def _download_first(
    client: httpx.Client, candidates: list[tuple[str, str]]
) -> tuple[bytes, str, str]:
    errors = []
    for url, version in candidates:
        try:
            response = _get(client, url, retries=0)
            if response.content:
                return response.content, url, version
            errors.append(f"{url}: empty response")
        except Exception as exc:  # noqa: BLE001
            errors.append(f"{url}: {type(exc).__name__}: {str(exc)[:160]}")
    raise RuntimeError("; ".join(errors))


def _ucdp_term(client: httpx.Client) -> tuple[bytes, str, str]:
    from geointel.risk.sources import ucdp_term

    url = ucdp_term.pick_url(_get(client, ucdp_term.DOWNLOADS).text)
    if not url:
        raise RuntimeError("no Conflict Termination file on the UCDP downloads page")
    return _get(client, url).content, url, url.rsplit("_Conflict", 1)[0].rsplit("_v", 1)[-1]


def _event_id(feature: dict) -> str:
    return str((feature.get("properties") or {}).get("eventid"))


# GDACS (2026-12-10 audit, PR #214): the API once did not answer within the 720 s job limit
# and five hazard types vanished from the site for a day. Each request now has a short
# timeout and two retries with exponential backoff, and the fetch gives up after a few
# hazard-years in a row fail, so the job ends quickly and the last good snapshot is used
# (see ``gdacs_fallback``).
GDACS_TIMEOUT = httpx.Timeout(30.0, connect=10.0)
GDACS_RETRIES = 2
GDACS_BACKOFF_SECONDS = 3.0  # pauses 3 s, then 6 s
GDACS_MAX_FAILURES_IN_ROW = 3
GDACS_FALLBACK_MAX_DAYS = 3  # override with GEOINTEL_GDACS_FALLBACK_DAYS


def _gdacs_backoff(attempt: int) -> float:
    return GDACS_BACKOFF_SECONDS * 2**attempt


def _gdacs(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    # Past years do not change: they come from yesterday's file (published under cache/), and
    # only the last two years are fetched again. A full refetch took 3–6 minutes and timed out.
    recent_from = reference_year - 1
    cached = [
        f
        for f in (_read_cache("gdacs.json").get("features") or [])
        if str((f.get("properties") or {}).get("fromdate") or "")[:4].isdigit()
        and int(str(f["properties"]["fromdate"])[:4]) < recent_from
    ]
    features: list[dict] = list(cached)
    failures = []
    in_row = 0
    for hazard in gdacs.HAZARDS:
        first = recent_from if cached else gdacs.FIRST_YEAR[hazard]
        for year in range(max(first, gdacs.FIRST_YEAR[hazard]), reference_year + 1):
            seen: set = set()
            for page in range(1, 20):
                try:
                    response = _get(
                        client,
                        gdacs.page_url(hazard, year, page),
                        retries=GDACS_RETRIES,
                        timeout=GDACS_TIMEOUT,
                        backoff=_gdacs_backoff,
                    )
                except Exception as exc:  # noqa: BLE001
                    failures.append(f"{hazard} {year}: {type(exc).__name__}")
                    in_row += 1
                    if in_row >= GDACS_MAX_FAILURES_IN_ROW:
                        raise RuntimeError(
                            "GDACS is not answering: " + "; ".join(failures[-5:])
                        ) from exc
                    break
                in_row = 0
                if response.status_code == 204 or not response.content.strip():
                    break
                batch = response.json().get("features") or []
                ids = {_event_id(f) for f in batch}
                features.extend(f for f in batch if _event_id(f) not in seen)
                if len(batch) < 100 or not (ids - seen):
                    break
                seen |= ids
    if failures and len(features) == len(cached):
        raise RuntimeError("; ".join(failures[:5]))
    # The download time travels with the file, so a later run that falls back to it knows
    # how old it is.
    payload = {
        "features": features,
        "failures": failures,
        "retrieved_at": datetime.now(UTC).isoformat(),
    }
    return (
        json.dumps(payload).encode(),
        gdacs.API,
        f"{len(features)} features ({len(cached)} from cache)",
    )


GDACS_TRACKS_SECONDS = 330  # below the 420 s job limit, so partial results survive


def _gdacs_tracks(client: httpx.Client, events_file: Path) -> tuple[bytes, str, str]:
    """Wind zones of every cyclone in today's GDACS list. Cached storms are not fetched again
    unless GDACS added an episode; the first full download takes two or three daily runs, and
    until then countries with unknown storms have no regional list (gdacs_tracks.enough)."""
    features = json.loads(events_file.read_text()).get("features") or []
    ids = {k[0] for f in features if (k := gdacs_tracks.key(f))}
    cached = _read_cache("gdacs_tracks.json").get("storms") or {}
    storms = {k: v for k, v in cached.items() if k in ids}
    todo = gdacs_tracks.wanted(features, storms)
    deadline = time.monotonic() + GDACS_TRACKS_SECONDS
    new = failed = in_row = 0
    for event, episode in todo:
        if time.monotonic() > deadline or in_row >= GDACS_MAX_FAILURES_IN_ROW:
            break
        url = gdacs_tracks.geometry_url(event, episode)
        try:
            answer = _get(client, url, retries=1, timeout=GDACS_TIMEOUT).json()
            storms[event] = gdacs_tracks.compact(answer, episode)
            new, in_row = new + 1, 0
        except Exception as exc:  # noqa: BLE001 - an earlier episode, if any, stays in use
            failed, in_row = failed + 1, in_row + 1
            print(f"[gdacs] track {event}/{episode}: {type(exc).__name__}: {str(exc)[:120]}")
    if not storms:
        raise RuntimeError(f"no storm geometry ({failed} failed requests)")
    left = len(ids - set(storms))
    payload = {"storms": storms, "total": len(ids), "failed": failed}
    return (
        json.dumps(payload, separators=(",", ":")).encode(),
        gdacs_tracks.API,
        f"{len(storms)} of {len(ids)} storms ({new} new, {failed} failed, {left} still to load)",
    )


def _last_good_dir(raw_dir: Path | None = None) -> Path:
    """Where the last good downloads are kept (the workflow cache; see last_good.py)."""
    default = (raw_dir.parent if raw_dir else Path("data")) / "last-good"
    return Path(os.environ.get("GEOINTEL_LAST_GOOD_DIR") or default)


def gdacs_fallback_max_days() -> float:
    try:
        return float(os.environ.get("GEOINTEL_GDACS_FALLBACK_DAYS", GDACS_FALLBACK_MAX_DAYS))
    except ValueError:
        return GDACS_FALLBACK_MAX_DAYS


def _snapshot_time(payload: dict) -> datetime | None:
    """When the cached GDACS file was downloaded: its own stamp, else the last successful
    run recorded in freshness.json. Unknown age -> None (the file is then not used)."""
    stamp = payload.get("retrieved_at") or (
        (_read_cache("freshness.json").get("gdacs") or {}).get("last_ok")
    )
    try:
        when = datetime.fromisoformat(str(stamp))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=UTC)


def gdacs_fallback(error: str, now: datetime | None = None) -> tuple[bytes, dict]:
    """The last good GDACS snapshot (risk-data branch, cache/gdacs.json) when today's fetch
    failed. Used only if it is at most ``gdacs_fallback_max_days()`` old; otherwise raises,
    and the hazard types stay unavailable (never shown as zero).

    Returns the payload (marked with ``fallback``) and the manifest fields."""
    now = now or datetime.now(UTC)
    payload = _read_cache("gdacs.json")
    if not payload.get("features"):
        raise RuntimeError("no earlier GDACS snapshot in the cache")
    # A snapshot that was itself a fallback keeps its original download time.
    when = _snapshot_time(payload)
    if when is None:
        raise RuntimeError("earlier GDACS snapshot has no date; not used")
    age = (now - when).total_seconds() / 86400
    limit = gdacs_fallback_max_days()
    if age > limit:
        raise RuntimeError(
            f"earlier GDACS snapshot of {when.date().isoformat()} is {age:.1f} days old "
            f"(limit {limit:g}); not used"
        )
    day = when.date().isoformat()
    fallback = {
        "as_of": when.isoformat(),
        "age_days": round(age, 1),
        "max_days": limit,
        "reason": error[:300],
        "note_ru": f"данные за {day}, источник временно недоступен",
        "note_en": f"data as of {day}, source temporarily unavailable",
    }
    payload = {**payload, "retrieved_at": when.isoformat(), "fallback": fallback}
    fields = {
        "url": gdacs.API,
        "version": f"snapshot of {day} ({len(payload['features'])} features; source unavailable)",
        "retrieved_at": when.isoformat(),
        "fallback": fallback,
    }
    return json.dumps(payload).encode(), fields


def _ncei(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    items: list[dict] = []
    page, total = 1, 1
    while page <= total and page <= 50:
        data = _get(client, ncei_tsunami.page_url(page)).json()
        items.extend(data.get("items") or [])
        total = int(data.get("totalPages") or 1)
        page += 1
    return json.dumps(items).encode(), ncei_tsunami.API, f"{len(items)} events"


def _worldbank(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    payload = {
        indicator: _get(client, worldbank.url(indicator, reference_year)).json()
        for indicator in (worldbank.GDP_GROWTH, worldbank.INFLATION)
    }
    return json.dumps(payload).encode(), "https://api.worldbank.org/v2", "WDI"


def _fts(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    payload = {
        year: _get(client, fts.url(year)).json()
        for year in range(fts.START_YEAR, reference_year + 1)
    }
    return json.dumps(payload).encode(), "https://api.hpc.tools/v1/public/plan/year", "FTS"


def _advisories(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    data = _get(client, advisories.URL).json()
    version = f"{len(data)} advisories"
    absent = advisories.missing(advisories.parse(data)[0])
    if absent:
        # Countries the API does not give a level for (Mexico, 24 December 2026) are read from
        # the public summary table; what is still absent stays "no data" and is reported.
        try:
            rows = advisories.table_items(_get(client, advisories.TABLE_URL).text, absent)
        except Exception as exc:  # noqa: BLE001 - the API alone is still useful
            rows = []
            print(f"[advisories] summary table failed: {type(exc).__name__}: {str(exc)[:160]}")
        data = [*data, *rows]
        absent = advisories.missing(advisories.parse(data)[0])
        version += f" + {len(rows)} from the summary table"
        print(f"[advisories] {len(rows)} from the summary table; still absent: {absent or 'none'}")
    return json.dumps(data).encode(), advisories.URL, version


def _exposure(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    payload = {
        code: _get(client, exposure.url(code, reference_year)).json()
        for code in exposure.INDICATORS.values()
    }
    return json.dumps(payload).encode(), "https://api.worldbank.org/v2", "WDI structure"


def _imf(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    payload = {
        code: _get(client, outlook.imf_url(code)).json() for code in outlook.IMF_INDICATORS.values()
    }
    return json.dumps(payload).encode(), "https://www.imf.org/external/datamapper/api/v1", "WEO"


def _vdem(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    return _download_first(client, [(outlook.owid_url(slug), slug) for slug in outlook.VDEM_SLUGS])


def _regimes(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    url = outlook.owid_url(outlook.REGIME_SLUG)
    return _get(client, url).content, url, outlook.REGIME_SLUG


def _geonames(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import geonames

    return _get(client, geonames.URL).content, geonames.URL, "cities15000"


def _gvp(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import gvp

    response = client.get(gvp.URL, timeout=120)
    response.raise_for_status()
    count = len(response.json().get("features") or [])
    return response.content, gvp.URL, f"{count} volcanoes"


GERMAN_TEXTS_SECONDS = 330  # from the start of the job, below its 420 s limit
GERMAN_TEXT_TIMEOUT = httpx.Timeout(20.0, connect=10.0)
GERMAN_MAX_FAILURES_IN_ROW = 5
GERMAN_PAUSE_SECONDS = 0.2  # between pages: about 180 of them on the first run
GERMAN_REST_SECONDS = 30.0  # once, after several failures in a row (the server may limit us)


def _german_texts(
    client: httpx.Client, listing: dict, earlier: dict, now: datetime, deadline: float
) -> tuple[dict, str]:
    """Texts of Germany's country pages and a note for the log. Only pages whose date changed in
    the list are downloaded: all of them on the first run, a few a day later. What is left is
    loaded by the next run; until then a country without a flag has no German level."""
    from geointel.risk.sources import advisories_extra as ax

    texts = dict(earlier)
    todo = ax.german_texts_to_read(listing, texts)
    new = failed = in_row = 0
    rested = False
    for key, modified in todo:
        if in_row >= GERMAN_MAX_FAILURES_IN_ROW and not rested:
            time.sleep(GERMAN_REST_SECONDS)
            rested, in_row = True, 0
        if time.monotonic() > deadline or in_row >= GERMAN_MAX_FAILURES_IN_ROW:
            break
        time.sleep(GERMAN_PAUSE_SECONDS)
        try:
            url = ax.german_text_url(key, modified)
            answer = _get(client, url, retries=1, timeout=GERMAN_TEXT_TIMEOUT).json()
            text = ax.german_text(answer, key)
            if text["modified"] < modified:
                raise ValueError("an earlier version of the page")
            texts[key] = text
            new, in_row = new + 1, 0
        except Exception as exc:  # noqa: BLE001 - this country keeps its earlier text or has none
            failed, in_row = failed + 1, in_row + 1
            print(f"[advisories] de {key}: {type(exc).__name__}: {str(exc)[:120]}")
    texts = ax.usable_german_texts(listing, texts, now, last_good.MAX_AGE_DAYS["advisories_extra"])
    left = len(ax.german_texts_to_read(listing, texts))
    note = f"{len(texts)} texts ({new} new, {failed} failed, {left} still to load)"
    print(f"[advisories] de: {note}", flush=True)
    return texts, note


def _advisories_extra(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import advisories_extra as ax

    now, deadline = datetime.now(UTC), time.monotonic() + GERMAN_TEXTS_SECONDS
    result, errors, as_of = {}, {}, {}
    for key, url in (("ca", ax.CANADA_URL), ("de", ax.GERMANY_URL)):
        try:
            answer = _get(client, url).json()
            if not ax.answered(key, answer):
                raise ValueError("an answer without the list of countries")
            result[key] = answer
            as_of[key] = now.isoformat()
        except Exception as exc:  # noqa: BLE001 - one ministry failing is not fatal
            errors[key] = f"{type(exc).__name__}: {str(exc)[:160]}"
    if not result:
        raise RuntimeError("; ".join(f"{k}: {v}" for k, v in errors.items()))
    # One ministry missing changes the median of the others (Germany failed on 14, 20 and 21
    # December 2026 and 21 countries changed colour, Bahrain from 1 to 3): its last advice is
    # kept, with its own date, for a few days.
    copy = last_good.load(_last_good_dir(), "advisories_extra", "one ministry missing", now)
    earlier = json.loads(copy[0]) if copy else {}
    for key in errors:
        stamp = (earlier.get("as_of") or {}).get(key)
        part = (earlier.get("payloads") or {}).get(key)
        limit = last_good.MAX_AGE_DAYS["advisories_extra"]
        if part and stamp and now - datetime.fromisoformat(stamp) <= timedelta(days=limit):
            result[key], as_of[key] = part, stamp
            print(f"[advisories] {key}: failed, using the copy of {stamp[:10]}", flush=True)
    version = "+".join(
        k if k not in errors else f"{k} (copy of {as_of[k][:10]})" for k in sorted(result)
    )
    texts = earlier.get("texts") or {}
    if "de" in result and "de" not in errors:
        texts, note = _german_texts(client, result["de"], texts, now, deadline)
        version += f"; de: {note}"
    payload = {"payloads": result, "errors": errors, "as_of": as_of, "texts": texts}
    return json.dumps(payload, ensure_ascii=False).encode(), ax.CANADA_URL, version


def _ged(client: httpx.Client, year: int) -> tuple[bytes, str, str]:
    """GED annual cells (re-downloaded only when a new GED version appears) plus the
    current UCDP Candidate months."""
    from geointel.risk.sources import ucdp_ged

    urls = ucdp_ged.links(_get(client, ucdp_ged.DOWNLOADS).text)
    cached = _read_cache("ged_cells.json")
    min_year = year - ucdp_ged.YEARS_KEPT
    fresh_cache = cached.get("version") == ucdp_ged.CELLS_VERSION
    table = cached.get("monthly_table") or {}
    if urls["ged"] and cached.get("ged_url") == urls["ged"] and fresh_cache:
        annual = cached.get("annual", [])
    elif urls["ged"]:
        from geointel.risk.countries import universe_codes

        text = ucdp_ged.read_zip_csv(_get(client, urls["ged"]).content)
        annual = ucdp_ged.cells(text, min_year)
        table = ucdp_ged.monthly_table(text, universe_codes())
    else:
        annual = cached.get("annual", [])
    candidate = []
    seen: set = set()  # the cumulative and the latest Candidate files overlap (Fable #7)
    for key in ("candidate_latest", "candidate_cumulative"):
        if urls[key]:
            try:
                candidate += ucdp_ged.cells(_get(client, urls[key]).text, min_year, seen)
            except Exception as exc:  # noqa: BLE001 - annual data still useful
                print(f"[ged] {key} failed: {type(exc).__name__}")
    payload = {
        "ged_url": urls["ged"],
        "version": ucdp_ged.CELLS_VERSION,
        "annual": annual,
        "candidate": candidate,
        "urls": urls,
        "monthly_table": table,
    }
    return (
        json.dumps(payload).encode(),
        urls["ged"] or ucdp_ged.DOWNLOADS,
        f"{len(annual)} annual + {len(candidate)} candidate cells",
    )


def _inform_severity(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import inform_severity as inf

    url = inf.latest_resource(_get(client, inf.PACKAGE).json())
    if not url:
        raise RuntimeError("no INFORM Severity file on HDX")
    return _get(client, url).content, url, url.rsplit("/", 1)[-1][:6]


def _views(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import views

    run = views.latest_run(views.runs_from_root(_get(client, views.API + "/").json()))
    if not run:
        raise RuntimeError("no ViEWS monthly run listed")
    url = f"{views.API}/{run}/cm/sb"
    rows: list = []
    page = 1
    while page and page <= 40:
        body = _get(client, f"{url}?pagesize=1000&page={page}").json()
        rows.extend(body.get("data") or [])
        page = page + 1 if body.get("next_page") else 0
    countries = views.compact(rows)
    if not countries:
        raise RuntimeError("ViEWS run has no country rows")
    payload = {"run": run, "countries": countries}
    return json.dumps(payload, separators=(",", ":")).encode(), url, run


def _easa(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import easa

    bulletins = easa.parse(_get(client, easa.URL).text)
    if not bulletins:
        raise RuntimeError("no bulletins found on the EASA page (layout changed?)")
    active = sum(1 for b in bulletins if b["active"])
    payload = {"bulletins": bulletins}
    return json.dumps(payload, ensure_ascii=False).encode(), easa.URL, f"{active} active"


def _undesa(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import undesa

    countries = undesa.from_workbook(_get(client, undesa.URL).content)
    if len(countries) < 150:
        raise RuntimeError(f"UN DESA workbook parsed to only {len(countries)} countries")
    year = max(c["year"] for c in countries.values())
    payload = {"countries": countries}
    return json.dumps(payload, separators=(",", ":")).encode(), undesa.URL, str(year)


def _irregular(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    since = reference_year - 4
    response = client.get(
        migration.IRREGULAR_URL, params=migration.irregular_params(since), timeout=120
    )
    response.raise_for_status()
    return response.content, migration.IRREGULAR_URL, f"since {since}"


def _protests(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import protests

    chosen = protests.pick_file(_get(client, protests.DATASET).json())
    if not chosen:
        raise RuntimeError("no Mass Mobilization data file")
    url = protests.FILE.format(id=chosen["id"])
    payload = protests.parse(_get(client, url).text)
    if len(payload["covered"]) < 100:
        raise RuntimeError(f"Mass Mobilization parsed to {len(payload['covered'])} countries")
    return json.dumps(payload).encode(), url, f"to {payload['last']}"


def _radar(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import radar

    token = os.environ.get("CLOUDFLARE_RADAR_TOKEN")
    if not token:
        raise RuntimeError("CLOUDFLARE_RADAR_TOKEN is not set")
    response = client.get(
        radar.OUTAGES_URL,
        params={"dateRange": "28d", "limit": "200", "format": "json"},
        headers={"Authorization": f"Bearer {token}"},
        timeout=60,
    )
    response.raise_for_status()
    records = radar.outages(response.json())
    payload = {"outages": records}
    return json.dumps(payload).encode(), radar.OUTAGES_URL, f"{len(records)} outages in 28 days"


def _jwc(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import jwc

    listed = jwc.parse(_get(client, jwc.URL).text)
    if len(listed["areas"]) < 5:
        raise RuntimeError("JWC listed areas page changed: too few countries parsed")
    return json.dumps(listed).encode(), jwc.URL, str(listed.get("circular"))


def _gpr(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    return _get(client, outlook.GPR_URL).content, outlook.GPR_URL, "monthly"


def _sparql(client: httpx.Client, query: str) -> dict:
    for attempt in range(2):
        response = client.get(
            elections.ENDPOINT,
            params={"query": query, "format": "json"},
            headers={"Accept": "application/sparql-results+json"},
            timeout=45,
        )
        if response.status_code in (429, 500, 502, 503, 504) and attempt < 1:
            time.sleep(5 * (attempt + 1))
            continue
        response.raise_for_status()
        return response.json()
    raise RuntimeError("SPARQL failed")


def _elections(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.countries import universe_codes

    rows = _sparql(client, elections.COUNTRY_QUERY)["results"]["bindings"]
    pairs = sorted(
        {
            (r["country"]["value"].rsplit("/", 1)[-1], r["iso3"]["value"].upper())
            for r in rows
            if r["iso3"]["value"].upper() in universe_codes()
        }
    )
    # Wikidata is sometimes slow: fetch in batches until a deadline, starting from a different
    # batch each day, and keep yesterday's results for countries not reached today.
    cached: dict[str, list] = {}
    for b in (_read_cache("elections.json").get("results") or {}).get("bindings") or []:
        cached.setdefault(str((b.get("iso3") or {}).get("value", "")).upper(), []).append(b)
    batches = [pairs[i : i + 12] for i in range(0, len(pairs), 12)]
    shift = datetime.now(UTC).toordinal() % max(len(batches), 1)
    batches = batches[shift:] + batches[:shift]
    fresh: dict[str, list] = {}
    failures = 0
    deadline = time.monotonic() + 300  # below the 420 s job limit, so partial results survive
    for batch in batches:
        if time.monotonic() > deadline:
            failures += 1
            break
        query = elections.BATCH_QUERY % elections.batch_values(batch)
        try:
            rows = _sparql(client, query)["results"]["bindings"]
        except Exception:  # noqa: BLE001 - a failed batch only loses those countries today
            failures += 1
            continue
        for _qid, iso3 in batch:
            fresh[iso3] = []
        for b in rows:
            fresh.setdefault(str((b.get("iso3") or {}).get("value", "")).upper(), []).append(b)
        time.sleep(1)
    merged = {**cached, **fresh}
    bindings = [b for rows in merged.values() for b in rows]
    if not bindings:
        raise RuntimeError(f"no election data ({failures} failed batches)")
    payload = {"results": {"bindings": bindings}, "failed_batches": failures}
    return (
        json.dumps(payload).encode(),
        elections.ENDPOINT,
        f"{len(fresh)} of {len(pairs)} countries refreshed today",
    )


def _fcdo(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    now = datetime.now(UTC)
    pages, failed = [], []
    for url in fcdo.child_urls(_get(client, fcdo.INDEX_URL).json()):
        try:
            pages.append({**_get(client, url, retries=1).json(), fcdo.READ_AT: now.isoformat()})
        except Exception:  # noqa: BLE001 - a missing country page is not fatal
            failed.append(url)
    if not pages:
        raise RuntimeError("no FCDO country pages")
    version = f"{len(pages)} countries"
    if failed:
        # One page that did not open must not change a country's colour through the median of
        # the other ministries: its last text is kept, with its own date, for a few days.
        copy = last_good.load(_last_good_dir(), "fcdo", "some pages missing", now)
        limit = timedelta(days=last_good.MAX_AGE_DAYS["fcdo"])
        kept = fcdo.earlier_pages(json.loads(copy[0]), failed, now - limit) if copy else []
        pages += kept
        lost = len(failed) - len(kept)
        version += f" + {len(kept)} earlier copies" + (f", {lost} pages missing" if lost else "")
        print(f"[fcdo] {len(failed)} pages failed, {len(kept)} taken from the earlier copy")
    return json.dumps(pages).encode(), fcdo.INDEX_URL, version


def _regions(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    return _get(client, regions.URL).content, regions.URL, "ne_10m_admin_1"


_BROWSER = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/124.0 Safari/537.36"
}


def _coups(client: httpx.Client, fallback: list[str]) -> tuple[bytes, str, str]:
    """Cline Center Coup d'État Project (Illinois Data Bank), else Powell & Thyne."""
    from geointel.risk.sources import coups

    for link in coups.CLINE_FILES:
        try:
            payload = client.get(link, headers=_BROWSER, follow_redirects=True, timeout=90)
            payload.raise_for_status()
            if b"year" in payload.content[:2000].lower():
                print(f"[coups] Cline Center file {link}: {len(payload.content)} bytes")
                return payload.content, link, "Cline Center v2.2.2"
            print(f"[coups] {link}: not a CSV ({payload.content[:80]!r})")
        except Exception as exc:  # noqa: BLE001 - try the next link
            print(f"[coups] {link} failed: {type(exc).__name__}: {str(exc)[:160]}")
    for landing in coups.CLINE_LANDINGS:
        try:
            response = client.get(landing, headers=_BROWSER, follow_redirects=True, timeout=60)
            response.raise_for_status()
            links = coups.cline_csv_links(response.text)
            print(f"[coups] {landing}: {len(response.text)} chars, {len(links)} CSV links")
            if not links:
                import re

                hrefs = re.findall(
                    r"href=[\"']([^\"']*(?:datafile|download|\.csv)[^\"']*)", response.text
                )
                print(f"[coups] sample links: {hrefs[:8]}")
            for link in links:
                payload = client.get(link, headers=_BROWSER, follow_redirects=True, timeout=90)
                payload.raise_for_status()
                if b"year" in payload.content[:2000].lower():
                    return payload.content, link, "Cline Center"
        except Exception as exc:  # noqa: BLE001 - fall back to Powell & Thyne
            print(f"[coups] Cline Center {landing} failed: {type(exc).__name__}: {str(exc)[:160]}")
    errors = []
    for url in fallback:
        try:
            response = client.get(url, headers=_BROWSER, follow_redirects=True, timeout=60)
            response.raise_for_status()
            return response.content, url, "Powell & Thyne"
        except Exception as exc:  # noqa: BLE001 - try the next mirror
            errors.append(f"{url}: {type(exc).__name__} {str(exc)[:120]}")
    raise RuntimeError("; ".join(errors))


def cache_dir() -> Path:
    """State carried between daily runs (published to the risk-data branch under cache/)."""
    return Path(os.environ.get("GEOINTEL_CACHE_DIR", "data/cache"))


def _read_cache(name: str) -> dict:
    path = cache_dir() / name
    try:
        return json.loads(path.read_text()) if path.is_file() else {}
    except ValueError:
        return {}


def _watch_dyads() -> set[tuple[str, str]]:
    from geointel.risk.scenarios import CATALOGUE

    pairs: set[tuple[str, str]] = set()
    for scenario in CATALOGUE:
        others = set(scenario.side_b) | {
            c for e in scenario.exposures if e.role in ("party", "frontline") for c in e.countries
        }
        for a in scenario.side_a:
            for b in others - {a}:
                pairs |= {(a, b), (b, a)}
    return pairs


def _gdelt(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    today = datetime.now(UTC).date()
    cached = _read_cache("gdelt.json").get("days", {})
    watch = _watch_dyads()
    days: dict[str, dict] = {}
    deadline = time.monotonic() + 540
    for day in gdelt.missing_days(cached, today, limit=200):
        if time.monotonic() > deadline:
            break
        texts: list[str] = []
        try:
            texts.append(
                gdelt.read_export(
                    _get(
                        client, gdelt.V1_DAILY.format(day=day.strftime("%Y%m%d")), retries=0
                    ).content
                )
            )
        except Exception:  # noqa: BLE001 - fall back to the 15-minute files
            for stamp in gdelt.v2_stamps(day):
                try:
                    texts.append(
                        gdelt.read_export(
                            _get(client, gdelt.V2_15MIN.format(stamp=stamp), retries=0).content
                        )
                    )
                except Exception:  # noqa: BLE001 - a missing slice is not fatal
                    continue
        if texts:
            days[day.isoformat()] = gdelt.aggregate(texts, watch)
    if not days and not cached:
        raise RuntimeError("no GDELT data")
    return (
        json.dumps({"days": days}).encode(),
        "http://data.gdeltproject.org/",
        f"{len(days)} new days; latest {max([*days, *cached], default='none')}",
    )


def _gpsjam(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    today = datetime.now(UTC).date()
    cached = _read_cache("gpsjam.json").get("days", {})
    wanted = [today - timedelta(days=i) for i in range(1, gpsjam.BASELINE_DAYS + 1)]
    files: dict[str, str] = {}
    errors = []
    for day in [d for d in wanted if d.isoformat() not in cached][:95]:
        for pattern in gpsjam.URLS:
            try:
                files[day.isoformat()] = _get(
                    client, pattern.format(day=day.isoformat()), retries=0
                ).text
                break
            except Exception as exc:  # noqa: BLE001 - try the next pattern
                errors.append(f"{day}: {type(exc).__name__}")
    if not files and not cached:
        raise RuntimeError("; ".join(errors[:4]) or "no GPSJam data")
    latest = max([*files, *cached], default="none")
    return (
        json.dumps({"files": files}).encode(),
        "https://gpsjam.org/",
        f"{len(files)} new days; latest {latest}",
    )


def _metaculus(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    token = os.environ.get("METACULUS_API_TOKEN")
    if not token or os.environ.get("GEOINTEL_DISABLE_METACULUS"):
        raise RuntimeError("not configured (METACULUS_API_TOKEN secret missing)")
    from geointel.risk.scenarios import CATALOGUE

    payloads = []
    details = 0
    for query in sorted({q for s in CATALOGUE for q in (s.metaculus_queries or s.market_queries)}):
        response = client.get(
            metaculus.POSTS_URL,
            params=metaculus.search_params(query),
            headers={"Authorization": f"Token {token}"},
            timeout=45,
        )
        response.raise_for_status()
        body = response.json()
        results = body.get("results") or []
        sample = results[0] if results else {}
        question = sample.get("question") or {}
        print(
            f"[metaculus] query={query!r} results={len(results)} "
            f"type={question.get('type')} "
            f"aggregations={sorted(question.get('aggregations') or {})} "
            f"{metaculus.diagnose(body)}"
        )
        # The list endpoint leaves the community aggregate empty for this account; a few post
        # pages are fetched to keep checking whether access has changed (November 2026: it
        # had not — Metaculus hides aggregates from API tokens without data access).
        for post in results[:5]:
            if details >= 10 or metaculus.has_probability(post):
                continue
            try:
                detail = client.get(
                    f"{metaculus.POSTS_URL}{post['id']}/",
                    headers={"Authorization": f"Token {token}"},
                    timeout=45,
                )
                detail.raise_for_status()
                post.update(detail.json())
            except Exception as exc:  # noqa: BLE001 - keep the list entry
                print(f"[metaculus] detail {post.get('id')}: {type(exc).__name__}")
            details += 1
            time.sleep(1.0)
        print(f"[metaculus] after details: {metaculus.diagnose(body)}")
        payloads.append({"query": query, **body})
        time.sleep(1.5)
    found = metaculus.questions(payloads)
    for q in found[:30]:
        print(f"[metaculus] {q['p']:.3f} {q['end']} n={q['forecasters']} {q['question'][:100]}")
    return (
        json.dumps({"payloads": payloads}).encode(),
        metaculus.POSTS_URL,
        f"{len(found)} questions",
    )


def _sentinel(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    cid, secret = os.environ.get("CDSE_CLIENT_ID"), os.environ.get("CDSE_CLIENT_SECRET")
    if not cid or not secret:
        raise RuntimeError("not configured (CDSE_CLIENT_ID / CDSE_CLIENT_SECRET secrets missing)")
    token = client.post(
        sentinel.TOKEN_URL,
        data={"grant_type": "client_credentials", "client_id": cid, "client_secret": secret},
        timeout=30,
    )
    token.raise_for_status()
    headers = {"Authorization": f"Bearer {token.json()['access_token']}"}
    today = datetime.now(UTC).date()
    sites, errors = {}, []
    for site in sentinel.SITES:
        try:
            response = client.post(
                sentinel.STATS_URL, json=sentinel.request(site, today), headers=headers, timeout=90
            )
            response.raise_for_status()
            sites[site.key] = response.json()
        except Exception as exc:  # noqa: BLE001 - one site failing is not fatal
            errors.append(f"{site.key}: {type(exc).__name__}: {str(exc)[:120]}")
    if not sites:
        raise RuntimeError("; ".join(errors[:3]))
    return (
        json.dumps({"sites": sites, "errors": errors}).encode(),
        sentinel.STATS_URL,
        f"{len(sites)} sites",
    )


NEWSWIRE_BUDGET_SECONDS = 420  # headline fetching must not hold up the daily run


def _newswire(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    api_key = os.environ.get("ANTHROPIC_API_KEY")
    if not api_key:
        raise RuntimeError("not configured (ANTHROPIC_API_KEY secret missing)")
    payloads, failed = [], []
    deadline = time.monotonic() + NEWSWIRE_BUDGET_SECONDS
    queries = newswire.rotated(newswire.grouped_queries(), date.today().toordinal())
    for name, query in queries.items():
        if time.monotonic() > deadline:
            failed.append(f"{name}: time budget")
            continue
        outcome = "no answer"
        for attempt in range(4):
            try:
                response = client.get(
                    newswire.DOC_URL, params=newswire.doc_params(query), timeout=45
                )
            except httpx.HTTPError as exc:
                outcome = type(exc).__name__
                time.sleep(5)
                continue
            if response.status_code == 429:
                outcome = "429"
                time.sleep(20 * (attempt + 1))
                continue
            if response.status_code != 200:
                outcome = f"HTTP {response.status_code}"
                break
            try:
                payloads.append(response.json())
                outcome = "ok"
            except ValueError:
                outcome = f"not JSON: {response.text[:80]!r}"
            break
        print(f"[news] {name}: {outcome}")
        if outcome != "ok":
            failed.append(f"{name}: {outcome}")
        time.sleep(10)  # GDELT DOC asks for at most one request every five seconds
    print(f"[news] queries ok={len(payloads)} failed={len(failed)}")
    items = newswire.headlines(payloads)
    used = "GDELT DOC"
    if len(items) < newswire.RSS_BELOW:
        texts = []
        for url in newswire.RSS_FEEDS:
            try:
                response = client.get(url, headers=_BROWSER, timeout=30, follow_redirects=True)
                response.raise_for_status()
                texts.append((url, response.text))
            except httpx.HTTPError as exc:
                print(f"[news] feed {url}: {type(exc).__name__}")
        keep_from = (date.today() - timedelta(days=2)).isoformat()
        known = {h["title"].lower() for h in items}
        extra = [
            h for h in newswire.rss_headlines(texts, keep_from) if h["title"].lower() not in known
        ]
        print(f"[news] feeds ok={len(texts)}/{len(newswire.RSS_FEEDS)}, {len(extra)} headlines")
        items = [*items, *extra][:400]
        used = "GDELT DOC + news feeds" if payloads else "news feeds"
    entries, tokens = [], 0
    for start in range(0, len(items), 60):
        batch = items[start : start + 60]
        response = client.post(
            newswire.MESSAGES_URL,
            json=newswire.request_body(batch),
            headers={"x-api-key": api_key, "anthropic-version": "2023-06-01"},
            timeout=120,
        )
        response.raise_for_status()
        body = response.json()
        usage = body.get("usage") or {}
        tokens += int(usage.get("input_tokens", 0)) + int(usage.get("output_tokens", 0))
        text = "".join(
            c.get("text", "") for c in body.get("content") or [] if c.get("type") == "text"
        )
        entries.extend(newswire.parse_reply(text, batch))
    for e in entries[:40]:
        print(f"[news] {e['date']} {e['country']} {e['sign']} {e['summary_en'][:100]}")
    payload = {"entries": entries, "headlines": len(items), "tokens": tokens}
    if not items:
        # No headlines at all is a failed fetch, not a quiet day: the cached signs stay.
        raise RuntimeError(f"no headlines ({'; '.join(failed)[:200]})")
    return (
        json.dumps(payload).encode(),
        newswire.DOC_URL,
        f"{len(items)} headlines ({used}), {len(entries)} signs, {tokens} tokens",
    )


def _ioda(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    today = datetime.now(UTC).date()
    errors = []
    for url in early.IODA_URLS:
        try:
            # IODA often answers 504 under load: retry with growing pauses before giving up.
            for attempt in range(4):
                response = client.get(url, params=early.ioda_params(today), timeout=90)
                if response.status_code not in (429, 500, 502, 503, 504) or attempt == 3:
                    break
                time.sleep(15 * (attempt + 1))
            response.raise_for_status()
            body = response.json()
            found = early.ioda_countries(body)
            sample = body.get("data")
            print(f"[ioda] {url} type={type(sample).__name__} countries={len(found)}")
            if isinstance(sample, list) and sample:
                print(f"[ioda] sample keys={sorted(sample[0])[:12]}")
            if found:
                return json.dumps({"countries": found}).encode(), url, f"{len(found)} countries"
        except Exception as exc:  # noqa: BLE001 - try the next route
            errors.append(f"{url}: {type(exc).__name__}: {str(exc)[:160]}")
    raise RuntimeError("; ".join(errors) or "IODA returned no countries")


def _firms(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    key = os.environ.get("FIRMS_MAP_KEY")
    if not key:
        raise RuntimeError("not configured (FIRMS_MAP_KEY secret missing)")
    today = datetime.now(UTC).date()
    # A cached day with no detections is a failed day (the world always has fires), not zero.
    cached = {d: v for d, v in _read_cache("firms.json").get("days", {}).items() if v}
    wanted = [today - timedelta(days=i) for i in range(1, 46)]
    days: dict[str, dict] = {}
    errors: list[str] = []
    used = early.FIRMS_SOURCES[0]
    for day in [d for d in wanted if d.isoformat() not in cached][:12]:
        cells: dict[str, int] = {}
        for source in early.FIRMS_SOURCES:
            response = client.get(
                early.FIRMS_URL.format(key=key, source=source, day=day.isoformat()), timeout=180
            )
            if response.status_code >= 400:
                errors.append(f"{day} {source}: HTTP {response.status_code}")
                continue
            cells = early.firms_cells(response.text)
            if cells:
                used = source
                break
            errors.append(f"{day} {source}: no rows ({response.text[:40]!r})")
        if cells:
            days[day.isoformat()] = cells
        time.sleep(1)
    if errors:
        print(f"[firms] {errors[:6]}")
    if not days and not cached:
        raise RuntimeError("; ".join(errors[:3]) or "no FIRMS data")
    latest = max([*days, *cached], default="none")
    return (
        json.dumps({"days": days}).encode(),
        f"https://firms.modaps.eosdis.nasa.gov/api/area/ ({used})",
        f"{len(days)} new days; latest {latest}",
    )


def _military(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    snapshots = []
    used = early.MIL_URL
    for i in range(3):
        for url in early.MIL_URLS:
            try:
                response = client.get(url, headers=_BROWSER, timeout=60)
                response.raise_for_status()
                snapshots.append(response.json())
                used = url
                break
            except Exception as exc:  # noqa: BLE001 - one failed snapshot is not fatal
                code = getattr(getattr(exc, "response", None), "status_code", "")
                print(f"[military] snapshot {i} {url}: {type(exc).__name__} {code}")
        if i < 2:
            time.sleep(60)
    if not snapshots:
        raise RuntimeError("no military aircraft snapshots (adsb.lol, airplanes.live)")
    counts = {**early.military_counts(snapshots), "_hour": datetime.now(UTC).hour}
    print(f"[military] {counts}")
    payload = {"counts": counts, "aircraft": sum(len(s.get("ac") or []) for s in snapshots)}
    return json.dumps(payload).encode(), used, f"{payload['aircraft']} positions"


def _media(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    time.sleep(30)  # let GDELT's rate limit recover after the headline fetch
    series = {}
    failures = []
    for key, query in early.DOC_QUERIES.items():
        for attempt in range(4):
            response = client.get(
                early.DOC_URL, params=early.doc_timeline_params(query), timeout=90
            )
            if response.status_code != 429:
                break
            print(f"[media] {key}: 429, waiting")
            time.sleep(20 * (attempt + 1))
        if response.status_code >= 400:
            # Keep what the other query returned: the 90-day timeline means one good day a
            # week is enough, and the daily cache fills the gaps (1.8.0).
            failures.append(f"{key}: HTTP {response.status_code}")
            print(f"[media] {key}: HTTP {response.status_code}, skipped today")
            time.sleep(6)
            continue
        try:
            body = response.json()
        except ValueError:
            print(f"[media] {key}: not JSON: {response.text[:160]!r}")
            body = {}
        series[key] = early.doc_timeline(body)
        print(f"[media] {key}: {len(series[key])} days, {len(response.content)} bytes")
        time.sleep(6)
    if not series:
        raise RuntimeError("GDELT DOC refused every query: " + "; ".join(failures))
    return (
        json.dumps({"series": series}).encode(),
        early.DOC_URL,
        f"{sum(map(len, series.values()))} points"
        + (f" (skipped {', '.join(failures)})" if failures else ""),
    )


def _fx(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    rates = early.fx_rates(_get(client, early.FX_URL).json())
    if not rates:
        raise RuntimeError("no exchange rates")
    day = datetime.now(UTC).date().isoformat()
    return json.dumps({"days": {day: rates}}).encode(), early.FX_URL, f"{len(rates)} currencies"


def _food(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    url = early.hdx_csv_url(_get(client, early.HDX_PACKAGE).json())
    if not url:
        raise RuntimeError("no CSV in the HDX package")
    text = _get(client, url).text
    return text.encode(), url, f"{len(text)} bytes"


def _telegram(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.sources import telegram

    channels: dict[str, dict] = {}
    failures = []
    total = 0
    for channel in telegram.CHANNELS:
        try:
            url = telegram.URL.format(channel=channel)
            posts = telegram.parse_page(_get(client, url, retries=1).text)
            if not posts:
                failures.append(f"{channel}: no posts")
                continue
            # The preview shows ~20 posts per page; page back until yesterday is covered.
            yesterday = (datetime.now(UTC).date() - timedelta(days=1)).isoformat()
            for _ in range(6):
                before = telegram.oldest_id(posts)
                if not before or min(p["date"] for p in posts) < yesterday:
                    break
                time.sleep(1.5)
                more = telegram.parse_page(_get(client, f"{url}?before={before}", retries=1).text)
                if not more:
                    break
                posts.extend(more)
            channels[channel] = telegram.count(posts, channel)
            total += len(posts)
        except Exception as exc:  # noqa: BLE001 - a missing channel is not fatal
            failures.append(f"{channel}: {type(exc).__name__}")
        time.sleep(2)
    print(f"[telegram] posts={total} ok={sorted(channels)} failed={failures}")
    if not channels:
        raise RuntimeError("; ".join(failures[:5]))
    return (
        json.dumps({"channels": channels}).encode(),
        "https://t.me/s/",
        f"{len(channels)} channels",
    )


def _milex(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    return _download_first(client, [(outlook.owid_url(slug), slug) for slug in trade.MILEX_SLUGS])


def _markets(client: httpx.Client, _year: int) -> tuple[bytes, str, str]:
    from geointel.risk.scenarios import CATALOGUE

    responses, failures = [], 0
    for query in sorted({q for s in CATALOGUE for q in s.market_queries}):
        try:
            response = client.get(
                polymarket.SEARCH_URL, params=polymarket.search_params(query), timeout=30
            )
            response.raise_for_status()
            responses.append({"query": query, **response.json()})
        except Exception:  # noqa: BLE001 - one failed query only loses its markets
            failures += 1
        time.sleep(0.5)
    if not responses:
        raise RuntimeError("no Polymarket responses")
    found = polymarket.markets(responses)
    for market in sorted(found, key=lambda m: -m["volume"])[:40]:
        print(
            f"[markets] {market['p']:.3f} {market['end']} ${market['volume']:.0f} "
            f"{market['question'][:110]}"
        )
    payload = {"responses": responses, "failed_queries": failures}
    return json.dumps(payload).encode(), polymarket.SEARCH_URL, f"{len(found)} markets"


def _unhcr(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    last: Exception | None = None
    for year in (reference_year - 1, reference_year - 2):
        try:
            pages, page, max_pages = [], 1, 1
            while page <= max_pages and page <= 20:
                data = client.get(
                    migration.UNHCR_URL, params=migration.unhcr_params(year, page), timeout=90
                )
                data.raise_for_status()
                body = data.json()
                pages.append(body)
                max_pages = int(body.get("maxPages") or 1)
                page += 1
            if sum(len(p.get("items") or []) for p in pages) > 100:
                return (
                    json.dumps({"year": year, "pages": pages}).encode(),
                    migration.UNHCR_URL,
                    str(year),
                )
        except Exception as exc:  # noqa: BLE001 - try the previous year
            last = exc
    raise last or RuntimeError("no UNHCR data")


def _eurostat(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    since = f"{reference_year - 3}-01"
    response = client.get(
        migration.EUROSTAT_URL, params=migration.eurostat_params(since), timeout=120
    )
    response.raise_for_status()
    return response.content, migration.EUROSTAT_URL, f"since {since}"


TRADE_FIELDS = ("reporterCode", "reporterISO", "partnerCode", "partnerISO", "primaryValue")


def _trade_cache() -> dict[int, dict]:
    """Previously fetched reporters (Comtrade is slow, so the cache fills over several days)."""
    path = os.environ.get("GEOINTEL_TRADE_CACHE") or str(cache_dir() / "trade.json")
    if not Path(path).is_file():
        return {}
    try:
        payload = json.loads(Path(path).read_text())
    except ValueError:
        return {}
    cached: dict[int, dict] = {}
    for response in payload.get("responses") or []:
        rows = response.get("data") or []
        if rows:
            cached[int(rows[0].get("reporterCode", -1))] = response
    return cached


def _trade(client: httpx.Client, reference_year: int) -> tuple[bytes, str, str]:
    key = os.environ.get("COMTRADE_API_KEY")
    if key:
        return _trade_keyed(client, reference_year, key)
    reporters = trade.reference_codes(_get(client, trade.REPORTERS_URL).json())
    partners = trade.reference_codes(_get(client, trade.PARTNERS_URL).json())
    codes = {**partners, **reporters}
    year = reference_year - 2
    cached = {
        code: r
        for code, r in _trade_cache().items()
        if code in reporters and r["period"] >= year - 1
    }
    fresh, failures = {}, 0
    deadline = time.monotonic() + 600  # never let trade hold up the daily run
    for code in sorted(c for c in reporters if c not in cached):
        if time.monotonic() > deadline:
            break
        for period in (year, year - 1):
            try:
                response = client.get(
                    trade.DATA_URL, params=trade.data_params(code, period), timeout=45
                )
                if response.status_code == 429:
                    time.sleep(10)
                    response = client.get(
                        trade.DATA_URL, params=trade.data_params(code, period), timeout=45
                    )
                response.raise_for_status()
                body = response.json()
            except Exception:  # noqa: BLE001 - a missing reporter is not fatal
                failures += 1
                break
            if body.get("data"):
                rows = [{k: row.get(k) for k in TRADE_FIELDS} for row in body["data"]]
                fresh[code] = {"period": period, "data": rows}
                break
        time.sleep(1.1)
    responses = [*cached.values(), *fresh.values()]
    if not responses:
        raise RuntimeError(f"no Comtrade data ({failures} failures)")
    payload = {"year": year, "codes": codes, "responses": responses, "failures": failures}
    version = f"{len(responses)}/{len(reporters)} reporters ({len(fresh)} new)"
    return json.dumps(payload).encode(), trade.DATA_URL, version


def _trade_keyed(client: httpx.Client, reference_year: int, key: str) -> tuple[bytes, str, str]:
    """With a free subscription key all reporters come in a few large requests."""
    reporters = trade.reference_codes(_get(client, trade.REPORTERS_URL).json())
    partners = trade.reference_codes(_get(client, trade.PARTNERS_URL).json())
    codes = {**partners, **reporters}
    year = reference_year - 2
    got: dict[int, dict] = {}
    for period in (year, year - 1):
        todo = sorted(c for c in reporters if c not in got)
        for start in range(0, len(todo), 40):
            chunk = todo[start : start + 40]
            params = {
                **trade.data_params(chunk[0], period),
                "reporterCode": ",".join(map(str, chunk)),
            }
            response = client.get(
                trade.KEYED_URL,
                params=params,
                headers={"Ocp-Apim-Subscription-Key": key},
                timeout=120,
            )
            response.raise_for_status()
            rows = response.json().get("data") or []
            by_reporter: dict[int, list] = {}
            for row in rows:
                by_reporter.setdefault(int(row.get("reporterCode", -1)), []).append(
                    {k: row.get(k) for k in TRADE_FIELDS}
                )
            for code, items in by_reporter.items():
                got.setdefault(code, {"period": period, "data": items})
            time.sleep(1)
    if not got:
        raise RuntimeError("no Comtrade data with key")
    payload = {"year": year, "codes": codes, "responses": list(got.values()), "failures": 0}
    return (
        json.dumps(payload).encode(),
        trade.KEYED_URL,
        f"{len(got)}/{len(reporters)} reporters (key)",
    )


# One slow or hanging source must not stop the daily update: every job has a wall-clock
# limit, and once the whole step has used its budget the remaining jobs are skipped and
# reported as failed (their last good data stays in the cache where a cache exists).
DEFAULT_JOB_LIMIT = 300
# gdacs: 720 -> 480 s (2026-12-10); with short request timeouts a healthy run takes 1–3 min,
# and a failure falls back to the last good snapshot instead of waiting.
JOB_LIMIT_SECONDS = {
    "newswire": 900,
    "advisories_extra": 420,
    "elections": 420,
    "gdacs": 480,
    "gdacs_tracks": 420,
    "media": 360,
    "trade": 600,
}
# Sources with a last-good-snapshot fallback: key -> function(error) -> (payload, fields).
FALLBACKS: dict[str, Callable[[str], tuple[bytes, dict]]] = {"gdacs": gdacs_fallback}
TOTAL_BUDGET_SECONDS = 50 * 60


def _with_time_limit(call, seconds: float):
    """Run ``call`` in a daemon thread; raise TimeoutError if it does not finish in time.

    The thread cannot be killed, but as a daemon it does not keep the process alive."""
    import threading

    box: dict = {}

    def target() -> None:
        try:
            box["value"] = call()
        except BaseException as exc:  # noqa: BLE001 - re-raised in the caller
            box["error"] = exc

    thread = threading.Thread(target=target, daemon=True)
    thread.start()
    thread.join(seconds)
    if thread.is_alive():
        raise TimeoutError(f"no answer within {seconds:.0f} s")
    if "error" in box:
        raise box["error"]
    return box["value"]


def fetch_all(raw_dir: Path, reference_year: int | None = None) -> dict:
    raw_dir.mkdir(parents=True, exist_ok=True)
    year = reference_year or datetime.now(UTC).year
    coups_urls = [u for u in (os.environ.get("GEOINTEL_COUPS_URL"),) if u] or list(COUPS_URLS)
    jobs: dict[str, tuple[str, Callable[[httpx.Client], tuple[bytes, str, str]]]] = {
        "ucdp_acd": ("ucdp_acd.bin", lambda c: _download_first(c, ucdp_acd_urls())),
        "coups": ("coups.txt", lambda c: _coups(c, coups_urls)),
        "ucdp_term": ("ucdp_term.csv", _ucdp_term),
        "usgs": ("usgs.csv", lambda c: _download_first(c, [(usgs.query_url(), "live")])),
        "gdacs": ("gdacs.json", lambda c: _gdacs(c, year)),
        "gdacs_tracks": (
            "gdacs_tracks.json",
            lambda c: _gdacs_tracks(c, raw_dir / "gdacs.json"),
        ),
        "tsunami": ("tsunami.json", lambda c: _ncei(c, year)),
        "worldbank": ("worldbank.json", lambda c: _worldbank(c, year)),
        "fts": ("fts.json", lambda c: _fts(c, year)),
        "advisories": ("advisories.json", lambda c: _advisories(c, year)),
        "exposure": ("exposure.json", lambda c: _exposure(c, year)),
        "imf": ("imf.json", lambda c: _imf(c, year)),
        "vdem": ("vdem.csv", lambda c: _vdem(c, year)),
        "gpr": ("gpr.xls", lambda c: _gpr(c, year)),
        "regimes": ("regimes.csv", lambda c: _regimes(c, year)),
        "ged": ("ged.json", lambda c: _ged(c, year)),
        "views": ("views.json", lambda c: _views(c, year)),
        "easa": ("easa.json", lambda c: _easa(c, year)),
        "jwc": ("jwc.json", lambda c: _jwc(c, year)),
        "undesa": ("undesa.json", lambda c: _undesa(c, year)),
        "protests": ("protests.json", lambda c: _protests(c, year)),
        "irregular": ("irregular.json", lambda c: _irregular(c, year)),
        "inform_severity": ("inform_severity.xlsx", lambda c: _inform_severity(c, year)),
        "advisories_extra": ("advisories_extra.json", lambda c: _advisories_extra(c, year)),
        "elections": ("elections.json", lambda c: _elections(c, year)),
        "fcdo": ("fcdo.json", lambda c: _fcdo(c, year)),
        "milex": ("milex.csv", lambda c: _milex(c, year)),
        "markets": ("markets.json", lambda c: _markets(c, year)),
        "unhcr": ("unhcr.json", lambda c: _unhcr(c, year)),
        "eurostat": ("eurostat.json", lambda c: _eurostat(c, year)),
        "trade": ("trade.json", lambda c: _trade(c, year)),
        "gdelt": ("gdelt.json", lambda c: _gdelt(c, year)),
        "gpsjam": ("gpsjam.json", lambda c: _gpsjam(c, year)),
        "metaculus": ("metaculus.json", lambda c: _metaculus(c, year)),
        "sentinel": ("sentinel.json", lambda c: _sentinel(c, year)),
        # Headlines first (2026-12-05): both use GDELT DOC's rate limit, and the headlines feed
        # the news signs and the morning digest. With the media timelines first (1.4.0) the
        # headline fetch got 429 answers and no headlines on several days.
        "newswire": ("newswire.json", lambda c: _newswire(c, year)),
        "media": ("media.json", lambda c: _media(c, year)),
        "ioda": ("ioda.json", lambda c: _ioda(c, year)),
        "radar": ("radar.json", lambda c: _radar(c, year)),
        "firms": ("firms.json", lambda c: _firms(c, year)),
        "military": ("military.json", lambda c: _military(c, year)),
        "fx": ("fx.json", lambda c: _fx(c, year)),
        "food": ("food.csv", lambda c: _food(c, year)),
        "telegram": ("telegram.json", lambda c: _telegram(c, year)),
        "regions": ("regions.geojson", lambda c: _regions(c, year)),
        "geonames": ("geonames.zip", lambda c: _geonames(c, year)),
        "volcanoes": ("volcanoes.json", lambda c: _gvp(c, year)),
    }
    only = {k for k in os.environ.get("GEOINTEL_SOURCES", "").split(",") if k}
    manifest: dict[str, dict] = {}
    fetch_started = time.monotonic()
    with httpx.Client(
        timeout=120,
        follow_redirects=True,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json, text/csv, */*"},
    ) as client:
        for key, (filename, job) in jobs.items():
            if only and key not in only:
                continue
            started = time.monotonic()
            if started - fetch_started > TOTAL_BUDGET_SECONDS:
                manifest[key] = {
                    "status": "failed",
                    "errors": ["skipped: the fetch step ran out of its time budget"],
                }
                print(f"[fetch] {key}: skipped (time budget)", flush=True)
                continue
            try:
                payload, url, version = _with_time_limit(
                    lambda job=job: job(client), JOB_LIMIT_SECONDS.get(key, DEFAULT_JOB_LIMIT)
                )
            except Exception as exc:  # noqa: BLE001 - recorded in the manifest
                error = f"{type(exc).__name__}: {str(exc)[:600]}"
                if key in FALLBACKS:
                    try:
                        payload, fields = FALLBACKS[key](error)
                    except Exception as fb_exc:  # noqa: BLE001 - recorded below
                        error += f"; fallback: {str(fb_exc)[:300]}"
                    else:
                        (raw_dir / filename).write_bytes(payload)
                        manifest[key] = {
                            "status": "ok",
                            **fields,
                            "bytes": len(payload),
                            "file": filename,
                            "seconds": round(time.monotonic() - started, 1),
                            "errors": [error],
                        }
                        print(f"[fetch] {key}: failed, using {fields['version']}", flush=True)
                        continue
                copy = last_good.load(_last_good_dir(raw_dir), key, error)
                if copy:
                    payload, fields = copy
                    (raw_dir / filename).write_bytes(payload)
                    manifest[key] = {
                        "status": "ok",
                        **fields,
                        "bytes": len(payload),
                        "file": filename,
                        "seconds": round(time.monotonic() - started, 1),
                        "errors": [error],
                    }
                    print(f"[fetch] {key}: failed, using {fields['version']}", flush=True)
                    continue
                manifest[key] = {
                    "status": "failed",
                    "errors": [error],
                    "seconds": round(time.monotonic() - started, 1),
                }
                print(
                    f"[fetch] {key}: failed after {time.monotonic() - started:.0f}s: {error[:200]}",
                    flush=True,
                )
                continue
            print(f"[fetch] {key}: ok in {time.monotonic() - started:.0f}s", flush=True)
            (raw_dir / filename).write_bytes(payload)
            manifest[key] = {
                "status": "ok",
                "url": url,
                "version": version,
                "bytes": len(payload),
                "file": filename,
                "seconds": round(time.monotonic() - started, 1),
                "retrieved_at": datetime.now(UTC).isoformat(),
                "errors": [],
            }
            last_good.store(_last_good_dir(raw_dir), key, payload, manifest[key])
    (raw_dir / "manifest.json").write_text(json.dumps(manifest, indent=2))
    return manifest
