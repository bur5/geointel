"""Rule checks on machine-classified news signs: context, duplicates and corroboration.

The language model that sorts headlines into warning signs makes mistakes a simple rule can
catch. On 2026-11-28 "Putin's special envoy uses AI to prepare a deal with Ukraine" was stored
as "embassy evacuations" (a last-stage sign) and, together with two unrelated stories, raised
Russia's internal-conflict probability from 22% to 33% (site audit, 2026-12-10). Three rules
(model 1.23.0):

* **Context.** A sign of the last stage before an attack (``final`` group) needs its own words
  in the headline (evacuation, airspace, field hospital ...). A headline about talks, a deal or
  a ceasefire is not a sign of preparation for war unless it also reports violence or a threat
  (strike, attack, warns ...).
* **Meaning** (1.27.0). Four more signs need words of what they claim: troops ("posture": forces
  AND a movement, build-up, exercise or readiness), repression (an arrest, ban or dispersal, not
  a story about war, crime or migration), legal groundwork (annexation, recognition, war powers)
  and staged incidents. On 23 December 2026 only 14 of 134 stored "troops" headlines were about
  troop movements (the rest: air strikes, border crossings, a migrant caravan); 1 of 17 "legal"
  and 0 of 11 "staged" ones were right (docs/sign-words-2026-12-24.md). The words are looked for
  in the headline and in its one-line English summary, so headlines in any language can pass.
* **Duplicates.** One story is counted once: links are compared without tracking parameters,
  ports and ``www.``, and near-identical headlines within three days are one story.
* **Corroboration.** A last-stage sign from the news counts only when at least two independent
  outlets report it or an official source (government, UN, NATO, EU) does. Otherwise it is shown
  as "awaiting confirmation" and does not move any probability or alert level.

Headlines are untrusted data; these rules only drop or weaken entries, never act on them.
"""

import re
from collections.abc import Iterable, Mapping
from datetime import date
from urllib.parse import urlsplit

# Signs of preparation for war or escalation: talks about peace are not evidence of them.
ESCALATION_SIGNS = frozenset(
    {
        "posture",
        "mobilization",
        "personnel",
        "medical",
        "logistics",
        "masking",
        "rhetoric",
        "legal",
        "staged",
        "diplomatic",
        "airspace",
        "cyber",
        "economic_prep",
        "hybrid",
        "intel_warning",
    }
)

_I = re.I | re.U

# Talks, deals, ceasefires (EN, RU, UK, FR, ES/PT/IT, DE, HR). Stems match at a word start.
NEGOTIATION = re.compile(
    r"(?<!\w)(?:"
    r"talks|negotiat\w*|peace|ceasefire|cease-fire|truce|armistice|deal|agreement|accord|"
    r"mediat\w*|summit|"
    r"переговор\w*|соглашени\w*|договор[её]нност\w*|перемири\w*|"
    r"мирн\w* (?:план|переговор|договор|процес|соглашени|инициатив|урегулир|угод|"
    r"ініціатив)\w*|"
    r"прекращени\w* огня|урегулировани\w*|саммит\w*|посредни\w*|"
    r"угод\w*|домовленост\w*|перемир'?\w*|припинен\w* вогню|врегулюванн\w*|саміт\w*|"
    r"посередн\w*|"
    r"négoci\w*|pourparlers|paix|cessez-le-feu|trêve|"
    r"negocia\w*|acuerdo\w*|acordo\w*|accordo\w*|alto el fuego|cessar-fogo|"
    r"cessate il fuoco|tregua|paz|"
    r"verhandl\w*|abkommen|waffenstillstand|waffenruhe|frieden\w*|"
    r"pregovor\w*|primirj\w*|sporazum\w*"
    r")",
    _I,
)

# Violence or a threat in the same headline outweighs the talk around it ("strikes a vessel amid
# peace efforts", "warns despite talks"): such headlines keep the model's sign.
ESCALATION_WORDS = re.compile(
    r"(?<!\w)(?:"
    r"strike[sd]?|struck|kill\w*|attack\w*|missile\w*|nuclear|warhead\w*|sabotage|bomb\w*|"
    r"shell\w*|invad\w*|invasion|warns?|warning|threat\w*|intensif\w*|escalat\w*|massing|"
    r"masses|massed|violat\w*|incumpl\w*|"
    r"удар\w*|атак\w*|убит\w*|убил\w*|ракет\w*|ядерн\w*|диверси\w*|угрож\w*|угроз\w*|"
    r"пригроз\w*|вторж\w*|наруш\w*|обстр[еі]л\w*|загин\w*|погроз\w*|порушен\w*"
    r")",
    _I,
)

