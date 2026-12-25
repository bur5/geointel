"""Scenario layer: concrete geopolitical scenarios with probabilities pooled from independent
components, an escalation/de-escalation indicator panel and the countries each scenario touches.

Components (each shown separately on the site):

* ``history`` - recency-weighted frequency of the same dyad being at interstate war (UCDP/PRIO);
* ``series`` - in place of ``history`` when the scenario's own event keeps recurring (1.25.0);
* ``expert`` - a curated reference-class prior with a written basis (GeoIntel judgement);
* ``market`` - a matching Polymarket price, converted to an annual hazard.

Components are pooled as a weighted average (a linear opinion pool, which does not let one
extreme source dominate); a logarithmic pool is reported alongside, and the range is the 90%
interval of the mixture with an uncertain sign factor (Monte Carlo). The indicator panel then
nudges the odds by a bounded factor.
Nothing here is calibrated yet and every scenario says so.
"""

import math
from collections.abc import Iterable, Mapping
from dataclasses import replace
from datetime import UTC, date, datetime

from geointel.risk import series
from geointel.risk.betamath import beta_ppf
from geointel.risk.resolution import scenario_resolution
from geointel.risk.scenario_types import (  # noqa: F401
    EU,
    HORIZON_YEARS,
    NATO,
    Assessment,
    Exposure,
    Scenario,
    Warning,
    _t,
)
from geointel.risk.scenarios_extra import EXTRA
from geointel.risk.sources import polymarket

SCHEMA = "geointel-scenarios-v1"

_BALTIC_FRONT = (
    Exposure(
        "party",
        _t("RUS"),
        "Сторона сценария: нападение исходило бы от вооружённых сил России.",
        "Party: the attack would come from Russia's armed forces.",
    ),
    Exposure(
        "party",
        _t("BLR"),
        "Союзное государство с Россией; её территорию Россия уже использовала для "
        "вторжения в Украину в 2022 году, там размещено российское ядерное оружие.",
        "Union State with Russia; Russia used its territory to invade Ukraine in 2022 and "
        "has stationed nuclear weapons there.",
    ),
    Exposure(
        "frontline",
        _t("EST"),
        "Граница с Россией (Нарва — город с русскоязычным большинством); передовые силы "
        "НАТО под командованием Великобритании.",
        "Border with Russia (Narva has a Russian-speaking majority); NATO forward forces led "
        "by the UK.",
    ),
    Exposure(
        "frontline",
        _t("LVA"),
        "Граница с Россией и Беларусью; передовые силы НАТО под командованием Канады.",
        "Border with Russia and Belarus; NATO forward forces led by Canada.",
    ),
    Exposure(
        "frontline",
        _t("LTU"),
        "Граница с Беларусью и Калининградом; Сувалкский коридор — единственная сухопутная "
        "связь Прибалтики с остальным НАТО; бригада Бундесвера.",
        "Borders Belarus and Kaliningrad; the Suwałki corridor is the Baltics' only land link "
        "to the rest of NATO; German brigade stationed there.",
    ),
    Exposure(
        "frontline",
        _t("POL"),
        "Граница с Калининградом и Беларусью, Сувалкский коридор; главный логистический узел "
        "помощи Украине; крупнейшие войска США на восточном фланге.",
        "Borders Kaliningrad and Belarus and the Suwałki corridor; main logistics hub for aid "
        "to Ukraine; largest US troop presence on the eastern flank.",
    ),
    Exposure(
        "frontline",
        _t("FIN"),
        "Самая длинная граница НАТО с Россией (около 1340 км).",
        "NATO's longest border with Russia (about 1,340 km).",
    ),
    Exposure(
        "frontline",
        _t("NOR"),
        "Граница с Россией в Арктике рядом с базами Северного флота на Кольском полуострове.",
        "Arctic border with Russia next to the Northern Fleet bases on the Kola Peninsula.",
    ),
    Exposure(
        "frontline",
        _t("ROU"),
        "Граница с Украиной, на территорию уже падали российские дроны; Чёрное море; рядом "
        "Молдова с российскими войсками в Приднестровье.",
        "Borders Ukraine and has seen Russian drone debris; Black Sea; next to Moldova with "
        "Russian troops in Transnistria.",
    ),
    Exposure(
        "ally",
        _t("DEU"),
        "Статья 5 НАТО и 42.7 ЕС; бригада в Литве; главный транзитный узел войск НАТО на восток.",
        "NATO Article 5 and EU 42.7; brigade in Lithuania; main transit hub for NATO forces "
        "moving east.",
    ),
    Exposure(
        "ally",
        _t("USA"),
        "Статья 5 НАТО; основной военный потенциал альянса; войска в Польше и Прибалтике.",
        "NATO Article 5; the alliance's main military power; troops in Poland and the Baltics.",
    ),
    Exposure(
        "ally",
        _t("GBR CAN"),
        "Статья 5 НАТО; рамочные страны передовых сил в Эстонии (Великобритания) и Латвии "
        "(Канада) — их военные будут на месте с первого дня.",
        "NATO Article 5; framework nations of forward forces in Estonia (UK) and Latvia "
        "(Canada), so their troops are there from day one.",
    ),
    Exposure(
        "ally",
        _t("SWE DNK"),
        "Статья 5 НАТО и 42.7 ЕС; контроль над Балтийским морем (Готланд, Борнхольм, проливы).",
        "NATO Article 5 and EU 42.7; control of the Baltic Sea (Gotland, Bornholm, the straits).",
    ),
    Exposure(
        "ally",
        tuple(
            c for c in NATO if c not in _t("EST LVA LTU POL FIN NOR ROU DEU USA GBR CAN SWE DNK")
        ),
        "Статья 5 НАТО: нападение на одного союзника считается нападением на всех; страна "
        "должна решить, какую помощь оказать.",
        "NATO Article 5: an attack on one ally is an attack on all; each ally decides what "
        "assistance to give.",
    ),
    Exposure(
        "ally",
        _t("AUT CYP IRL MLT"),
        "Член ЕС вне НАТО: статья 42.7 обязывает помочь всеми доступными средствами, с учётом "
        "нейтралитета.",
        "EU member outside NATO: Article 42.7 obliges aid by all means in its power, "
        "respecting neutrality.",
    ),
    Exposure(
        "economic",
        _t("MDA GEO"),
        "Соседи России вне НАТО с российскими войсками или оккупированными территориями: "
        "эскалация повысит давление и на них.",
        "Russia's non-NATO neighbours with Russian troops or occupied areas: escalation would "
        "raise pressure on them too.",
    ),
    Exposure(
        "economic",
        _t("UKR"),
        "Уже воюет с Россией; война с НАТО изменила бы поставки помощи и ход боёв.",
        "Already at war with Russia; a war with NATO would change aid flows and the fighting.",
    ),
)

