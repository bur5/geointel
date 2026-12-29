"""History of foreign-ministry travel advisory levels, rebuilt from Wayback Machine snapshots.

US: the State Department's summary table of travel advisories (levels 1–4, with the date each
advisory was last issued). UK: the FCDO travel advice page of each country, from which a level
is derived (4 = against all travel to the whole country, 3 = against all but essential travel
to the whole country, 2 = warnings for parts of the country, 1 = none). Output: the level in
force on the 1st of each month, 2018-01 to 2025-12. Missing months stay missing.

Pure parsing functions are at the top; the network part runs only in GitHub Actions
(.github/workflows/mfa-history.yml). See docs/mfa-history.md.
"""

from __future__ import annotations

import gzip
import html
import json
import random
import re
import sys
import time
from collections.abc import Callable, Iterable
from datetime import date, datetime

from geointel.risk.countries import resolve_country_name

FIRST_MONTH = "2018-01"
LAST_MONTH = "2025-12"
# The State Department moved the table to a new address in July-August 2025.
US_PAGES = (
    ("https://travel.state.gov/content/travel/en/traveladvisories/traveladvisories.html", "201712"),
    ("https://travel.state.gov/en/international-travel/travel-advisories.html", "202507"),
)
UK_INDEX_URL = "https://www.gov.uk/api/content/foreign-travel-advice"
UK_PAGE = "https://www.gov.uk/foreign-travel-advice/{slug}"
# Older GOV.UK addresses of pages that were renamed; their snapshots are merged in.
UK_OLD_SLUGS = {"north-macedonia": ("macedonia",), "eswatini": ("swaziland",)}
CDX_URL = "http://web.archive.org/cdx/search/cdx"
SNAPSHOT_URL = "http://web.archive.org/web/{ts}id_/{url}"
USER_AGENT = "GeoIntel/1.0 (https://github.com/bur5/geointel; travel advisory history)"
PAUSE_SECONDS = 1.0
# How far apart two observations with the same level may be for the months between them to
# be filled with that level.
BRIDGE_DAYS = 200
UK_GRID_STEP = 3  # fetch every 3rd monthly snapshot first, then bisect where the level changes
UK_RANDOM_OTHERS = 30
UK_RANDOM_SEED = 2025

# US table labels that the shared resolver does not know (keys are lower case).
US_ALIASES = {
    "israel, the west bank and gaza": "ISR",
    "israel, west bank and gaza": "ISR",
    "israel, the west bank, and gaza": "ISR",
    "congo-kinshasha": "COD",
    "congo-kinshasha (drc)": "COD",
    "congo-brazzaville": "COG",
    "sao tome & principe": "STP",
    # misspellings found in archived tables
    "domincan republic": "DOM",
    "houduras": "HND",
    "phillippines": "PHL",
    "liechtenstien": "LIE",
    "solomon island": "SLB",
    "the kyrgyz republic": "KGZ",
    "mainland china, hong kong & macau": "CHN",
    "mainland china, hong kong and macau": "CHN",
    "mainland china": "CHN",
    "bahamas, the": "BHS",
    "the bahamas": "BHS",
    "gambia, the": "GMB",
    "cote d ivoire": "CIV",
    "federated states of micronesia": "FSM",
    "kyrgyz republic": "KGZ",
    "bosnia & herzegovina": "BIH",
    "bosnia and herzegovina": "BIH",
    "north korea": "PRK",
    "republic of the congo": "COG",
    "democratic republic of the congo": "COD",
    "timor-leste": "TLS",
    "cabo verde": "CPV",
    "eswatini": "SWZ",
    "laos": "LAO",
    "saint kitts and nevis": "KNA",
    "st kitts and nevis": "KNA",
    "saint lucia": "LCA",
    "st lucia": "LCA",
    "saint vincent and the grenadines": "VCT",
    "st vincent and the grenadines": "VCT",
    "sao tome and principe": "STP",
    "são tomé and príncipe": "STP",
    "north macedonia": "MKD",
    "macedonia": "MKD",
    "the occupied palestinian territories": "PSE",
    "occupied palestinian territories": "PSE",
    "palestinian territories": "PSE",
    "ivory coast": "CIV",
    "myanmar": "MMR",
    "burma": "MMR",
    "russia": "RUS",
    "syria": "SYR",
    "iran": "IRN",
    "vietnam": "VNM",
    "brunei": "BRN",
    "moldova": "MDA",
    "tanzania": "TZA",
    "bolivia": "BOL",
    "venezuela": "VEN",
    "south korea": "KOR",
    "taiwan": "TWN",
    "kosovo": "XKX",
    "turkey": "TUR",
    "türkiye": "TUR",
    "turkiye": "TUR",
    "czechia": "CZE",
    "czech republic": "CZE",
    "usa": "USA",
    "the netherlands": "NLD",
    "netherlands": "NLD",
    "micronesia": "FSM",
}

