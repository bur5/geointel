"""Absolute danger level (1–5) per country, separate from the relative alert ("trend").

The level answers "how dangerous is it here", and it alone drives advice to residents,
travellers, business and people relocating. Whether things got worse than usual is shown
separately as a trend arrow and never changes the level.

Rules (review rounds 2–3, model 1.2.0):

* each event type has a severity class: A (threat to many lives), B (sharp disruption),
  C (inconvenience or local danger);
* the level of a type follows its 12-month probability with class-specific thresholds;
  types shown only as a group (coups, economic crises) give level 2 when "elevated" and no
  level otherwise, and their hidden probability is not published in the drivers;
* natural hazards are regional, so at country scale they do not raise the level; they are
  listed as regional notes until regional estimates exist;
* an ongoing war is a fact, not a probability: a war-intensity conflict (1,000+ battle
  deaths a year) gives level 4, a minor one 3 (internal too since 1.22.0: experiment D found
  minor internal conflicts at level 2 deadlier than level 3), and a country fighting only
  abroad gets 2;
* other deadly violence (UCDP types 2 and 3, 12 months): 25+ deaths give at least 2, 250+ at
  least 3 (rule (a), written 2026-12-09 before it was built and checked on the time machine);
* fresh fighting (1.24.0): 25+ deaths in state-based fighting on the country's own territory in
  12 months give at least 3, also before the yearly UCDP release lists the conflict;
* level 5 is reserved for regions with fighting (needs regional data);
* foreign-ministry advice: the lower median of the available ministries (scale 1–4) may
  raise the model level by one step at most and never lowers it; a gap of two steps or
  more is shown explicitly;
* risks the model does not measure (arbitrary detention of foreigners, terrorism,
  kidnapping, crime) are listed separately from the level.
"""

import re
from collections.abc import Iterable, Mapping

LEVELS = (1, 2, 3, 4, 5)

# Rule (a) (docs/backtest-rules.md, written 2026-12-09): deaths in violence between armed
# groups and against civilians in 12 months -> at least this level. Set from the check.
OTHER_VIOLENCE_STEPS: tuple[tuple[float, int], ...] = ((25.0, 2), (250.0, 3))
# Fresh fighting at home (docs/backtest-rules.md, written and checked 2026-12-23): 25+ such deaths
# not yet in the yearly release were followed by 25+ more within 12 months in 51% (2000-2015)
# and 62% (2016-2020) of cases, against 2% in quiet countries.
FRESH_FIGHTING_DEATHS = 25.0
FRESH_FIGHTING_LEVEL = 3
# Group labels that are information only (the "elevated" check of 1 December 2026).
GROUP_LABEL_INFO_ONLY = frozenset({"coup_attempt"})

CLASS = {
    "interstate_conflict": "A",
    "internal_armed_conflict": "A",
    "major_earthquake": "A",
    "tsunami": "A",
    "coup_attempt": "B",
    "humanitarian_crisis": "B",
    "tropical_cyclone": "B",
    "flood": "B",
    "volcano": "B",
    "mass_protest": "C",
    "political_crisis": "C",
    "economic_crisis": "C",
    "drought": "C",
    "wildfire": "C",
}
HAZARDS = frozenset(
    {"major_earthquake", "tsunami", "tropical_cyclone", "flood", "volcano", "drought", "wildfire"}
)
# Lower bounds of levels 2, 3, 4 for the 12-month probability.
# Class A starts at 2%, not 1%: the base model gives every peaceful country about 1.3% a year
# of internal conflict onset (shrinkage to the world mean), which is not a signal.
THRESHOLDS = {"A": (0.02, 0.05, 0.20), "B": (0.03, 0.15, 2.0), "C": (0.15, 2.0, 2.0)}
# Natural hazards strike regions, not whole countries: at country scale they do not raise the
# level; they are listed as regional notes until regional estimates replace them.
HAZARD_CAP = 1
# Countries whose current interstate wars are fought abroad (expeditionary strikes). Since
# 1.15.0 this list is only a fallback for days without UCDP GED data: with GED, a country at
# interstate war counts as fighting abroad when fewer than HOME_DEATHS people died in fighting
# on its own territory in the last 12 months (Fable round 4, 3.9).
EXPEDITIONARY = frozenset({"USA", "GBR", "FRA", "CAN", "AUS"})
HOME_DEATHS = 25

