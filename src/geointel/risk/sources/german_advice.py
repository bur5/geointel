"""Level of the German Foreign Office's advice, read from the text of a country page.

The open data flags (``warning``, ``partialWarning``) mark only a formal Reisewarnung. "Von Reisen
nach Bahrain wird dringend abgeraten" is written in the text and sets no flag, so reading the flags
alone gave level 1 to Bahrain, Kuwait, Cuba and North Korea until 24 December 2026.

The rule was written down before it was checked on the pages: ``docs/germany-advice-rule.md``.
In short: advice about *Reisen* to the whole country gives 3 (against travel) or 4 (a warning),
advice about a part of it gives 2, a page that was read and holds no such advice gives 1. A page
that was not read gives no level at all. The text is untrusted data: it is only searched.
"""

import html
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from functools import lru_cache

WHOLE, REST, PART = "whole", "rest", "part"
AGAINST, WARNING = "against", "warning"

# --------------------------------------------------------------------------------------
# From the page to the sentences of its safety part

_HEADING = re.compile(r"<h([1-6])\b[^>]*>", re.I)
_BLOCK = re.compile(r"</?(?:h[1-6]|p|div|li|ul|ol|dl|dt|dd|tr|td|th|table|section)\b[^>]*>", re.I)
_BREAK = re.compile(r"\s*<br\b[^>]*>\s*", re.I)
_TAG = re.compile(r"<[^>]+>")
# From here on the page gives practical advice (bicycles, malaria, pregnancy, neighbours).
_AFTER_SAFETY = re.compile(
    r"^#\d (?:Reiseinfos|Einreise und Zoll|Gesundheit|Länderinfos|Weitere Hinweise)\b", re.I
)
_SAFETY = re.compile(r"^#\d (?:Aktuelles|Sicherheit)\b", re.I)


def safety_text(content: str) -> str | None:
    """The part of a page before "Reiseinfos" as plain lines; headings start with "#" and their
    rank. None when the page has no "Aktuelles" or "Sicherheit" section: an empty or unknown
    answer is not a page without advice."""
    text = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", content or "")
    text = _HEADING.sub(lambda m: f"\n#{m.group(1)} ", text)
    text = _TAG.sub("", _BLOCK.sub("\n", _BREAK.sub(" ", text)))
    text = html.unescape(text).replace("\u00ad", "").replace("\u200b", "").replace("’", "'")
    lines: list[str] = []
    for raw in text.split("\n"):
        line = re.sub(r"\s+", " ", raw).strip()
        if _AFTER_SAFETY.match(line):
            break
        if line and not re.fullmatch(r"#\d", line):
            lines.append(line)
    return "\n".join(lines) if any(_SAFETY.match(x) for x in lines) else None


_ABBREVIATION = re.compile(
    r"(?:\b(?:St|ca|bzw|Nr|inkl|einschl|ggf|vgl|sog|Mio|Mrd|Abs|Art|evtl|Dr|z\. ?B|u\. ?a|d\. ?h)"
    r"|\b\d{1,2})\.$"
)


# An advice whose places stand in a list: "Vor Reisen in die" / "Provinz Niassa" / "wird gewarnt."
_START = re.compile(
    r"\b(?:von|vor)\s+(?:(?!(?:reisen|von|vor)\b)[\w,/()-]+\s+){0,10}?reisen\b", re.I
)
_VERB = re.compile(r"\b(?:abgeraten|abzuraten|gewarnt)\b", re.I)
_END_OF_LIST = re.compile(r"^\W*(?:wird|werden)\b", re.I)
_NEW_CLAUSE = re.compile(r"^\W*(?:von|vor|vom|es|das|davon|davor|hiervon|hiervor|daher)\b", re.I)
_FULL_STOP = (".", "!", "?")
MAX_LIST = 60


def _joined(text: str) -> list[str]:
    """Lines of the safety part; an advice broken by a list is one line, a heading its own."""
    lines = text.split("\n")
    result: list[str] = []
    at = 0
    while at < len(lines):
        line, at = lines[at], at + 1
        if line.startswith("#"):
            result.append(line[3:])
            continue
        starts = list(_START.finditer(line))
        if starts and not _VERB.search(line, starts[-1].end()) and not line.endswith(_FULL_STOP):
            finished = False
            for end in range(at, min(at + MAX_LIST, len(lines))):
                item = lines[end]
                if item.startswith("#") or _START.search(item):
                    break
                if _VERB.search(item):
                    if _END_OF_LIST.match(item) or not (finished or _NEW_CLAUSE.match(item)):
                        line, at = " ".join([line, *lines[at : end + 1]]), end + 1
                    break
                finished = finished or item.endswith(_FULL_STOP)
        result.append(line)
    return result


