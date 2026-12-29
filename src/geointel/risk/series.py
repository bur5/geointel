"""Events that come in series: after one strike the next is likelier in the coming weeks.

The rule, the check and its result are in docs/backtest-rules.md ("Month and year for events that
come in series", 2026-12-24). A scenario is *serial* when its own event happened in two or more
different months of the last 24. For such a scenario:

* the coming month gets the share of the year's hazard that pairs of states showed in the past
  (UCDP GED, cross-border fighting, 1989-2020), by months since the last event, instead of 1/12;
* the same record gives a yearly figure, pooled as the ``series`` component in place of
  ``history`` and with its weight.

The dated events are entered by hand with a public source, like ``accuracy.RESOLUTIONS``, which
also counts. The list need not hold every event: two months and the latest one decide.
"""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from datetime import date

from geointel.risk.accuracy import RESOLUTIONS, RESOLUTIONS_CHECKED

WINDOW = 24  # months of past events that count
SERIAL_MIN = 2  # event-months in the window that make a scenario serial
MONTH_DAYS = 30.4
STALE_DAYS = 45  # an events list not checked for longer is not used
WEIGHT = 0.35  # the weight of the history component it replaces
SOURCE_URL = "https://ucdp.uu.se/downloads/"

# Months since the last event -> (share of the year's hazard in the first month, low, high),
# (chance of an event within 12 months, low, high). Variant T of the rule, all serial pair-months
# with a full outcome (3,040 rows, 53 pairs, GED 21.1); low-high: 90% interval over pairs.
TABLE: tuple[tuple[tuple[int, int], tuple[float, float, float], tuple[float, float, float]], ...]
TABLE = (
    ((1, 1), (0.336, 0.290, 0.381), (0.902, 0.845, 0.932)),
    ((2, 3), (0.235, 0.194, 0.289), (0.765, 0.685, 0.817)),
    ((4, 6), (0.159, 0.130, 0.197), (0.610, 0.507, 0.683)),
    ((7, 12), (0.151, 0.124, 0.180), (0.470, 0.374, 0.546)),
    ((13, 24), (0.147, 0.106, 0.214), (0.235, 0.153, 0.319)),
)

# scenario key -> (date, public source). Each entry meets the scenario's definition and is
# confirmed the way resolution.py asks. Checked up to CHECKED; the weekly audit, which moves
# accuracy.RESOLUTIONS_CHECKED, keeps the list alive. Only scenarios listed here can be serial:
# their event is a strike or a clash across a border, as in the data behind TABLE. Coups are
# left out on purpose (a clustered split was worse for them, time machine, 28 November 2026).
CHECKED = "2026-12-24"
# A US strike on Iran is also a strike between Iran and the US.
PARTS = {"iran_strikes": ("us_iran",)}
_CFR = (
    "https://www.cfr.org/global-conflict-tracker/conflict/"
    "confrontation-between-united-states-and-iran"
)
_AP_TIMELINE = (
    "https://wtop.com/national/2026/07/"
    "is-an-iran-deal-over-and-war-back-on-a-timeline-of-the-conflict-and-talks/"
)
_BANDAR_ABBAS = (
    "https://www.al-monitor.com/originals/2026/09/"
    "us-airstrikes-target-irans-bandar-abbas-qeshm-island"
)
EVENTS: dict[str, tuple[tuple[str, str], ...]] = {
    "iran_strikes": (
        ("2025-06-13", _CFR),
        ("2026-06-07", _AP_TIMELINE),
        # Qeshm: confirmed by the US President; one side's word is enough here.
        (
            "2026-11-02",
            "https://www.airandspaceforces.com/"
            "us-conducts-airstrikes-iran-latest-series-undisclosed-attacks/",
        ),
        ("2026-12-22", _CFR),
    ),
    # The deciding source is CENTCOM. Qeshm, 2 November 2026, is left out: the President
    # confirmed it, CENTCOM declined to comment (open question for the owner).
    "us_iran": (
        ("2025-06-21", _CFR),
        ("2026-02-28", _CFR),
        ("2026-03-08", _CFR),
        ("2026-07-07", _AP_TIMELINE),
        ("2026-08-31", _BANDAR_ABBAS),
        ("2026-09-01", _BANDAR_ABBAS),
    ),
    "iraq_strikes": (
        # Reported by the Popular Mobilisation Forces, which were hit; the US did not comment.
        (
            "2026-03-12",
            "https://www.fdd.org/analysis/2026/03/13/"
            "dozens-of-airstrikes-target-iran-backed-militias-across-iraq/",
        ),
        (
            "2026-07-29",
            "https://aljazeera.com/news/2026/7/29/"
            "saudi-arabia-us-carry-out-strikes-on-iran-backed-groups-in-iraq",
        ),
    ),
    # Rockets at Israel, then 25+ killed in Lebanon in a day (twice). The ridge taken and left in
    # September 2026 is not counted: sources do not say if it lay outside the security zone.
    "israel_hezbollah": (
        ("2026-03-02", "https://bdnews24.com/world/4d2d63354acb"),
        ("2026-04-08", "https://bdnews24.com/world/4d2d63354acb"),
        (
            "2026-06-19",
            "https://aljazeera.com/news/2026/6/18/"
            "israeli-attacks-on-southern-lebanon-kill-three-despite-us-iran-deal",
        ),
    ),
    "india_pakistan": (
        (
            "2025-05-07",
            "https://aljazeera.com/news/2025/5/10/"
            "india-and-pakistan-agree-ceasefire-what-does-it-mean",
        ),
    ),
    # No such event found in the last 24 months (24 December 2026).
    "russia_nato": (),
    "china_taiwan": (),
    "korea": (),
    "moldova_transnistria": (),
    "serbia_kosovo": (),
    "venezuela_guyana": (),
    "turkey_greece": (),
    "armenia_azerbaijan": (),
}