CATALOGUE: tuple[Scenario, ...] = (
    Scenario(
        key="russia_nato",
        title_ru="Военное нападение России на страну НАТО",
        title_en="Russian military attack on a NATO country",
        event_ru=(
            "Вооружённые силы России (в том числе без опознавательных знаков, если правительство "
            "пострадавшей страны признаёт это нападением) наносят удар по территории государства "
            "НАТО или вторгаются на неё, с погибшими или захватом территории. Диверсии, "
            "кибератаки и нарушения воздушного пространства без жертв не считаются."
        ),
        event_en=(
            "Russian armed forces (including unmarked forces, if the victim government calls it "
            "an attack) strike or enter the territory of a NATO state, causing deaths or seizing "
            "territory. Sabotage, cyberattacks and airspace violations without casualties do "
            "not count."
        ),
        polarity=1,
        expert=(0.03, 0.01, 0.08),
        expert_basis_ru=(
            "С 1945 года не было прямого военного нападения одной ядерной державы на членов "
            "противостоящего альянса, поэтому историческая частота близка к нулю. Но сейчас "
            "идёт война рядом с границей НАТО, Россия перевела экономику на военные рельсы, а "
            "несколько разведок публично предупреждают об ограниченном нападении. Оценка "
            "GeoIntel: около 3% в год, разумный диапазон 1–8%."
        ),
        expert_basis_en=(
            "Since 1945 no nuclear power has directly attacked members of an opposing alliance, "
            "so the historical frequency is near zero. But a war is under way next to NATO's "
            "border, Russia runs a war economy, and several intelligence services publicly warn "
            "of a limited attack. GeoIntel judgement: about 3% a year, plausible range 1–8%."
        ),
        side_a=_t("RUS"),
        side_b=tuple(NATO),
        market_queries=("Russia NATO", "Russia attack NATO", "Russia invade Baltic"),
        market_groups=(
            ("russia", "russian"),
            (
                "nato",
                "estonia",
                "latvia",
                "lithuania",
                "poland",
                "finland",
                "baltic",
                "norway",
                "romania",
            ),
            ("attack", "invade", "invasion", "strike", "military clash", "war ", "troops"),
        ),
        market_exclude=("ceasefire", "peace", "join", "summit", "meet ", "visit"),
        market_prefer=("invade", "invasion"),
        metaculus_queries=("Russia NATO", "Russia attack NATO", "Russia Baltic"),
        assessments=(
            Assessment(
                "2026-09-24",
                "Danish Defence Intelligence Service",
                "https://euronews.com/2026/09/24/denmark-says-russian-invasion-of-nato-country-highly-unlikely-but-cannot-be-ruled-out",
                "low",
                1.0,
                "There is a low but growing risk that Russia will launch a limited military "
                "attack against one or several NATO countries bordering Russia",
            ),
            Assessment(
                "2026-02-10",
                "Estonian Foreign Intelligence Service",
                "https://www.valisluureamet.ee/doc/raport/2026-en.pdf",
                "highly unlikely",
                1.0,
                "Russia has no intention of militarily attacking Estonia or any other NATO state",
            ),
        ),
        prior_includes=("ongoing_war", "war_economy", "milex_rise"),
        milex=_t("RUS POL EST LVA LTU DEU FIN"),
        gpr=_t("RUS POL DEU FIN"),
        war_context=_t("RUS UKR"),
        exposures=_BALTIC_FRONT,
        warnings=(
            Warning(
                "2026-12-14",
                "UK Joint Intelligence Committee assessment, declassified by the Ministry of "
                "Defence (reported by AP via ABC News)",
                "https://abcnews.com/International/wireStory/russia-escalate-attacks-ukraine-avoid-war-nato-uk-138898979",
                0,
                "Объединённый разведкомитет Великобритании: Россия «почти наверняка» не хочет "
                "войны с НАТО, но в 2027 году, вероятно, усилит войну против Украины и "
                "гибридные атаки в Европе, ниже порога войны.",
                "UK Joint Intelligence Committee: Russia 'almost certainly' does not want war "
                "with NATO, but in 2027 it is likely to escalate its war against Ukraine and its "
                "hybrid attacks in Europe, below the threshold of war.",
            ),
            Warning(
                "2026-11-20",
                "Notes from Poland",
                "https://notesfrompoland.com/2026/11/20/unidentified-object-hits-poland-amid-russian-attacks-on-western-ukraine/",
                1,
                "Две российские крылатые ракеты и реактивный дрон упали в Польше во время удара "
                "по западу Украины; Туск назвал это преднамеренной провокацией, 23 ноября НАТО "
                "одобрило размещение самолёта AWACS в Польше.",
                "Two Russian cruise missiles and a jet drone came down in Poland during a strike "
                "on western Ukraine; Tusk called it a deliberate provocation, and on 23 November "
                "NATO approved deploying an AWACS aircraft to Poland.",
            ),
            Warning(
                "2026-10-05",
                "Martin Jäger, President of the German BND (reported by CP24/Reuters)",
                "https://www.cp24.com/news/world/2026/10/05/germany-at-risk-of-violent-conflict-with-russia-intelligence-chief-says/",
                1,
                "Глава BND: признаков скорого крупного нападения России на НАТО нет, но возможны "
                "военные действия низкой интенсивности, прежде всего в Прибалтике; Германия под "
                "угрозой втягивания в силовой конфликт с Россией.",
                "BND chief: no sign of an imminent large-scale Russian attack on NATO, but "
                "low-intensity military activity is possible, especially in the Baltic states; "
                "Germany risks being drawn into a violent conflict with Russia.",
            ),
            Warning(
                "2026-03-06",
                "Lithuanian State Security Department and Defence Intelligence (National Threat "
                "Assessment 2026)",
                "https://www.vsd.lt/en/reports/introduction/",
                1,
                "Разведки Литвы: пока основные силы России заняты в Украине, её возможности "
                "напасть на НАТО ограничены; если война продолжится, Россия может быть готова к "
                "ограниченному конфликту в регионе через 6–10 лет, а при снятии санкций — к "
                "широкому конфликту с НАТО примерно через 6 лет. Бригады у границ НАТО "
                "разворачиваются в дивизии.",
                "Lithuanian intelligence: while Russia's main forces are tied up in Ukraine its "
                "ability to attack NATO is limited; if the war continues Russia could be ready "
                "for a limited conflict in the region in 6–10 years, and if sanctions are lifted "
                "for a wide-scale conflict with NATO in about 6 years. Brigades near NATO's "
                "borders are being expanded into divisions.",
            ),
            Warning(
                "2026-02-17",
                "Swedish Military Intelligence and Security Service (MUST), annual review",
                "https://www.pravda.com.ua/eng/news/2026/02/18/8021541",
                1,
                "Военная разведка Швеции: Россия — главная военная угроза Швеции и НАТО, угроза "
                "будет расти; Россия наращивает силы в регионе Балтийского моря и, похоже, "
                "готова больше рисковать.",
                "Swedish military intelligence: Russia is the main military threat to Sweden and "
                "NATO and the threat will grow; Russia is reinforcing in the Baltic Sea region "
                "and seems willing to take greater risks.",
            ),
            Warning(
                "2026-02-10",
                "Estonian Foreign Intelligence Service (International Security and Estonia 2026)",
                "https://www.valisluureamet.ee/doc/raport/2026-en.pdf",
                0,
                "Разведка Эстонии: в 2026 году Россия не намерена нападать на Эстонию или другую "
                "страну НАТО, и в следующем году оценка, вероятно, будет такой же; при этом "
                "Россия восстанавливает армию и готовится к «следующей войне».",
                "Estonian intelligence: Russia has no intention of attacking Estonia or any other "
                "NATO state in 2026, and next year's assessment is likely to be similar; Russia "
                "is nonetheless rebuilding its forces and preparing for its 'next war'.",
            ),
            Warning(
                "2026-02-06",
                "Norwegian Intelligence Service (Focus 2026)",
                "https://www.etterretningstjenesten.no/publikasjoner/focus",
                0,
                "Разведка Норвегии: Россия — главная угроза Европе и Норвегии; ослабление "
                "сотрудничества США и Европы даёт России и Китаю новые возможности.",
                "Norwegian intelligence: Russia is the main threat to Europe and Norway; weaker "
                "US–European cooperation gives Russia and China new opportunities.",
            ),
            Warning(
                "2026-01-26",
                "Latvian Constitution Protection Bureau (SAB), annual report 2025",
                "https://www.sab.gov.lv/files/uploads/2026/01/SABs-annual-report_2025_ENG.pdf",
                1,
                "Бюро защиты Сатверсме Латвии: прямой военной угрозы Латвии сейчас нет, но "
                "многие признаки указывают на долгосрочные планы; российская пропаганда всё чаще "
                "изображает Латвию так же, как Украину перед войной.",
                "Latvia's SAB: no direct military threat to Latvia at the moment, but many signs "
                "point to long-term plans; Russian propaganda increasingly portrays Latvia as it "
                "did Ukraine before the war.",
            ),
            Warning(
                "2025-02-11",
                "Danish Defence Intelligence Service (threat assessment)",
                "https://www.kyivpost.com/post/47032",
                1,
                "Разведка Дании (февраль 2025): если война в Украине остановится, а НАТО не "
                "будет перевооружаться тем же темпом, через полгода Россия сможет вести "
                "локальную войну с соседом, через два года — угрожать странам НАТО на Балтике, "
                "через пять лет — вести большую войну в Европе без участия США.",
                "Danish intelligence (February 2025): if the war in Ukraine stops and NATO does "
                "not rearm at the same pace, within six months Russia could wage a local war "
                "against a neighbour, within two years threaten NATO's Baltic states, and within "
                "five years fight a large-scale war in Europe without US involvement.",
            ),
            Warning(
                "2026-09-24",
                "Danish Defence Intelligence Service (DDIS)",
                "https://euronews.com/2026/09/24/denmark-says-russian-invasion-of-nato-country-highly-unlikely-but-cannot-be-ruled-out",
                1,
                "Разведка Дании: низкий, но растущий риск ограниченного военного нападения "
                "России на одну или несколько граничащих с ней стран НАТО; признаков подготовки "
                "полномасштабного вторжения нет.",
                "Danish intelligence: a low but growing risk of a limited Russian military "
                "attack on one or more NATO countries bordering Russia; no signs of preparation "
                "for a full-scale invasion.",
            ),
            Warning(
                "2026-08-07",
                "US intelligence assessments (reported by CNN and WSJ)",
                "https://edition.cnn.com/2026/08/07/politics/us-intelligence-russia-putin-nato-attack",
                1,
                "Оценки разведки США: Путин может попытаться проверить единство НАТО "
                "ограниченным нападением в ближайшие годы — от кибератаки до небольшого "
                "вторжения.",
                "US intelligence assessments: Putin could try to test NATO unity with a limited "
                "attack in the next few years, from a cyberattack to a small incursion.",
            ),
            Warning(
                "2026-06",
                "Lt Gen Christian Freuding, Chief of the German Army (reported)",
                "https://kyivindependent.com/us-intel-warns-russia-could-launch-attack-on-nato-countries-by-2029-wsj-reports/",
                1,
                "Командующий сухопутными войсками Германии: у России могут появиться "
                "возможности для удара по странам НАТО в течение трёх лет.",
                "Head of the German Army: Russia may have the capability to strike NATO "
                "countries within three years.",
            ),
            Warning(
                "2024-10-15",
                "Bruno Kahl, President of the German BND",
                "https://www.euronews.com/2024/10/15/russia-could-attack-nato-by-end-of-decade-german-intelligence-chief-warns",
                1,
                "Глава BND: Россия может напасть на НАТО до конца десятилетия.",
                "BND chief: Russia could attack NATO by the end of the decade.",
            ),
        ),
    ),
    Scenario(
        key="ukraine_ceasefire",
        title_ru="Прекращение огня между Россией и Украиной",
        title_en="Russia–Ukraine ceasefire",
        event_ru=(
            "Общее прекращение огня по всей линии фронта, объявленное обеими сторонами и "
            "соблюдаемое не менее 30 дней (локальные и энергетические перемирия не считаются)."
        ),
        event_en=(
            "A general ceasefire along the whole front, announced by both sides and holding "
            "for at least 30 days (local or energy-only truces do not count)."
        ),
        polarity=-1,
        expert=(0.25, 0.1, 0.45),
        expert_basis_ru=(
            "Межгосударственные войны длительностью больше четырёх лет редко заканчиваются "
            "быстро; переговоры при посредничестве США возобновились в ноябре 2026 года, "
            "но без прорыва по прекращению огня. Оценка GeoIntel: около 25% в год."
        ),
        expert_basis_en=(
            "Interstate wars lasting over four years rarely end quickly; US-mediated talks "
            "resumed in November 2026 without a ceasefire breakthrough. GeoIntel judgement: "
            "about 25% a year."
        ),
        hold_days=30,
        market_queries=("Russia Ukraine ceasefire", "Ukraine peace deal"),
        market_groups=(("ceasefire", "peace deal", "truce", "armistice"), ("russia", "ukraine")),
        market_exclude=("energy", "black sea", "easter", "christmas"),
        milex=_t("RUS UKR"),
        gpr=_t("RUS UKR"),
        war_context=_t("RUS UKR"),
        exposures=(
            Exposure("party", _t("RUS UKR"), "Стороны войны.", "Parties to the war."),
            Exposure(
                "frontline",
                _t("POL ROU SVK HUN MDA"),
                "Соседи Украины: возвращение беженцев, восстановление, транзит, снижение риска "
                "падения дронов и ракет.",
                "Ukraine's neighbours: refugee returns, reconstruction, transit, lower risk of "
                "stray drones and missiles.",
            ),
            Exposure(
                "economic",
                _t("DEU CZE"),
                "Крупнейшие в ЕС принимающие страны украинских беженцев (данные UNHCR на "
                "странице миграции).",
                "Among the largest EU hosts of Ukrainian refugees (UNHCR data on the migration "
                "page).",
            ),
            Exposure(
                "economic",
                _t("EGY TUR"),
                "Импортёры зерна через Чёрное море: цены и поставки.",
                "Grain importers via the Black Sea: prices and supply.",
            ),
            Exposure(
                "economic",
                tuple(c for c in EU if c not in _t("POL ROU SVK HUN DEU CZE")),
                "ЕС: санкции, цены на энергию, расходы на оборону и помощь Украине.",
                "EU: sanctions, energy prices, defence spending and aid to Ukraine.",
            ),
        ),
        warnings=(
            Warning(
                "2026-12-12",
                "Al Jazeera",
                "https://www.aljazeera.com/news/2026/12/12/russia-ukraine-agree-holiday-ceasefire-will-it-hold",
                -1,
                "После звонков Трампа Путину и Зеленскому Россия и Украина согласились на "
                "праздничные перемирия 31 декабря – 2 января и 6–8 января; Кремль сообщил, что "
                "обмен 1702 на 1702 пленных предварительно пройдёт 15–16 декабря.",
                "After Trump's calls with Putin and Zelensky, Russia and Ukraine agreed holiday "
                "truces on 31 December – 2 January and 6–8 January; the Kremlin said the "
                "1,702-for-1,702 prisoner exchange would tentatively take place on 15–16 December.",
            ),
            Warning(
                "2026-12-04",
                "Kyiv Post",
                "https://www.kyivpost.com/post/92134",
                0,
                "Украина, США, ЕС, НАТО и советники по безопасности пяти стран Европы заявили, "
                "что «полностью готовы» к переговорам, и призвали Россию назначить дату; в те "
                "же дни Россия пятый день подряд била по Киеву.",
                "Ukraine, the US, the EU, NATO and five European national security advisers said "
                "they are 'fully prepared' for talks and urged Russia to set a date; in the same "
                "days Russia struck Kyiv for a fifth day in a row.",
            ),
            Warning(
                "2026-11-29",
                "Kyiv Independent (Zelensky interview with Al Jazeera)",
                "https://kyivindependent.com/ukraine-ready-for-ceasefire-along-current-front-line-zelensky-says/",
                0,
                "Зеленский: Украина готова к прекращению огня по текущей линии соприкосновения "
                "(«очень большой компромисс»); Москва по-прежнему требует Донбасс.",
                "Zelensky: Ukraine is ready for a ceasefire along the current contact line "
                "('a very big compromise'); Moscow still demands Donbas.",
            ),
            Warning(
                "2026-11-11",
                "Jamestown Foundation, Eurasia Daily Monitor",
                "https://jamestown.org/russia-ukraine-u-s-talks-in-abu-dhabi-yield-little-progress/",
                0,
                "Переговоры в Абу-Даби 10–11 ноября 2026 года после девятимесячной паузы: "
                "договорённость о крупном обмене пленными, но без прорыва по прекращению огня "
                "и территориям.",
                "Abu Dhabi talks on 10–11 November 2026 after a nine-month pause: agreement on "
                "a large prisoner exchange but no breakthrough on a ceasefire or territory.",
            ),
        ),
    ),
    Scenario(
        key="china_taiwan",
        title_ru="Блокада или вторжение Китая на Тайвань",
        title_en="Chinese blockade or invasion of Taiwan",
        event_ru=(
            "КНР вводит блокаду или «карантин», фактически останавливающий коммерческое "
            "судоходство к Тайваню, либо наносит удары или высаживает войска. Учения без "
            "остановки судоходства не считаются."
        ),
        event_en=(
            "China imposes a blockade or 'quarantine' that actually stops commercial shipping "
            "to Taiwan, or strikes or lands troops. Drills that do not stop shipping do not "
            "count."
        ),
        polarity=1,
        expert=(0.025, 0.008, 0.07),
        expert_basis_ru=(
            "Прецедента нет; учения вокруг Тайваня становятся крупнее и всё больше похожи на "
            "отработку блокады. Оценка GeoIntel: около 2,5% в год."
        ),
        expert_basis_en=(
            "No precedent; drills around Taiwan keep growing and increasingly rehearse a "
            "blockade. GeoIntel judgement: about 2.5% a year."
        ),
        side_a=_t("CHN"),
        side_b=_t("TWN USA"),
        market_queries=("China invade Taiwan", "China blockade Taiwan"),
        market_groups=(("china", "chinese"), ("taiwan",), ("invade", "invasion", "blockade")),
        milex=_t("CHN TWN JPN"),
        gpr=_t("CHN TWN JPN"),
        exposures=(
            Exposure("party", _t("CHN TWN"), "Стороны сценария.", "Parties to the scenario."),
            Exposure(
                "frontline",
                _t("JPN"),
                "Остров Йонагуни примерно в 110 км от Тайваня; базы США на Окинаве.",
                "Yonaguni island is about 110 km from Taiwan; US bases on Okinawa.",
            ),
            Exposure(
                "frontline",
                _t("PHL"),
                "Лусонский пролив и острова Батанес рядом с Тайванем; базы, доступные войскам США.",
                "Luzon Strait and the Batanes islands next to Taiwan; bases open to US forces.",
            ),
            Exposure(
                "ally",
                _t("USA"),
                "Закон об отношениях с Тайванем, 7-й флот: наиболее вероятный внешний участник.",
                "Taiwan Relations Act and the 7th Fleet: the most likely outside participant.",
            ),
            Exposure(
                "ally",
                _t("KOR AUS"),
                "Союзники США в регионе; морские пути и цепочки поставок.",
                "US allies in the region; sea lanes and supply chains.",
            ),
            Exposure(
                "economic",
                _t("DEU NLD VNM MYS SGP"),
                "Зависимость от тайваньских полупроводников и судоходства через Тайваньский "
                "пролив и Южно-Китайское море.",
                "Dependence on Taiwanese semiconductors and shipping through the Taiwan Strait "
                "and the South China Sea.",
            ),
        ),
        warnings=(
            Warning(
                "2026-11-13",
                "Reuters (via Honolulu Star-Advertiser)",
                "https://www.staradvertiser.com/2026/11/13/breaking-news/china-stages-unannounced-pacific-drills-in-intimidation-of-taiwan/",
                1,
                "Необъявленные учения Китая в западной части Тихого океана в начале ноября "
                "2026 года — по словам тайваньского чиновника, крупнее учений «Миссия "
                "справедливости 2025».",
                "Unannounced Chinese drills in the western Pacific in early November 2026, "
                "larger than 'Justice Mission 2025' according to a Taiwanese official.",
            ),
        ),
    ),
    Scenario(
        key="iran_strikes",
        title_ru="Новые прямые удары между Ираном и Израилем или США",
        title_en="New direct strikes between Iran and Israel or the US",
        event_ru=(
            "Израиль или США наносят удары по территории Ирана, либо Иран — по Израилю или "
            "базам США, после последней паузы в боевых действиях."
        ),
        event_en=(
            "Israel or the US strikes Iranian territory, or Iran strikes Israel or US bases, "
            "after the latest pause in fighting."
        ),
        polarity=1,
        expert=(0.5, 0.25, 0.8),
        expert_basis_ru=(
            "В 2024–2026 годах прямые удары повторялись несколько раз, перемирия нарушались. "
            "Оценка GeoIntel: около 50% в год, широкий диапазон."
        ),
        expert_basis_en=(
            "Direct strikes recurred several times in 2024–2026 and truces broke down. "
            "GeoIntel judgement: about 50% a year, wide range."
        ),
        side_a=_t("IRN"),
        side_b=_t("ISR USA"),
        market_queries=("Israel strike Iran", "US strike Iran", "Iran Israel"),
        market_groups=(
            ("iran",),
            ("strike", "attack", "military action", "bomb"),
            ("israel", " us ", "u.s.", "united states", "iran strike"),
        ),
        market_exclude=("nuclear deal", "regime", "leader", "khamenei", "airspace"),
        market_inverse=(("iran",), ("israel",), ("ceasefire",), ("continue", "hold")),
        milex=_t("IRN ISR SAU"),
        gpr=_t("IRN ISR SAU"),
        exposures=(
            Exposure("party", _t("IRN ISR USA"), "Стороны сценария.", "Parties to the scenario."),
            Exposure(
                "frontline",
                _t("QAT BHR KWT ARE SAU IRQ"),
                "Базы США и инфраструктура, по которым Иран наносил ответные удары.",
                "US bases and infrastructure that Iran has hit in retaliation.",
            ),
            Exposure(
                "frontline",
                _t("JOR LBN YEM"),
                "Перехват ракет над территорией, фронт с «Хезболлой», хуситы.",
                "Missile interceptions overhead, the Hezbollah front, the Houthis.",
            ),
            Exposure(
                "frontline",
                _t("OMN"),
                "Ормузский пролив: угрозы судоходству.",
                "Strait of Hormuz: threats to shipping.",
            ),
            Exposure(
                "economic",
                _t("CHN IND JPN KOR"),
                "Крупнейшие импортёры нефти из Персидского залива через Ормузский пролив.",
                "Largest importers of Gulf oil through the Strait of Hormuz.",
            ),
            Exposure(
                "economic",
                _t("EGY"),
                "Доходы Суэцкого канала падают при атаках в Красном море.",
                "Suez Canal revenue falls when shipping in the Red Sea is attacked.",
            ),
        ),
        warnings=(
            Warning(
                "2026-11-30",
                "Times of Israel",
                "https://www.timesofisrael.com/trump-says-he-doesnt-support-an-israeli-strike-on-iran-until-new-government-in-place/",
                0,
                "Трамп не поддерживает удар Израиля по Ирану до формирования нового "
                "правительства Израиля; при этом CENTCOM поручено оставаться в повышенной "
                "готовности к операции против Ирана.",
                "Trump does not back an Israeli strike on Iran until a new Israeli government is "
                "formed; CENTCOM has been told to stay on heightened readiness for an operation "
                "against Iran.",
            ),
            Warning(
                "2026-07-08",
                "Dawn (live coverage, Reuters/AFP)",
                "https://www.dawn.com/news/1976395/iran-has-no-plans-to-negotiate-with-us-deputy-fm-says",
                1,
                "США нанесли удары по Ирану в ответ на атаки на суда в Ормузском проливе; Тегеран "
                "ответил.",
                "The US struck Iran in response to attacks on ships in the Strait of Hormuz; "
                "Tehran retaliated.",
            ),
            Warning(
                "2026-06-08",
                "Dawn (live coverage, Reuters/AFP)",
                "https://www.dawn.com/news/1976395/iranian-petrochemical-plant-hit-in-attack-irgc-launches-missiles-toward-israeli-air-bases",
                1,
                "Новый обмен ударами между Израилем и Ираном, перемирие под угрозой.",
                "A new exchange of strikes between Israel and Iran, putting the truce at risk.",
            ),
            Warning(
                "2026-02-28",
                "Dawn (live coverage, Reuters/AFP)",
                "https://www.dawn.com/news/1976395/iran-says-fully-restoring-security-in-hormuz-depends-on-cessation-of-us-blockade-threats",
                1,
                "США и Израиль начали совместные удары по Ирану.",
                "The US and Israel launched joint strikes on Iran.",
            ),
        ),
    ),
    Scenario(
        key="india_pakistan",
        title_ru="Военные удары между Индией и Пакистаном",
        title_en="Military strikes between India and Pakistan",
        event_ru=(
            "Удары авиацией, ракетами или артиллерией через границу или линию контроля с "
            "погибшими, признанные хотя бы одной из сторон."
        ),
        event_en=(
            "Air, missile or artillery strikes across the border or the Line of Control with "
            "deaths, acknowledged by at least one side."
        ),
        polarity=1,
        expert=(0.25, 0.1, 0.5),
        expert_basis_ru=(
            "Перестрелки на линии контроля с погибшими шли почти ежегодно в 2013–2020 годах; "
            "после перемирия февраля 2021 года — затишье до кризиса с ударами в мае 2025 года. "
            "Оценка GeoIntel: около 25% в год."
        ),
        expert_basis_en=(
            "Deadly exchanges of fire across the Line of Control happened almost every year in "
            "2013–2020; after the February 2021 ceasefire it was quiet until the May 2025 strikes. "
            "GeoIntel judgement: about 25% a year."
        ),
        side_a=_t("IND"),
        side_b=_t("PAK"),
        market_queries=("India Pakistan",),
        market_groups=(
            ("india",),
            ("pakistan",),
            ("strike", "military", "war", "clash", "attack"),
        ),
        market_exclude=("cricket", "match", "ceasefire"),
        milex=_t("IND PAK"),
        gpr=_t("IND PAK"),
        exposures=(
            Exposure("party", _t("IND PAK"), "Стороны сценария.", "Parties to the scenario."),
            Exposure(
                "frontline",
                _t("CHN"),
                "Главный поставщик оружия Пакистану; спорные границы с Индией.",
                "Pakistan's main arms supplier; disputed borders with India.",
            ),
            Exposure(
                "frontline",
                _t("AFG"),
                "Граница с Пакистаном; напряжённость на ней растёт при кризисах.",
                "Borders Pakistan; tension there rises in crises.",
            ),
            Exposure(
                "economic",
                _t("BGD NPL LKA ARE SAU"),
                "Региональная торговля, авиасообщение, трудовая миграция и денежные переводы.",
                "Regional trade, air routes, labour migration and remittances.",
            ),
        ),
    ),
    Scenario(
        key="korea",
        title_ru="Вооружённое столкновение на Корейском полуострове",
        title_en="Armed clash on the Korean Peninsula",
        event_ru="Вооружённое столкновение между КНДР и Республикой Корея с погибшими.",
        event_en="An armed clash between North and South Korea with deaths.",
        polarity=1,
        expert=(0.04, 0.015, 0.1),
        expert_basis_ru=(
            "Последние столкновения с погибшими — 2010 год (корвет «Чхонан», обстрел острова "
            "Ёнпхёндо). Оценка GeoIntel: около 4% в год."
        ),
        expert_basis_en=(
            "The last deadly clashes were in 2010 (the Cheonan sinking and the shelling of "
            "Yeonpyeong). GeoIntel judgement: about 4% a year."
        ),
        side_a=_t("PRK"),
        side_b=_t("KOR USA"),
        market_queries=("North Korea South Korea", "North Korea attack"),
        market_groups=(
            ("north korea", "dprk"),
            ("south korea", "attack", "invade", "clash", "war "),
        ),
        market_exclude=("missile test", "nuclear test", "launch", "meet", "diplomatic", "talks"),
        milex=_t("PRK KOR JPN"),
        gpr=_t("KOR JPN"),
        exposures=(
            Exposure("party", _t("PRK KOR"), "Стороны сценария.", "Parties to the scenario."),
            Exposure(
                "ally",
                _t("USA"),
                "Договор о взаимной обороне; около 28,5 тыс. военных США в Южной Корее.",
                "Mutual defence treaty; about 28,500 US troops in South Korea.",
            ),
            Exposure(
                "frontline",
                _t("JPN"),
                "Ракеты КНДР пролетают над Японией; базы США.",
                "North Korean missiles overfly Japan; US bases.",
            ),
            Exposure(
                "ally",
                _t("CHN RUS"),
                "Договоры с КНДР: Китай (1961) и Россия (2024) — с пунктом о взаимной помощи.",
                "Treaties with North Korea: China (1961) and Russia (2024), with mutual "
                "assistance clauses.",
            ),
        ),
    ),
)