def sentences(text: str) -> list[str]:
    result: list[str] = []
    for line in _joined(text):
        start = len(result)
        for piece in re.split(r"(?<=[.!?])\s+(?=[A-ZÄÖÜ„\"(])", line):
            if len(result) > start and _ABBREVIATION.search(result[-1]):
                result[-1] += " " + piece
            else:
                result.append(piece)
    return result


# --------------------------------------------------------------------------------------
# Advice in a sentence

_TRAVEL = r"(?P<kind>(?:(?!(?:reisen|von|vor)\b)[\w,/()-]+\s+){0,10}?)reisen\b"
_FORMS = tuple(
    re.compile(pattern, re.I)
    for pattern in (
        # Von (nicht notwendigen) Reisen nach X wird (derzeit dringend) abgeraten.
        rf"\bvon\s+{_TRAVEL}(?P<object>.*?)\b(?P<against>abgeraten|abzuraten)\b",
        # Vor Reisen nach X wird gewarnt.
        rf"\bvor\s+{_TRAVEL}(?P<object>.*?)\b(?P<warning>gewarnt)\b",
        # Das Auswärtige Amt rät (dringend) von Reisen nach X ab.
        rf"\brät\b(?P<lead>.*?)\bvon\s+{_TRAVEL}(?P<object>.*?)\b(?P<against>ab)\b",
        # Das Auswärtige Amt warnt vor Reisen nach X.
        rf"\bwarnt\b(?P<lead>.*?)\bvor\s+{_TRAVEL}(?P<object>.*?)(?P<warning>$|[.;:])",
        # Abgeraten wird von Reisen nach X. / Gewarnt wird vor Reisen nach X.
        rf"\b(?P<against>abgeraten)\s+wird\b.*?\bvon\s+{_TRAVEL}(?P<object>.*?)(?:$|[.;:])",
        rf"\b(?P<warning>gewarnt)\s+wird\b.*?\bvor\s+{_TRAVEL}(?P<object>.*?)(?:$|[.;:])",
        # Es wird (davon) abgeraten, nach X zu reisen.
        r"\b(?P<against>abgeraten),?\s+(?P<object>(?:nach|in|auf)\b[^.;:]*?)\s+zu\s+reisen\b",
        r"\b(?P<warning>gewarnt),?\s+(?P<object>(?:nach|in|auf)\b[^.;:]*?)\s+zu\s+reisen\b",
    )
)
_AUXILIARY = re.compile(r"\b(?:wird|werden|ist|sind|wurden?)\b", re.I)
_PAST = re.compile(r"\bwurden?\b", re.I)
_NOT = re.compile(r"\bnicht\b", re.I)
_NO_LONGER = re.compile(r"\bnicht\s+(?:mehr|länger)\b", re.I)
# Advice to some people only: "Schwangeren wird von Reisen … abgeraten".
_SOME_PEOPLE = re.compile(
    r"\b(?:schwangeren?|(?:klein)?kindern?|säuglingen?|frauen|doppelstaat\w*|mehrstaat\w*|"
    r"personen|menschen|angehörigen?|journalist\w*|lsbt\w*|lgbt\w*|regimekritik\w*|aktivist\w*|"
    r"alleinreisenden|minderjährigen|immungeschwächten|risikogruppen|reisenden\s+mit)\b",
    re.I,
)