_MONTHS = {
    m: i + 1
    for i, m in enumerate(
        (
            "january february march april may june july august september october november december"
        ).split()
    )
}
_MONTHS.update({m[:3]: n for m, n in list(_MONTHS.items())})
_MONTHS["sept"] = 9
_BLOCK_TAGS = re.compile(
    r"</?(?:p|h[1-6]|li|ul|ol|div|br|tr|td|th|table|tbody|thead|section|header|footer|nav|"
    r"aside|main|strong|figure|figcaption|dt|dd|dl)\b[^>]*>",
    re.IGNORECASE,
)
_TAGS = re.compile(r"<[^>]+>")
OTHER = 0  # US table level "Other": regional levels only; kept apart from levels 1-4
_US_LEVEL = re.compile(r"(?:level\s*)?([1-4])\s*:\s*(?:exercise|reconsider|do\s+not)", re.I)


# ---------------------------------------------------------------- calendar helpers


def month_list(first: str = FIRST_MONTH, last: str = LAST_MONTH) -> list[str]:
    year, month = map(int, first.split("-"))
    end = tuple(map(int, last.split("-")))
    result = []
    while (year, month) <= end:
        result.append(f"{year:04d}-{month:02d}")
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return result


def month_start(month: str) -> date:
    return date(int(month[:4]), int(month[5:7]), 1)


def timestamp_date(ts: str) -> date:
    return date(int(ts[:4]), int(ts[4:6]), int(ts[6:8]))


def parse_date(text: str) -> date | None:
    """A date written as 2018-01-10, January 10, 2018, 10 January 2018 or 01/13/2025."""
    text = html.unescape(text or "").strip()
    try:
        if m := re.search(r"\b(\d{4})-(\d{1,2})-(\d{1,2})\b", text):
            return date(int(m[1]), int(m[2]), int(m[3]))
        if m := re.search(r"\b(\d{1,2})/(\d{1,2})/(\d{4})\b", text):
            return date(int(m[3]), int(m[1]), int(m[2]))
        if m := re.search(r"\b([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})\b", text):
            month = _MONTHS.get(m[1].lower())
            if month:
                return date(int(m[3]), month, int(m[2]))
        if m := re.search(r"\b(\d{1,2})\s+([A-Za-z]{3,9})\.?\s+(\d{4})\b", text):
            month = _MONTHS.get(m[2].lower())
            if month:
                return date(int(m[3]), month, int(m[1]))
    except ValueError:
        return None
    return None


def _plain(fragment: str) -> str:
    return re.sub(r"\s+", " ", html.unescape(_TAGS.sub(" ", fragment))).strip()


def resolve_name(name: str) -> str | None:
    """ISO3 of a country label from either ministry; None for territories outside the universe."""
    text = re.sub(r"\s+", " ", (name or "").replace(" ", " ")).strip()
    text = re.sub(r"\s*travel advisory\s*$", "", text, flags=re.I).strip()
    text = re.sub(r"\s*travel advice\s*$", "", text, flags=re.I).strip()
    folded = text.casefold().replace("’", "'").strip(" .")
    if folded in US_ALIASES:
        return US_ALIASES[folded]
    return resolve_country_name(text)


# ---------------------------------------------------------------- US table


def parse_us_table(
    page: str, resolve: Callable[[str], str | None] | None = None
) -> tuple[dict[str, tuple[int, date | None]], list[str]]:
    """Rows of the State Department summary table: {ISO3: (level, date issued)} and the labels
    that could not be mapped to a country. Works for the 2018, 2019–2025 and late-2025 layouts.
    A row whose level is "Other" (advice by region only, e.g. Mexico 2023–2025) gets OTHER (0).
    When several rows map to one country (e.g. a territory), the highest level is kept."""
    result: dict[str, tuple[int, date | None]] = {}
    unresolved: list[str] = []
    for row in re.findall(r"<tr\b[^>]*>(.*?)</tr>", page, flags=re.I | re.S):
        cells = re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, flags=re.I | re.S)
        if len(cells) < 3:
            continue
        texts = [_plain(c) for c in cells]
        match = _US_LEVEL.search(texts[1])
        if match:
            level = int(match.group(1))
        elif texts[1].strip().casefold() == "other":
            level = OTHER  # sub-national advice only, no single country level
        else:
            continue
        issued = None
        for text in reversed(texts[2:]):
            issued = parse_date(text)
            if issued:
                break
        name = texts[0]
        code = (resolve or resolve_name)(name)
        if code is None:
            unresolved.append(name)
            continue
        previous = result.get(code)
        if previous is None or level > previous[0]:
            result[code] = (level, issued)
    return result, unresolved