def _large_war() -> Scenario:
    limited = CATALOGUE[0]
    return replace(
        limited,
        key="russia_nato_war",
        mud_season=True,
        title_ru="Большая война России с НАТО",
        title_en="Large-scale war between Russia and NATO",
        event_ru=(
            "Боевые действия между вооружёнными силами России и нескольких государств НАТО, "
            "идущие дольше семи дней, или военный ответ альянса по статье 5 на нападение России."
        ),
        event_en=(
            "Fighting between the armed forces of Russia and several NATO states lasting more "
            "than seven days, or an Article 5 military response to a Russian attack."
        ),
        expert=(0.007, 0.002, 0.025),
        expert_basis_ru=(
            "Ограниченное нападение может перерасти в большую войну лишь в части случаев; "
            "разведки не видят подготовки к вторжению и считают, что для региональной войны "
            "России нужны годы. Оценка GeoIntel: около 0,7% в год, диапазон 0,2–2,5%."
        ),
        expert_basis_en=(
            "Only some limited attacks would escalate into a large war; intelligence services "
            "see no preparation for an invasion and judge that Russia needs years to be ready "
            "for a regional war. GeoIntel judgement: about 0.7% a year, range 0.2–2.5%."
        ),
        market_prefer=("war", "invade"),
        use_history=False,
        assessments=(
            Assessment(
                "2026-09-24",
                "Danish Defence Intelligence Service",
                "https://euronews.com/2026/09/24/denmark-says-russian-invasion-of-nato-country-highly-unlikely-but-cannot-be-ruled-out",
                "highly unlikely",
                3.0,
                "an outright invasion was highly unlikely but possible",
            ),
        ),
    )