_TO = (
    r"(?:nach|in|ins|auf|an|durch)"
    r"(?:\s*(?:,|und|oder|sowie|/)\s*(?:nach|in|durch|aus|innerhalb|aufenthalten\s+in))*"
)
_ARTICLE = r"(?:(?:das|den|die|dem|der)\s+)?"
_STATE = (
    r"(?:(?:republik|königreich|staat|sultanat|emirat|volksrepublik|bundesrepublik|"
    r"(?:islamische|arabische|kooperative)[nr]?\s+republik)\s+)?"
)
# "die übrigen Landesteile", "alle nicht genannten Gebiete Nigerias": together with the advice
# about the named parts, the whole country. Areas other than "Landesteile" count only when the
# country itself is named after them: "das übrige Grenzgebiet zu Ruanda" and "die übrigen Zonen
# Oromias" are parts.
_BEYOND = (
    rf"^\W*{_TO}\s+(?:(?:alle|sämtliche|die|das|den)\s+)*"
    r"(?:(?:übrige|andere|restliche|sonstige)[nrs]?|(?:\w+\s+und\s+)?nicht\s+genannten?)\s+"
)
_AREAS = r"(?:landesteile\w*|teile\w*|gebiete\w*|regionen|provinzen|bundesstaaten)"
_REST = re.compile(
    rf"{_BEYOND}(?:landesteile\w*|land\b)|^\W*{_TO}\s+den\s+rest\s+des\s+landes\b",
    re.I,
)
_EXCEPT = re.compile(r"\b(?:mit\s+ausnahme|ausgenommen|außer)\b", re.I)
_ALL_OF_IT = re.compile(
    rf"^\W*{_TO}\s+(?:(?:das|dem)\s+(?:(?:gesamte|ganze)[ns]?\s+)?"
    r"(?:land|landesgebiet|staatsgebiet)\b|(?:alle|sämtliche)\s+landesteile\w*)",
    re.I,
)
# How and when to travel is not where: by land, by bus, at night, in the rainy season.
_MANNER = re.compile(
    r"^\W*(?:auf\s+de[mr]\s+\w*(?:weg|straße|strecke|route)\w*|auf\s+den\s+\w*straßen\w*|über\s+land|"
    r"mit|per|bei|ohne|nachts|abends|während|im|am|zur|zu|"
    r"in\s+der\s+(?:nacht|dunkelheit|regenzeit|trockenzeit|dämmerung|hurrikansaison|"
    r"wirbelsturmsaison|monsunzeit)|nach\s+(?:einbruch|sonnenuntergang|mitternacht|anbruch))\b",
    re.I,
)
_PLACE = re.compile(
    r"^\W*(?:nach|in|ins|auf|an|ans|durch|über|entlang|außerhalb|innerhalb|jenseits|abseits|"
    r"nördlich|südlich|östlich|westlich)\b",
    re.I,
)
_ONLY_THERE = re.compile(
    r"^\W*(?:entlang|nahe|nördlich|südlich|östlich|westlich|jenseits|außerhalb|"
    r"in\s+(?:die|den|das)\s+(?:grenz|provinz|region|gebiet))",
    re.I,
)

# Names the ministry also uses besides the one in its list.
_OTHER_NAMES = {
    "BLR": ("Belarus", "Weißrussland"), "CIV": ("Elfenbeinküste",), "COD": ("DR Kongo", "Kongo"),
    "COG": ("Kongo",), "CPV": ("Kap Verde",), "CZE": ("Tschechien",), "GBR": ("Großbritannien",),
    "KOR": ("Südkorea", "Republik Korea"), "MDA": ("Moldau", "Moldawien"),
    "MKD": ("Nordmazedonien",), "NLD": ("Niederlande",), "NRU": ("Nauru",),
    "PRK": ("Nordkorea", "Demokratische Volksrepublik Korea"), "RUS": ("Russland",),
    "SWZ": ("Swasiland",), "TLS": ("Osttimor",), "USA": ("USA", "Vereinigte Staaten"),
}  # fmt: skip


@dataclass(frozen=True)
class Advice:
    scope: str  # WHOLE, REST (the country beyond or except some areas) or PART
    kind: str  # AGAINST or WARNING
    sentence: str


def names(iso3: str, listed: str) -> tuple[str, ...]:
    """Names of a country as they can stand in a sentence. The list writes "Moldau, Republik",
    "USA/Vereinigte Staaten", "Taiwan*"; a bracket may hold another territory (Israel's holds the
    Gaza Strip), so it is dropped."""
    text = re.sub(r"\(.*?\)|\*", " ", listed.replace("’", "'"))
    found = [x.strip() for x in text.split("/")]
    for name in list(found):
        if "," in name:
            head, tail = (x.strip() for x in name.split(",", 1))
            found += [f"{tail} {head}", head]
            found.remove(name)
    return tuple(dict.fromkeys(x for x in (*found, *_OTHER_NAMES.get(iso3, ())) if x))


def _any_name(labels: tuple[str, ...]) -> str:
    """The country under any of its names; German endings of every word are allowed for."""

    def flexible(name: str) -> str:
        words = [re.escape(w).replace(r"\-", r"[-\s]?") for w in name.replace("St.", "St").split()]
        return r"\.?\s+".join(rf"{w}(?:n|r|s|en|es)?" for w in words)

    either = "|".join(flexible(x) for x in sorted(labels, key=len, reverse=True))
    return rf"{_STATE}(?:{either})(?![\w-])"