# Words that must be in a headline before it can carry a last-stage sign.
EVIDENCE: dict[str, re.Pattern] = {
    "diplomatic": re.compile(
        r"evacu\w*|évacu\w*|evakuier\w*|[еэ]вакуа\w*|[еэ]вакуи\w*|[еэ]вакуй\w*|[еэ]вакую\w*|"
        r"ordered departure|authori[sz]ed departure|draw\s?down|non-?essential (?:staff|personnel)|"
        r"(?:citizens|nationals|staff|diplomats|americans|britons)\b.{0,40}\bleave\b|"
        r"\bleave\b.{0,25}\b(?:the country|immediately|now|without delay)|"
        r"(?:shut|shuts|closes|closed|closing|suspends?|suspended)\s+(?:its\s+|the\s+)?embass\w*|"
        r"embass\w*\s+(?:closes|closed|shut|suspends?|suspended)|"
        r"destroy\w*\s+(?:classified\s+)?documents|burn\w*\s+documents|"
        r"покинуть (?:страну|территорию)|выехать из|закры\w* посольств\w*|"
        r"посольств\w* закры\w*|уничтож\w* документ\w*|сокра\w* персонал\w* посольств\w*|"
        r"залишити (?:країну|територію)|виїхати з|закри\w* посольств\w*|посольств\w* закри\w*|"
        r"знищ\w* документ\w*|"
        r"quitter (?:le pays|immédiatement)|ferm\w* (?:son |de l'|l')?ambassade|rapatri\w*|"
        r"repatri\w*|rimpatri\w*|salir del país|abandonar el país|deixar o país|"
        r"lasciare il paese|cierr\w* (?:la |su )?embajada|"
        r"land verlassen|botschaft\w* (?:geschlossen|schließt)|schließt\w* botschaft",
        _I,
    ),
    "airspace": re.compile(
        r"airspace|air space|notam|no-fly|flights? (?:suspended|halted|banned)|"
        r"воздушн\w* пространств\w*|закры\w* неб\w*|полет\w* запрещ\w*|повітрян\w* прост\w*|"
        r"espace aérien|espacio aéreo|espaço aéreo|spazio aereo|luftraum|zračn\w* prostor\w*|"
        r"przestrze\w* powietrzn\w*|gaisa telp\w*|hava sahas\w*|oro erdv\w*",
        _I,
    ),
    "medical": re.compile(
        r"blood|field hospital\w*|hospitals? (?:on|put on) (?:alert|war footing)|"
        r"кров\w*|госпитал\w*|госпітал\w*|"
        r"hôpita\w* de campagne|sang\b|sangre|sangue|hospital de campaña|ospedale da campo|"
        r"feldlazarett\w*|blutkonserv\w*",
        _I,
    ),
    "masking": re.compile(
        r"marking\w*|insignia|radio silence|опознавательн\w*|радиомолчани\w*|"
        r"розпізнавальн\w*|радіомовчанн\w*",
        _I,
    ),
}

# --------------------------------------------------------------------------------------
# Meaning of four signs (1.27.0)

_FORCES = (
    r"(?:troops?|soldiers?|forces|army|military|marines|navy|naval|fleet|warships?|warplanes?|"
    r"aircraft carriers?|battalions?|brigades?|divisions?|platoons?|regiments?|tanks?|artillery|"
    r"missiles?|missile systems?|rocket launchers?|air defen[cs]es?|defen[cs]e systems?|"
    r"fighter jets?|bombers?|reinforcements|heavy weapons|armou?red vehicles|armou?r|convoys?|"
    r"strike groups?|navies|armies|units)"
)
_MOVES = (
    r"(?:deploy\w*|redeploy\w*|build(?:s|ing)?[- ]?up|built up|buildup|mass(?:es|ed|ing)|amass\w*|"
    r"reinforc\w*|fortif\w*|concentrat\w*|station(?:s|ed|ing)|transferr\w*|relocat\w*|"
    r"mov(?:e|es|ed|ing)|sen(?:d|ds|t|ding)|arriv\w*|gather\w*|cross(?:es|ed|ing)? into|"
    r"to station|order(?:s|ed) (?:\w+ ){0,2}(?:in)?to|"
    r"head(?:s|ed|ing)? (?:to|for|west|east|north|south)|"
    r"face[- ]off|calls? up|on (?:the )?(?:high|highest|full) alert)"
)
_FORCES_RU = (
    r"(?:войск\w*|арми\w*|военн\w*|солдат\w*|десант\w*|флот\w*|корабл\w*|бригад\w*|дивизи\w*|"
    r"батальон\w*|танк\w*|техник\w*|ракетн\w*|авиаци\w*|військ\w*|армі\w*|військов\w*)"
)
_MOVES_RU = (
    r"(?:развер(?:н|т)\w*|развёр\w*|разверты\w*|переброс\w*|перебрас\w*|стягива\w*|стянул\w*|"
    r"наращива\w*|нарастил\w*|сосредото\w*|размест\w*|размеща\w*|"
    r"розгорт\w*|розгорн\w*|перекид\w*|стягу\w*|нарощу\w*|зосередж\w*|розміст\w*|розміщ\w*)"
)