CATALOGUE = (CATALOGUE[0], _large_war(), *CATALOGUE[1:], *EXTRA)

# --------------------------------------------------------------------------------------
# Components


def _hazard_to_p(hazard: float, years: float) -> float:
    return 1 - (1 - hazard) ** years


def _p_to_hazard(p: float, years: float) -> float:
    p = min(max(p, 0.0), 0.999)
    return 1 - (1 - p) ** (1 / years)


def _logit(p: float) -> float:
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def _expit(x: float) -> float:
    return 1 / (1 + math.exp(-x))


def history_component(
    scenario: Scenario,
    dyads: Mapping[frozenset[str], set[int]],
    last_year: int,
    first_year: int = 1946,
    half_life: float = 15.0,
) -> dict | None:
    if not scenario.side_a or not scenario.side_b:
        return None
    years: set[int] = set()
    for a in scenario.side_a:
        for b in scenario.side_b:
            years |= dyads.get(frozenset((a, b)), set())
    weights = {y: 0.5 ** ((last_year - y) / half_life) for y in range(first_year, last_year + 1)}
    n = sum(weights.values())
    s = sum(w for y, w in weights.items() if y in years)
    a, b = 0.5 + s, 0.5 + n - s
    recent = sorted(y for y in years if y >= last_year - 30)
    return {
        "kind": "history",
        "annual": round(a / (a + b), 4),
        "low": round(beta_ppf(0.05, a, b), 4),
        "high": round(beta_ppf(0.95, a, b), 4),
        "weight": 0.35,
        "detail_ru": (
            f"Годы межгосударственного конфликта между сторонами по UCDP/PRIO с {first_year} "
            f"по {last_year} г.: "
            f"{len(years)}; за последние 30 лет: {', '.join(map(str, recent)) or 'нет'}. "
            f"Недавние годы весят больше (полупериод {half_life:.0f} лет). Вес низкий: данные "
            "отстают на год, а сценарии как раз о разрыве с прошлым."
        ),
        "detail_en": (
            f"Years of interstate conflict between the sides in UCDP/PRIO, {first_year}–"
            f"{last_year}: "
            f"{len(years)}; in the last 30 years: {', '.join(map(str, recent)) or 'none'}. "
            f"Recent years weigh more (half-life {half_life:.0f} years). Low weight: the data "
            "lag a year and a structural break is exactly what scenarios are about."
        ),
        "url": "https://ucdp.uu.se/downloads/",
    }