@lru_cache(maxsize=512)
def _whole_country(labels: tuple[str, ...]) -> re.Pattern[str]:
    """The travel goes to the country itself: "nach Kuba", "in die Vereinigten Arabischen
    Emirate"."""
    return re.compile(
        rf"^\W*(?:und\s+(?:\w+\s+){{0,3}}aufenthalten\s+)?{_TO}\s+{_ARTICLE}"
        rf"(?:(?:gesamte|ganze)[nrs]?\s+)?{_any_name(labels)}(?P<after>.*)$",
        re.I,
    )


@lru_cache(maxsize=512)
def _rest_of_country(labels: tuple[str, ...]) -> re.Pattern[str]:
    """The travel goes to what is left of it: "alle übrigen Gebiete Äthiopiens"."""
    return re.compile(
        rf"{_BEYOND}{_AREAS}(?:\s+und\s+{_AREAS})?\s+"
        rf"(?:des\s+landes\b|(?:(?:der|des|von)\s+)?{_any_name(labels)})",
        re.I,
    )


def _scope(
    place: str, tail: str, own: tuple[str, ...], others: Iterable[tuple[str, ...]]
) -> str | None:
    """Which part of the country the advice covers; None when it names no place or another
    country. ``place`` stands before the verb, ``tail`` after it: "nach X wird mit Ausnahme
    von Y abgeraten"."""
    if found := _whole_country(own).match(place):
        if _ONLY_THERE.match(found.group("after")):
            return PART
        return REST if _EXCEPT.search(found.group("after") + " " + tail) else WHOLE
    if _ALL_OF_IT.match(place):
        return REST if _EXCEPT.search(place + " " + tail) else WHOLE
    if _REST.match(place) or _rest_of_country(own).match(place):
        return REST
    if _MANNER.match(place) or not _PLACE.match(place):
        return None
    if any(_whole_country(labels).match(place) for labels in others):
        return None
    return PART


def advice(text: str, own: tuple[str, ...], others: Iterable[tuple[str, ...]] = ()) -> list[Advice]:
    """Every piece of travel advice in the safety part of a page."""
    others = tuple(others)
    result: list[Advice] = []
    for sentence in sentences(text):
        for form in _FORMS:
            for found in form.finditer(sentence):
                groups = found.groupdict()
                before = sentence[: found.start()] + " " + (groups.get("lead") or "")
                target = groups["object"]
                auxiliary = _AUXILIARY.search(target)
                place = target[: auxiliary.start()] if auxiliary else target
                tail = target[auxiliary.end() :] if auxiliary else ""
                if _NOT.search(tail) or _NO_LONGER.search(before):
                    continue
                if _PAST.search(auxiliary.group() if auxiliary else before):
                    continue
                if _SOME_PEOPLE.search(tail) or (not auxiliary and _SOME_PEOPLE.search(before)):
                    continue
                if scope := _scope(place, tail, own, others):
                    kind = WARNING if groups.get("warning") is not None else AGAINST
                    result.append(Advice(scope, kind, sentence))
    return list(dict.fromkeys(result))


def level(found: Iterable[Advice]) -> tuple[int, bool, str | None]:
    """(level, about a part of the country, the sentence that set it)."""
    found = list(found)
    for scopes, kind, value in (
        ((WHOLE, REST), WARNING, 4),
        ((WHOLE, REST), AGAINST, 3),
    ):
        for item in found:
            if item.scope in scopes and item.kind == kind:
                return value, any(x.scope != WHOLE for x in found), item.sentence
    for item in sorted(found, key=lambda x: x.kind != WARNING):
        return 2, True, item.sentence
    return 1, False, None


def read(text: str, iso3: str, listed: Mapping[str, str]) -> tuple[int, bool, str | None]:
    """Level of ``iso3`` from its safety text; ``listed``: ISO3 → name in the ministry's list."""
    others = tuple(names(code, name) for code, name in listed.items() if code != iso3)
    return level(advice(text, names(iso3, listed.get(iso3, "")), others))


def uncounted(text: str, iso3: str, listed: Mapping[str, str]) -> list[str]:
    """Sentences that advise against something, name the country and are not travel advice by the
    rule. They go to the log, so that a wording the rule does not know is noticed."""
    own = names(iso3, listed.get(iso3, ""))
    counted = {item.sentence for item in advice(text, own)}
    name = re.compile(rf"\b{_any_name(own)}", re.I)
    found = (s for s in sentences(text) if _VERB.search(s) and name.search(s))
    return [s for s in dict.fromkeys(found) if s not in counted]
