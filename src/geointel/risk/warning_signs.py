"""Warning signs (indicators & warnings) for every country and risk type.

Each sign has a likelihood ratio (LR): how much more often it is seen before the event than
without it. Active signs multiply the odds of the base-rate probability. The LRs are GeoIntel
judgements fixed in this file (not fitted to any case) and are shown on the site; automated,
noisy signals are capped more tightly than curated "hard" signs such as embassy evacuations.

Sources of signs:
* automated - GDELT event counts, GPS interference, travel-advice changes, elections, IMF,
  military spending, GPR, satellite radar change (when credentials exist);
* journal - curated entries in ``JOURNAL`` (with date and URL) plus entries classified from
  news headlines by a language model (when an API key exists; headline text is untrusted data).
"""

import math
from collections import defaultdict
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta

from geointel.risk import news_rules

SCHEMA = "geointel-signals-v1"

INTERSTATE = "interstate_conflict"
INTERNAL = "internal_armed_conflict"
PROTEST = "mass_protest"
POLITICAL = "political_crisis"
ECONOMIC = "economic_crisis"
HUMANITARIAN = "humanitarian_crisis"
COUP = "coup_attempt"

AUTO_CAP = (1 / 3, 3.0)  # automated signals together
# Until the forward check shows that signs help (first reading not before June 2027,
# docs/forward-check.md), every sign moves the odds half as far in log terms (1.18.0, owner's
# decision 2026-11-28): a ×4 factor becomes ×2.
UNPROVEN_POWER = 0.5
SIGN_CAP = 10.0  # no single sign (curated entry included) moves the odds more than ×10
# The total factor is capped by the stage of preparation the signs show (model 1.4.0):
# without signs of the last stages the odds cannot rise more than ×5 (stage 0–1), ×20 with
# personnel or logistics signs (stage 2), ×100 with final signs (stage 3). ×100 stays below
# what open forecasters implied in mid-February 2022 (×200–450): the rest must come from
# markets and official assessments, not from our signs alone.
STAGE_CAPS = {0: 5.0, 1: 5.0, 2: 20.0, 3: 100.0}
TOTAL_FLOOR = 1 / 4
HARD_CAP = (1 / 3, STAGE_CAPS[3])  # kept for the published "caps" block
TOTAL_CAP = (TOTAL_FLOOR, STAGE_CAPS[3])
COMBO_GROUPS = {"posture", "personnel", "final", "pretext", "cyber", "logistics"}
COMBO_LR = 1.0  # removed in 1.4.0: multiplying signs already rewards several groups


@dataclass(frozen=True)
class SignSpec:
    key: str
    group: str
    lr: float
    applies: tuple[str, ...]
    label_ru: str
    label_en: str
    expires_days: int = 120
    automated: bool = False


def _s(key, group, lr, applies, ru, en, days=120, auto=False) -> SignSpec:
    return SignSpec(key, group, lr, tuple(applies), ru, en, days, auto)


WAR = (INTERSTATE, INTERNAL)
# Preparation for war against another state (troops, reservists, pretexts, intelligence
# warnings) says nothing about civil war inside the country: British reservist news had
# raised the UK's internal-conflict probability and danger level (Fable round 4, #1; 1.10.0).
WAR_PREP = (INTERSTATE,)
SIGNS: tuple[SignSpec, ...] = (
    # Physical preparation for war
    _s(
        "posture",
        "posture",
        1.6,
        WAR_PREP,
        "Войска, базы и переброски у границы",
        "Troops, bases and movements near the border",
        365,
    ),
    _s(
        "mobilization",
        "personnel",
        1.4,
        WAR_PREP,
        "Мобилизация, набор, законы о резервистах",
        "Mobilisation, recruitment, reservist laws",
        365,
    ),
    _s(
        "personnel",
        "personnel",
        1.8,
        WAR_PREP,
        "Отмена отпусков, продление службы, вывоз семей",
        "Leave cancelled, service extended, families moved",
        90,
    ),
    _s(
        "medical",
        "final",
        3.0,
        WAR_PREP,
        "Запасы крови, полевые госпитали, режим больниц",
        "Blood supplies, field hospitals, hospitals on alert",
        90,
    ),
    _s(
        "logistics",
        "logistics",
        2.0,
        WAR_PREP,
        "Топливо, боеприпасы, понтоны у границы, эшелоны",
        "Fuel, ammunition, bridging kit at the border, troop trains",
        90,
    ),
    _s(
        "masking",
        "final",
        4.0,
        WAR_PREP,
        "Снятие или смена опознавательных знаков, радиомолчание",
        "Markings removed or changed, radio silence",
        45,
    ),
    # Justification
    _s(
        "rhetoric",
        "pretext",
        1.3,
        WAR_PREP,
        "Нарратив повода: «преследование», «геноцид», угрозы",
        "Pretext narrative: 'persecution', 'genocide', threats",
        180,
    ),
    _s(
        "legal",
        "pretext",
        2.0,
        WAR_PREP,
        "Юридическая подготовка: признание, постановления",
        "Legal groundwork: recognition, parliamentary acts",
        120,
    ),
    _s(
        "staged",
        "pretext",
        2.5,
        WAR_PREP,
        "Инсценировки и ложные «провокации»",
        "Staged incidents and false 'provocations'",
        60,
    ),
    # Diplomacy, airspace, cyber, economy
    _s(
        "diplomatic",
        "final",
        4.0,
        WAR,
        "Эвакуация посольств, уничтожение документов",
        "Embassy evacuations, documents destroyed",
        60,
    ),
    _s(
        "airspace",
        "final",
        3.0,
        WAR_PREP,
        "Закрытие неба, предупреждения пилотам",
        "Airspace closures, notices to pilots",
        30,
    ),
    _s(
        "cyber",
        "cyber",
        1.5,
        WAR_PREP,
        "Разрушительные кибератаки на госсистемы",
        "Destructive cyberattacks on government systems",
        60,
    ),
    _s(
        "economic_prep",
        "economy_prep",
        1.3,
        WAR_PREP,
        "Запреты экспорта, запасы, подготовка к санкциям",
        "Export bans, stockpiling, sanction-proofing",
        180,
    ),
    _s(
        "war_economy",
        "economy_prep",
        1.15,
        (INTERSTATE,),
        "Перевод экономики на военные рельсы",
        "Economy put on a war footing",
        365,
    ),
    # Assessments and incidents
    _s(
        "intel_warning",
        "intel",
        1.3,
        WAR_PREP,
        "Публичное предупреждение разведки или правительства",
        "Public warning by an intelligence service or government",
        365,
    ),
    _s(
        "hybrid",
        "hybrid",
        1.2,
        (INTERSTATE,),
        "Диверсии, кабели, нарушения границ и неба",
        "Sabotage, cable damage, border and airspace violations",
        120,
    ),
    # Factors that lower risk
    _s(
        "deterrence",
        "deterrence",
        0.85,
        (INTERSTATE,),
        "Усиление сдерживания (войска союзников)",
        "Stronger deterrence (allied forces)",
        365,
    ),
    _s(
        "deescalation",
        "deescalation",
        0.8,
        WAR,
        "Переговоры, перемирие, отвод сил",
        "Talks, truce, pull-back of forces",
        90,
    ),
    # Society and politics
    _s(
        "unrest",
        "politics",
        1.5,
        (PROTEST, POLITICAL),
        "Массовые протесты, забастовки",
        "Mass protests and strikes",
        60,
    ),
    _s(
        "repression",
        "politics",
        1.3,
        (POLITICAL, PROTEST, COUP),
        "Репрессии, аресты оппозиции",
        "Repression, opposition arrests",
        120,
    ),
    _s(
        "elite_split",
        "politics",
        1.8,
        (COUP, POLITICAL),
        "Раскол элит, недовольство армии",
        "Elite split, discontent in the army",
        120,
    ),
    # Automated
    _s(
        "gdelt_armed",
        "events",
        1.5,
        (INTERNAL,),
        "Рост сообщений о боях и нападениях",
        "Rise in reported fighting and attacks",
        auto=True,
    ),
    _s(
        "gdelt_protest",
        "events",
        1.6,
        (PROTEST, POLITICAL),
        "Рост сообщений о протестах",
        "Rise in reported protests",
        auto=True,
    ),
    _s(
        "gdelt_repression",
        "events",
        1.3,
        (POLITICAL, PROTEST),
        "Рост сообщений о силовом давлении",
        "Rise in reported coercion and repression",
        auto=True,
    ),
    _s(
        "gdelt_external",
        "events",
        1.4,
        (INTERSTATE,),
        "Рост угроз и силовых действий между странами",
        "Rise in threats and force between states",
        auto=True,
    ),
    _s(
        "gps_jamming",
        "hybrid",
        1.0,  # observation only until a with/without test shows value (1.4.0)
        (INTERSTATE,),
        "Рост глушения GPS над страной",
        "Rise in GPS interference over the country",
        auto=True,
    ),
    _s(
        "advisory_raised",
        "final",
        1.8,
        WAR,
        "Повышен уровень опасности в рекомендациях МИД",
        "Travel advice level raised",
        auto=True,
    ),
    _s(
        "advisory_departure",
        "final",
        3.0,
        WAR,
        "Эвакуация персонала посольства США",
        "US embassy staff ordered or authorised to leave",
        auto=True,
    ),
    *(
        _s(
            key,
            "politics",
            1.0,  # part of the political crisis definition: shown, not a multiplier (1.7.0)
            (POLITICAL, PROTEST),
            ru,
            en,
            60,
        )
        for key, ru, en in (
            (
                "leader_exit",
                "Глава государства или правительства ушёл досрочно",
                "Head of state or government left office early",
            ),
            ("snap_election", "Назначены досрочные выборы", "Early national election called"),
            (
                "impeachment",
                "Импичмент одобрен хотя бы одной палатой",
                "Impeachment passed at least one chamber",
            ),
            (
                "emergency_rule",
                "Чрезвычайное или военное положение по политическим причинам",
                "State of emergency or martial law for political reasons",
            ),
        )
    ),
    _s(
        "war_risk_listed",
        "final",
        1.0,  # observation only until a with/without test shows value (1.9.3)
        WAR,
        "Морские страховщики внесли страну в зоны военного риска (JWC)",
        "Marine insurers list the country as a war-risk area (JWC)",
        auto=True,
    ),
    _s(
        "airspace_warning",
        "final",
        1.0,  # observation only until a with/without test shows value (1.7.0)
        WAR,
        "EASA: бюллетень о зоне конфликта для воздушного пространства",
        "EASA conflict zone bulletin for the airspace",
        auto=True,
    ),
    _s(
        "election_soon",
        "politics",
        1.3,
        (PROTEST, POLITICAL),
        "Выборы в ближайшие 90 дней",
        "Election within 90 days",
        auto=True,
    ),
    _s(
        "imf_crisis",
        "economy",
        2.0,
        (ECONOMIC,),
        "МВФ прогнозирует спад или инфляцию выше 40%",
        "IMF projects a contraction or inflation above 40%",
        auto=True,
    ),
    _s(
        "high_inflation",
        "economy",
        1.2,
        (PROTEST, ECONOMIC),
        "Инфляция выше 30%",
        "Inflation above 30%",
        auto=True,
    ),
    _s(
        "milex_rise",
        "economy_prep",
        1.15,
        (INTERSTATE,),
        "Военные расходы +1 п. п. ВВП за 5 лет",
        "Military spending up 1+ pp of GDP in 5 years",
        auto=True,
    ),
    _s(
        "gpr_high",
        "intel",
        1.2,
        (INTERSTATE,),
        "Индекс геополитического риска в 1,5 раза выше нормы",
        "Geopolitical risk index 1.5× its normal level",
        auto=True,
    ),
    _s(
        "ongoing_war",
        "intel",
        1.2,
        (INTERSTATE,),
        "Идёт межгосударственная война с участием сторон",
        "An interstate war involving the parties is under way",
        auto=True,
    ),
    _s(
        "satellite_change",
        "posture",
        1.0,  # observation only until a with/without test shows value (1.4.0)
        (INTERSTATE,),
        "Радарный спутник: резкий рост металла на объекте (с учётом сезона, эксперимент)",
        "Radar satellite: sharp rise in metal at a site (season-adjusted, experimental)",
        auto=True,
    ),
    _s(
        "internet_outage",
        "politics",
        1.4,
        (COUP, POLITICAL, PROTEST, INTERNAL),
        "Крупное отключение интернета в стране",
        "Major internet outage in the country",
        auto=True,
    ),
    _s(
        "fires_anomaly",
        "events",
        1.2,
        (INTERNAL, INTERSTATE),
        "Резкий рост пожаров со спутника в зоне конфликта",
        "Sharp rise in satellite-detected fires in a conflict country",
        auto=True,
    ),
    _s(
        "military_air",
        "posture",
        1.0,  # observation only until a with/without test shows value (1.4.0)
        (INTERSTATE,),
        "Больше военных самолётов в соседнем воздушном пространстве",
        "More military aircraft in nearby airspace",
        auto=True,
    ),
    _s(
        "media_mobilization",
        "personnel",
        1.3,
        WAR_PREP,
        "Русскоязычные СМИ: всплеск темы мобилизации и сборов",
        "Russian-language media: surge in mobilisation and call-up coverage",
        auto=True,
    ),
    _s(
        "media_martial_law",
        "pretext",
        1.4,
        WAR,
        "Русскоязычные СМИ: всплеск темы военного положения",
        "Russian-language media: surge in martial-law coverage",
        auto=True,
    ),
    # Keyword counts in public Telegram channels (sources/keywords.py): weak, automated, in
    # their own group so they never trigger the combination bonus of real preparation signs.
    _s(
        "kw_military",
        "media",
        1.2,
        WAR_PREP,
        "Telegram: всплеск сообщений о войсках, мобилизации, госпиталях",
        "Telegram: surge in posts on troops, mobilisation, field hospitals",
        auto=True,
    ),
    _s(
        "kw_emergency",
        "media",
        1.25,
        WAR,
        "Telegram: всплеск сообщений об эвакуации, военном положении, закрытии границ",
        "Telegram: surge in posts on evacuations, martial law, border closures",
        auto=True,
    ),
    _s(
        "kw_coup",
        "media",
        1.3,
        (COUP, POLITICAL),
        "Telegram: всплеск сообщений о перевороте или мятеже",
        "Telegram: surge in posts on a coup or mutiny",
        auto=True,
    ),
    _s(
        "kw_unrest",
        "media",
        1.25,
        (PROTEST, POLITICAL),
        "Telegram: всплеск сообщений о протестах и забастовках",
        "Telegram: surge in posts on protests and strikes",
        auto=True,
    ),
    _s(
        "kw_hybrid",
        "media",
        1.1,
        (INTERSTATE,),
        "Telegram: всплеск сообщений о диверсиях, кибератаках, нарушениях границ",
        "Telegram: surge in posts on sabotage, cyberattacks, border violations",
        auto=True,
    ),
    _s(
        "currency_crash",
        "economy",
        1.6,
        (ECONOMIC, PROTEST, POLITICAL),
        "Национальная валюта подешевела на 15%+ за месяц",
        "National currency lost 15%+ in a month",
        auto=True,
    ),
    _s(
        "food_price_spike",
        "economy",
        1.4,
        (PROTEST, POLITICAL, HUMANITARIAN),
        "Резкий рост цен на продовольствие (ВПП ООН)",
        "Sharp rise in food prices (WFP)",
        auto=True,
    ),
    _s(
        "hazard_alert",
        "hazard",
        1.0,
        (),
        "Идёт стихийное бедствие (оповещение GDACS)",
        "Natural disaster under way (GDACS alert)",
        auto=True,
    ),
)
SPEC = {s.key: s for s in SIGNS}
GROUP_LABELS = {
    "posture": ("Войска и техника", "Forces and equipment"),
    "personnel": ("Люди и мобилизация", "People and mobilisation"),
    "final": ("Последние признаки перед ударом", "Final signs before an attack"),
    "logistics": ("Логистика", "Logistics"),
    "pretext": ("Повод и обоснование", "Pretext and justification"),
    "cyber": ("Кибер", "Cyber"),
    "economy_prep": ("Военная экономика", "War economy"),
    "intel": ("Оценки и напряжённость", "Assessments and tension"),
    "hybrid": ("Гибридные действия", "Hybrid activity"),
    "deterrence": ("Сдерживание", "Deterrence"),
    "deescalation": ("Деэскалация", "De-escalation"),
    "politics": ("Политика и общество", "Politics and society"),
    "events": ("События в новостях (GDELT)", "Events in the news (GDELT)"),
    "media": ("Сообщения в Telegram (ключевые слова)", "Telegram posts (keywords)"),
    "economy": ("Экономика", "Economy"),
    "hazard": ("Стихийные бедствия", "Natural hazards"),
}