def expert_component(scenario: Scenario) -> dict:
    mid, low, high = scenario.expert
    return {
        "kind": "expert",
        "annual": mid,
        "low": low,
        "high": high,
        "weight": 1.0,
        "detail_ru": scenario.expert_basis_ru,
        "detail_en": scenario.expert_basis_en,
        "url": None,
    }


MIN_MARKET_DAYS = 120  # shorter windows say little about a year and are not annualised


def market_candidates(scenario: Scenario, all_markets: Iterable[dict]) -> list[dict]:
    found = []
    for m in all_markets:
        if polymarket.matches(m["question"], scenario.market_groups, scenario.market_exclude):
            found.append({**m, "inverse": False})
        elif scenario.market_inverse and polymarket.matches(m["question"], scenario.market_inverse):
            found.append({**m, "p": round(1 - m["p"], 4), "inverse": True})
    return sorted(found, key=lambda m: -m["volume"])


def _fit(scenario: Scenario | None, market: dict) -> int:
    text = market["question"].lower()
    return int(bool(scenario) and any(word in text for word in scenario.market_prefer))


def _days(market: dict, today: date) -> int:
    return (date.fromisoformat(market["end"]) - today).days


def near_term_market(scenario: Scenario, candidates: list[dict], today: date) -> dict | None:
    """The best-fitting liquid open market (shown as a signal even if it resolves soon)."""
    open_ = [m for m in candidates if m["volume"] >= 5000 and _days(m, today) > 0]
    if not open_:
        return None
    return max(open_, key=lambda m: (_fit(scenario, m), m["volume"]))