def _near(a: str, b: str, gap: int = 60) -> str:
    """Both expressions within ``gap`` characters of each other, in any order."""
    return rf"\b{a}\b.{{0,{gap}}}\b{b}\b|\b{b}\b.{{0,{gap}}}\b{a}\b"


_POSTURE = re.compile(
    _near(_FORCES, _MOVES)
    + "|"
    + _near(_FORCES_RU, _MOVES_RU)
    + r"|\breinforc\w* (?:the |its |their )?border\w*|\bусил\w* (?:охран\w* )?границ\w*|"
    r"\bcombat[- ](?:readiness|ready|patrols?|alert|duty)\b|\bwar footing\b|"
    r"\bmilitary (?:build[- ]?up|pressure|movements?)\b|\btroop (?:movements?|build[- ]?up)\b|"
    r"\bбоев\w* (?:дежурств\w*|патрулирован\w*|готовност\w*)|\bбойов\w* (?:чергуван\w*|готовн\w*)|"
    # exercises: only those of an army or for the case of war, not a civil-defence drill
    + _near(
        r"(?:exercises?|drills?|war ?games?|manoeuvres|maneuvers|учени[йяе]\w*|навчанн\w*)",
        r"(?:army|military|navy|naval|troops|forces|nato|invasion|attack|joint|live[- ]fire|"
        r"around|near|off|войск\w*|военн\w*|боев\w*|військов\w*|бойов\w*|вторжени\w*)",
        40,
    ),
    _I,
)
# Moving away or calling a move off is the opposite of the sign.
_REVERSAL = re.compile(
    r"\b(?:suspend\w*|halt(?:s|ed|ing)?|cancel\w*|postpon\w*|withdr[ae]w\w*|pull(?:s|ed|ing)? "
    r"(?:back|out)|return(?:s|ed|ing)? to (?:\w+ )?bases?|"
    r"приостанов\w*|отмен[ия]\w*|отложи\w*|отвод\w*|вывод\w* войск|"
    r"призупин\w*|скасува\w*|відвед\w*)\b",
    _I,
)
# Soldiers against protests, gangs or migrants, and after disasters, say nothing about a border.
_INSIDE = re.compile(
    r"\b(?:protest\w*|riots?|on the streets|gangs?|cartels?|migrants?|caravan|floods?|"
    r"earthquake|wildfires?|hurricane|протест\w*|беспоряд\w*|мигрант\w*|наводнени\w*)\b",
    _I,
)