# Words used by intelligence services mapped to probability ranges (GeoIntel mapping, close to
# the US ICD 203 scale; "low/high risk" phrases are placed by judgement).
ESTIMATIVE = {
    "almost no chance": (0.01, 0.05),
    "highly unlikely": (0.02, 0.1),
    "very unlikely": (0.05, 0.2),
    "low": (0.03, 0.15),
    "unlikely": (0.2, 0.45),
    "roughly even": (0.45, 0.55),
    "likely": (0.55, 0.8),
    "high": (0.5, 0.8),
    "very likely": (0.8, 0.95),
    "almost certain": (0.95, 0.99),
}


@dataclass(frozen=True)
class Entry:
    date: str
    country: str  # country whose risk the sign raises
    sign: str
    summary_ru: str
    summary_en: str
    source: str
    url: str
    actor: str | None = None
    scenario: str | None = None
    strength: float = 1.0
    until: str | None = None


def _e(date_, country, sign, ru, en, source, url, actor=None, scenario=None, strength=1.0):
    return Entry(date_, country, sign, ru, en, source, url, actor, scenario, strength)


# Curated journal: only events with a date and a public source. Extend weekly.
_DDIS = "https://euronews.com/2026/09/24/denmark-says-russian-invasion-of-nato-country-highly-unlikely-but-cannot-be-ruled-out"
JOURNAL: tuple[Entry, ...] = tuple(
    [
        _e(
            "2026-09-24",
            c,
            "intel_warning",
            "Разведка Дании: низкий, но растущий риск ограниченного нападения России на "
            "граничащие с ней страны НАТО.",
            "Danish intelligence: low but growing risk of a limited Russian attack on NATO "
            "countries bordering Russia.",
            "Danish Defence Intelligence Service",
            _DDIS,
            "RUS",
            "russia_nato",
        )
        for c in ("EST", "LVA", "LTU", "POL", "FIN", "NOR")
    ]
    + [
        _e(
            "2026-08-07",
            c,
            "intel_warning",
            "Оценки разведки США: Россия может проверить единство НАТО ограниченным нападением "
            "в ближайшие годы.",
            "US intelligence: Russia could test NATO unity with a limited attack in the next "
            "few years.",
            "US intelligence (reported by CNN)",
            "https://edition.cnn.com/2026/08/07/politics/us-intelligence-russia-putin-nato-attack",
            "RUS",
            "russia_nato",
        )
        for c in ("EST", "LVA", "LTU", "POL")
    ]
    + [
        _e(
            "2026-09-14",
            "DNK",
            "hybrid",
            "Российский фрегат у Гедсера выпустил сигнальные ракеты в сторону датского "
            "военного вертолёта.",
            "A Russian frigate off Gedser fired signal flares at a Danish military helicopter.",
            "Il Foglio (citing Danish authorities)",
            "https://www.ilfoglio.it/en/world/2026/09/26/news/the-timeline-of-a-russian-war-against-nato-according-to-danish-intelligence--408794",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-09-24",
            "POL",
            "hybrid",
            "Польша назвала пожар на станции Starlink диверсией.",
            "Poland called a fire at a Starlink station an act of sabotage.",
            "Irish Examiner",
            "https://www.irishexaminer.com/world/arid-41915434.html",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-09-24",
            "DNK",
            "hybrid",
            "Служба безопасности Дании: Россия готовит диверсии против оборонных компаний.",
            "Danish security service: Russia is preparing sabotage against defence companies.",
            "Il Foglio (citing Danish authorities)",
            "https://www.ilfoglio.it/en/world/2026/09/26/news/the-timeline-of-a-russian-war-against-nato-according-to-danish-intelligence--408794",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-11-13",
            "TWN",
            "posture",
            "Необъявленные учения Китая в западной части Тихого океана в начале ноября, по "
            "словам тайваньского чиновника — крупнее «Миссии справедливости 2025».",
            "Unannounced Chinese drills in the western Pacific in early November, larger than "
            "'Justice Mission 2025' according to a Taiwanese official.",
            "Reuters (via Honolulu Star-Advertiser)",
            "https://www.staradvertiser.com/2026/11/13/breaking-news/china-stages-unannounced-pacific-drills-in-intimidation-of-taiwan/",
            "CHN",
            "china_taiwan",
        ),
        _e(
            "2026-11-11",
            "UKR",
            "deescalation",
            "Переговоры в Абу-Даби: договорились об обмене пленными, без прорыва по "
            "прекращению огня.",
            "Abu Dhabi talks: prisoner exchange agreed, no ceasefire breakthrough.",
            "Jamestown Foundation",
            "https://jamestown.org/russia-ukraine-u-s-talks-in-abu-dhabi-yield-little-progress/",
            "RUS",
            "ukraine_ceasefire",
            0.5,
        ),
    ]
    + [
        _e(
            "2025-12",
            c,
            "posture",
            "В Беларуси размещён российский ракетный комплекс «Орешник» (подтверждено в Кремле).",
            "Russia's Oreshnik missile system is deployed in Belarus (confirmed by the Kremlin).",
            "Atlantic Council",
            "https://www.atlanticcouncil.org/blogs/ukrainealert/belarus-hosts-nuclear-capable-russian-missiles-despite-talk-of-us-thaw/",
            "RUS",
            "belarus_front",
            0.3,  # a standing deployment, not a build-up
        )
        for c in ("POL", "LTU", "LVA")
    ]
    + [
        _e(
            "2026-03-13",
            c,
            "rhetoric",
            "Лукашенко пригрозил применить «Орешник», если Украина, Польша, Литва или Латвия "
            "будут «вмешиваться».",
            "Lukashenko threatened to use the Oreshnik if Ukraine, Poland, Lithuania or Latvia "
            "'interfere'.",
            "Kyiv Post (citing BelTA)",
            "https://www.kyivpost.com/amp/post/71898",
            "BLR",
            "belarus_front",
        )
        for c in ("POL", "LTU", "LVA")
    ]
    + [
        _e(
            "2025-09-10",
            "POL",
            "hybrid",
            "Около 19 нарушений воздушного пространства Польши российскими дронами во время "
            "удара по Украине; несколько сбиты, Польша запросила консультации по статье 4 НАТО.",
            "About 19 violations of Polish airspace by Russian drones during a strike on "
            "Ukraine; several shot down, Poland requested NATO Article 4 consultations.",
            "NPR",
            "https://www.npr.org/2025/09/10/nx-s1-5537110/nato-shoots-down-russian-drones-over-poland",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2025-09-19",
            "EST",
            "hybrid",
            "Три российских МиГ-31 12 минут находились в воздушном пространстве Эстонии у "
            "острова Вайндлоо; Эстония запросила консультации по статье 4.",
            "Three Russian MiG-31s spent 12 minutes in Estonian airspace near Vaindloo Island; "
            "Estonia requested Article 4 consultations.",
            "ERR News",
            "https://news.err.ee/1609806488/estonia-requests-nato-article-4-discussions-following-russian-airspace-violations",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2025-10-27",
            "LTU",
            "hybrid",
            "После серии запусков воздушных шаров с контрабандой из Беларуси, закрывавших "
            "аэропорт Вильнюса, Литва закрыла границу с Беларусью, назвав это гибридной атакой.",
            "After repeated contraband balloons from Belarus shut Vilnius airport, Lithuania "
            "closed its border with Belarus, calling it a hybrid attack.",
            "LRT",
            "https://www.lrt.lt/en/news-in-english/19/2727131/lithuania-to-close-border-with-belarus-over-smuggling-balloon-threat-with-some-exemptions",
            "BLR",
            "belarus_front",
        ),
        _e(
            "2025-12-17",
            "EST",
            "hybrid",
            "Трое российских пограничников на судне на воздушной подушке пересекли линию "
            "контроля на реке Нарве у Васкнарвы; Эстония вызвала временного поверенного России.",
            "Three Russian border guards on a hovercraft crossed the control line on the Narva "
            "River at Vasknarva; Estonia summoned Russia's chargé d'affaires.",
            "Euronews",
            "https://www.euronews.com/2025/12/18/russian-border-guards-briefly-cross-into-estonian-territory-foreign-ministry-says",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2025-12-31",
            "FIN",
            "hybrid",
            "Повреждён кабель Хельсинки–Таллин; Финляндия задержала судно Fitburg, шедшее из "
            "России. Причастность государства не доказана.",
            "The Helsinki–Tallinn cable was damaged; Finland seized the Fitburg, sailing from "
            "Russia. State involvement is not proven.",
            "Polskie Radio",
            "https://www.polskieradio.pl/395/7785/artykul/3628595,finland-seizes-cargo-ship-over-damage-to-undersea-cable-linking-helsinki-and-tallinn",
            None,
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-11-15",
            "EST",
            "hybrid",
            "Эстония сообщила о предотвращённом поджоге завода дронов Threod по заказу ГРУ и "
            "закрывает все автомобильные пункты пропуска на границе с Россией с 1 декабря.",
            "Estonia said it foiled a GRU-ordered arson attack on the drone maker Threod and is "
            "closing all road crossings with Russia from 1 December.",
            "Euronews",
            "https://www.euronews.com/2026/11/16/estonia-to-close-russia-border-after-sabotage-bid-on-drone-maker-foreign-minister-says",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-03-06",
            "LTU",
            "intel_warning",
            "Разведки Литвы: бригады России у границ НАТО разворачиваются в дивизии; при "
            "снятии санкций Россия может быть готова к широкому конфликту с НАТО через ~6 лет.",
            "Lithuanian intelligence: Russian brigades near NATO borders are being expanded into "
            "divisions; with sanctions lifted Russia could be ready for a wide conflict with NATO "
            "in about 6 years.",
            "State Security Department of Lithuania",
            "https://www.vsd.lt/en/reports/introduction/",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-01-26",
            "LVA",
            "intel_warning",
            "Бюро защиты Сатверсме Латвии: прямой военной угрозы сейчас нет, но признаки "
            "указывают на долгосрочные планы России.",
            "Latvia's SAB: no direct military threat now, but signs point to long-term Russian "
            "plans.",
            "Constitution Protection Bureau of Latvia",
            "https://www.sab.gov.lv/files/uploads/2026/01/SABs-annual-report_2025_ENG.pdf",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-02-17",
            "SWE",
            "intel_warning",
            "Военная разведка Швеции: Россия — главная военная угроза Швеции и НАТО, готова "
            "больше рисковать вблизи Швеции.",
            "Swedish military intelligence: Russia is the main military threat to Sweden and "
            "NATO and is willing to take greater risks near Sweden.",
            "MUST (reported by Ukrainska Pravda)",
            "https://www.pravda.com.ua/eng/news/2026/02/18/8021541",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-10-05",
            "DEU",
            "intel_warning",
            "Глава BND: Германия под угрозой втягивания в силовой конфликт с Россией; возможны "
            "военные действия низкой интенсивности в Прибалтике.",
            "BND chief: Germany risks being drawn into a violent conflict with Russia; "
            "low-intensity military activity in the Baltic states is possible.",
            "CP24 (Reuters)",
            "https://www.cp24.com/news/world/2026/10/05/germany-at-risk-of-violent-conflict-with-russia-intelligence-chief-says/",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-05-15",
            "MDA",
            "legal",
            "Указ Путина об упрощённом российском гражданстве для жителей Приднестровья.",
            "Putin's decree on fast-track Russian citizenship for Transnistria residents.",
            "Kyiv Post",
            "https://www.kyivpost.com/topic/transnistria",
            "RUS",
            "moldova_transnistria",
            0.5,
        ),
        _e(
            "2026-08-18",
            "GRC",
            "hybrid",
            "25 нарушений воздушного пространства Греции и учебный воздушный бой над Эгейским "
            "морем после объявления Турцией двух «морских парков».",
            "25 violations of Greek airspace and a mock dogfight over the Aegean after Turkey "
            "announced two 'marine parks'.",
            "Proto Thema",
            "https://en.protothema.gr/2026/08/18/turkey-provokes-greece-25-violations-of-greek-airspace-and-mock-dogfight-over-the-aegean/",
            "TUR",
            "turkey_greece",
            0.5,
        ),
        _e(
            "2026-08-30",
            "NER",
            "elite_split",
            "Мятеж на базе 101 в Ниамее подавлен при участии российских сил; власти назвали "
            "его попыткой переворота.",
            "A mutiny at Base 101 in Niamey was put down with Russian help; the authorities "
            "called it a coup attempt.",
            "Al Jazeera",
            "https://www.aljazeera.com/amp/news/2026/8/30/nigers-military-led-government-says-it-contained-mutiny-what-next",
            None,
            "sahel_coups",
        ),
        _e(
            "2026-01",
            "BFA",
            "elite_split",
            "Власти Буркина-Фасо заявили о раскрытом заговоре; Того выдало бывшего лидера хунты "
            "Дамибу как предполагаемого организатора.",
            "Burkina Faso's authorities said they foiled a plot; Togo handed over former junta "
            "leader Damiba as its alleged mastermind.",
            "Modern Ghana",
            "https://www.modernghana.com/news/1531704/the-guard-versus-the-trenches-what-the-niamey.amp",
            None,
            "sahel_coups",
        ),
        _e(
            "2026-08-24",
            "SAU",
            "hybrid",
            "Хуситы, объявившие 20 июля морскую блокаду Саудовской Аравии, атаковали "
            "саудовский танкер у Янбу; 12 августа при их атаке на судно погибли шесть человек.",
            "The Houthis, who declared a naval blockade of Saudi Arabia on 20 July, hit a Saudi "
            "tanker off Yanbu; their 12 August attack on a ship killed six.",
            "Euronews",
            "https://euronews.com/2026/08/24/houthis-claim-strike-on-saudi-tanker-in-latest-red-sea-escalation",
            None,
            None,
        ),
        _e(
            "2026-11-11",
            "ARE",
            "hybrid",
            "Танкер DOMINICA PROSPERITY поражён неизвестным снарядом в 14 морских милях от "
            "Рас-эль-Хаймы и загорелся; нападения на суда в Ормузском проливе продолжаются.",
            "The tanker DOMINICA PROSPERITY was hit by an unknown projectile 14 nautical miles "
            "off Ras al Khaimah and caught fire; attacks on ships in the Strait of Hormuz go on.",
            "United Against Nuclear Iran (shipping update)",
            "https://www.unitedagainstnucleariran.com/node/46600",
            "IRN",
            "hormuz_reopening",
        ),
        _e(
            "2026-04-08",
            "IRN",
            "deescalation",
            "После 40 дней войны США и Иран при посредничестве Пакистана согласовали "
            "двухнедельное прекращение огня; позже оно продлено.",
            "After 40 days of war the US and Iran agreed a two-week ceasefire brokered by "
            "Pakistan; it was later extended.",
            "Dawn",
            "https://www.dawn.com/news/1989782",
            None,
            "iran_strikes",
        ),
        # Week to 2026-11-30
        _e(
            "2026-11-20",
            "POL",
            "hybrid",
            "Во время массированного удара России по западу Украины в Польшу упали две "
            "крылатые ракеты (одна — Х-101) и реактивный дрон; пострадавших нет, Туск назвал "
            "это преднамеренной провокацией.",
            "During a massive Russian strike on western Ukraine two cruise missiles (one a "
            "Kh-101) and a jet drone came down in Poland; no casualties, Tusk called it a "
            "deliberate provocation.",
            "Notes from Poland",
            "https://notesfrompoland.com/2026/11/20/unidentified-object-hits-poland-amid-russian-attacks-on-western-ukraine/",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-11-23",
            "POL",
            "hybrid",
            "Российский, предположительно разведывательный, дрон около часа находился в "
            "воздушном пространстве Польши над Люблинским воеводством; замминистра обороны "
            "считает вторжение намеренным.",
            "A presumably Russian reconnaissance drone spent about an hour in Polish airspace "
            "over the Lublin region; the deputy defence minister believes it was intentional.",
            "Kyiv Independent",
            "https://kyivindependent.com/russian-unmanned-aerial-vehicle-violates-polish-airspace-days-after-missile-incursion/",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-11-23",
            "POL",
            "deterrence",
            "Внеочередной Североатлантический совет одобрил передовое размещение самолёта "
            "ДРЛО НАТО AWACS в Польше после падения ракет.",
            "An extraordinary North Atlantic Council approved the forward deployment of a NATO "
            "AWACS aircraft to Poland after the missile incursions.",
            "Notes from Poland",
            "https://notesfrompoland.com/2026/11/24/nato-to-send-surveillance-aircraft-to-poland-after-russian-missile-strikes/",
            None,
            "russia_nato",
        ),
        _e(
            "2026-11-30",
            "EST",
            "rhetoric",
            "Эстония закрыла автомобильные и пешеходные пункты пропуска с Россией минимум на "
            "полгода; МИД России заявил о растущем риске «открытой войны с Россией».",
            "Estonia closed its road and pedestrian crossings with Russia for at least six "
            "months; Russia's foreign ministry spoke of a growing risk of 'open war with Russia'.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/11/30/estonia-prepares-to-close-russian-border-crossings-deepening-rift",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-11-21",
            "FIN",
            "hybrid",
            "Российский вертолёт подозревается в нарушении воздушного пространства Финляндии у "
            "Ловийсы; 23 ноября Финляндия вызвала посла России.",
            "A Russian helicopter is suspected of violating Finnish airspace off Loviisa; on "
            "23 November Finland summoned the Russian ambassador.",
            "Euronews",
            "https://www.euronews.com/2026/11/23/finland-summons-russian-ambassador-as-it-condemns-russias-dangerous-and-reckless-actions-i",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-11-21",
            "SWE",
            "hybrid",
            "Сильные помехи GPS над Стокгольмом и Готландом, а также над Таллином, Хельсинки и "
            "Аландскими островами; виновник официально не назван.",
            "Severe GPS interference over Stockholm and Gotland, and over Tallinn, Helsinki and "
            "the Åland Islands; no culprit officially named.",
            "European Pravda (citing Dagens Nyheter and DR)",
            "https://www.eurointegration.com.ua/eng/news/2026/11/26/7250879/",
            None,
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-11-21",
            "LTU",
            "hybrid",
            "Воздушная тревога в Калининграде из-за «подозрительного объекта со стороны Литвы» "
            "сопровождалась вбросами о нападении Литвы; МИД Литвы это опроверг, министр "
            "обороны назвал эпизод попыткой провокации.",
            "An air-raid alert in Kaliningrad over a 'suspicious object from the Lithuanian "
            "side' was followed by claims of a Lithuanian attack; Vilnius denied them and its "
            "defence minister called it an attempted provocation.",
            "LRT",
            "https://www.lrt.lt/en/news-in-english/19/3123322/how-a-kaliningrad-air-raid-alert-turned-into-an-operation-against-lithuania",
            "RUS",
            "russia_nato",
            0.5,
        ),
        _e(
            "2026-11-27",
            "LTU",
            "posture",
            "По приказу Лукашенко в районах у границы с Литвой проверили готовность "
            "вооружённого «народного ополчения»: автоматы, тактика военного положения, дроны.",
            "On Lukashenko's order, armed 'people's militia' volunteers were inspected for "
            "readiness in districts next to the Lithuanian border: rifles, martial-law tactics, "
            "drones.",
            "Militarnyi",
            "https://militarnyi.com/en/news/belarus-tests-people-s-militia-near-lithuanian-border/",
            "BLR",
            "belarus_front",
            0.3,
        ),
        _e(
            "2026-11-29",
            "UKR",
            "deescalation",
            "Зеленский заявил о готовности Украины к прекращению огня по текущей линии "
            "соприкосновения; Москва по-прежнему требует уступить Донбасс.",
            "Zelensky said Ukraine is ready for a ceasefire along the current contact line; "
            "Moscow still demands that Ukraine cede Donbas.",
            "Kyiv Independent",
            "https://kyivindependent.com/ukraine-ready-for-ceasefire-along-current-front-line-zelensky-says/",
            "RUS",
            "ukraine_ceasefire",
            0.5,
        ),
        _e(
            "2026-11-29",
            "IRN",
            "hybrid",
            "CENTCOM: самолёт США уничтожил морской дрон КСИР, пытавшийся ставить мины в "
            "Ормузском проливе, до постановки мин.",
            "CENTCOM: a US aircraft destroyed an IRGC sea drone trying to lay mines in the "
            "Strait of Hormuz before any mines were laid.",
            "Business Insider (via Yahoo News)",
            "https://www.yahoo.com/news/us/articles/us-warplane-blew-iranian-naval-151032777.html",
            "USA",
            "us_iran",
        ),
        _e(
            "2026-11-30",
            "IRN",
            "posture",
            "Белый дом поручил CENTCOM оставаться в повышенной готовности к операции против "
            "Ирана; Трамп призвал Израиль не наносить удар до формирования нового правительства.",
            "The White House told CENTCOM to stay on heightened readiness for an operation "
            "against Iran; Trump urged Israel not to strike before a new government is formed.",
            "Times of Israel",
            "https://www.timesofisrael.com/trump-says-he-doesnt-support-an-israeli-strike-on-iran-until-new-government-in-place/",
            "USA",
            "us_iran",
        ),
        _e(
            "2026-11-26",
            "KWT",
            "hybrid",
            "Удар дронов по военным объектам Кувейта, включая радарный центр ПВО, убил двух "
            "итальянских специалистов; Кувейт обвинил Иран, Тегеран отрицает.",
            "A drone strike on Kuwaiti military sites, including an air-defence radar centre, "
            "killed two Italian specialists; Kuwait blamed Iran, which denies it.",
            "Euronews",
            "https://www.euronews.com/2026/11/27/iran-denies-responsibility-for-kuwait-drone-strike-that-killed-two-italians",
            "IRN",
            "iran_strikes",
        ),
        _e(
            "2026-11-19",
            "SAU",
            "hybrid",
            "Ракета хуситов попала в башню Фонда национального благосостояния в Эр-Рияде "
            "(пострадавших нет); ещё четыре баллистические ракеты перехвачены.",
            "A Houthi missile hit the Public Investment Fund tower in Riyadh (no injuries); four "
            "more ballistic missiles were intercepted.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/11/19/saudi-led-coalition-intercepts-houthi-missiles-targeting-riyadh-and-south",
            None,
            None,
        ),
        *(
            _e(
                "2026-11-30",
                c,
                "deescalation",
                "Хуситы передали через Оман мирное предложение: полное перемирие на суше, море "
                "и в воздухе, открытие портов и обмен пленными; Эр-Рияд не ответил.",
                "The Houthis sent a peace proposal via Oman: a full truce on land, sea and air, "
                "open ports and a prisoner release; Riyadh has not responded.",
                "Al Jazeera (via Yahoo News)",
                "https://www.yahoo.com/news/world/articles/houthis-peace-proposal-sent-oman-110701611.html",
                None,
                None,
                0.5,
            )
            for c in ("SAU", "YEM")
        ),
        _e(
            "2026-11-26",
            "LBN",
            "hybrid",
            "Израиль ударил по учебному лагерю сил «Радван» «Хезболлы» у Эйн-эт-Тины, "
            "несмотря на перемирие; Израиль говорит, что «Хезболла» перевооружается.",
            "Israel struck a Hezbollah Radwan Force training camp near Ein al-Tina despite the "
            "ceasefire; Israel says Hezbollah is rearming.",
            "The Defense Post",
            "https://thedefensepost.com/2026/11/28/israel-hezbollah-radwan-strike/",
            "ISR",
            "israel_hezbollah",
        ),
        _e(
            "2026-11-18",
            "OMN",
            "hybrid",
            "Неизвестный снаряд попал в машинное отделение танкера примерно в 6 морских милях "
            "к северу от Хасаба (Оман); экипаж цел.",
            "An unknown projectile hit a tanker's engine room about 6 nautical miles north of "
            "Khasab, Oman; the crew is safe.",
            "Gulf News (UKMTO warning)",
            "https://gulfnews.com/world/gulf/oman/tanker-hit-by-unknown-projectile-near-oman-in-latest-hormuz-attack-1.500752860",
            None,
            "hormuz_reopening",
        ),
        *(
            _e(
                "2026-11-18",
                c,
                "posture",
                "Reuters: войска Эфиопии и Эритреи сосредоточены на расстоянии удара друг от "
                "друга вдоль границы длиной более 1000 км.",
                "Reuters: Ethiopian and Eritrean forces have massed within striking distance of "
                "each other along their 1,000+ km border.",
                "Reuters (via Korea Times)",
                "https://www.koreatimes.co.kr/world/20261118/ethiopia-and-eritrea-amass-forces-along-border-heightening-war-fears-sources-say",
                actor,
                None,
            )
            for c, actor in (("ETH", "ERI"), ("ERI", "ETH"))
        ),
        _e(
            "2026-11-28",
            "TWN",
            "posture",
            "В день местных выборов на Тайване Минобороны насчитало вокруг острова 33 военных "
            "самолёта и 8 кораблей КНР за сутки.",
            "On Taiwan's local election day the defence ministry counted 33 Chinese military "
            "aircraft and 8 warships around the island in 24 hours.",
            "Reuters (via Korea Times)",
            "https://www.koreatimes.co.kr/world/20261128/taiwan-votes-in-local-elections-as-china-sends-warplanes-lambasts-taipei-candidate",
            "CHN",
            "china_taiwan",
            0.5,
        ),
        _e(
            "2026-11-26",
            "JPN",
            "hybrid",
            "Два корабля береговой охраны КНР вошли в воды у островов Сенкаку и подошли к "
            "японскому рыболовному судну; Япония требовала их ухода.",
            "Two China Coast Guard ships entered waters near the Senkaku Islands and approached "
            "a Japanese fishing boat; Japan demanded they leave.",
            "AFP (via NAMPA)",
            "https://www.nampa.org/text/23075475",
            "CHN",
            None,
            0.5,
        ),
        _e(
            "2026-11-27",
            "KOR",
            "hybrid",
            "По военным данным, войска КНДР за два месяца около 40 раз пересекали "
            "демаркационную линию, укрепляя границу; Юг отвечал предупредительными выстрелами.",
            "Military data show North Korean troops crossed the demarcation line about 40 times "
            "in two months while fortifying the border; the South fired warning shots.",
            "Yonhap (via Korea Times)",
            "https://www.koreatimes.co.kr/southkorea/defense/20261127/north-korean-troops-cross-inter-korean-border-about-40-times-over-past-2-months-lawmaker",
            "PRK",
            "korea",
        ),
    ]
    # Week of 2026-12-07 (events of 28 November – 6 December 2026)
    + [
        _e(
            "2026-12-06",
            "POL",
            "hybrid",
            "Польские истребители за неделю четыре раза перехватывали российский самолёт-"
            "разведчик Ил-20 над Балтикой у побережья; министр обороны сказал, что границу "
            "неба он не нарушал.",
            "Polish fighters intercepted a Russian Il-20 reconnaissance plane over the Baltic "
            "off the Polish coast four times in one week; the defence minister said it did not "
            "violate Polish airspace.",
            "Euronews",
            "https://www.euronews.com/2026/12/06/poland-intercepts-russian-il-20-reconnaissance-plane-over-baltic-sea",
            "RUS",
            "russia_nato",
            0.3,
        ),
        _e(
            "2026-11-28",
            "ALB",
            "unrest",
            "Тысячи протестующих в Тиране требовали отставки премьера Рамы; полиция применила "
            "водомёты и слезоточивый газ, громили здания министерств, 35 раненых.",
            "Thousands of protesters in Tirana demanded Prime Minister Rama's resignation; "
            "police used water cannon and tear gas, ministry buildings were attacked and 35 "
            "people were injured.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/11/28/albania-police-protesters-clash-as-thousands-rally-against-the-government",
        ),
        _e(
            "2026-11-28",
            "GEO",
            "unrest",
            "В годовщину остановки евроинтеграции в Тбилиси прошёл крупный марш оппозиции к "
            "площади Свободы; протесты идут непрерывно второй год.",
            "On the anniversary of the halt to EU integration a large opposition march went to "
            "Freedom Square in Tbilisi; protests have continued without a break for two years.",
            "Yevropeiska Pravda (citing Radio Svoboda)",
            "https://eurointegration.com.ua/news/2026/11/29/7251028",
            None,
            "georgia_crisis",
            0.5,
        ),
        _e(
            "2026-12-05",
            "SAU",
            "hybrid",
            "Хуситы ударили баллистической ракетой по причалу порта на островах Фарасан и "
            "направили дроны на Эр-Рияд (сбиты); 30 ноября их дрон поджёг АЗС в Хамис-Мушайте. "
            "Коалиция объявила о «решительном военном ответе».",
            "The Houthis fired a ballistic missile at a port pier on the Farasan Islands and "
            "sent drones towards Riyadh (intercepted); on 30 November one of their drones set "
            "a petrol station in Khamis Mushait on fire. The coalition announced a 'decisive "
            "military response'.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/5/red-sea-port-targeted-by-houthis-as-fighting-continues-with-saudi-coalition",
        ),
        _e(
            "2026-12-06",
            "ARE",
            "hybrid",
            "UKMTO: танкер на якорной стоянке в 13 морских милях к востоку от Хор-Факкана "
            "поражён неизвестным снарядом, экипаж цел; с 4 декабря агентство насчитало шесть "
            "инцидентов с танкерами, пять из них — нападения.",
            "UKMTO: a tanker at anchor 13 nautical miles east of Khor Fakkan was hit by an "
            "unknown projectile, crew safe; since 4 December the agency counted six tanker "
            "incidents, five of them attacks.",
            "AFP (via Arab News)",
            "https://www.arabnews.com/middle-east/unknown-projectile-strikes-tanker-off-khor-fakkan-uae-3015451",
            None,
            "hormuz_reopening",
        ),
        _e(
            "2026-12-05",
            "IRN",
            "deescalation",
            "На форуме в Дохе министры иностранных дел Ирана, Саудовской Аравии, Турции, "
            "Катара, Египта и Пакистана призвали усилить дипломатию для снижения напряжённости.",
            "At the Doha Forum the foreign ministers of Iran, Saudi Arabia, Turkey, Qatar, Egypt "
            "and Pakistan called for more diplomacy to ease regional tensions.",
            "Türkiye Today",
            "https://www.turkiyetoday.com/region/6-regional-powers-urge-intensified-diplomacy-to-de-escalate-tensions-in-doha-3233917",
            None,
            None,
            0.3,
        ),
        _e(
            "2026-12-06",
            "IND",
            "rhetoric",
            "Министр внутренних дел Пакистана обвинил индийскую разведку RAW в нападении "
            "белуджских боевиков на рудник Реко-Дик (8 погибших); МИД Индии назвал обвинения "
            "беспочвенными.",
            "Pakistan's interior minister blamed India's RAW intelligence agency for the Baloch "
            "militant attack on the Reko Diq mine (8 killed); India's foreign ministry called "
            "the claims baseless.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/7/pakistan-says-huge-car-bomb-used-in-mine-attack-blames-india",
            "PAK",
            "india_pakistan",
            0.5,
        ),
    ]
    # Week of 2026-12-14
    + [
        _e(
            "2026-12-12",
            c,
            "posture",
            "С 9 по 12 декабря в Калининград прилетели не менее 16 военно-транспортных Ил-76 "
            "и Ан-124 после обещания Путина усилить оборону области; Киев заявил о планах "
            "армии в 40 тыс. человек, массового прибытия войск пока не видно.",
            "At least 16 Il-76 and An-124 military transports landed in Kaliningrad on 9–12 "
            "December after Putin pledged to reinforce the region; Kyiv claimed plans for a "
            "40,000-strong army, but no mass arrival of troops is visible yet.",
            "Kyiv Post",
            "https://www.kyivpost.com/post/92918",
            "RUS",
            "russia_nato",
            0.5,  # airlift only, no ground build-up confirmed
        )
        for c in ("LTU", "POL")
    ]
    + [
        _e(
            "2026-12-14",
            "GBR",
            "hybrid",
            "Правительство Великобритании заявило, что ФСБ «почти наверняка» стоит за "
            "кибератакой на энергетику страны в июне 2026 года (ущерб ограничен), и ввело "
            "санкции против Центра 16 ФСБ.",
            "The UK government said the FSB was 'almost certainly' behind a June 2026 "
            "cyberattack on the UK energy sector (limited impact) and sanctioned FSB Centre 16.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/14/uk-accuses-russia-of-cyberattack-on-energy-sector",
            "RUS",
            "russia_nato",
            0.5,  # the attack itself was in June; the attribution is new
        ),
        _e(
            "2026-12-12",
            "UKR",
            "deescalation",
            "После звонков Трампа Путину и Зеленскому стороны согласились на праздничные "
            "перемирия 31 декабря – 2 января и 6–8 января; подтверждён обмен 1702 на 1702 "
            "пленных.",
            "After Trump's calls with Putin and Zelensky, the sides agreed holiday truces on "
            "31 December – 2 January and 6–8 January; a 1,702-for-1,702 prisoner exchange was "
            "confirmed.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/12/russia-ukraine-agree-holiday-ceasefire-will-it-hold",
            "RUS",
            "ukraine_ceasefire",
            0.5,  # short truces, not a ceasefire
        ),
        _e(
            "2026-12-10",
            "LBN",
            "deescalation",
            "Ливан и Израиль возобновили военные переговоры при посредничестве США после "
            "почти двухмесячной паузы; израильские удары по югу Ливана продолжаются.",
            "Lebanon and Israel resumed US-mediated military talks after a nearly two-month "
            "pause; Israeli strikes in southern Lebanon continue.",
            "Anadolu (A News)",
            "https://www.anews.com.tr/middle-east/2026/12/10/lebanon-israel-resume-us-sponsored-military-talks-official",
            "ISR",
            "israel_hezbollah",
            0.5,
        ),
        _e(
            "2026-12-13",
            "LBN",
            "unrest",
            "Сторонники «Хезболлы» 12 дней подряд перекрывают дороги в Бейруте в знак "
            "протеста против передачи дела о взрывчатке в Судебный совет; ранены около 115 "
            "силовиков.",
            "Hezbollah supporters have blocked roads in Beirut for 12 days in a row against the "
            "referral of an explosives case to the Judicial Council; about 115 security officers "
            "were injured.",
            "Al Jazeera",
            "https://www.aljazeera.com/features/2026/12/13/why-hezbollah-explosives-case-triggered-beirut-street-protests-and-crisis",
        ),
        _e(
            "2026-12-12",
            "ISR",
            "unrest",
            "Тысячи израильтян вышли на соперничающие митинги за и против нового правительства "
            "Эйзенкота; на блокаде шоссе в Тель-Авиве задержаны 30 человек, ранены пять "
            "полицейских.",
            "Thousands of Israelis held rival rallies for and against Eisenkot's new government; "
            "30 people were arrested and five police officers injured at a Tel Aviv highway "
            "blockade.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/13/israelis-hold-rival-rallies-for-and-against-eisenkots-new-government",
            None,
            None,
            0.5,
        ),
        _e(
            "2026-12-05",
            "SAU",
            "hybrid",
            "ПВО коалиции перехватила баллистическую ракету и беспилотник хуситов, запущенные "
            "в сторону Эр-Рияда.",
            "Coalition air defences intercepted a Houthi ballistic missile and a drone launched "
            "towards the Riyadh region.",
            "Saudi Gazette",
            "https://saudigazette.com.sa/article/666742/saudi-arabia/coalition-intercepts-houthi-missile-and-drone-targeting-riyadh-region",
        ),
        _e(
            "2026-12-12",
            "SAU",
            "hybrid",
            "Саудовская ПВО перехватила два беспилотника и две баллистические ракеты хуситов, "
            "направленные на Эр-Рияд и запад страны.",
            "Saudi air defences intercepted two Houthi drones and two ballistic missiles aimed "
            "at Riyadh and the west of the country.",
            "News of Bahrain",
            "https://www.newsofbahrain.com/en/article/saudi-arabia-intercepts-two-drones-two-missiles-targeting-riyadh",
        ),
        _e(
            "2026-12-11",
            "OMN",
            "hybrid",
            "ВМС КСИР, вероятно, атаковали судно неизвестным снарядом примерно в 15 морских "
            "милях к северо-востоку от Хасаба (Оман).",
            "The IRGC Navy likely attacked a vessel with an unspecified projectile about 15 "
            "nautical miles north-east of Khasab, Oman.",
            "Critical Threats (AEI) / ISW, Iran Update",
            "https://www.criticalthreats.org/analysis/iran-update-december-12-2026",
            "IRN",
            "hormuz_reopening",
            0.5,  # attribution assessed as likely, not confirmed
        ),
        # Week to 2026-12-21
        _e(
            "2026-12-17",
            "ROU",
            "hybrid",
            "Минобороны Румынии заявило, что сорвало серию диверсий, координировавшихся из "
            "России: разведку авиабазы НАТО Михаил-Когэлничану и поджоги на заводах "
            "взрывчатки, дронов и объектах энергетики.",
            "Romania's defence ministry said it foiled a series of sabotage plots coordinated "
            "from Russia: scouting of the NATO air base at Mihail Kogalniceanu and arson at "
            "explosives, drone and energy sites.",
            "Associated Press (CP24)",
            "https://www.cp24.com/news/world/2026/12/17/romania-says-it-foiled-russian-sabotage-plots-targeting-its-defence-and-energy-sectors/",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-12-17",
            "POL",
            "cyber",
            "Атака вымогателей остановила колонки и оплату на заправках Orlen в Польше, Литве "
            "и Чехии, у Tauron возможна утечка данных; министр энергетики считает вероятным "
            "след России, министр цифровизации называет это неподтверждённым.",
            "A ransomware attack halted pumps and payments at Orlen petrol stations in Poland, "
            "Lithuania and Czechia and Tauron reported possible data theft; the energy minister "
            "says Russia is the likely culprit, the digital minister says this is unconfirmed.",
            "Notes from Poland",
            "https://notesfrompoland.com/2026/12/18/polish-state-energy-firms-orlen-and-tauron-hit-by-cyberattacks/",
            "RUS",
            "russia_nato",
            0.5,  # attribution not confirmed
        ),
    ]
    + [
        _e(
            "2026-12-17",
            c,
            "rhetoric",
            "Министр обороны России Белоусов на коллегии с Путиным заявил, что НАТО готовится "
            "к большой войне против России к 2030 году и планирует блокаду и вторжение в "
            "Калининградскую область.",
            "Russian Defence Minister Belousov told a board meeting attended by Putin that NATO "
            "is preparing for a large war against Russia around 2030 and plans a blockade and "
            "invasion of the Kaliningrad region.",
            "Meduza",
            "https://meduza.io/en/news/2026/12/17/russian-defense-minister-belousov-says-nato-aims-to-inflict-strategic-defeat-on-moscow-around-2030",
            "RUS",
            "russia_nato",
            0.5,  # official rhetoric, no matching physical sign yet
        )
        for c in ("LTU", "POL")
    ]
    + [
        _e(
            "2026-12-20",
            "ISR",
            "unrest",
            "Крупнейший протест против правительства Эйзенкота в Тель-Авиве (7–8 тыс. человек "
            "по оценке AFP) перекрыл шоссе; пострадали 43 полицейских, задержаны 45 человек.",
            "The largest protest yet against the Eisenkot government in Tel Aviv (7,000–8,000 "
            "people by AFP's estimate) blocked the highway; 43 officers were hurt and 45 people "
            "arrested.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/20/thousands-join-israels-biggest-protest-yet-against-new-government",
        ),
        _e(
            "2026-12-20",
            "LBN",
            "unrest",
            "Около 200 тыс. сторонников «Хезболлы» вышли на митинг против правительства в "
            "Бейруте; после митинга в стрельбе у суннитского квартала погибли двое.",
            "About 200,000 Hezbollah supporters rallied against the government in Beirut; after "
            "the rally two people were killed in a shooting near a Sunni-majority district.",
            "The Times of Israel (Reuters)",
            "https://www.timesofisrael.com/at-mass-beirut-rally-hezbollah-chief-says-protest-against-government-has-no-limits/",
        ),
        _e(
            "2026-12-15",
            "SAU",
            "hybrid",
            "Саудовская сторона сообщила о перехвате баллистической ракеты, летевшей на "
            "Эр-Рияд, и шести беспилотников; хуситы заявили о шести атаках на объекты "
            "королевства.",
            "Saudi authorities reported intercepting a ballistic missile aimed at Riyadh and six "
            "drones; the Houthis claimed six attacks on targets in the kingdom.",
            "Khaleej Times",
            "https://www.khaleejtimes.com/gulf/saudi-arabia-houthi-missile-drone-attacks-december-15",
        ),
        _e(
            "2026-12-16",
            "SAU",
            "hybrid",
            "Удар хуситов по электростанции в провинции Джизан нарушил её работу без "
            "пострадавших; 16–17 декабря ПВО перехватила над Эр-Риядом две ракеты и два дрона.",
            "A Houthi strike on a power plant in Jizan province disrupted operations without "
            "casualties; on 16–17 December air defences intercepted two missiles and two drones "
            "over Riyadh.",
            "Critical Threats (AEI) / ISW, Iran Update",
            "https://www.criticalthreats.org/analysis/iran-update-december-17-2026",
        ),
        _e(
            "2026-12-19",
            "OMN",
            "hybrid",
            "КСИР заявил, что два танкера подорвались на морских минах к востоку от Ормузского "
            "пролива севернее Хасаба (Оман), и пригрозил «решительными мерами» за перевалку "
            "нефти с судна на судно.",
            "The IRGC said two tankers hit naval mines east of the Strait of Hormuz north of "
            "Khasab, Oman, and threatened 'decisive measures' against ship-to-ship oil "
            "transfers.",
            "Middle East Eye (IRNA)",
            "https://www.middleeasteye.net/live-blog/live-blog-update/irgc-says-ship-ship-transfers-face-decisive-measures-two-tankers-hit",
            "IRN",
            "hormuz_reopening",
            0.5,  # IRGC claim, not independently confirmed
        ),
        # Week of 2026-12-28
        _e(
            "2026-12-23",
            "FIN",
            "hybrid",
            "Финские истребители сбили над центром страны российскую крылатую ракету Х-101 (27 "
            "декабря это подтвердила полиция); президент Стубб сказал, что оснований считать "
            "Финляндию целью нет.",
            "Finnish fighters shot down a Russian Kh-101 cruise missile over central Finland "
            "(confirmed by police on 27 December); President Stubb said there is no reason to "
            "believe Finland was the target.",
            "Kyiv Independent",
            "https://kyivindependent.com/finland-confirms-russian-kh-101-cruise-missile-violated-national-airspace/",
            "RUS",
            "russia_nato",
        ),
        _e(
            "2026-12-25",
            "FIN",
            "hybrid",
            "Минобороны Финляндии сообщило о предполагаемом нарушении границы российским "
            "военным самолётом над Финским заливом у Порвоо; пограничная служба ведёт "
            "расследование.",
            "Finland's defence ministry reported a suspected airspace violation by a Russian "
            "military aircraft over the Gulf of Finland off Porvoo; the Border Guard is "
            "investigating.",
            "Türkiye Today",
            "https://www.turkiyetoday.com/region/finland-spots-suspected-russian-military-aircraft-after-summoning-moscow-envoy-3235255",
            "RUS",
            "russia_nato",
            0.5,  # suspected
        ),
        _e(
            "2026-12-26",
            "POL",
            "hybrid",
            "Дрон, вероятно российский «Герань-5» с боевой частью, пролетел около 20 км над "
            "Польшей и взорвался у Хрубешува, выбив окна; военные считают, что его сбила с "
            "курса украинская система РЭБ.",
            "A drone, probably a Russian Geran-5 with a warhead, flew about 20 km into Poland "
            "and exploded near Hrubieszów, shattering windows; the military believes Ukrainian "
            "jamming threw it off course.",
            "Notes from Poland",
            "https://notesfrompoland.com/2026/12/28/object-that-hit-poland-likely-russian-jet-powered-attack-drone-armed-with-warhead-say-investigators/",
            "RUS",
            "russia_nato",
            0.5,  # probably unintended
        ),
        _e(
            "2026-12-21",
            "LVA",
            "hybrid",
            "Польша раскрыла арест четырёх своих граждан по делу о поджоге в июле центра помощи"
            " украинцам в Риге и подготовке поджога в Гданьске; следствие считает, что ими "
            "руководила российская военная разведка.",
            "Poland disclosed the arrest of four of its citizens over a July arson at a site "
            "aiding Ukrainians in Riga and a planned arson in Gdańsk; investigators believe "
            "Russian military intelligence directed them.",
            "Euronews (ABW)",
            "https://www.euronews.com/2026/12/21/four-polish-nationals-arrested-for-alleged-sabotage-on-behalf-of-russia-officials-say",
            "RUS",
            "russia_nato",
            0.5,  # alleged
        ),
        _e(
            "2026-12-21",
            "POL",
            "hybrid",
            "Польша раскрыла арест четырёх своих граждан по делу о поджоге в июле центра помощи"
            " украинцам в Риге и подготовке поджога в Гданьске; следствие считает, что ими "
            "руководила российская военная разведка.",
            "Poland disclosed the arrest of four of its citizens over a July arson at a site "
            "aiding Ukrainians in Riga and a planned arson in Gdańsk; investigators believe "
            "Russian military intelligence directed them.",
            "Euronews (ABW)",
            "https://www.euronews.com/2026/12/21/four-polish-nationals-arrested-for-alleged-sabotage-on-behalf-of-russia-officials-say",
            "RUS",
            "russia_nato",
            0.5,  # alleged
        ),
        _e(
            "2026-12-28",
            "POL",
            "rhetoric",
            "Российская СВР заявила, что при нападении НАТО на Россию первые ответные удары "
            "придутся по немецко-израильским радарам, которые Германия хочет разместить в "
            "Польше и Румынии.",
            "Russia's SVR said that if NATO attacked Russia, the first retaliatory strikes "
            "would hit the German-Israeli radars Germany wants to place in Poland and Romania.",
            "TASS",
            "https://tass.com/politics/2241989",
            "RUS",
            "russia_nato",
            0.5,  # conditional threat
        ),
        _e(
            "2026-12-28",
            "ROU",
            "rhetoric",
            "Российская СВР заявила, что при нападении НАТО на Россию первые ответные удары "
            "придутся по немецко-израильским радарам, которые Германия хочет разместить в "
            "Польше и Румынии.",
            "Russia's SVR said that if NATO attacked Russia, the first retaliatory strikes "
            "would hit the German-Israeli radars Germany wants to place in Poland and Romania.",
            "TASS",
            "https://tass.com/politics/2241989",
            "RUS",
            "russia_nato",
            0.5,  # conditional threat
        ),
        _e(
            "2026-12-27",
            "MDA",
            "hybrid",
            "Во время российского удара по Украине в небо Молдовы вошли три дрона; один, "
            "похожий на «Герань», взорвался в поле у села Михайлены примерно в 250 м от жилого "
            "дома.",
            "During a Russian strike on Ukraine three drones entered Moldovan airspace; one "
            "resembling a Geran exploded in a field near Mihăileni about 250 m from a home.",
            "Kyiv Post (TVP World)",
            "https://www.kyivpost.com/post/94059",
            "RUS",
            strength=0.5,  # spillover, not aimed at Moldova
        ),
        _e(
            "2026-12-23",
            "UKR",
            "deescalation",
            "Рождественское перемирие на 48 часов началось 23 декабря; стороны обвинили друг "
            "друга в тысячах нарушений, а после его окончания удары возобновились. Следующая "
            "пауза — с 31 декабря по московскому времени.",
            "A 48-hour Christmas truce began on 23 December; each side accused the other of "
            "thousands of violations and strikes resumed once it ended. The next pause starts "
            "on 31 December Moscow time.",
            "Euromaidan Press",
            "https://euromaidanpress.com/2026/12/28/kremlin-claims-christmas-truce-took-place-though-ukraine-counted-7383-russian-violations-in-48-hours-next-pause-starts-30-december/",
            "RUS",
            "ukraine_ceasefire",
            0.5,
        ),
        _e(
            "2026-12-24",
            "CUB",
            "rhetoric",
            "Трамп сказал телеканалу NBC, что в ближайшие недели решит, нужны ли военные "
            "действия против Кубы.",
            "Trump told NBC News he would decide in the coming weeks on military action against"
            " Cuba.",
            "AFP (via Arab News)",
            "https://www.arabnews.com/world/us-military-repositions-key-aircraft-near-cuba-afp-analysis-3017870",
            "USA",
        ),
        _e(
            "2026-12-26",
            "CUB",
            "posture",
            "По данным AFP, США за сутки перебросили во Флориду 19 самолётов-заправщиков; ранее"
            " на той же неделе американские силы провели учения у берегов Кубы.",
            "AFP counted 19 US tanker aircraft moved to Florida within 24 hours; earlier that "
            "week US forces held war games near Cuba.",
            "AFP (via Arab News)",
            "https://www.arabnews.com/world/us-military-repositions-key-aircraft-near-cuba-afp-analysis-3017870",
            "USA",
        ),
        _e(
            "2026-12-28",
            "CUB",
            "hybrid",
            "США нанесли удар по военному объекту и судоверфи в Гаване, заявив, что цель — "
            "программы дронов и ракет; по словам кубинского президента, ранен один человек. "
            "Куба разорвала дипломатические отношения.",
            "The US struck a military facility and a naval shipyard in Havana, saying the "
            "targets were drone and missile programmes; Cuba's president reported one person "
            "injured. Cuba severed diplomatic ties.",
            "Al Jazeera",
            "https://www.aljazeera.com/news/2026/12/28/trump-says-us-launched-strike-against-cuba",
            "USA",
        ),
        _e(
            "2026-12-24",
            "IRQ",
            "hybrid",
            "Правительство Ирака оценило ущерб от недавних атак на нефтяное судоходство более "
            "чем в 700 млн долларов: не менее 13 дронов, поражены танкеры у Басры. Аналитики "
            "ISW считают вероятным участие Ирана или близких к нему группировок.",
            "Iraq's government put the damage from recent attacks on oil shipping at over $700 "
            "million: at least 13 drones, with tankers hit near Basra. ISW analysts see Iran or"
            " aligned militias as the likely source.",
            "The National",
            "https://www.thenationalnews.com/news/mena/2026/12/26/iraq-sends-pro-iran-politician-to-tehran-over-oil-tanker-drone-attacks-that-caused-700-million-in-damage/",
            "IRN",
            strength=0.5,  # attribution by analysts
        ),
        _e(
            "2026-12-26",
            "IRQ",
            "deescalation",
            "После атак на танкеры в Тегеран прибыла иракская делегация во главе с Хади "
            "аль-Амири для переговоров.",
            "After the tanker attacks an Iraqi delegation led by Hadi al-Amiri arrived in "
            "Tehran for talks.",
            "The National",
            "https://www.thenationalnews.com/news/mena/2026/12/26/iraq-sends-pro-iran-politician-to-tehran-over-oil-tanker-drone-attacks-that-caused-700-million-in-damage/",
            "IRN",
            strength=0.3,
        ),
        _e(
            "2026-12-24",
            "KWT",
            "hybrid",
            "Дроны, запущенные с территории Ирака, атаковали Кувейт; ответственность взяла "
            "«Катаиб Хезболла», заявив, что целью была база США.",
            "Drones launched from Iraqi territory attacked Kuwait; Kataib Hezbollah claimed "
            "responsibility, saying the target was a US base.",
            "Al Arabiya",
            "https://english.alarabiya.net/News/gulf/2026/12/26/iraq-s-kataib-hezbollah-claims-attack-on-kuwait",
            scenario="iraq_strikes",
        ),
        _e(
            "2026-12-26",
            "SAU",
            "hybrid",
            "Обломки перехваченной крылатой ракеты хуситов упали в Эр-Рияде: погибли две "
            "женщины, ранены 24 человека.",
            "Debris from an intercepted Houthi cruise missile fell in Riyadh, killing two women"
            " and injuring 24 people.",
            "Al Arabiya (Saudi Civil Defense)",
            "https://english.alarabiya.net/News/saudi-arabia/2026/12/26/two-killed-24-injured-after-houthi-missile-intercepted-over-riyadh-saudi-civil-defense-",
        ),
        _e(
            "2026-12-22",
            "ARE",
            "hybrid",
            "UKMTO: у Хор-Факкана неизвестные снаряды попали в танкер с СПГ, вызвав пожар, и в "
            "ещё одно торговое судно; экипажи целы.",
            "UKMTO: unknown projectiles hit an LNG tanker off Khor Fakkan, causing a fire, and "
            "another merchant vessel nearby; the crews are safe.",
            "Palaemon Maritime (UKMTO)",
            "https://palaemonmaritime.com/post/maritime-security-report-21st-27th-december-2026",
            scenario="hormuz_reopening",
        ),
        _e(
            "2026-12-27",
            "OMN",
            "hybrid",
            "UKMTO: танкер, входивший в Ормузский пролив, поражён неизвестным снарядом примерно"
            " в 18 морских милях к северо-востоку от Хасаба (Оман); с 24 декабря в этом районе "
            "были атакованы ещё два судна.",
            "UKMTO: a tanker entering the Strait of Hormuz was hit by an unknown projectile "
            "about 18 nautical miles north-east of Khasab, Oman; two more vessels had been "
            "attacked in the area since 24 December.",
            "Palaemon Maritime (UKMTO)",
            "https://palaemonmaritime.com/post/maritime-security-report-21st-27th-december-2026",
            scenario="hormuz_reopening",
        ),
        _e(
            "2026-12-28",
            "IRN",
            "rhetoric",
            "После удара по Кубе Трамп назвал подземный ядерный объект Ирана у горы Пикакс ещё "
            "одной целью, которую США рассматривают; приказа об ударе он не объявил.",
            "After the strike on Cuba Trump named Iran's underground Pickaxe Mountain nuclear "
            "site as another target the US is looking at; he announced no strike order.",
            "Jewish Insider",
            "https://jewishinsider.com/2026/12/trump-were-looking-at-doing-strikes-on-pickaxe-mountain/",
            "USA",
            "us_iran",
        ),
        _e(
            "2026-12-28",
            "IRN",
            "deescalation",
            "МИД Ирана подтвердил послание США о прямых переговорах, но отказался вести их, "
            "пока не сняты санкции и морская блокада.",
            "Iran's foreign ministry confirmed a US message on direct talks but refused to "
            "negotiate until sanctions and the naval blockade are lifted.",
            "Reuters (via Arab News)",
            "https://www.arabnews.com/middle-east/iran-says-received-message-from-us-regarding-direct-negotiations-3017976",
            "USA",
            "us_iran",
            0.3,  # offer not accepted
        ),
        _e(
            "2026-12-26",
            "LBN",
            "hybrid",
            "Израиль убил военного командира «Хезболлы» к югу от Бейрута — это самый близкий к "
            "столице удар с июньского перемирия; 27 декабря последовала серия ударов по долине "
            "Бекаа.",
            "Israel killed a Hezbollah military commander south of Beirut, the closest strike "
            "to the capital since the June ceasefire; a wave of strikes on the Bekaa followed "
            "on 27 December.",
            "Reuters (via Arab News)",
            "https://www.arabnews.com/middle-east/israel-launches-wave-of-strikes-on-eastern-lebanon-after-killing-hezbollah-military-commander-3017973",
            "ISR",
            "israel_hezbollah",
        ),
        _e(
            "2026-12-23",
            "LBN",
            "unrest",
            "Сторонники «Хезболлы» провели за день не менее 31 акции протеста с перекрытием "
            "дорог и беспорядками; премьер Салам велел силовикам действовать жёстче.",
            "Hezbollah supporters held at least 31 protests and riots in one day, blocking "
            "roads; Prime Minister Salam ordered security forces to respond more firmly.",
            "Critical Threats (AEI) / ISW, Iran Update",
            "https://www.criticalthreats.org/analysis/iran-update-december-23-2026",
        ),
        _e(
            "2026-12-26",
            "ISR",
            "unrest",
            "Правые демонстранты перекрыли шоссе Аялон в Тель-Авиве и столкнулись с полицией: "
            "ранен 31 полицейский, задержаны 29 человек.",
            "Right-wing protesters blocked the Ayalon Highway in Tel Aviv and clashed with "
            "police: 31 officers were hurt and 29 people arrested.",
            "The Times of Israel",
            "https://www.timesofisrael.com/liveblog-december-26-2026/",
        ),
        _e(
            "2026-12-23",
            "AFG",
            "hybrid",
            "Пакистан нанёс удар по округу Бармал в афганской провинции Пактика: миссия ООН "
            "сообщила не менее чем о восьми погибших мирных жителях, Исламабад заявил об "
            "уничтожении боевиков.",
            "Pakistan struck Barmal district in Afghanistan's Paktika province: the UN mission "
            "reported at least eight civilians killed, while Islamabad said it had killed "
            "militants.",
            "FDD's Long War Journal",
            "https://www.longwarjournal.org/archives/2026/12/pakistan-and-the-taliban-exchange-airstrikes-for-second-time-this-month.php",
            "PAK",
        ),
        _e(
            "2026-12-23",
            "PAK",
            "hybrid",
            "Талибан заявил об ответном ударе по объекту пакистанской разведки в Северном "
            "Вазиристане; Пакистан это отрицает.",
            "The Taliban claimed a retaliatory strike on a Pakistani intelligence facility in "
            "North Waziristan; Pakistan denies it.",
            "FDD's Long War Journal",
            "https://www.longwarjournal.org/archives/2026/12/pakistan-and-the-taliban-exchange-airstrikes-for-second-time-this-month.php",
            "AFG",
            strength=0.5,  # Taliban claim, denied by Pakistan
        ),
        _e(
            "2026-12-24",
            "TWN",
            "hybrid",
            "Китай провёл вторую морскую «правоохранительную» операцию к востоку от Тайваня; за"
            " сутки к утру 24 декабря минобороны острова насчитало 23 китайских военных "
            "самолёта, 19 пересекли срединную линию.",
            "China staged a second maritime 'law enforcement' operation east of Taiwan; in the "
            "24 hours to the morning of 24 December the island's defence ministry counted 23 "
            "Chinese military aircraft, 19 of which crossed the median line.",
            "The Defense Post",
            "https://thedefensepost.com/2026/12/25/china-stages-second-maritime-law-enforcement-operation-east-of-taiwan/",
            "CHN",
            "china_taiwan",
            0.5,
        ),
        _e(
            "2026-12-15",
            "UGA",
            "repression",
            "Военные задержали в Кампале оппозиционного политика и бывшего командующего армией "
            "Мугишу Мунту по обвинению в подрывной деятельности; по словам его партии, в ночь на "
            "25 декабря его отпустили.",
            "Uganda's military detained opposition politician and former army commander Mugisha "
            "Muntu in Kampala over alleged subversion; his party says he was released overnight "
            "into 25 December.",
            "Human Rights Watch; party statement (Afreeque)",
            "https://www.hrw.org/news/2026/12/18/ugandas-military-detains-another-opposition-leader",
            strength=0.5,  # released
        ),
    ]
)