def us_monthly(
    observations: Iterable[tuple[date, dict[str, tuple[int, date | None]]]],
    months: list[str],
) -> tuple[dict[str, dict[str, int]], dict[str, int]]:
    """Level in force on the 1st of each month, per country.

    A snapshot taken on day T that shows level L issued on day U proves the level was L on
    every day from U to T. A month start covered by such an interval gets L ("direct"). A
    month start between two observations with the same level, no more than BRIDGE_DAYS
    apart, gets that level ("bridged"). Anything else stays missing.
    """
    per_country: dict[str, list[tuple[date, date, int]]] = {}
    for taken, rows in observations:
        for code, (level, issued) in rows.items():
            start = issued if issued is not None and issued <= taken else taken
            per_country.setdefault(code, []).append((start, taken, level))
    result: dict[str, dict[str, int]] = {}
    counts = {"direct": 0, "bridged": 0}
    for code, spans in sorted(per_country.items()):
        spans.sort(key=lambda s: (s[1], s[0]))
        series: dict[str, int] = {}
        for month in months:
            day = month_start(month)
            covering = [s for s in spans if s[0] <= day <= s[1]]
            if covering:
                series[month] = covering[0][2]
                counts["direct"] += 1
                continue
            before = [s for s in spans if s[1] < day]
            after = [s for s in spans if s[0] > day]
            if before and after:
                prev, nxt = before[-1], min(after, key=lambda s: s[0])
                if prev[2] == nxt[2] and (nxt[0] - prev[1]).days <= BRIDGE_DAYS:
                    series[month] = prev[2]
                    counts["bridged"] += 1
        if series:
            result[code] = series
    return result, counts


def split_other(
    series: dict[str, dict[str, int]],
) -> tuple[dict[str, dict[str, int]], dict[str, list[str]]]:
    """Separate months whose US level is "Other" from months with a level 1-4."""
    levels: dict[str, dict[str, int]] = {}
    other: dict[str, list[str]] = {}
    for code, months in series.items():
        kept = {m: v for m, v in months.items() if v != OTHER}
        if kept:
            levels[code] = kept
        marked = sorted(m for m, v in months.items() if v == OTHER)
        if marked:
            other[code] = marked
    return levels, other


# ---------------------------------------------------------------- UK pages


_LIST_ITEM = re.compile(r"<li\b[^>]*>", re.I)


def _text_lines(page: str) -> list[str]:
    """Plain-text lines of the page's main content; list items start with '• '."""
    body = re.sub(r"<(script|style|noscript)\b.*?</\1>", " ", page, flags=re.I | re.S)
    main = re.search(r"<main\b.*?</main>", body, flags=re.I | re.S)
    if main:
        body = main.group(0)
    body = _LIST_ITEM.sub("\n• ", body)
    body = _BLOCK_TAGS.sub("\n", body)
    text = html.unescape(_TAGS.sub("", body)).replace("\u00a0", " ").replace("’", "'")
    lines = (re.sub(r"\s+", " ", line).strip() for line in text.split("\n"))
    return [line for line in lines if line and line != "•"]


def uk_page_title(page: str) -> str | None:
    h1 = re.search(r"<h1\b[^>]*>(.*?)</h1>", page, flags=re.I | re.S)
    return _plain(h1.group(1)) if h1 else None


