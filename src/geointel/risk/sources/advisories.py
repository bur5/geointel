"""US Department of State travel advisories (levels 1–4, public Consular Affairs API).

The API is a list of pages with a free-text title, so three things are not taken for granted
(site audit, 24 December 2026: Mexico and Kyrgyzstan had no US level for weeks):

* the country: the name in the title ("The Kyrgyz Republic", "Naoero"), else the ISO code in
  the page address (``destination.kgz.html``);
* the level: "Level 2" in the title, else in the text, else the official phrase about the whole
  country ("Exercise increased caution in Mexico due to…");
* the list itself: countries the API does not give are read from the public summary table.

A country that still has no level stays without one and is reported (``source_checks``).
"""

import html
import re
from collections.abc import Iterable, Mapping

from geointel.risk.countries import resolve_ministry_label, universe, universe_codes

SOURCE = "U.S. Department of State travel advisories"
URL = "https://cadataapi.state.gov/api/TravelAdvisories"
TABLE_URL = "https://travel.state.gov/en/international-travel/travel-advisories.html"
FROM_TABLE = "summary_table"  # marks items read from TABLE_URL instead of the API
OWN = "USA"  # the State Department has no advice for its own country
_LEVEL = re.compile(r"Level\s*([1-4])\b", re.IGNORECASE)
_TAGS = re.compile(r"<[^>]+>")
_TEXT_LEVEL = re.compile(r"\W*(?:overall\s+)?(?:travel\s+advisory\s+)?level\s*([1-4])\b", re.I)
_PHRASES = {
    1: r"exercise\s+normal\s+(?:security\s+)?precautions",
    2: r"exercise\s+increased\s+caution",
    3: r"reconsider\s+travel",
    4: r"do\s+not\s+travel",
}
LABELS = {
    1: "Exercise Normal Precautions",
    2: "Exercise Increased Caution",
    3: "Reconsider Travel",
    4: "Do Not Travel",
}
_PHRASE = re.compile("|".join(f"(?P<l{n}>{p})" for n, p in _PHRASES.items()), re.IGNORECASE)
# Everything from the level on: "Mexico - Level 2: …", "Mexico – See State Summaries",
# "Mexico Travel Advisory".
_TITLE_TAIL = re.compile(
    r"\s*(?:\s[-–—:|]\s*|\s*[-–—:|]\s)(?:level\b|see\b|other\b|exercise\b|reconsider\b|do\s+not\b"
    r"|travel\s+advis).*$|\s+travel\s+advisory\b.*$",
    re.IGNORECASE,
)
_LINK_CODE = re.compile(r"destination\.([a-z]{3})\.html", re.IGNORECASE)
# Codes in the State Department's page addresses that are not ISO 3166.
_LINK_CODES = {"XKS": "XKX", "XGZ": "PSE", "XWB": "PSE"}


def _plain(text: str, limit: int = 700) -> str:
    text = html.unescape(_TAGS.sub(" ", text or ""))
    text = re.sub(r"\s+", " ", text).strip()
    return text if len(text) <= limit else text[: limit - 1].rsplit(" ", 1)[0] + "…"


def _phrase_level(match: re.Match) -> int:
    return next(n for n in _PHRASES if match.group(f"l{n}"))


def country_name(title: str) -> str:
    """The country's name in a title, without the level and other endings."""
    return _TITLE_TAIL.sub("", re.sub(r"\s+", " ", html.unescape(title))).strip(" -–—:|")


def link_country(link: str | None) -> str | None:
    """ISO3 from a page address such as ``…/destination.kgz.html``."""
    found = _LINK_CODE.search(link or "")
    if not found:
        return None
    code = found.group(1).upper()
    code = _LINK_CODES.get(code, code)
    return code if code in universe_codes() else None


def level_of(title: str, summary: str, name: str) -> int | None:
    """The level of the whole country, or None. A phrase about a part of the country ("Do not
    travel to Colima state", "Exercise increased caution in Mexico City") never counts."""
    if found := _LEVEL.search(title):
        return int(found.group(1))
    if found := _PHRASE.search(title):
        return _phrase_level(found)
    text = _plain(summary, 4000)
    if found := _TEXT_LEVEL.match(text):
        return int(found.group(1))
    bare = re.escape(re.sub(r"^the\s+", "", re.sub(r"\(.*?\)", "", name), flags=re.I).strip())
    if not bare:
        return None
    whole = re.compile(
        rf"(?:{_PHRASE.pattern})\s*(?:in|to|when\s+travell?ing\s+to)\s*:?\s+(?:the\s+)?{bare}"
        r"\s*(?=due\b|because\b|for\b|as\b|[.,;:]|$)",
        re.IGNORECASE,
    )
    found = whole.search(text)
    return _phrase_level(found) if found else None


def parse(items: Iterable[Mapping]) -> tuple[dict[str, dict], int]:
    """Return advisories keyed by ISO3 and the number of unresolved entries (pages with a level
    whose country is outside the universe or unknown).

    Three passes, each only for countries the earlier ones did not give: the API by the name in
    the title, the API by the code in the page address (a page about a territory such as
    Jerusalem must not outvote the country's own page), the public summary table."""
    result: dict[str, dict] = {}
    by_link: list[tuple[str, dict]] = []
    from_table: list[tuple[str, dict]] = []
    unresolved = 0
    for item in items:
        row = {str(k).lower(): v for k, v in item.items()}
        title, summary = str(row.get("title") or ""), str(row.get("summary") or "")
        name = country_name(title)
        level = level_of(title, summary, name)
        if level is None:
            continue
        entry = {
            "level": level,
            "title": title,
            "url": row.get("link"),
            "updated": row.get("updated") or row.get("published"),
            "summary": _plain(summary),
        }
        code = resolve_ministry_label(name)
        if code and row.get("from") == FROM_TABLE:
            from_table.append((code, entry))
        elif code:
            if code not in result or result[code]["level"] < level:
                result[code] = entry
        elif linked := link_country(row.get("link")):
            by_link.append((linked, entry))
        else:
            unresolved += 1
    for extra in (by_link, from_table):
        for code, entry in extra:
            result.setdefault(code, entry)
    return result, unresolved


def missing(parsed: Mapping[str, Mapping]) -> list[str]:
    """Countries of the universe without a US level (the US itself is not expected)."""
    return sorted(universe_codes() - set(parsed) - {OWN})


def table_items(page: str, wanted: Iterable[str]) -> list[dict]:
    """Rows of the public summary table for the ``wanted`` countries, in the API's format."""
    from geointel.risk.sources.mfa_history import OTHER, parse_us_table

    wanted = set(wanted)
    names = {c.iso3: c.name for c in universe()}
    rows, _ = parse_us_table(page, resolve_ministry_label)
    return [
        {
            "Title": f"{names[code]} - Level {level}: {LABELS[level]}",
            "Link": TABLE_URL,
            "Updated": issued.isoformat() if issued else None,
            "Summary": "",
            "From": FROM_TABLE,
        }
        for code, (level, issued) in sorted(rows.items())
        if code in wanted and level != OTHER
    ]