# --------------------------------------------------------------------------------------
# Combining signs


def _as_date(value: str) -> date:
    return date.fromisoformat(value if len(value) > 7 else f"{value}-01")


def active_entries(entries: Iterable[Entry], today: date) -> list[Entry]:
    result = []
    for entry in entries:
        spec = SPEC.get(entry.sign)
        if spec is None:
            continue
        start = _as_date(entry.date)
        end = _as_date(entry.until) if entry.until else start + timedelta(days=spec.expires_days)
        if start <= today <= end:
            result.append(entry)
    return result


def combine(
    signs: Iterable[dict], risk: str, auto_power: float = 1.0, auto_cap: float | None = None
) -> dict:
    """Odds factor for one risk type from active signs (strongest entry per sign counts once).

    ``auto_power`` < 1 damps automated signals when they are pooled over many countries.
    """
    best: dict[str, dict] = {}
    for sign in signs:
        spec = SPEC.get(sign["key"])
        if spec is None or risk not in spec.applies or sign.get("status") != "active":
            continue
        lr = sign.get("lr", spec.lr) ** sign.get("strength", 1.0)
        # Machine-classified news entries (curated=False) are automated evidence even when
        # the sign itself is a curated kind: a model reading headlines is not a human check.
        automated = spec.automated or sign.get("curated") is False
        if automated:
            lr **= auto_power
        lr = min(max(lr, 1 / SIGN_CAP), SIGN_CAP)
        if sign["key"] not in best or abs(math.log(lr)) > abs(math.log(best[sign["key"]]["lr"])):
            best[sign["key"]] = {"lr": lr, "auto": automated, "group": spec.group}
    # Signs of one group often report the same event (news, Telegram and GDELT counts), so
    # within a group only the strongest raising and the strongest lowering sign count.
    per_group: dict[tuple[str, bool, bool], float] = {}
    for item in best.values():
        key = (item["group"], item["auto"], item["lr"] >= 1)
        current = per_group.get(key, 1.0)
        if abs(math.log(item["lr"])) > abs(math.log(current)):
            per_group[key] = item["lr"]
    auto = math.prod(lr for (_, is_auto, _), lr in per_group.items() if is_auto)
    hard = math.prod(lr for (_, is_auto, _), lr in per_group.items() if not is_auto)
    auto = min(max(auto, AUTO_CAP[0]), auto_cap or AUTO_CAP[1])
    groups = {v["group"] for v in best.values() if v["lr"] > 1} & COMBO_GROUPS
    stage = sign_stage(groups)
    cap = STAGE_CAPS[stage]
    factor = min(max(auto * hard, TOTAL_FLOOR), cap)
    return {
        "factor": round(factor, 3),
        "signs": sorted(best),
        "groups": sorted(groups),
        "combo": False,
        "stage": stage,
        "cap": cap,
    }