_UK_ADVICE = re.compile(
    r"advis\w*\s+((?:all\s+)?(?:british[\w-]*\s+)?(?:dual\s+)?(?:nationals\s+)?)?against\s+"
    r"(all\s+but\s+essential|all)\s+travel\s+to\b\s*:?\s*(.*?)(?=\badvis\w*\s+(?:\w+\s+){0,4}against\b|$)",
    re.I,
)
_SENTENCE_END = re.compile(r"(?<=[a-z0-9)'\]][.!?])\s+(?=[A-Z‘'(])")
_NOT_A_PLACE = re.compile(r"\bcountries\b|\binternational\b|\bterritories\s+on\b", re.I)
_UK_PARTS = re.compile(
    r"advis\w*\s+against\s+(?:all\s+)?(?:but\s+essential\s+)?travel\s+to\s+parts\b", re.I
)
_WHOLE_PREFIX = re.compile(
    r"^(?:the\s+whole\s+of\s+|the\s+whole\s+|all\s+of\s+|all\s+parts\s+of\s+|all\s+areas\s+of\s+)",
    re.I,
)
_CUT = re.compile(
    r"\s*(?:[,.;:(]|\s-\s|\s–\s|\bdue\b|\bbecause\b|\bbased\b|\bincluding\b|\bexcept\b|"
    r"\bexcluding\b|\bapart\b|\bwith\s+the\s+exception\b|\bon\s+the\s+basis\b|\bfollowing\b|"
    r"\bat\s+this\s+time\b|\bat\s+present\b|\bas\s+a\s+result\b)",
    re.I,
)
_EXCEPT = re.compile(r"\b(?:except|excluding|apart\s+from|with\s+the\s+exception)\b", re.I)
_NEGATED = re.compile(
    r"(?:no\s+longer|not|lifted|removed|withdrawn|ended)\W+(?:\w+\W+){0,3}$", re.I
)
_COVID = re.compile(r"covid|coronavirus|pandemic", re.I)
_AREAS = r"(?:regions|areas|parts|provinces|states|oblasts|districts|counties)"


def _name_forms(names: Iterable[str]) -> list[str]:
    forms = []
    for name in names:
        folded = re.sub(r"^the\s+", "", (name or "").casefold().replace("’", "'")).strip()
        if folded:
            forms.append(folded)
    return forms


def advice_scope(target: str, code: str, names: Iterable[str]) -> str:
    """Where a piece of advice applies: 'whole' (the country), 'rest' (the rest of the
    country, beyond areas named elsewhere, or the country except some areas) or 'part'."""
    text = target.strip().lstrip("•").strip().replace("’", "'")
    if not text:
        return "part"
    forms = _name_forms(names)
    alternatives = "|".join(["country", *(re.escape(f) for f in forms)])
    country = rf"(?:the\s+)?(?:{alternatives})"
    mentions_country = re.search(rf"\b{country}\b", text, re.I)
    if re.search(r"\b(?:rest|remainder)\s+of\b", text, re.I) and mentions_country:
        return "rest"
    if re.search(
        rf"^(?:all\s+)?(?:the\s+)?(?:other|remaining)\s+{_AREAS}(?:\s+(?:and|or)\s+{_AREAS})?"
        rf"(?:\s+(?:of|in)\s+{country})?\s*(?:[.,;:(]|$|\bincluding\b|\bexcept\b|\bwith\b|"
        r"\bbased\b|\bdue\b)",
        text,
        re.I,
    ):
        return "rest"
    stripped = _WHOLE_PREFIX.sub("", text).strip()
    head = _CUT.split(stripped, maxsplit=1)[0].strip()
    head = re.sub(r"^the\s+", "", head, flags=re.I).strip()
    if not head:
        return "part"
    folded = head.casefold().replace("’", "'")
    named = folded in {"country", "whole country", *forms} or any(
        folded.startswith(f"{form} and ") for form in forms
    )
    if named or resolve_name(head) == code:
        return "rest" if _EXCEPT.search(stripped) else "whole"
    return "part"


def _combined_level(statements: list[tuple[int, str]]) -> int:
    """Country level from (severity, scope) statements; severity 4 = all travel, 3 = all but
    essential travel. 'The rest of' advice covers the whole country only at the lowest
    severity found anywhere on the page."""
    partial = [severity for severity, scope in statements if scope == "part"]
    candidates = [severity for severity, scope in statements if scope == "whole"]
    candidates += [min([severity, *partial]) for severity, scope in statements if scope == "rest"]
    if candidates:
        return max(candidates)
    return 2 if partial else 1