# Repression: the act is enough, because headlines often give only a name ("Navalny jailed"), but
# the same words about war, crime or migration are another story.
_REPRESSION = re.compile(
    r"\b(?:arrest\w*|detain\w*|jail\w*|imprison\w*|sentenc\w*|crackdowns?|"
    r"crack(?:s|ed|ing)? down|ban(?:s|ned|ning)?|barr(?:s|ed|ing)|bars?|repress\w*|persecut\w*|"
    r"tear gas|rubber bullets|water cannons?|tortur\w*|flogg\w*|censor\w*|abduct\w*|"
    r"execut(?:es|ed)|"
    r"dissolv\w*|outlaw\w*|extremist|treason|exil\w*|dispers\w*|"
    r"freez\w* (?:the )?assets|strip(?:s|ped)?|political prisoners?|"
    r"state of emergency|emergency rule|martial law|curfews?|governor'?s? rule|direct rule)\b|"
    + _near(
        r"(?:shut(?:s|ting)?|clos(?:es|ed|ure)|destroy\w*|suspend\w*|raid(?:s|ed)?|kill\w*|shot|"
        r"charg(?:es|ed)|gets \d+ years|silenc\w*)",
        r"(?:opposition\w*|protest\w*|activists?|dissidents?|critics?|journalists?|media|"
        r"newspapers?|broadcasters?|tv|human rights|rights groups?|ngos?|internet)",
        60,
    )
    + r"|\b(?:репресси|разгон|разогна|арест|заарешт|задерж|затрим|приговор|засудил|осужд|осудил|"
    r"запрети|запрещ|заборон|слезоточив|сльозогін|политзаключ|політв)\w*",
    _I,
)
_NOT_REPRESSION = re.compile(
    r"\b(?:air ?strikes?|air ?raids?|air attacks?|bombings?|strikes? (?:in|on|kills?)|militants?|"
    r"hamas|hezbollah|terror\w* cells?|cells linked|drug|cartels?|gangs?|heist|fraud|murder|"
    r"embezzl\w*|enrichment|extradit\w*|acquit\w*|spying|espionage|birthright|"
    r"ice (?:raids?|arrests?|crackdowns?)|overturn\w*|prison riot)\b",
    _I,
)
_LEGAL = re.compile(
    r"\bannex\w*|\brecogni[sz]\w*\b.{0,50}\b(?:independen\w*|sovereign\w*|breakaway|"
    r"separatist)\b|\brecogni[sz]\w* (?:the )?(?:independence|sovereignty|statehood)\b|"
    r"\b(?:breakaway|unrecogni[sz]ed|self-proclaimed) "
    r"(?:republics?|regions?|territor\w*|states?)\b|"
    r"\b(?:authori[sz]|approv|back)\w* (?:the )?"
    r"(?:military (?:action|operation|force)|strikes|war)\b|"
    r"\buse of (?:military |armed )?force\b|\bwar powers\b|\bmartial law\b|"
    r"\b(?:votes?|voted|referendum) (?:to|on|in favou?r of) (?:join|claim|annex|secede)\w*|"
    r"\breferendum to (?:join|claim|annex)\b|\bappl\w+ sovereignty\b|\basks? \w+ for protection\b|"
    r"\b(?:law|bill|act|constitution|decree)\b.{0,60}\b(?:secession|hostile state|a (?:new )?state|"
    r"its (?:own )?territory|a province|reunification)\b|"
    r"\bdeclar\w* (?:a )?(?:state of )?war\b|\bright to self-defen[cs]e\b|\barticle 51\b|"
    r"\breferendum on (?:joining|accession|independence)\b|"
    r"\bаннекси\w*|\bанексі\w*|\bпризна\w* (?:независимост|суверенитет)\w*|"
    r"\bпризнани\w* (?:ДНР|ЛНР|\w+ республик)\w*|\bприсоединени\w*|\bприєднанн\w*|"
    r"\bвоенно\w* положени\w*|\bвоєнн\w* стан\w*|"
    r"\bвизна\w* (?:незалежн|суверен)\w*|\bприменени\w* (?:силы|войск|вооруж)\w*|"
    r"\bиспользовани\w* (?:войск|вооруж)\w*|\bобъяв\w* войн\w*|\bоголо\w* війн\w*",
    _I,
)
_STAGED = re.compile(
    r"\bfalse[- ]flag\b|\bprovocations?\b|\bpretext\b|\bfabricat\w*|"
    r"\b(?:was|were|been) staged\b|\bengineer\w* an? incident\b|"
    r"\bstag(?:e|es|ed|ing) (?:an? |the )?(?:\w+ )?(?:attack|incident|provocation|assault|video|"
    r"shelling|explosion)s?\b|\bfake (?:attack|incident|shelling|video)s?\b|"
    r"\bинсцениров\w*|\bпостановочн\w*|\bпровокаци\w*|\bпод (?:ложным|чужим) флагом\b|"
    r"\bінсцен\w*|\bпостановочн\w*|\bпровокац\w*|\bпід (?:чужим|фальшивим) прапором\b",
    _I,
)
MEANING: dict[str, re.Pattern] = {
    "posture": _POSTURE,
    "repression": _REPRESSION,
    "legal": _LEGAL,
    "staged": _STAGED,
}