def sign_stage(groups: Iterable[str]) -> int:
    present = set(groups)
    if "final" in present:
        return 3
    if present & {"personnel", "logistics"}:
        return 2
    if present & {"posture", "pretext", "cyber"}:
        return 1
    return 0


def adjust(p: float, factor: float) -> float:
    p = min(max(p, 1e-6), 1 - 1e-6)
    odds = p / (1 - p) * factor
    return odds / (1 + odds)


HAZARD_RU = {
    "EQ": ("Землетрясение", "Earthquake"),
    "TC": ("Тропический циклон", "Tropical cyclone"),
    "FL": ("Наводнение", "Flood"),
    "VO": ("Извержение вулкана", "Volcanic eruption"),
    "DR": ("Засуха", "Drought"),
    "WF": ("Лесной пожар", "Wildfire"),
    "TS": ("Цунами", "Tsunami"),
}
ALERT_RU = {"Red": "красная тревога", "Orange": "оранжевая тревога", "Green": "зелёная тревога"}


def hazard_alert_text(alert: Mapping) -> tuple[str, str]:
    """Russian and English text of a GDACS alert. Long multi-country names ("Drought in
    Albania, Austria, …") are replaced by the hazard type; named storms keep their name."""
    kind_ru, kind_en = HAZARD_RU.get(alert.get("hazard", ""), (alert.get("hazard", ""),) * 2)
    name = str(alert.get("name") or "")
    named = alert.get("hazard") == "TC" and name and len(name) < 40
    level = ALERT_RU.get(alert.get("alert", ""), str(alert.get("alert", "")))
    date = alert.get("date", "")
    ru = f"{kind_ru}{f' {name}' if named else ''} ({level}, {date})"
    en = f"{kind_en}{f' {name}' if named else ''} ({alert.get('alert', '')}, {date})"
    return ru, en