def uk_level(page: str, code: str, names: Iterable[str] = ()) -> dict | None:
    """Level derived from one FCDO travel advice page, or None if this is not such a page.

    Returns {"level": 1..4, "covid": bool, "evidence": [...]}; covid is True when the level
    is higher than it would be without advice that mentions COVID-19.
    """
    title = uk_page_title(page)
    if not title or "foreign travel advice" not in page.lower():
        return None
    names = [title, *names]
    lines = _text_lines(page)
    statements: list[tuple[int, str, bool, str]] = []
    for i, line in enumerate(lines):
        parts = _UK_PARTS.search(line)
        if parts and not _NEGATED.search(line[: parts.start()]):
            # severity 4 so that it never lowers 'the rest of' advice (see _combined_level)
            statements.append((4, "part", False, line))
        for match in _UK_ADVICE.finditer(line):
            if _NEGATED.search(line[: match.start()]):
                continue
            if "dual" in (match.group(1) or "").lower():
                continue  # advice for dual nationals only
            severity = 3 if match.group(2).lower().startswith("all but") else 4
            target = _SENTENCE_END.split(match.group(3).strip(), maxsplit=1)[0].strip()
            if target and _NOT_A_PLACE.search(target):
                continue
            targets = [target] if target else []
            if not target:
                j = i + 1
                while j < len(lines) and lines[j].startswith("•") and len(targets) < 25:
                    targets.append(lines[j][1:].strip())
                    j += 1
            for item in targets or [""]:
                covid = bool(_COVID.search(line) or _COVID.search(item))
                scope = advice_scope(item, code, names)
                statements.append((severity, scope, covid, item or line))
    level = _combined_level([(s, scope) for s, scope, _c, _t in statements])
    without = _combined_level([(s, scope) for s, scope, c, _t in statements if not c])
    evidence = [
        f"{'all' if s == 4 else 'essential'}/{scope}: {text[:90]}"
        for s, scope, _c, text in statements
        if scope != "part" or len(statements) <= 4
    ]
    return {"level": level, "covid": without < level, "evidence": evidence[:6]}