def decay_hazards(
    ages: Iterable[int], params: Mapping[str, float], months: int = 12
) -> list[float]:
    """Hazard of each coming month if no new event happens: a constant part and a push from
    every recent event that fades (variant H of the rule; tested, not chosen). ``ages``: how many
    months ago the past event-months were (1 = the last one)."""
    push = params["alpha"] * sum(params["beta"] ** (a - 1) for a in ages)
    return [params["mu"] + push * params["beta"] ** m for m in range(months)]


def first_month_share(hazards: list[float]) -> float:
    """The first month's part of the year's hazard (the even split gives 1/12)."""
    return hazards[0] / sum(hazards)


_RU = "января февраля марта апреля мая июня июля августа сентября октября ноября декабря".split()


def day_text(iso: str) -> tuple[str, str]:
    """A date as people write it, Russian and English."""
    d = date.fromisoformat(iso)
    return f"{d.day} {_RU[d.month - 1]} {d.year} года", f"{d.day} {d:%B} {d.year}"


def months_ago(day: date, today: date) -> int:
    """1 for the last 30 days, 2 for the 30 days before, and so on."""
    return max(1, math.ceil((today - day).days / MONTH_DAYS))


def state(key: str, today: date) -> dict | None:
    """What the dated events say about a scenario on ``today``; None if it is not serial.
    ``stale`` means the list was not checked for too long: the caller keeps the even split."""
    if key not in EVENTS:
        return None
    known = {
        date.fromisoformat(day): url
        for k in (key, *PARTS.get(key, ()))
        for day, url in (*EVENTS.get(k, ()), *RESOLUTIONS.get(k, ()))
        if date.fromisoformat(day) <= today
    }
    ages = sorted({a for d in known if (a := months_ago(d, today)) <= WINDOW})
    if len(ages) < SERIAL_MIN:
        return None
    last = max(known)
    checked = max(date.fromisoformat(CHECKED), date.fromisoformat(RESOLUTIONS_CHECKED))
    share, year = next((s, y) for (lo, hi), s, y in TABLE if lo <= ages[0] <= hi)
    return {
        "last": last.isoformat(),
        "last_url": known[last],
        "months_since": ages[0],
        "event_months": len(ages),
        "share": share,
        "year": year,
        "stale": (today - checked).days > STALE_DAYS,
    }


def component(found: Mapping) -> dict:
    """The ``series`` component: how often such pairs saw another event within a year."""
    annual, low, high = found["year"]
    last_ru, last_en = day_text(found["last"])
    return {
        "kind": "series",
        "annual": annual,
        "low": low,
        "high": high,
        "weight": WEIGHT,
        "detail_ru": (
            "Такие события идут сериями: за два года они были не меньше чем в "
            f"{found['event_months']} разных месяцах, последнее известное — {last_ru}. "
            "Число — доля похожих пар стран, у которых "
            "через столько же времени после удара в течение года случался новый (бои через "
            "границу с погибшими, UCDP GED, 1989–2020). Проверено на истории: точнее, чем доля "
            "лет с войной."
        ),
        "detail_en": (
            "Such events come in series: over two years they happened in at least "
            f"{found['event_months']} different months, the last known on {last_en}. "
            "The figure is the share of similar "
            "pairs of countries that saw another one within a year, this long after a strike "
            "(cross-border fighting with deaths, UCDP GED, 1989–2020). Checked on the past: more "
            "accurate than the share of years at war."
        ),
        "url": SOURCE_URL,
    }