HORIZON_DAMPING = {"1m": 1.0, "1y": 1.0, "5y": 0.5, "10y": 0.33}


def adjusted_horizons(horizons: Mapping[str, Mapping], factor: float) -> dict:
    result = {}
    for h, v in horizons.items():
        f = factor ** HORIZON_DAMPING.get(h, 1.0)
        result[h] = {k: round(adjust(v[k], f), 4) for k in ("p", "low", "high")}
    return result


# --------------------------------------------------------------------------------------
# Automated signs from data already in the snapshot


def make_sign(key: str, status: str, value_ru: str, value_en: str, **extra) -> dict:
    return _sign(key, status, value_ru, value_en, **extra)


def _ru(value: float, spec: str = ".1f") -> str:
    """A number for Russian text: decimal comma (39,6 rather than 39.6)."""
    return format(value, spec).replace(".", ",")


def _sign(key: str, status: str, value_ru: str, value_en: str, **extra) -> dict:
    spec = SPEC[key]
    return {
        "key": key,
        "group": spec.group,
        "status": status,
        "lr": spec.lr,
        "value_ru": value_ru,
        "value_en": value_en,
        **extra,
    }


def _zscore_signs(iso3: str, z: Mapping[str, float | None]) -> list[dict]:
    names = {
        "armed": "gdelt_armed",
        "protest": "gdelt_protest",
        "repression": "gdelt_repression",
        "external": "gdelt_external",
    }
    signs = []
    for category, key in names.items():
        value = z.get(category)
        if value is None:
            signs.append(_sign(key, "no_data", "мало данных", "not enough data"))
            continue
        status = "active" if value >= 2.5 else "normal"
        strength = 1.5 if value >= 3.5 else 1.0
        signs.append(
            _sign(
                key,
                status,
                f"z = {_ru(value, '+.1f')} (7 дней к базе)",
                f"z = {value:+.1f} (7 days vs baseline)",
                strength=strength,
                source="GDELT",
            )
        )
    return signs


