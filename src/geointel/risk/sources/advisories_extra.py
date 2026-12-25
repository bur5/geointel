"""Travel advice of Canada (Global Affairs) and Germany (Auswärtiges Amt), on a 1–4 scale.

US (State Department) and UK (FCDO) advice are loaded elsewhere; together they feed the
foreign-ministry median in ``danger.py``. Australia's Smartraveller export was unreachable
from GitHub runners in November 2026 and is not used.
"""

from collections.abc import Mapping
from datetime import UTC, datetime, timedelta

from geointel.risk.countries import universe
from geointel.risk.sources import german_advice

CANADA_URL = "https://data.international.gc.ca/travel-voyage/index-alpha-eng.json"
GERMANY_URL = "https://www.auswaertiges-amt.de/opendata/travelwarning"
CANADA_PAGE = "https://travel.gc.ca/destinations/{slug}"
GERMANY_PAGE = "https://www.auswaertiges-amt.de/de/service/laender/{slug}"
SOURCE = "Global Affairs Canada; Auswärtiges Amt (open data)"
MIN_COUNTRIES = 150  # both ministries list about 200; a shorter list is an error, not peace
TEXT_FORMAT = 1  # raise it when safety_text() changes: every kept text is then read again


def _iso2_map() -> dict[str, str]:
    return {c.iso2: c.iso3 for c in universe()}


def parse_canada(payload: Mapping) -> dict[str, dict]:
    """advisory-state 0 normal precautions … 3 avoid all travel → 1–4."""
    iso = _iso2_map()
    result = {}
    for code, item in ((payload or {}).get("data") or {}).items():
        iso3 = iso.get(str(item.get("country-iso") or code).upper())
        try:
            state = int(item.get("advisory-state"))
        except (TypeError, ValueError):
            continue
        if not iso3 or not 0 <= state <= 3:
            continue
        eng = item.get("eng") or {}
        result[iso3] = {
            "level": state + 1,
            "partial": bool(item.get("has-regional-advisory")),
            "url": CANADA_PAGE.format(slug=eng.get("url-slug")) if eng.get("url-slug") else None,
            "updated": ((item.get("date-published") or {}).get("date") or None),
            "summary": str(eng.get("advisory-text") or ""),
        }
    return result


def answered(key: str, payload: object) -> bool:
    """Whether a list of countries is a real answer. Germany's open data reports an error with
    an empty JSON object, which would otherwise read as "no advice for any country"."""
    part = payload.get({"ca": "data", "de": "response"}[key]) if isinstance(payload, dict) else None
    return isinstance(part, dict) and len(part) >= MIN_COUNTRIES


def _german_list(payload: Mapping) -> dict[str, Mapping]:
    """Page id → entry of the list, for countries we cover."""
    codes = {c.iso3 for c in universe()}
    return {
        str(key): item
        for key, item in ((payload or {}).get("response") or {}).items()
        if isinstance(item, Mapping) and str(item.get("iso3CountryCode") or "").upper() in codes
    }


def _modified(item: Mapping) -> int:
    return int(item.get("lastModified") or 0)


def german_text_url(key: str, modified: int) -> str:
    """The page of one country. The date of the version is in the address, because without it the
    server may answer with a copy that is weeks old."""
    return f"{GERMANY_URL}/{key}?v={modified}"


def german_text(answer: Mapping, key: str) -> dict:
    """What is kept of one page: its safety part and its own date. Raises ValueError for an
    answer without that part (an error, an empty object, a new format)."""
    page = ((answer or {}).get("response") or {}).get(str(key)) or {}
    text = german_advice.safety_text(str(page.get("content") or ""))
    if text is None:
        raise ValueError("no safety part in the page")
    return {"modified": _modified(page), "text": text, "format": TEXT_FORMAT}