def market_component(
    candidates: list[dict], today: date, scenario: Scenario | None = None
) -> dict | None:
    usable = [
        m
        for m in candidates
        if m["volume"] >= 5000 and not m.get("inverse") and _days(m, today) >= MIN_MARKET_DAYS
    ]
    if not usable:
        return None
    best = max(usable, key=lambda m: (_fit(scenario, m), m["volume"]))
    days = _days(best, today)
    years = days / 365.25
    hazard = _p_to_hazard(best["p"], years)
    # Windows under a year still say less about a whole year: their weight shrinks a little.
    weight = (1.5 if best["volume"] >= 100_000 else 0.75) * min(1.0, days / 365)
    return {
        "kind": "market",
        "annual": round(hazard, 4),
        "low": round(min(hazard * 0.6, 0.999), 4),
        "high": round(min(hazard * 1.6, 0.999), 4),
        "weight": round(weight, 2),
        "detail_ru": (
            f"Рынок Polymarket: «{best['question']}» — {best['p'] * 100:.1f}% к {best['end']}, "
            + f"объём торгов ${best['volume']:,.0f}. ".replace(",", " ")
            + "Пересчитано в годовую вероятность. Вопрос рынка может отличаться от определения "
            "сценария."
        ),
        "detail_en": (
            f'Polymarket: "{best["question"]}" at {best["p"] * 100:.1f}% by {best["end"]}, '
            f"volume ${best['volume']:,.0f}. Converted to an annual probability. The market's "
            "question may differ from the scenario definition."
        ),
        "url": polymarket.url(best["slug"]),
        "market": best,
    }


# --------------------------------------------------------------------------------------
# Indicators


def _warning_date(value: str) -> date:
    """Warnings may carry a full date or only a month (YYYY-MM) when the day is unknown."""
    return date.fromisoformat(value if len(value) > 7 else f"{value}-01")


def watched_countries(scenario: Scenario) -> set[str]:
    core = {c for e in scenario.exposures if e.role in ("party", "frontline") for c in e.countries}
    return core | set(scenario.milex) | set(scenario.gpr)


def scenario_signs(
    scenario: Scenario,
    country_signs: Mapping[str, list[dict]],
    dyad_trend: Mapping[str, dict] | None,
    active_interstate: set[str],
) -> list[dict]:
    """Active signs of the scenario's risk type in its parties and front-line countries."""
    from geointel.risk.warning_signs import SPEC

    found: list[dict] = []
    if not scenario.use_signs:
        return found
    # Signs already reflected in another component are not counted twice: the prior's basis
    # (e.g. the ongoing war) and, when official judgements are pooled, intelligence warnings.
    skip = set(scenario.prior_includes)
    if scenario.assessments:
        skip.add("intel_warning")
    for code in sorted(watched_countries(scenario)):
        for sign in country_signs.get(code, []):
            spec = SPEC.get(sign["key"])
            if sign.get("status") != "active" or spec is None or scenario.risk not in spec.applies:
                continue
            if sign["key"] in skip:
                continue
            if (
                sign.get("actor")
                and scenario.side_a
                and sign["actor"]
                not in (
                    *scenario.side_a,
                    *scenario.side_b,
                )
            ):
                continue
            found.append({**sign, "country": code})
    for pair, trend in (dyad_trend or {}).items():
        a, b = pair.split("-")
        if (
            (a in scenario.side_a or b in scenario.side_a)
            and trend["ratio"] >= 2
            and trend["recent"] >= 10
        ):
            found.append(
                {
                    "key": "gdelt_external",
                    "group": "events",
                    "status": "active",
                    "lr": SPEC["gdelt_external"].lr,
                    "value_ru": f"{a}–{b}: {trend['recent']} событий за 30 дней (норма "
                    f"{trend['expected']})",
                    "value_en": f"{a}–{b}: {trend['recent']} events in 30 days (normal "
                    f"{trend['expected']})",
                    "source": "GDELT",
                    "country": b,
                }
            )
    at_war = [c for c in scenario.war_context if c in active_interstate]
    if at_war:
        found.append(
            {
                "key": "ongoing_war",
                "group": "intel",
                "status": "active",
                "lr": SPEC["ongoing_war"].lr,
                "value_ru": "идёт межгосударственная война: " + ", ".join(at_war),
                "value_en": "interstate war under way: " + ", ".join(at_war),
                "source": "UCDP/PRIO",
                "country": at_war[0],
            }
        )
    return found


def structural_signs(
    scenario: Scenario,
    milex: Mapping[str, dict],
    gpr: Mapping[str, dict],
) -> dict[str, list[dict]]:
    """Minimal per-country signs when the full signal layer is not available."""
    from geointel.risk.warning_signs import SPEC

    result: dict[str, list[dict]] = {}
    for code in scenario.milex:
        m = milex.get(code) or {}
        if m.get("change5") is not None and m["change5"] >= 1:
            result.setdefault(code, []).append(
                {
                    "key": "milex_rise",
                    "group": "economy_prep",
                    "status": "active",
                    "lr": SPEC["milex_rise"].lr,
                    "source": "SIPRI",
                    "value_ru": f"{code} {m['value']:.1f}% ({m['change5']:+.1f})",
                    "value_en": f"{code} {m['value']:.1f}% ({m['change5']:+.1f})",
                }
            )
    for code in scenario.gpr:
        r = (gpr.get(code) or {}).get("ratio_12m")
        if r and r >= 1.5:
            result.setdefault(code, []).append(
                {
                    "key": "gpr_high",
                    "group": "intel",
                    "status": "active",
                    "lr": SPEC["gpr_high"].lr,
                    "source": "GPR",
                    "value_ru": f"{code} ×{r:.2f}",
                    "value_en": f"{code} ×{r:.2f}",
                }
            )
    return result


def near_term_indicator(near: dict | None) -> dict | None:
    if near is None:
        return None
    change = near.get("month_change")
    if near.get("inverse") and change is not None:
        change = -change
    trend = "" if change is None else f"; {change * 100:+.1f} pp / 30d"
    direction = 0 if change is None else 1 if change > 0.03 else -1 if change < -0.03 else 0
    value = (
        f"{near['p'] * 100:.1f}% → {near['end']}{trend}. "
        f"{'NOT: ' if near.get('inverse') else ''}{near['question'][:120]}"
    )
    return {
        "key": "market_trend",
        "group": "market",
        "direction": direction,
        "lr": 1.0,
        "label_ru": "Рынок прогнозов: ближайший вопрос (не входит в расчёт)",
        "label_en": "Prediction market: nearest question (not in the calculation)",
        "value_ru": value,
        "value_en": value,
        "value": value,
        "source": "Polymarket",
        "countries": [],
    }