def automated_signs(
    iso3: str,
    country: Mapping,
    *,
    today: date,
    gdelt_z: Mapping[str, float | None] | None,
    gps: Mapping | None,
    advisory_history: Mapping[str, list] | None,
    milex: Mapping | None,
    hazard_alerts: list[dict],
    satellite: list[dict],
) -> list[dict]:
    signs: list[dict] = []
    if gdelt_z is not None:
        signs.extend(_zscore_signs(iso3, gdelt_z))
    if gps is not None:
        ratio, share = gps.get("ratio"), gps.get("share")
        if share is None:
            signs.append(_sign("gps_jamming", "no_data", "нет полётов", "no flights"))
        else:
            active = ratio is not None and ratio >= 1.5 and share >= 0.02
            signs.append(
                _sign(
                    "gps_jamming",
                    "active" if active else "normal",
                    f"{_ru(share * 100)}% самолётов с плохой навигацией"
                    + (f", ×{_ru(ratio)} к норме" if ratio else ""),
                    f"{share * 100:.1f}% of aircraft with poor navigation"
                    + (f", ×{ratio:.1f} vs normal" if ratio else ""),
                    source="GPSJam (ADS-B)",
                    chronic=share >= 0.05,
                )
            )
    history = (advisory_history or {}).get(iso3) or []
    if history:
        age = [(today - date.fromisoformat(h[0])).days for h in history]
        recent = [h for h, a in zip(history, age, strict=True) if a <= 30]
        older = [h for h, a in zip(history, age, strict=True) if 30 < a <= 120]
        # Only ministries with a known level in both periods are compared: a ministry that
        # did not answer (or whose page we could not read) is unknown, not level 0, so its
        # first level is no "raise" (24 December 2026: Bahamas, Monaco, San Marino).
        known = [i for i in (1, 2) if any(h[i] for h in recent) and any(h[i] for h in older)]

        def level(rows: list) -> int:
            return max(h[i] for h in rows for i in known if h[i])

        raised = bool(known) and level(recent) > level(older)
        # Only a new departure order counts: some embassies have been on reduced staff for
        # years (e.g. Minsk), which says nothing about a coming change.
        departure = bool(older) and any(h[3] for h in recent) and not any(h[3] for h in older)
        signs.append(
            _sign(
                "advisory_raised",
                "active" if raised else "normal",
                "уровень повышен за 30 дней" if raised else "без изменений",
                "raised within 30 days" if raised else "unchanged",
                source="US State Dept, UK FCDO",
            )
        )
        signs.append(
            _sign(
                "advisory_departure",
                "active" if departure else "normal",
                "эвакуация персонала" if departure else "нет",
                "staff departure" if departure else "none",
                source="US State Dept",
            )
        )
    for election in country.get("elections") or []:
        days = (date.fromisoformat(election["date"][:10]) - today).days
        if 0 <= days <= 90 and election.get("precision") == "day":
            signs.append(
                _sign(
                    "election_soon",
                    "active",
                    f"{election['date'][:10]}: {election.get('name_ru') or election['name_en']}",
                    f"{election['date'][:10]}: {election['name_en']}",
                    source="Wikidata",
                )
            )
            break
    outlook = country.get("outlook") or {}
    if outlook:
        crisis = outlook.get("projects_crisis") or []
        signs.append(
            _sign(
                "imf_crisis",
                "active" if crisis else "normal",
                ", ".join(crisis) or "нет",
                ", ".join(crisis) or "none",
                source="IMF WEO",
            )
        )
        inflation = (outlook.get("inflation") or {}).get(str(today.year))
        if inflation is not None:
            signs.append(
                _sign(
                    "high_inflation",
                    "active" if inflation > 30 else "normal",
                    f"{_ru(inflation)}% в {today.year}",
                    f"{inflation:.1f}% in {today.year}",
                    source="IMF WEO",
                )
            )
    if milex and milex.get("change5") is not None:
        signs.append(
            _sign(
                "milex_rise",
                "active" if milex["change5"] >= 1 else "normal",
                f"{_ru(milex['value'])}% ВВП, {_ru(milex['change5'], '+.1f')} п. п. за 5 лет",
                f"{milex['value']:.1f}% of GDP, {milex['change5']:+.1f} pp in 5 years",
                source="SIPRI",
            )
        )
    gpr = country.get("gpr") or {}
    if gpr.get("ratio_12m"):
        signs.append(
            _sign(
                "gpr_high",
                "active" if gpr["ratio_12m"] >= 1.5 else "normal",
                f"×{_ru(gpr['ratio_12m'], '.2f')} к среднему за 5 лет",
                f"×{gpr['ratio_12m']:.2f} vs 5-year mean",
                source="Caldara & Iacoviello",
            )
        )
    seen_alerts: set[tuple] = set()
    for alert in hazard_alerts:
        ru, en = hazard_alert_text(alert)
        if (alert["hazard"], ru) in seen_alerts:
            continue  # GDACS can list the same multi-country event twice
        seen_alerts.add((alert["hazard"], ru))
        signs.append(
            _sign("hazard_alert", "active", ru, en, source="GDACS", hazard=alert["hazard"])
        )
    for site in satellite:
        signs.append(
            _sign(
                "satellite_change",
                "active" if site["active"] else "normal",
                f"{site['name_ru']}: ×{_ru(site['ratio'], '.2f')} к недавнему уровню"
                + (
                    f", ×{_ru(site['seasonal_ratio'], '.2f')} к тому же сезону год назад"
                    if site.get("seasonal_ratio")
                    else ", прошлогодних данных нет"
                ),
                f"{site['name_en']}: ×{site['ratio']:.2f} vs recent level"
                + (
                    f", ×{site['seasonal_ratio']:.2f} vs the same season last year"
                    if site.get("seasonal_ratio")
                    else ", no data for last year"
                ),
                source="Sentinel-1 (Copernicus)",
            )
        )
    return signs