MINISTRY_RAISES = False  # 1.19.0: ministry advice is shown, not added to the level
ONSET_CAP = 3
REGIONAL_FLOOR_CAP = 4
WAR_KIND = {"interstate_conflict": "interstate", "internal_armed_conflict": "internal"}

NAMES = {
    "ru": {1: "Обычный", 2: "Повышенный", 3: "Высокий", 4: "Очень высокий", 5: "Чрезвычайный"},
    "en": {1: "Normal", 2: "Elevated", 3: "High", 4: "Very high", 5: "Extreme"},
}

# Pattern → (ru, en) for risks to foreigners mentioned by foreign ministries. Patterns are
# whole-word regular expressions (1.12.0): plain substrings matched "mines" inside
# "determines", and "crime" or "health" appear in almost every advisory, so those two tags
# now need wording that says the risk is elevated, not just a mention.
FOREIGNER_TAGS = (
    (
        (
            r"\bwrongful(ly)? detain",
            r"\barbitrar(y|ily) (detain|detention|arrest)",
            r"\bdetain(ed|s|ing)?\b",
            r"\bdetention\b",
        ),
        "detention",
        "произвольные задержания иностранцев",
        "arbitrary detention of foreigners",
    ),
    ((r"\bterror(ism|ist|ists)?\b",), "terrorism", "терроризм", "terrorism"),
    ((r"\bkidnap", r"\bhostages?\b"), "kidnapping", "похищения", "kidnapping"),
    (
        (
            r"\b(violent|serious|high levels? of|widespread|organi[sz]ed) crime\b",
            r"\bcrime (is|remains|rates? (is|are|remain)) (high|common|widespread|prevalent)",
            r"\b(armed robbery|carjacking|express kidnapping)",
        ),
        "crime",
        "преступность",
        "crime",
    ),
    (
        (r"\bcivil unrest\b", r"\bunrest\b", r"\bdemonstrations?\b", r"\bprotests?\b"),
        "unrest",
        "беспорядки и протесты",
        "civil unrest",
    ),
    (
        (
            r"\b(disease )?outbreaks?\b",
            r"\b(epidemic|cholera|ebola|mpox|marburg|plague)\b",
            r"\b(limited|inadequate|poor) (medical|health ?care)",
        ),
        "health",
        "угрозы здоровью",
        "health risks",
    ),
    (
        (r"\blandmines?\b", r"\bunexploded\b", r"\bmines?\b"),
        "mines",
        "мины и неразорвавшиеся боеприпасы",
        "landmines and unexploded ordnance",
    ),
)
_TAG_RES = tuple(
    (re.compile("|".join(words)), key, ru, en) for words, key, ru, en in FOREIGNER_TAGS
)


def type_level(risk: str, p12: float) -> int:
    lows = THRESHOLDS[CLASS[risk]]
    level = 1 + sum(1 for x in lows if p12 >= x)
    return min(level, HAZARD_CAP) if risk in HAZARDS else level


def _horizons(country: Mapping, adjusted: Mapping, risk: str) -> Mapping | None:
    item = adjusted.get(risk) or {}
    if item.get("horizons"):
        return item["horizons"]
    return ((country.get("risks") or {}).get(risk) or {}).get("horizons")


def annualised(horizons: Mapping) -> float:
    """The 12-month probability. Until 1.20.1 the 1-month value ×12 was used when higher, so
    that short spikes showed; but the 1-month value is the yearly chance split over twelve
    months, so ×12 only inflated the yearly one (audit 2026-11-29: Djibouti and Zambia went
    from level 2 to 3, hazards to 100%). Restored once a real monthly model exists."""
    return horizons.get("1y", {}).get("p", 0.0)


def fought_abroad(iso3: str, home_deaths: Mapping[str, float] | None) -> bool:
    if home_deaths is None:
        return iso3 in EXPEDITIONARY
    return home_deaths.get(iso3, 0.0) < HOME_DEATHS