def resolve_series(
    dates: list[date],
    fetch: Callable[[int], dict | None],
    step: int = UK_GRID_STEP,
    max_gap: int = BRIDGE_DAYS,
) -> tuple[list[dict | None], int]:
    """Levels for a list of snapshot dates while fetching as few snapshots as possible.

    Every `step`-th snapshot (and the last) is fetched; where two fetched neighbours differ, or
    are more than `max_gap` days apart, the snapshots between them are bisected. Snapshots
    between two fetched neighbours with the same level are inferred (marked "inferred").
    Returns the per-snapshot states (None = unknown) and the number of fetches.
    """
    n = len(dates)
    known: dict[int, dict | None] = {}

    def get(i: int) -> dict | None:
        if i not in known:
            known[i] = fetch(i)
        return known[i]

    def valid_near(a: int, b: int, preferred: int) -> int | None:
        """First index strictly between a and b, nearest to `preferred`, that parses."""
        order = sorted(range(a + 1, b), key=lambda i: (abs(i - preferred), i))
        for i in order:
            if get(i) is not None:
                return i
        return None

    if n == 0:
        return [], 0
    grid = sorted(set(range(0, n, step)) | {n - 1})
    anchors: list[int] = []
    for i in grid:
        if get(i) is not None:
            anchors.append(i)
        elif i + 1 < n and (i + 1) not in grid and get(i + 1) is not None:
            anchors.append(i + 1)
    if not anchors and n:
        found = valid_near(-1, n, 0)
        anchors = [found] if found is not None else []
    stack = list(zip(anchors, anchors[1:], strict=False))
    while stack:
        a, b = stack.pop()
        if b - a <= 1:
            continue
        same = known[a]["level"] == known[b]["level"]
        if same and (dates[b] - dates[a]).days <= max_gap:
            continue
        mid = valid_near(a, b, (a + b) // 2)
        if mid is None:
            continue
        stack.extend([(a, mid), (mid, b)])
    states: list[dict | None] = [None] * n
    valid = sorted(i for i, v in known.items() if v is not None)
    for i in valid:
        states[i] = dict(known[i], inferred=False)
    for a, b in zip(valid, valid[1:], strict=False):
        if known[a]["level"] == known[b]["level"] and (dates[b] - dates[a]).days <= max_gap:
            for i in range(a + 1, b):
                states[i] = dict(known[a], inferred=True)
    return states, len(known)


def uk_monthly(
    states: list[tuple[date, dict]], months: list[str], max_gap: int = BRIDGE_DAYS
) -> tuple[dict[str, int], list[str]]:
    """Level on the 1st of each month from dated page states: a snapshot on that day, or the
    same level on both sides no more than max_gap days apart. Also returns the months whose
    level rests on COVID-19 wording."""
    states = sorted(states, key=lambda s: s[0])
    series: dict[str, int] = {}
    covid: list[str] = []
    for month in months:
        day = month_start(month)
        exact = [s for s in states if s[0] == day]
        chosen = None
        if exact:
            chosen = exact[0][1]
        else:
            before = [s for s in states if s[0] < day]
            after = [s for s in states if s[0] > day]
            if before and after:
                prev, nxt = before[-1], after[0]
                if prev[1]["level"] == nxt[1]["level"] and (nxt[0] - prev[0]).days <= max_gap:
                    chosen = prev[1]
        if chosen is not None:
            series[month] = chosen["level"]
            if chosen.get("covid"):
                covid.append(month)
    return series, covid


def uk_order(current: dict[str, int], seed: int = UK_RANDOM_SEED) -> tuple[list[str], list[str]]:
    """Processing order: countries at UK level >= 3 today, then UK_RANDOM_OTHERS random others
    (fixed seed), then everything else. Returns (order, subset)."""
    severe = sorted(c for c, level in current.items() if level >= 3)
    others = sorted(c for c in current if c not in severe)
    picked = sorted(random.Random(seed).sample(others, min(UK_RANDOM_OTHERS, len(others))))
    subset = severe + picked
    rest = [c for c in others if c not in picked]
    return subset + rest, subset


def cdx_by_month(rows: list[list[str]]) -> dict[str, list[str]]:
    """Group CDX rows (first column = timestamp; header row skipped) into {YYYY-MM: [ts, ...]}."""
    grouped: dict[str, list[str]] = {}
    for row in rows:
        if not row or not row[0].isdigit():
            continue
        ts = row[0]
        grouped.setdefault(f"{ts[:4]}-{ts[4:6]}", []).append(ts)
    for values in grouped.values():
        values.sort()
    return grouped


def level_counts(series: dict[str, dict[str, int]]) -> dict[str, int]:
    counts = {str(k): 0 for k in range(1, 5)}
    for months in series.values():
        for level in months.values():
            counts[str(level)] += 1
    return counts


def change_points(months: dict[str, int]) -> str:
    """Compact history such as '2018-02:2 2020-04:4 2021-07:3' with '?' after a gap."""
    out, last, prev_month = [], None, None
    for month in sorted(months):
        level = months[month]
        gap = prev_month is not None and month_list(prev_month, month)[1:-1]
        if level != last or gap:
            out.append(f"{month}:{level}{'?' if gap else ''}")
        last, prev_month = level, month
    return " ".join(out)


def combine(us_part: dict, uk_part: dict, built: date) -> dict:
    notes = [*us_part.get("notes", []), *uk_part.get("notes", [])]
    return {
        "version": 1,
        "built": built.isoformat(),
        "us": us_part.get("us", {}),
        "us_other": us_part.get("us_other", {}),
        "uk": uk_part.get("uk", {}),
        "uk_covid": uk_part.get("uk_covid", {}),
        "coverage": {"us": us_part.get("coverage", {}), "uk": uk_part.get("coverage", {})},
        "notes": notes,
    }


# ---------------------------------------------------------------- network (CI only)


class Fetcher:
    """Sequential, polite HTTP client: a pause before every request, retries with backoff,
    and a deadline after which nothing more is requested."""

    def __init__(self, deadline: float, pause: float = PAUSE_SECONDS):
        import httpx

        self.client = httpx.Client(
            headers={"User-Agent": USER_AGENT},
            timeout=90,
            follow_redirects=True,
        )
        self.deadline = deadline
        self.pause = pause
        self.requests = 0
        self.failures = 0

    def expired(self) -> bool:
        return time.monotonic() > self.deadline

    def get(self, url: str, params: dict | None = None, attempts: int = 4) -> bytes | None:
        for attempt in range(attempts):
            if self.expired():
                return None
            time.sleep(self.pause)
            self.requests += 1
            try:
                response = self.client.get(url, params=params)
                if response.status_code == 404:
                    return None
                if response.status_code == 429 or response.status_code >= 500:
                    raise RuntimeError(f"status {response.status_code}")
                response.raise_for_status()
                return response.content
            except Exception as exc:  # noqa: BLE001 - retry, then give up on this URL
                wait = 15 * (2**attempt)
                print(f"  [retry {attempt + 1}] {url[:110]} {type(exc).__name__}: {exc} ({wait}s)")
                time.sleep(wait)
        self.failures += 1
        return None

    def cdx(self, url: str, start: str, end: str, collapse: str) -> list[list[str]]:
        content = self.get(
            CDX_URL,
            params={
                "url": url,
                "output": "json",
                "from": start,
                "to": end,
                "filter": "statuscode:200",
                "collapse": collapse,
                "fl": "timestamp,statuscode",
            },
        )
        if not content:
            return []
        try:
            return json.loads(content)
        except ValueError:
            return []

    def snapshot(self, ts: str, url: str) -> str | None:
        content = self.get(SNAPSHOT_URL.format(ts=ts, url=url), attempts=3)
        if content is None:
            return None
        if content[:2] == b"\x1f\x8b":
            try:
                content = gzip.decompress(content)
            except OSError:
                return None
        return content.decode("utf-8", "replace")


def build_us(fetcher: Fetcher) -> dict:
    months = month_list()
    candidates: dict[str, list[tuple[str, str]]] = {}
    for url, start in US_PAGES:
        rows = fetcher.cdx(url, start, LAST_MONTH.replace("-", ""), "timestamp:8")
        print(f"[us] CDX {url}: {max(len(rows) - 1, 0)} daily captures")
        for month, stamps in cdx_by_month(rows).items():
            candidates.setdefault(month, []).extend((ts, url) for ts in stamps)
    observations, used, unresolved = [], {}, set()
    for month in ["2017-12", *months]:
        tried = 0
        for ts, url in sorted(candidates.get(month, [])):
            if tried >= 3 or fetcher.expired():
                break
            tried += 1
            page = fetcher.snapshot(ts, url)
            rows, names = parse_us_table(page or "")
            if len(rows) >= 100:
                observations.append((timestamp_date(ts), rows))
                used[month] = ts
                unresolved.update(names)
                print(f"[us] {month} {ts}: {len(rows)} countries")
                break
            print(f"[us] {month} {ts}: table not found ({len(rows)} rows)")
    series, counts = us_monthly(observations, months)
    series, other = split_other(series)
    missing = [m for m in months if not any(m in s for s in series.values())]
    return {
        "us": series,
        "us_other": other,
        "coverage": {
            "source": "travel.state.gov travel advisories summary table via Wayback Machine",
            "snapshots": used,
            "months_without_snapshot": [m for m in months if m not in used],
            "months_with_no_level": missing,
            "countries": len(series),
            "country_months": sum(len(s) for s in series.values()),
            "direct": counts["direct"],
            "bridged": counts["bridged"],
            "levels": level_counts(series),
            "other_country_months": sum(len(v) for v in other.values()),
            "unresolved_labels": sorted(unresolved),
        },
        "notes": [
            "US: the four-level system started on 2018-01-10, so 2018-01 has no US level.",
            "US: levels are as published, including COVID-19-driven levels (2020-2022).",
            "US: us_other lists months where the table gave 'Other' (advice by region only, "
            "no country level); those months are absent from us.",
        ],
    }


def _uk_current(fetcher: Fetcher) -> tuple[dict[str, int], dict[str, tuple[str, str]]]:
    from geointel.risk.sources import fcdo

    content = fetcher.get(UK_INDEX_URL)
    index = json.loads(content) if content else {}
    current: dict[str, int] = {}
    slugs: dict[str, tuple[str, str]] = {}
    for child in (index.get("links") or {}).get("children") or []:
        base_path, title = child.get("base_path") or "", child.get("title") or ""
        slug = base_path.rstrip("/").rsplit("/", 1)[-1]
        code = resolve_name(title)
        if not code or not slug or code in slugs:
            continue
        slugs[code] = (slug, title)
        page = fetcher.get(child["api_url"]) if child.get("api_url") else None
        if page:
            _code, parsed = fcdo.parse_country(json.loads(page))
            if parsed:
                current[code] = parsed["level"]
    return current, slugs


def build_uk(fetcher: Fetcher) -> dict:
    months = month_list()
    start = time.monotonic()
    pause = fetcher.pause
    fetcher.pause = 0.2  # the live GOV.UK index is not the Wayback Machine
    current, slugs = _uk_current(fetcher)
    fetcher.pause = pause
    print(f"[uk] live index: {len(slugs)} countries, {len(current)} with a current level")
    order, subset = uk_order(current)
    series: dict[str, dict[str, int]] = {}
    covid: dict[str, list[str]] = {}
    done, fetches, failed_pages = [], 0, 0
    for code in order:
        if fetcher.expired():
            break
        slug, title = slugs[code]
        stamps: dict[str, tuple[str, str]] = {}
        for name in (slug, *UK_OLD_SLUGS.get(slug, ())):
            url = UK_PAGE.format(slug=name)
            rows = fetcher.cdx(url, "201712", "202601", "timestamp:6")
            for month, values in cdx_by_month(rows).items():
                if month not in stamps or values[0] < stamps[month][0]:
                    stamps[month] = (values[0], url)
        listing = sorted(stamps.values())
        dates = [timestamp_date(ts) for ts, _ in listing]
        bad = 0

        def fetch(i: int, listing=listing, code=code, title=title) -> dict | None:
            nonlocal bad
            ts, url = listing[i]
            page = fetcher.snapshot(ts, url)
            parsed = uk_level(page or "", code, [title])
            if parsed is None:
                bad += 1
            return parsed

        states, count = resolve_series(dates, fetch)
        fetches += count
        failed_pages += bad
        if fetcher.expired():
            print(f"[uk] {code}: time limit reached, country dropped")
            break
        previous = None
        for d, state in zip(dates, states, strict=True):
            if state is None or state["inferred"]:
                continue
            if state["level"] != previous:
                print(f"    {code} {d} {previous}->{state['level']}: {state.get('evidence')}")
            previous = state["level"]
        dated = [(d, s) for d, s in zip(dates, states, strict=True) if s is not None]
        monthly, covid_months = uk_monthly(dated, months)
        if monthly:
            series[code] = monthly
        if covid_months:
            covid[code] = covid_months
        done.append(code)
        print(
            f"[uk] {code} ({slug}): {len(listing)} snapshots, {count} fetched, {bad} unparsed, "
            f"{len(monthly)} months: {change_points(monthly)}"
        )
    return {
        "uk": series,
        "uk_covid": covid,
        "coverage": {
            "source": "gov.uk/foreign-travel-advice/<country> pages via Wayback Machine",
            "current_levels_from": UK_INDEX_URL,
            "countries_listed": len(slugs),
            "subset_rule": (
                f"countries at UK level >= 3 on the build date plus {UK_RANDOM_OTHERS} random "
                f"others (seed {UK_RANDOM_SEED}); further countries only while time remained"
            ),
            "subset": subset,
            "countries_done": done,
            "subset_done": all(c in done for c in subset),
            "countries_with_levels": len(series),
            "country_months": sum(len(s) for s in series.values()),
            "levels": level_counts(series),
            "snapshots_fetched": fetches,
            "unparsed_snapshots": failed_pages,
            "minutes": round((time.monotonic() - start) / 60, 1),
        },
        "notes": [
            "UK: level derived from the page wording (4 = against all travel to the whole "
            "country, 3 = against all but essential travel to the whole country, 2 = advice "
            "against travel to parts, 1 = none); 'the rest of <country>' counts as the whole "
            "country.",
            "UK: uk_covid lists months whose whole-country level rests only on COVID-19 "
            "wording; uk keeps them as published.",
        ],
    }


def _summary(result: dict) -> None:
    for key in ("us", "uk"):
        series = result.get(key, {})
        months = sorted({m for s in series.values() for m in s})
        print(
            f"SUMMARY {key}: countries={len(series)} country_months="
            f"{sum(len(s) for s in series.values())} months={len(months)} "
            f"first={months[0] if months else '-'} last={months[-1] if months else '-'} "
            f"levels={level_counts(series)}"
        )
        for code in ("AFG", "UKR", "RUS", "ISR", "MLI", "MEX", "VEN", "FRA", "SDN", "MMR"):
            if code in series:
                print(f"  {key} {code}: {change_points(series[code])}")
        gaps: dict[str, int] = {}
        for code, values in series.items():
            missing = [m for m in month_list(months[0], months[-1]) if m not in values]
            if missing:
                gaps[code] = len(missing)
        print(
            f"  {key} countries with gaps: {len(gaps)}; largest: "
            f"{sorted(gaps.items(), key=lambda kv: -kv[1])[:15]}"
        )
    for code, values in sorted(result.get("us_other", {}).items()):
        print(f"  us_other {code}: {values[0]}..{values[-1]} ({len(values)} months)")
    unresolved = (result.get("coverage") or {}).get("unresolved_labels")
    if unresolved is not None:
        print(f"  unresolved labels: {unresolved}")


def main(argv: list[str] | None = None) -> int:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args:
        print("usage: mfa_history us OUT [MINUTES] | uk OUT [MINUTES] | combine US UK OUT")
        return 2
    command = args[0]
    if command in ("us", "uk"):
        minutes = float(args[2]) if len(args) > 2 else 60.0
        fetcher = Fetcher(time.monotonic() + minutes * 60)
        part = build_us(fetcher) if command == "us" else build_uk(fetcher)
        part["coverage"]["requests"] = fetcher.requests
        part["coverage"]["failed_requests"] = fetcher.failures
        with open(args[1], "w", encoding="utf-8") as handle:
            json.dump(part, handle, sort_keys=True)
        _summary(part)
        return 0
    if command == "combine":
        with open(args[1], encoding="utf-8") as handle:
            us_part = json.load(handle)
        with open(args[2], encoding="utf-8") as handle:
            uk_part = json.load(handle)
        result = combine(us_part, uk_part, datetime.now().date())
        with open(args[3], "w", encoding="utf-8") as handle:
            json.dump(result, handle, sort_keys=True, separators=(",", ":"))
        _summary(result)
        print("COVERAGE", json.dumps(result["coverage"], sort_keys=True)[:4000])
        return 0
    print(f"unknown command {command}")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