def indicator_list(signs: list[dict], near: dict | None) -> list[dict]:
    """One row per sign key, listing the countries where it is active."""
    from geointel.risk.warning_signs import SPEC

    rows: dict[str, dict] = {}
    for sign in signs:
        spec = SPEC[sign["key"]]
        row = rows.setdefault(
            sign["key"],
            {
                "key": sign["key"],
                "group": spec.group,
                "direction": 1 if spec.lr > 1 else -1,
                "lr": round(spec.lr ** sign.get("strength", 1.0), 3),
                "label_ru": spec.label_ru,
                "label_en": spec.label_en,
                "value_ru": sign.get("value_ru", ""),
                "value_en": sign.get("value_en", ""),
                "value": sign.get("value_en", ""),
                "source": sign.get("source", ""),
                "url": sign.get("url"),
                "countries": [],
            },
        )
        lr = spec.lr ** sign.get("strength", 1.0)
        if abs(math.log(lr)) > abs(math.log(row["lr"])):
            # The shown entry's text, link and source must all come from the same record.
            row.update(
                lr=round(lr, 3),
                value_ru=sign.get("value_ru", ""),
                value_en=sign.get("value_en", ""),
                value=sign.get("value_en", ""),
                source=sign.get("source", ""),
                url=sign.get("url"),
            )
        if sign.get("country") and sign["country"] not in row["countries"]:
            row["countries"].append(sign["country"])
    result = sorted(rows.values(), key=lambda r: -abs(math.log(r["lr"])))
    market = near_term_indicator(near)
    return result + ([market] if market else [])


def scenario_factor(signs: list[dict], polarity: int, risk: str = "interstate_conflict") -> dict:
    # Automated signals are pooled over many countries here, so they count at half strength
    # (square root of the factor) and together at most × 2.
    from geointel.risk.warning_signs import UNPROVEN_POWER, combine

    combined = combine(signs, risk, auto_power=0.5, auto_cap=2.0)
    factor = combined["factor"] ** UNPROVEN_POWER  # signs unproven until the forward check
    if polarity < 0:  # escalation makes a ceasefire less likely, and vice versa
        factor = min(max(1 / factor, 0.5), 2.0)
    return {**combined, "factor": round(factor, 3)}


def official_component(scenario: Scenario, today: date) -> dict | None:
    """Published judgements from the last 400 days, each mapped by its wording to a range and
    annualised; the middle of a range and several judgements are combined by averaging
    log-odds (symmetric for "will" and "will not", unlike the geometric mean of probabilities
    used before 1.4.0, which biased results down)."""
    from geointel.risk.warning_signs import ESTIMATIVE

    usable = sorted(
        (
            a
            for a in scenario.assessments
            if a.phrase in ESTIMATIVE and 0 <= (today - _warning_date(a.date)).days <= 400
        ),
        key=lambda a: a.date,
        reverse=True,
    )
    if not usable:
        return None
    mids, lows, highs, parts_ru, parts_en = [], [], [], [], []
    for a in usable:
        low, high = ESTIMATIVE[a.phrase]
        mids.append(_p_to_hazard(_expit((_logit(low) + _logit(high)) / 2), a.years))
        lows.append(_p_to_hazard(low, a.years))
        highs.append(_p_to_hazard(high, a.years))
        parts_ru.append(
            f"{a.source}, {a.date}: «{a.quote_en}» — «{a.phrase}» = {low * 100:.0f}–"
            f"{high * 100:.0f}% за {a.years:g} г."
        )
        parts_en.append(
            f'{a.source}, {a.date}: "{a.quote_en}" — "{a.phrase}" = {low * 100:.0f}–'
            f"{high * 100:.0f}% over {a.years:g} year(s)."
        )
    annual = _expit(sum(_logit(m) for m in mids) / len(mids))
    note_ru = " Оценки объединены средним логарифмов шансов." if len(usable) > 1 else ""
    note_en = " Judgements combined by averaging log-odds." if len(usable) > 1 else ""
    return {
        "kind": "official",
        "annual": round(annual, 4),
        "low": round(min(lows), 4),
        "high": round(max(highs), 4),
        "weight": 1.0,
        "detail_ru": " ".join(parts_ru) + " Словесная шкала GeoIntel." + note_ru,
        "detail_en": " ".join(parts_en) + " GeoIntel verbal scale." + note_en,
        "url": usable[0].url,
        "sources": [{"source": a.source, "date": a.date, "url": a.url} for a in usable],
    }


def community_component(
    scenario: Scenario, questions: list[dict], today: date
) -> tuple[dict | None, list[dict]]:
    found = [
        q
        for q in questions
        if polymarket.matches(q["question"], scenario.market_groups, scenario.market_exclude)
    ]
    usable = [q for q in found if _days(q, today) >= MIN_MARKET_DAYS and q["forecasters"] >= 20]
    if not usable:
        return None, found
    best = max(usable, key=lambda q: (_fit(scenario, q), q["forecasters"]))
    days = _days(best, today)
    hazard = _p_to_hazard(best["p"], days / 365.25)
    return (
        {
            "kind": "community",
            "annual": round(hazard, 4),
            "low": round(min(hazard * 0.6, 0.999), 4),
            "high": round(min(hazard * 1.6, 0.999), 4),
            "weight": 1.5 * min(1.0, days / 365),
            "detail_ru": (
                f"Metaculus: «{best['question']}» — {best['p'] * 100:.1f}% к {best['end']}, "
                f"{best['forecasters']} прогнозистов. Пересчитано в годовую вероятность."
            ),
            "detail_en": (
                f'Metaculus: "{best["question"]}" at {best["p"] * 100:.1f}% by {best["end"]}, '
                f"{best['forecasters']} forecasters. Converted to an annual probability."
            ),
            "url": best["url"],
        },
        found,
    )


MC_SAMPLES = 4000
Z90 = 1.645
FACTOR_SPREAD = 0.5  # the log of the sign factor is uncertain by ±50% (1 sd)


def mixture_range(components: list[dict], factor: float, seed: int = 7) -> tuple[float, float]:
    """5th and 95th percentiles of the linear pool as a mixture of logit-normal components
    (each component's low–high read as its 90% interval), with an uncertain sign factor."""
    import random

    rng = random.Random(seed)
    weights = [c["weight"] for c in components]
    params = []
    for c in components:
        mu = _logit(c["annual"])
        width = _logit(max(c["high"], c["annual"])) - _logit(min(c["low"], c["annual"]))
        params.append((mu, max(width / (2 * Z90), 0.05)))
    log_factor = math.log(factor)
    samples = []
    for _ in range(MC_SAMPLES):
        mu, sd = rng.choices(params, weights)[0]
        f = rng.gauss(log_factor, abs(log_factor) * FACTOR_SPREAD) if log_factor else 0.0
        samples.append(_expit(rng.gauss(mu, sd) + f))
    samples.sort()
    return samples[int(0.05 * MC_SAMPLES)], samples[int(0.95 * MC_SAMPLES) - 1]


def pool(components: list[dict], factor: float) -> dict:
    """Linear opinion pool (the published number) plus a logarithmic pool shown alongside;
    the range is the 90% interval of the mixture and always contains both pools (1.4.0)."""
    total = sum(c["weight"] for c in components)
    mean = sum(c["weight"] * c["annual"] for c in components) / total  # linear opinion pool
    annual = _expit(_logit(mean) + math.log(factor))
    log_mean = _expit(sum(c["weight"] * _logit(c["annual"]) for c in components) / total)
    log_pool = _expit(_logit(log_mean) + math.log(factor))
    low, high = mixture_range(components, factor)
    low, high = min(low, annual, log_pool), max(high, annual, log_pool)
    spread = max(c["annual"] for c in components) / max(min(c["annual"] for c in components), 1e-4)
    confidence = "medium" if len(components) >= 3 and spread < 3 else "low"
    horizons = {
        h: {
            "p": round(_hazard_to_p(annual, y), 4),
            "low": round(_hazard_to_p(low, y), 4),
            "high": round(_hazard_to_p(high, y), 4),
        }
        for h, y in HORIZON_YEARS.items()
    }
    return {
        "annual": {
            "p": round(annual, 4),
            "low": round(low, 4),
            "high": round(high, 4),
            "log_pool": round(log_pool, 4),
        },
        "horizons": horizons,
        "confidence": confidence,
    }