def war_level(iso3: str, kind: str, intensity: int, abroad: bool | None = None) -> int:
    if kind == "interstate":
        if abroad if abroad is not None else iso3 in EXPEDITIONARY:
            return 2
        return 4 if intensity >= 2 else 3
    # 1.22.0 (experiment D, 1 December 2026): minor internal conflicts at level 2 had 25+
    # deaths of any type in 83–89% of years, above level 3, so they give 3 too.
    return 4 if intensity >= 2 else 3


def severity_level(severity: Mapping | None) -> int:
    """INFORM Severity category 4–5 ("high", "very high") → danger level 3, else 2; without
    severity data 2.

    The INFORM index runs 0–10 and its category 1–5. Until 1.16.0 the rule read the index as
    if it were the 1–5 category, so a "medium" crisis (index 4.2) gave level 3."""
    # Humanitarian crises are severity class B: at most level 3 (1.9.2). INFORM scores a
    # crisis, which often affects some regions or groups, not the whole country.
    severity = severity or {}
    try:
        category = int(str(severity.get("category") or "").strip())
    except ValueError:
        category = None
    if category is not None and 1 <= category <= 5:
        return 3 if category >= 4 else 2
    score = severity.get("score")
    if score is None:
        return 2
    return 3 if score >= 6 else 2


# Countries a ministry has no page for: its own, and Palestine at Global Affairs Canada (one
# page with Israel). For every other country a missing level is a gap in our data.
NO_PAGE = {"us": {"USA"}, "uk": {"GBR"}, "ca": {"CAN", "PSE"}, "de": {"DEU"}}


def ministries_missing(country: Mapping, ministries: Iterable[Mapping]) -> list[str]:
    """Ministries that have a page about the country whose level we do not have today. The page
    says so: a missing level is not "normal" and does not enter the median."""
    have = {m["key"] for m in ministries}
    return [k for k, own in NO_PAGE.items() if k not in have and country.get("iso3") not in own]


def ministry_levels(country: Mapping) -> list[dict]:
    result = []
    us = country.get("advisory") or {}
    if us.get("level"):
        result.append(
            {
                "key": "us",
                "level": int(us["level"]),
                "url": us.get("url"),
                "updated": us.get("updated"),
            }
        )
    uk = country.get("advisory_uk") or {}
    if uk.get("level"):
        result.append(
            {
                "key": "uk",
                "level": int(uk["level"]),
                "url": uk.get("url"),
                "updated": uk.get("updated"),
            }
        )
    for key, item in sorted((country.get("advisories") or {}).items()):
        if item and item.get("level"):
            result.append(
                {
                    "key": key,
                    "level": int(item["level"]),
                    "url": item.get("url"),
                    "updated": item.get("updated"),
                }
            )
    return result