def journal_signs(entries: Iterable[Entry | dict], iso3: str, today: date) -> list[dict]:
    """Active journal entries for a country as signs.

    News-classified entries pass the rule checks of ``news_rules`` (context, duplicates):
    they are weaker until two independent outlets report the same sign, and a last-stage
    sign needs two outlets or an official source before it counts at all."""
    curated = [e for e in entries if isinstance(e, Entry) and e.country == iso3]
    signs = [
        _sign(
            e.sign,
            "active",
            e.summary_ru,
            e.summary_en,
            source=e.source,
            url=e.url,
            date=e.date,
            strength=e.strength,
            actor=e.actor,
            curated=True,
        )
        for e in active_entries(curated, today)
    ]
    auto = [e for e in entries if isinstance(e, dict) and e.get("country") == iso3]
    by_sign: dict[str, list[dict]] = defaultdict(list)
    for e in news_rules.dedupe(auto):
        spec = SPEC.get(e.get("sign", ""))
        if not spec or not 0 <= (today - date.fromisoformat(e["date"])).days <= min(
            spec.expires_days, 30
        ):
            continue
        # Cached entries classified before the rule checks (1.23.0) are checked again here.
        if news_rules.context_reject(e["sign"], str(e.get("headline") or "")):
            continue
        by_sign[e["sign"]].append(e)
    for key, items in by_sign.items():
        outlets = {
            news_rules.outlet(str(i.get("url") or ""), str(i.get("domain") or "")) for i in items
        }
        outlets.discard("")
        stories = news_rules.stories(items)
        latest = max(items, key=lambda i: i["date"])
        level = news_rules.confidence(outlets)
        sign = _sign(
            key,
            "active",
            latest["summary_ru"],
            latest["summary_en"],
            source=f"news: {', '.join(sorted(outlets))[:80]}",
            url=latest.get("url"),
            date=latest["date"],
            strength=1.0 if level != "low" else 0.5,
            curated=False,
            reports=len(stories),
            outlets=len(outlets),
            confidence=level,
        )
        # A last-stage sign from one outlet only waits for a second outlet or an official
        # source; meanwhile it is shown but moves no probability or alert level (1.23.0).
        if SPEC[key].group == "final" and level == "low":
            sign["status"] = "normal"
            sign["unconfirmed"] = True
            sign["value_ru"] = f"Ждёт подтверждения (1 источник): {latest['summary_ru']}"
            sign["value_en"] = f"Awaiting confirmation (1 source): {latest['summary_en']}"
        signs.append(sign)
    return signs