def _meaning_reject(sign: str, headline: str, summary: str) -> str | None:
    pattern = MEANING.get(sign)
    if pattern is None:
        return None
    parts = [p for p in (headline, summary) if p]
    if not any(pattern.search(p) for p in parts):
        return "no_sign_words"
    text = " | ".join(parts)
    if sign == "repression" and _NOT_REPRESSION.search(text):
        return "another_story"
    if sign == "posture":
        if _REVERSAL.search(text):
            return "opposite"
        if _INSIDE.search(text):
            return "inside_the_country"
    return None


# The last stage before an attack (warning_signs.SIGNS group "final").
FINAL_SIGNS = frozenset({"diplomatic", "airspace", "medical", "masking"})


def context_reject(sign: str, headline: str, summary: str = "") -> str | None:
    """Why a classified headline is not the sign it was given, or None if it may stand.

    ``summary``: the one-line English summary, a translation for headlines in other languages.
    It is used only by the four signs of ``MEANING``; the last-stage signs stay strict."""
    if not headline:
        return None
    evidence = EVIDENCE.get(sign)
    if evidence is not None and not evidence.search(headline):
        return "no_sign_words"
    if (
        sign in ESCALATION_SIGNS
        and evidence is None
        and NEGOTIATION.search(headline)
        and not ESCALATION_WORDS.search(headline)
    ):
        return "negotiation_context"
    return _meaning_reject(sign, headline, summary)


# --------------------------------------------------------------------------------------
# Duplicates


def outlet(url: str, domain: str = "") -> str:
    """The outlet behind a link: host without www./m./amp. and port."""
    host = (domain or urlsplit(url).hostname or "").lower().split(":")[0]
    host = re.sub(r"^(?:www\d?|m|amp|mobile)\.", "", host)
    return host


def canonical_url(url: str) -> str:
    """A link without scheme, www., port, query, fragment and trailing slash."""
    parts = urlsplit(url.strip())
    host = outlet(url)
    path = re.sub(r"/+$", "", parts.path or "")
    path = re.sub(r"/amp$", "", path)
    return f"{host}{path}".lower()


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"\w+", text.lower()) if len(t) > 2}


def similar(a: str, b: str, threshold: float = 0.6) -> bool:
    """Near-identical headlines (word overlap); different languages simply do not match."""
    ta, tb = _tokens(a), _tokens(b)
    if not ta or not tb:
        return False
    return len(ta & tb) / len(ta | tb) >= threshold


STORY_DAYS = 3


def stories(items: list[Mapping]) -> list[list[Mapping]]:
    """Group reports of one sign into stories: same link, or a near-identical headline
    within ``STORY_DAYS`` days."""
    parent = list(range(len(items)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    urls = [canonical_url(str(i.get("url") or "")) for i in items]
    titles = [str(i.get("headline") or "") for i in items]
    days = [date.fromisoformat(str(i["date"])[:10]) for i in items]
    for a in range(len(items)):
        for b in range(a + 1, len(items)):
            same = bool(urls[a]) and urls[a] == urls[b]
            if not same and abs((days[a] - days[b]).days) <= STORY_DAYS:
                same = similar(titles[a], titles[b])
            if same:
                parent[find(a)] = find(b)
    groups: dict[int, list[Mapping]] = {}
    for i, item in enumerate(items):
        groups.setdefault(find(i), []).append(item)
    return list(groups.values())


def dedupe(entries: Iterable[Mapping]) -> list[Mapping]:
    """Entries with the same canonical link, country and sign kept once (first wins)."""
    seen: set[tuple] = set()
    result = []
    for e in entries:
        key = (canonical_url(str(e.get("url") or "")), e.get("country"), e.get("sign"))
        if key in seen:
            continue
        seen.add(key)
        result.append(e)
    return result


# --------------------------------------------------------------------------------------
# Corroboration

_OFFICIAL = re.compile(
    r"(?:^|\.)(?:gov|gouv|gob|govt|mil)(?:\.[a-z]{2})?$|"
    r"(?:^|\.)(?:un\.org|nato\.int|europa\.eu|osce\.org|kremlin\.ru|mid\.ru)$|"
    r"^(?:mfa|mid|mzv|um)\.",
    re.I,
)


def official(host: str) -> bool:
    return bool(_OFFICIAL.search(host or ""))


def confidence(outlets: set[str]) -> str:
    """high: an official source; medium: two or more independent outlets; low: one outlet."""
    if any(official(o) for o in outlets):
        return "high"
    return "medium" if len(outlets) >= 2 else "low"