def lower_median(values: Iterable[int]) -> int | None:
    ordered = sorted(values)
    if not ordered:
        return None
    return ordered[(len(ordered) - 1) // 2]


def foreigner_risks(country: Mapping) -> list[dict]:
    texts = [str((country.get("advisory") or {}).get("summary") or "")]
    texts += [str(x) for x in (country.get("advisory_uk") or {}).get("restrictions") or []]
    for item in (country.get("advisories") or {}).values():
        texts.append(str((item or {}).get("summary") or ""))
    text = " ".join(texts).lower()
    return [
        {"key": key, "ru": ru, "en": en}
        for pattern, key, ru, en in _TAG_RES
        if pattern.search(text)
    ]


def trend(alert: Mapping | None) -> dict:
    ratio = float((alert or {}).get("ratio") or 1.0)
    direction = "up" if ratio >= 1.5 else "down" if ratio <= 1 / 1.5 else "flat"
    return {"direction": direction, "ratio": round(ratio, 2), "risk": (alert or {}).get("risk")}


def country_danger(
    country: Mapping,
    adjusted: Mapping | None = None,
    intensity: Mapping[str, int] | None = None,
    alert: Mapping | None = None,
    home_deaths: Mapping[str, float] | None = None,
    other_deaths: Mapping[str, float] | None = None,
    state_deaths: Mapping[str, float] | None = None,
) -> dict:
    iso3 = country["iso3"]
    adjusted = adjusted or {}
    intensity = intensity or {}
    drivers: list[dict] = []
    for risk in CLASS:
        state = (country.get("risks") or {}).get(risk) or {}
        kind = WAR_KIND.get(risk)
        if kind and state.get("active"):
            abroad = kind == "interstate" and fought_abroad(iso3, home_deaths)
            # Unknown intensity is not "minor" (Fable round 7, #3): a conflict active this year
            # but missing from last year's UCDP release gets level 3 and is shown as unknown.
            known = intensity.get(kind)
            level = war_level(iso3, kind, known, abroad) if known else (2 if abroad else 3)
            drivers.append(
                {
                    "risk": risk,
                    "class": CLASS[risk],
                    "level": level,
                    "active": True,
                    "intensity": known,
                    "abroad": abroad,
                }
            )
            continue
        if risk == "interstate_conflict" and not state.get("active"):
            # No level from the onset probability of interstate war (1.17.0): it was not
            # better than the world rate on the time machine. Preparation signs are shown as
            # observations; only an ongoing war sets the level.
            continue
        if risk == "humanitarian_crisis" and state.get("active"):
            # An active UN appeal ranges from a cyclone flash appeal to famine; until severity
            # (INFORM Severity, IPC) is loaded, an active appeal alone means level 2.
            level = severity_level(country.get("humanitarian_severity"))
            drivers.append(
                {
                    "risk": risk,
                    "class": "B",
                    "level": level,
                    "active": True,
                    "severity": country.get("humanitarian_severity"),
                }
            )
            continue
        display = ((country.get("risks") or {}).get(risk) or {}).get("display") or {}
        if display.get("mode") == "group":
            # Shown without a percentage (no skill over the world rate on the time machine):
            # the hidden probability neither sets a level nor reaches the page (audit F3).
            if display.get("group") == "elevated":
                # Coups: "elevated" did not hold on validation (1 December 2026: 2.3% against
                # a 1.3% background, intervals overlapping), so it is information, not a level.
                drivers.append(
                    {
                        "risk": risk,
                        "class": CLASS[risk],
                        "level": 1 if risk in GROUP_LABEL_INFO_ONLY else 2,
                        "group": "elevated",
                        "ratio": display.get("ratio"),
                    }
                )
            continue
        horizons = _horizons(country, adjusted, risk)
        if not horizons:
            continue
        p12 = annualised(horizons)
        level = type_level(risk, p12)
        if risk in WAR_KIND:
            # The forecast event is 25+ battle deaths a year, a minor conflict. Its probability
            # must not rank above an ongoing minor conflict, so it gives at most level 3; level
            # 4 comes from a war actually being fought (Fable round 4, #4; 1.10.0).
            level = min(level, ONSET_CAP)
        if risk in HAZARDS:
            # The same bands as the regional page (regional.BANDS), so a hazard's regional
            # level reads the same in both places (audit L3).
            from geointel.risk.regional import _band

            raw = _band(risk, p12)
            if raw > 1:
                drivers.append(
                    {
                        "risk": risk,
                        "class": CLASS[risk],
                        "level": 1,
                        "regional_level": raw,
                        "p12": round(p12, 4),
                        "regional": True,
                    }
                )
            continue
        if level > 1:
            drivers.append(
                {
                    "risk": risk,
                    "class": CLASS[risk],
                    "level": level,
                    "p12": round(p12, 4),
                    "regional": risk in HAZARDS,
                }
            )
    deaths = float((other_deaths or {}).get(iso3, 0.0))
    other_level = max([lv for n, lv in OTHER_VIOLENCE_STEPS if deaths >= n], default=1)
    if other_level > 1:
        drivers.append(
            {"risk": "other_violence", "class": "A", "level": other_level, "deaths": round(deaths)}
        )
    fresh = float((state_deaths or {}).get(iso3, 0.0))
    listed = max([d["level"] for d in drivers if d.get("active") and d["class"] == "A"], default=1)
    if fresh >= FRESH_FIGHTING_DEATHS and listed < FRESH_FIGHTING_LEVEL:
        drivers.append(
            {
                "risk": "fresh_fighting",
                "class": "A",
                "level": FRESH_FIGHTING_LEVEL,
                "deaths": round(fresh),
            }
        )
    drivers.sort(key=lambda d: (-d["level"], d["class"], -d.get("p12", 1.0)))
    model = max([d["level"] for d in drivers], default=1)
    ministries = ministry_levels(country)
    median = lower_median(m["level"] for m in ministries)
    level = model
    raised = False
    # Until 1.19.0 the ministry median could raise the level by one step. On the archived US
    # advisories (2019–2020) that did not put more conflicts at levels 3–4 (97.6% with and
    # without the rule), so by the rule written before the check the advice is shown next to
    # the level without changing it (docs/backtest-rules.md).
    if MINISTRY_RAISES and median is not None and median > model:
        level = min(median, model + 1)
        raised = level > model
    gap = None if median is None else median - model
    return {
        "level": level,
        "model_level": model,
        "drivers": drivers[:6],
        "ministries": ministries,
        "ministries_missing": ministries_missing(country, ministries),
        "ministry_median": median,
        "raised_by_ministries": raised,
        "divergence": gap if gap is not None and abs(gap) >= 2 else None,
        "foreigners": foreigner_risks(country),
        "trend": trend(alert),
    }


def apply_regional(danger: dict, regional: Mapping | None) -> dict:
    """The country level is at least the level at which most of the population lives
    (regional alerts, later regional conflicts); the worst regions are named separately."""
    if not regional:
        return danger
    danger["regional"] = {
        "median": regional["level_median"],
        "max": regional["level_max"],
        "max_regions": regional["max_regions"][:6],
        "max_population_share": regional["max_population_share"],
    }
    # Until levels are computed on a population grid, first-level regions are too coarse to
    # make a whole country "extreme": fighting in part of Oromia and Amhara put all of
    # Ethiopia at 5. The regional floor lifts a country to 4 at most; regions keep their own
    # level 5 on the map (Fable round 4, 3.3; 1.10.0).
    floor = min(regional["level_median"], REGIONAL_FLOOR_CAP)
    if floor > danger["level"]:
        danger["level"] = floor
    return danger


# Two assessments side by side (Fable round 6, 3.9; owner's decision 2026-11-28): "conflict"
# is the GeoIntel level; "for visitors" is the lower median of the foreign ministries, shown
# only when at least two of them have a level. The map colour is the higher of the two; the
# model level itself is not changed by the ministries.
TRAVEL_MIN_MINISTRIES = 2


def add_travel(danger: dict) -> dict:
    ministries = danger.get("ministries") or []
    dates = [str(m["updated"])[:10] for m in ministries if m.get("updated")]
    level = danger.get("ministry_median") if len(ministries) >= TRAVEL_MIN_MINISTRIES else None
    danger["travel"] = {
        "level": level,
        "ministries": len(ministries),
        "updated": max(dates) if dates else None,
        "status": "ok" if level is not None else "no_data",
    }
    if level is not None and level > danger["level"]:
        danger["map_level"], danger["map_by"] = level, "ministries"
    else:
        danger["map_level"], danger["map_by"] = danger["level"], "model"
    return danger


def apply_danger(
    snapshot: Mapping,
    signals: dict,
    intensity: Mapping | None = None,
    regional: Mapping | None = None,
    home_deaths: Mapping[str, float] | None = None,
    other_deaths: Mapping[str, float] | None = None,
    state_deaths: Mapping[str, float] | None = None,
) -> dict:
    """Add ``danger`` to every country entry of ``signals``; returns a level histogram.

    ``home_deaths``: ISO3 -> deaths in fighting on the country's territory in 12 months
    (UCDP GED); None when GED is unavailable, then the EXPEDITIONARY list is used."""
    intensity = intensity or {}
    regional = regional or {}
    histogram = {level: 0 for level in LEVELS}
    for country in snapshot.get("countries", []):
        entry = signals["countries"].setdefault(country["iso3"], {})
        entry["danger"] = add_travel(
            apply_regional(
                country_danger(
                    country,
                    entry.get("adjusted"),
                    intensity.get(country["iso3"]),
                    entry.get("alert"),
                    home_deaths,
                    other_deaths,
                    state_deaths,
                ),
                regional.get(country["iso3"]),
            )
        )
        histogram[entry["danger"]["level"]] += 1
    signals["danger_scale"] = {
        "classes": CLASS,
        "thresholds": {k: list(v) for k, v in THRESHOLDS.items()},
        "hazard_cap": HAZARD_CAP,
        "names": NAMES,
    }
    return histogram