RISKS = (INTERSTATE, INTERNAL, PROTEST, POLITICAL, ECONOMIC, HUMANITARIAN, COUP)


def country_entry(country: Mapping, signs: list[dict]) -> dict:
    """Adjusted probabilities per risk type for one country's signs."""
    adjusted = {}
    for risk in RISKS:
        base = (country.get("risks") or {}).get(risk)
        combined = combine(signs, risk)
        if not combined["signs"]:
            continue
        # Evidence strength as combined; the factor applied is damped while signs are
        # unproven (UNPROVEN_POWER, 1.18.0).
        damped = round(combined["factor"] ** UNPROVEN_POWER, 3)
        item = {**combined, "evidence_factor": combined["factor"], "factor": damped}
        if base and base.get("question") == "onset_within":
            item["horizons"] = adjusted_horizons(base["horizons"], damped)
        adjusted[risk] = item
    active = [s for s in signs if s["status"] == "active" and s["key"] != "hazard_alert"]
    return {
        "signs": signs,
        "adjusted": adjusted,
        "active": len(active),
        "max_factor": max((a["factor"] for a in adjusted.values()), default=1.0),
        "alert": country_alert(adjusted),
    }


# --------------------------------------------------------------------------------------
# Alert levels: how far the next month is above the usual level, and how high it is

ALERT_LEVELS = ("green", "yellow", "orange", "red")
ALERT_RISKS = (INTERSTATE, INTERNAL, COUP, PROTEST, POLITICAL)


def alert_level(p1m: float, ratio: float, final_signs: bool) -> str:
    """green: as usual; yellow: 1.5x the usual level or >=3% within a month; orange: 3x or
    >=10%; red: >=20% within a month and last-stage signs (evacuations, closures, field
    hospitals, mobilisation) are present."""
    if p1m >= 0.2 and final_signs:
        return "red"
    if ratio >= 3 or p1m >= 0.1:
        return "orange"
    if ratio >= 1.5 or p1m >= 0.03:
        return "yellow"
    return "green"


def country_alert(adjusted: Mapping[str, Mapping]) -> dict:
    best = {"level": "green", "risk": None, "p1m": None, "ratio": 1.0}
    for risk in ALERT_RISKS:
        item = adjusted.get(risk)
        month = (item or {}).get("horizons", {}).get("1m")
        if not month:
            continue
        p1m = month["p"]
        final = bool({"final", "personnel", "logistics"} & set(item.get("groups", [])))
        level = alert_level(p1m, item["factor"], final)
        if ALERT_LEVELS.index(level) > ALERT_LEVELS.index(best["level"]) or (
            level == best["level"] and best["risk"] is not None and p1m > (best["p1m"] or 0)
        ):
            best = {"level": level, "risk": risk, "p1m": p1m, "ratio": item["factor"]}
    return best


PERSISTENCE_STRENGTH = 1.0  # removed in 1.4.0: a long-burning signal is more often background
FRESH_STRENGTH = 0.5
CONFIRM_DAYS = 3  # active on at least this many of the last five days
# Automated signs built from slow official data (not daily spikes) keep their full strength.
SLOW_AUTOMATED = frozenset(
    {
        "imf_crisis",
        "high_inflation",
        "election_soon",
        "ongoing_war",
        "milex_rise",
        "gpr_high",
        "currency_crash",
        "food_price_spike",
        "hazard_alert",
        "advisory_raised",
        "advisory_departure",
    }
)


def apply_persistence(
    country: Mapping,
    entry: dict,
    persistent: set[str],
    recent: Mapping[str, int] | None = None,
) -> dict:
    """Weigh automated daily signals by how well they are confirmed.

    * active on most of the last two weeks: strength × 1.25;
    * active on at least three of the last five days, or the country also has a verified
      (non-automated) sign: full strength;
    * otherwise a fresh one-off spike: strength × 0.5 (most such spikes were noise when the
      rules were replayed on 2008–2025 archives).
    """
    recent = recent or {}
    curated = any(
        s["status"] == "active" and not (SPEC.get(s["key"]) and SPEC[s["key"]].automated)
        for s in entry["signs"]
    )
    changed = False
    for sign in entry["signs"]:
        spec = SPEC.get(sign["key"])
        if not spec or not spec.automated or sign["status"] != "active":
            continue
        if sign["key"] in SLOW_AUTOMATED:
            continue
        if sign["key"] in persistent:
            sign["strength"] = sign.get("strength", 1.0) * PERSISTENCE_STRENGTH
            sign["persistent"] = True
            changed = True
        elif recent.get(sign["key"], 0) < CONFIRM_DAYS and not curated:
            sign["strength"] = sign.get("strength", 1.0) * FRESH_STRENGTH
            sign["fresh"] = True
            changed = True
    return country_entry(country, entry["signs"]) if changed else entry


def build_signals(
    snapshot: Mapping,
    *,
    today: date | None = None,
    gdelt_z: Mapping[str, Mapping[str, float | None]] | None = None,
    gps: Mapping[str, Mapping] | None = None,
    advisory_history: Mapping[str, list] | None = None,
    milex: Mapping[str, Mapping] | None = None,
    hazard_alerts: Mapping[str, list[dict]] | None = None,
    satellite: Mapping[str, list[dict]] | None = None,
    news_entries: Iterable[dict] = (),
    extra_signs: Mapping[str, list[dict]] | None = None,
    status: Mapping[str, str] | None = None,
    generated_at: datetime | None = None,
) -> dict:
    now = generated_at or datetime.now(UTC)
    today = today or now.date()
    entries: list = [*JOURNAL, *news_entries]
    countries: dict[str, dict] = {}
    for country in snapshot.get("countries", []):
        iso3 = country["iso3"]
        signs = (
            automated_signs(
                iso3,
                country,
                today=today,
                gdelt_z=(gdelt_z or {}).get(iso3) if gdelt_z is not None else None,
                gps=(gps or {}).get(iso3) if gps is not None else None,
                advisory_history=advisory_history,
                milex=(milex or {}).get(iso3),
                hazard_alerts=(hazard_alerts or {}).get(iso3, []),
                satellite=(satellite or {}).get(iso3, []),
            )
            + journal_signs(entries, iso3, today)
            + list((extra_signs or {}).get(iso3, []))
        )
        countries[iso3] = country_entry(country, signs)
    return {
        "schema": SCHEMA,
        "generated_at": now.isoformat(),
        "catalogue": [
            {
                "key": s.key,
                "group": s.group,
                "lr": s.lr,
                "applies": list(s.applies),
                "label_ru": s.label_ru,
                "label_en": s.label_en,
                "automated": s.automated,
                "expires_days": s.expires_days,
            }
            for s in SIGNS
        ],
        "groups": {k: {"ru": v[0], "en": v[1]} for k, v in GROUP_LABELS.items()},
        "caps": {"auto": AUTO_CAP, "hard": HARD_CAP, "total": TOTAL_CAP, "combo": COMBO_LR},
        "status": dict(status or {}),
        "countries": countries,
    }