def german_texts_to_read(payload: Mapping, texts: Mapping[str, Mapping]) -> list[tuple[str, int]]:
    """(page id, date) of the pages whose text we do not have in the current version. A formal
    warning for the whole country needs no text; pages without any flag come first, because
    without the text they have no level at all."""
    rows = []
    for key, item in _german_list(payload).items():
        have = texts.get(key) or {}
        current = have.get("format") == TEXT_FORMAT and have.get("modified", -1) >= _modified(item)
        if not item.get("warning") and not current:
            flagged = bool(item.get("partialWarning") or item.get("situationPartWarning"))
            rows.append((flagged, -_modified(item), key))
    return [(key, -negative) for _, negative, key in sorted(rows)]


def usable_german_texts(
    payload: Mapping, texts: Mapping[str, Mapping], now: datetime, days: float
) -> dict[str, dict]:
    """Texts of the current versions, and earlier ones for ``days`` after the ministry changed
    the page (the new text did not open). Later the old text says nothing about today."""
    result = {}
    for key, item in _german_list(payload).items():
        have = texts.get(key)
        if not have or have.get("format") != TEXT_FORMAT:
            continue
        changed = datetime.fromtimestamp(_modified(item), UTC)
        if have["modified"] >= _modified(item) or now - changed <= timedelta(days=days):
            result[key] = dict(have)
    return result


def _german_names(pages: Mapping[str, Mapping]) -> dict[str, str]:
    listed = {}
    for item in pages.values():
        title = str(item.get("title") or "").split(":")[0]
        names = dict.fromkeys(x for x in (title, str(item.get("countryName") or "")) if x)
        listed[str(item["iso3CountryCode"]).upper()] = "/".join(names)
    return listed


def german_log(payload: Mapping, texts: Mapping[str, Mapping] | None) -> list[str]:
    """Lines for the run log: levels that rest on the text alone, countries without a level and
    advice that names the country but was not counted."""
    pages, parsed = _german_list(payload), parse_germany(payload, texts)
    listed = _german_names(pages)
    by_text = {k: v for k, v in sorted(parsed.items()) if v["basis"] == "text" and v["level"] > 1}
    lines = ["by text: " + ", ".join(f"{k} {v['level']}" for k, v in by_text.items())]
    lines.append("no level: " + ", ".join(k for k, v in sorted(parsed.items()) if not v["level"]))
    for key, item in pages.items():
        iso3 = str(item["iso3CountryCode"]).upper()
        text = ((texts or {}).get(key) or {}).get("text")
        for sentence in german_advice.uncounted(text, iso3, listed) if text else ():
            lines.append(f"not counted: {iso3}: {sentence[:200]}")
    return lines


def parse_germany(payload: Mapping, texts: Mapping[str, Mapping] | None = None) -> dict[str, dict]:
    """The higher of the open data flags and the advice in the text of the page.

    The flags mark only a formal warning; "Von Reisen nach Bahrain wird dringend abgeraten"
    stands in the text without a flag (rule and checks: docs/germany-advice-rule.md). Advice
    about parts of a country gives 2 for the country, as the UK "parts" advice does (Fable
    round 7, #7). A country without a flag whose text was not read has ``level`` None: no data,
    not "normal"."""
    pages = _german_list(payload)
    listed = _german_names(pages)
    result = {}
    for key, item in pages.items():
        iso3 = str(item["iso3CountryCode"]).upper()
        parts = bool(item.get("partialWarning") or item.get("situationPartWarning"))
        flag = 4 if item.get("warning") else 3 if item.get("situationWarning") else 2 * parts
        level, partial, quote = flag or None, parts and flag == 2, None
        stamp = _modified(item)
        text = (texts or {}).get(key) if flag < 4 else None
        if text:
            read, read_partial, quote = german_advice.read(text["text"], iso3, listed)
            level, partial = max(read, flag), read_partial or parts
            stamp = min(stamp, text["modified"]) or stamp
        result[iso3] = {
            "level": level,
            "partial": partial,
            "basis": None if level is None else "flag" if level == flag else "text",
            "quote": quote[:300] if quote else None,
            "url": f"https://www.auswaertiges-amt.de/de/service/laender/-/{key}",
            "updated": datetime.fromtimestamp(stamp, UTC).date().isoformat() if stamp else None,
            "summary": str(item.get("title") or ""),
        }
    return result