def build_scenarios(
    *,
    dyads: Mapping[frozenset[str], set[int]] | None,
    last_conflict_year: int | None,
    active_interstate: set[str],
    markets: list[dict] | None,
    milex: Mapping[str, dict],
    gpr: Mapping[str, dict],
    generated_at: datetime | None = None,
    catalogue: tuple[Scenario, ...] = CATALOGUE,
    country_signs: Mapping[str, list[dict]] | None = None,
    dyad_trend: Mapping[str, dict] | None = None,
    community: list[dict] | None = None,
) -> dict:
    now = generated_at or datetime.now(UTC)
    today = now.date()
    result = []
    for scenario in catalogue:
        components = [expert_component(scenario)]
        recurring = series.state(scenario.key, today)
        if recurring and not recurring["stale"]:
            components.insert(0, series.component(recurring))
        elif dyads is not None and last_conflict_year and scenario.use_history:
            history = history_component(scenario, dyads, last_conflict_year)
            if history:
                components.insert(0, history)
        candidates = market_candidates(scenario, markets or []) if markets is not None else []
        market = market_component(candidates, today, scenario)
        if market:
            components.append(market)
        official = official_component(scenario, today)
        if official:
            components.append(official)
        from geointel.risk.expert_panel import panel_component

        panel = panel_component(scenario.key)
        if panel:
            components.append(panel)
        found_community: list[dict] = []
        if community is not None:
            comp, found_community = community_component(scenario, community, today)
            if comp:
                components.append(comp)
        near = near_term_market(scenario, candidates, today)
        per_country = (
            country_signs if country_signs is not None else structural_signs(scenario, milex, gpr)
        )
        signs = scenario_signs(scenario, per_country, dyad_trend, active_interstate)
        factor_info = scenario_factor(signs, scenario.polarity, scenario.risk)
        factor = factor_info["factor"]
        pooled = pool(components, factor)
        affected: list[dict] = []
        seen: set[str] = set()
        for exposure in scenario.exposures:
            for code in exposure.countries:
                if code in seen:
                    continue
                seen.add(code)
                affected.append(
                    {
                        "iso3": code,
                        "role": exposure.role,
                        "reason_ru": exposure.reason_ru,
                        "reason_en": exposure.reason_en,
                    }
                )
        result.append(
            {
                "key": scenario.key,
                "title_ru": scenario.title_ru,
                "title_en": scenario.title_en,
                "event_ru": scenario.event_ru,
                "event_en": scenario.event_en,
                "polarity": scenario.polarity,
                "resolution": scenario_resolution(scenario.key, now.date()),
                **pooled,
                "indicator_factor": factor,
                "series": recurring,
                "sign_groups": factor_info["groups"],
                "sign_combo": factor_info["combo"],
                "components": [{k: v for k, v in c.items() if k != "market"} for c in components],
                "indicators": indicator_list(signs, near),
                "community_candidates": found_community[:6],
                "community_status": (
                    "unavailable"
                    if community is None
                    else "matched"
                    if any(c["kind"] == "community" for c in components)
                    else "no_match"
                ),
                "warnings": [
                    {
                        "date": w.date,
                        "source": w.source,
                        "url": w.url,
                        "direction": w.direction,
                        "summary_ru": w.summary_ru,
                        "summary_en": w.summary_en,
                    }
                    for w in sorted(scenario.warnings, key=lambda w: w.date, reverse=True)
                ],
                "market_candidates": [
                    {k: m[k] for k in ("question", "p", "end", "volume", "slug", "inverse")}
                    for m in candidates[:6]
                ],
                "market_status": (
                    "unavailable" if markets is None else "matched" if market else "no_match"
                ),
                "affected": affected,
                "calibration": "uncalibrated",
            }
        )
    from geointel.risk.scenario_profile import apply_profiles
    from geointel.risk.scenario_tree import apply_trees

    apply_profiles(result, {s.key: s for s in catalogue}, today)
    apply_trees(result)
    for item in result:
        item["display"] = display(item)
    return {"schema": SCHEMA, "generated_at": now.isoformat(), "scenarios": result}


# Scenario pairs where the first is a part of the second (a war is a kind of attack), so its
# chance can never be higher (Fable round 6, 3.2: automatic consistency test).
SUBSET_OF = {"russia_nato_war": "russia_nato", "us_iran": "iran_strikes"}
HORIZON_ORDER = ("1m", "1y", "5y", "10y")


def consistency(items: Iterable[Mapping]) -> list[str]:
    """Problems in published scenario numbers: a range that does not hold its value, a
    chance that falls as the horizon grows, a part more likely than the whole."""
    problems: list[str] = []
    by_key = {s.get("key"): s for s in items}
    for key, s in by_key.items():
        horizons = s.get("horizons") or {}
        for h, v in horizons.items():
            if not (v.get("low", 0) - 1e-9 <= v.get("p", 0) <= v.get("high", 1) + 1e-9):
                problems.append(f"{key} {h}: value outside its range")
        for field in ("p", "low", "high"):
            seq = [horizons[h][field] for h in HORIZON_ORDER if h in horizons]
            if any(b < a - 1e-9 for a, b in zip(seq, seq[1:], strict=False)):
                problems.append(f"{key}: {field} falls as the horizon grows")
    for part, whole in SUBSET_OF.items():
        a, b = by_key.get(part), by_key.get(whole)
        if not a or not b:
            continue
        for h in HORIZON_ORDER:
            pa = ((a.get("horizons") or {}).get(h) or {}).get("p")
            pb = ((b.get("horizons") or {}).get(h) or {}).get("p")
            if pa is not None and pb is not None and pa > pb + 1e-9:
                problems.append(f"{part} {h}: more likely than {whole}")
    return problems


# Shown on the site (owner's decision 2026-11-28, Fable round 6, 3.2): ten scenarios, chosen
# for the site's readers (the post-Soviet region first, then the largest world flashpoints).
# The others are still computed (scenario trees and resolution use them) but not shown.
SHOWN = (
    "russia_nato",
    "ukraine_ceasefire",
    "belarus_front",
    "moldova_transnistria",
    "armenia_azerbaijan",
    "georgia_crisis",
    "china_taiwan",
    "iran_strikes",
    "israel_hezbollah",
    "us_guarantee",
)
WORDS = (
    (0.15, "маловероятно", "unlikely"),
    (0.5, "возможно", "possible"),
    (1.01, "вероятно", "likely"),
)


def word(p: float) -> tuple[str, str]:
    for limit, ru, en in WORDS:
        if p < limit:
            return ru, en
    return WORDS[-1][1], WORDS[-1][2]


def _edge(p: float) -> float:
    """An end of the shown range: whole percents, but a small chance stays above zero (the site
    writes "<1%"); until 1.24.0 it was rounded to 0."""
    return round(p, 2) if p >= 0.005 else round(p, 4)


def display(item: Mapping) -> dict:
    """How the site shows a scenario: a word and a range for each horizon; an exact number
    only where an outside forecast (a matched prediction market) is shown next to it. Expert
    weights were never checked on history, so a percentage with decimals would claim more
    than is known (the per-country chance of interstate war was removed for the same reason).
    """
    horizons = {}
    for h, v in (item.get("horizons") or {}).items():
        ru, en = word(float(v.get("p", 0.0)))
        horizons[h] = {
            "word_ru": ru,
            "word_en": en,
            "low": _edge(float(v.get("low", 0.0))),
            "high": _edge(float(v.get("high", 0.0))),
        }
    anchored = item.get("market_status") == "matched" or item.get("community_status") == "matched"
    return {
        "shown": item.get("key") in SHOWN,
        "number": anchored,
        "horizons": horizons,
        "note_ru": "экспертная оценка, не проверена на истории",
        "note_en": "expert judgement, not checked against history",
    }
