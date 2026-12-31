"""Regional scenarios added in November 2026: Moldova and Transnistria, Belarus, Serbia–Kosovo,
Venezuela–Guyana, Turkey–Greece, coups in the Sahel and a weakening of US guarantees to Europe.

Each scenario states the event precisely, gives a reference-class prior with a written basis and
lists the countries it touches. Expert priors are GeoIntel judgement and are uncalibrated.
"""

from geointel.risk.scenario_types import EU, NATO, Exposure, KeyDate, Scenario, Warning, _t

_PARTIES = "Стороны сценария."
_PARTIES_EN = "Parties to the scenario."

MOLDOVA = Scenario(
    key="moldova_transnistria",
    title_ru="Вооружённый конфликт в Молдове и Приднестровье",
    title_en="Armed conflict in Moldova and Transnistria",
    event_ru=(
        "Боевые столкновения с погибшими между силами Молдовы (или Украины) и российскими "
        "либо приднестровскими вооружёнными формированиями, или военная операция России на "
        "территории Молдовы."
    ),
    event_en=(
        "Deadly armed clashes between Moldovan (or Ukrainian) forces and Russian or Transnistrian "
        "armed units, or a Russian military operation on Moldovan territory."
    ),
    polarity=1,
    expert=(0.03, 0.01, 0.08),
    expert_basis_ru=(
        "Боёв не было с 1992 года. В Приднестровье, по разным оценкам, 1000–2000 российских "
        "военных, с января 2026 года отрезанных от снабжения Украиной и Молдовой; сухопутного "
        "пути из России нет. Риск растёт при прорыве России к Одессе или после прекращения огня "
        "в Украине. Оценка GeoIntel: около 3% в год."
    ),
    expert_basis_en=(
        "No fighting since 1992. Transnistria hosts an estimated 1,000–2,000 Russian troops, cut "
        "off from supplies by Ukraine and Moldova since January 2026; Russia has no land route. "
        "The risk rises if Russia breaks through towards Odesa or after a ceasefire in Ukraine. "
        "GeoIntel judgement: about 3% a year."
    ),
    side_a=_t("RUS"),
    side_b=_t("MDA"),
    market_queries=("Moldova Russia", "Transnistria"),
    market_groups=(("moldova", "transnistria"), ("russia", "war", "invade", "attack", "troops")),
    market_exclude=("election", "eu accession", "join the eu"),
    use_history=False,
    prior_includes=("ongoing_war",),
    milex=_t("RUS MDA"),
    gpr=_t("RUS"),
    war_context=_t("RUS UKR"),
    exposures=(
        Exposure("party", _t("RUS MDA"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("UKR"),
            "Граница с Приднестровьем рядом с Одессой; Украина держит войска у этой границы.",
            "Borders Transnistria near Odesa; Ukraine keeps troops along that border.",
        ),
        Exposure(
            "frontline",
            _t("ROU"),
            "Граница с Молдовой, общий язык и паспорта у сотен тысяч молдаван; страна НАТО.",
            "Borders Moldova; shared language and passports held by hundreds of thousands of "
            "Moldovans; NATO member.",
        ),
        Exposure(
            "economic",
            tuple(c for c in EU if c != "ROU"),
            "Молдова — кандидат в ЕС; беженцы и энергетика.",
            "Moldova is an EU candidate; refugees and energy.",
        ),
    ),
    warnings=(
        Warning(
            "2026-05-15",
            "Kyiv Post",
            "https://www.kyivpost.com/topic/transnistria",
            1,
            "Путин подписал указ об упрощённом получении российского гражданства жителями "
            "Приднестровья; президент Молдовы Санду считает, что его могут использовать для "
            "мобилизации.",
            "Putin signed a decree on fast-track Russian citizenship for Transnistria residents; "
            "Moldovan President Sandu says it could be used for mobilisation.",
        ),
        Warning(
            "2026-04-16",
            "Kyiv Post",
            "https://www.kyivpost.com/post/74088",
            1,
            "Молдова объявила командиров российского контингента в Приднестровье персонами "
            "нон грата.",
            "Moldova declared the commanders of the Russian contingent in Transnistria persona "
            "non grata.",
        ),
    ),
)

BELARUS = Scenario(
    key="belarus_front",
    title_ru="Новый фронт с территории Беларуси",
    title_en="A new front from Belarusian territory",
    event_ru=(
        "Наземное наступление или удары вооружённых сил Беларуси либо России с территории "
        "Беларуси по Украине или стране НАТО, открывающие новое направление боевых действий "
        "(отдельные пуски ракет и дронов без наземной операции не считаются)."
    ),
    event_en=(
        "A ground offensive or strikes by Belarusian or Russian forces from Belarusian territory "
        "against Ukraine or a NATO country that open a new line of fighting (isolated missile or "
        "drone launches without a ground operation do not count)."
    ),
    polarity=1,
    expert=(0.04, 0.01, 0.1),
    expert_basis_ru=(
        "В феврале 2022 года Россия наступала на Киев с территории Беларуси. Сейчас там "
        "около 2100 российских военных и комплекс «Орешник» (с декабря 2025 года); армия "
        "Беларуси в войну не вступала. Большой группировки у границ не видно — для нового "
        "фронта нужны месяцы сосредоточения, которые заметны со спутников. Оценка GeoIntel: "
        "около 4% в год."
    ),
    expert_basis_en=(
        "In February 2022 Russia attacked towards Kyiv from Belarus. About 2,100 Russian troops "
        "and the Oreshnik system (since December 2025) are there now; Belarus's army has not "
        "joined the war. No large grouping is visible near the borders, and a new front would "
        "need months of build-up visible from satellites. GeoIntel judgement: about 4% a year."
    ),
    side_a=_t("BLR RUS"),
    side_b=_t("UKR POL LTU LVA"),
    mud_season=True,
    market_queries=("Belarus war", "Belarus invade"),
    market_groups=(("belarus",), ("invade", "attack", "enter the war", "offensive", "troops")),
    market_exclude=("election", "lukashenko out", "release"),
    use_history=False,
    # Baltic and Nordic warnings are about a Russian attack on NATO, not about Belarus opening
    # a front; they move the Russia–NATO scenarios instead.
    prior_includes=("ongoing_war", "intel_warning"),
    milex=_t("BLR RUS"),
    gpr=_t("RUS UKR POL"),
    war_context=_t("RUS UKR"),
    exposures=(
        Exposure("party", _t("BLR RUS"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("UKR"),
            "Северная граница с Беларусью длиной около 1000 км; в 2022 году отсюда шло "
            "наступление на Киев.",
            "A northern border with Belarus of about 1,000 km; the 2022 offensive on Kyiv came "
            "from here.",
        ),
        Exposure(
            "frontline",
            _t("POL LTU LVA"),
            "Граница НАТО с Беларусью; Сувалкский коридор; гибридные провокации на границе.",
            "NATO's border with Belarus; the Suwałki corridor; hybrid provocations at the border.",
        ),
        Exposure(
            "ally",
            _t("DEU USA EST FIN"),
            "Союзники по НАТО с войсками на восточном фланге.",
            "NATO allies with forces on the eastern flank.",
        ),
    ),
    warnings=(
        Warning(
            "2026-03-13",
            "Kyiv Post (citing BelTA)",
            "https://www.kyivpost.com/amp/post/71898",
            1,
            "Лукашенко пригрозил применить «Орешник», если Украина, Польша, Литва или Латвия "
            "будут «вмешиваться».",
            "Lukashenko threatened to use the Oreshnik if Ukraine, Poland, Lithuania or Latvia "
            "'interfere'.",
        ),
    ),
)

SERBIA_KOSOVO = Scenario(
    key="serbia_kosovo",
    title_ru="Вооружённое столкновение Сербии и Косово",
    title_en="Armed clash between Serbia and Kosovo",
    event_ru=(
        "Столкновение с погибшими между сербскими силами (армия, полиция или поддерживаемые "
        "Белградом вооружённые группы) и полицией Косово либо KFOR, или ввод сербской армии "
        "в Косово."
    ),
    event_en=(
        "A deadly clash between Serbian forces (army, police or Belgrade-backed armed groups) "
        "and Kosovo police or KFOR, or Serbian troops entering Kosovo."
    ),
    polarity=1,
    expert=(0.06, 0.02, 0.15),
    expert_basis_ru=(
        "После 1999 года прямых боёв армий не было; в сентябре 2023 года вооружённая сербская "
        "группа напала на полицию Косово в Баньске (погибли четыре человека), Сербия стягивала "
        "войска к границе в 2022–2023 годах. Около 4000 военных KFOR сдерживают эскалацию. "
        "Оценка GeoIntel: около 6% в год."
    ),
    expert_basis_en=(
        "There has been no army-to-army fighting since 1999; in September 2023 a Serbian armed "
        "group attacked Kosovo police at Banjska (four dead), and Serbia massed troops at the "
        "boundary in 2022–2023. About 4,000 KFOR troops restrain escalation. GeoIntel judgement: "
        "about 6% a year."
    ),
    side_a=_t("SRB"),
    side_b=_t("XKX"),
    market_queries=("Serbia Kosovo",),
    market_groups=(("serbia",), ("kosovo",), ("war", "clash", "invade", "attack", "military")),
    market_exclude=("football", "match", "election", "recognize"),
    use_history=False,
    milex=_t("SRB"),
    gpr=_t("SRB"),
    exposures=(
        Exposure("party", _t("SRB XKX"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("ALB MKD MNE BIH"),
            "Соседи на Балканах: беженцы, этнические связи, риск распространения.",
            "Balkan neighbours: refugees, ethnic ties, risk of spillover.",
        ),
        Exposure(
            "ally",
            _t("ITA HUN DEU TUR USA"),
            "Крупнейшие контингенты KFOR — их военные на месте.",
            "Largest KFOR contingents, with troops on the ground.",
        ),
        Exposure(
            "economic",
            _t("RUS"),
            "Политическая поддержка Сербии; повод для информационных кампаний.",
            "Political backing for Serbia; a theme for influence campaigns.",
        ),
    ),
)

VENEZUELA_GUYANA = Scenario(
    key="venezuela_guyana",
    title_ru="Военные действия Венесуэлы против Гайаны (Эссекибо)",
    title_en="Venezuelan military action against Guyana (Essequibo)",
    event_ru=(
        "Вторжение, удар или захват территории Гайаны вооружёнными силами Венесуэлы, либо "
        "вооружённый захват судов или нефтяных платформ в спорных водах."
    ),
    event_en=(
        "An invasion, strike or seizure of Guyanese territory by Venezuelan forces, or an armed "
        "seizure of ships or oil platforms in disputed waters."
    ),
    polarity=1,
    expert=(0.03, 0.01, 0.1),
    expert_basis_ru=(
        "Венесуэла претендует на Эссекибо — более двух третей территории Гайаны и часть "
        "нефтяного блока Stabroek. После отстранения Мадуро в январе 2026 года и.о. президента "
        "Делси Родригес сохраняет претензию и не признаёт юрисдикцию суда, но действует "
        "дипломатически; решение Международного суда ожидается в начале 2027 года (президент "
        "Гайаны 10 декабря 2026 года: «точного времени нам не сообщили, ждём решения в самом "
        "начале нового года») — это момент повышенного риска. Оценка GeoIntel: около 3% в год."
    ),
    expert_basis_en=(
        "Venezuela claims Essequibo — over two-thirds of Guyana and part of the Stabroek oil "
        "block. Since Maduro's removal in January 2026, acting President Delcy Rodríguez has "
        "kept the claim and rejects the court's jurisdiction, but by diplomatic means; the ICJ "
        "ruling is expected in early 2027 (Guyana's president on 10 December 2026: 'we have not "
        "been given an exact time, but we are expecting a very early ruling in the New Year'), "
        "a moment of higher risk. "
        "GeoIntel judgement: about 3% a year."
    ),
    side_a=_t("VEN"),
    side_b=_t("GUY"),
    key_dates=(
        KeyDate(
            "2027-01-01",
            "2027-02-28",
            2.0,
            "ожидается решение Международного суда ООН по Эссекибо (начало 2027 года)",
            "the ICJ ruling on Essequibo is expected (early 2027)",
            "https://www.caribbeannationalweekly.com/posts/guyana-expects-early-2027-icj-ruling-on-essequibo-border-dispute",
        ),
    ),
    market_queries=("Venezuela Guyana", "Essequibo"),
    market_groups=(("venezuela", "essequibo"), ("guyana", "essequibo")),
    market_exclude=("election", "oil price"),
    use_history=False,
    milex=_t("VEN GUY"),
    gpr=_t("VEN"),
    exposures=(
        Exposure("party", _t("VEN GUY"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("BRA SUR TTO"),
            "Соседи: Бразилия укрепляла границу в 2023 году; морские границы и миграция.",
            "Neighbours: Brazil reinforced its border in 2023; maritime borders and migration.",
        ),
        Exposure(
            "ally",
            _t("USA GBR"),
            "США — партнёр Гайаны по безопасности; Великобритания — бывшая метрополия, "
            "направляла военный корабль в 2023 году.",
            "The US is Guyana's security partner; the UK, the former colonial power, sent a "
            "warship in 2023.",
        ),
    ),
    warnings=(
        Warning(
            "2026-09-25",
            "The Rio Times",
            "https://riotimesonline.com/essequibo-guyana-ali-unga-venezuela-icj-ruling-2026",
            0,
            "На Генассамблее ООН Гайана призвала Венесуэлу выполнить будущее решение "
            "Международного суда; Венесуэла подтвердила свои «исторические права».",
            "At the UN General Assembly Guyana urged Venezuela to heed the coming ICJ ruling; "
            "Venezuela restated its 'historic rights'.",
        ),
    ),
)

TURKEY_GREECE = Scenario(
    key="turkey_greece",
    title_ru="Вооружённое столкновение Турции и Греции",
    title_en="Armed clash between Turkey and Greece",
    event_ru=(
        "Обмен огнём, таран или удар между вооружёнными силами Турции и Греции в Эгейском или "
        "Восточном Средиземном море с погибшими или потерей корабля либо самолёта."
    ),
    event_en=(
        "An exchange of fire, ramming or strike between Turkish and Greek forces in the Aegean "
        "or Eastern Mediterranean causing deaths or the loss of a ship or aircraft."
    ),
    polarity=1,
    expert=(0.01, 0.003, 0.04),
    expert_basis_ru=(
        "Обе страны в НАТО; последние кризисы — Имиа 1996 года (гибель греческого вертолёта) и "
        "столкновение фрегатов в 2020 году без жертв. В 2026 году напряжённость снова выросла "
        "(навигационные предупреждения, морские парки, учения), но обе стороны избегают огня. "
        "Оценка GeoIntel: около 1% в год."
    ),
    expert_basis_en=(
        "Both are NATO members; the last crises were Imia in 1996 (a Greek helicopter lost) and "
        "a frigate collision in 2020 without casualties. Tension rose again in 2026 (navigation "
        "notices, marine parks, exercises), but both sides avoid shooting. GeoIntel judgement: "
        "about 1% a year."
    ),
    side_a=_t("TUR"),
    side_b=_t("GRC CYP"),
    market_queries=("Turkey Greece",),
    market_groups=(
        ("turkey", "türkiye"),
        ("greece", "greek", "cyprus"),
        ("war", "clash", "attack"),
    ),
    market_exclude=("football", "basketball", "earthquake"),
    milex=_t("TUR GRC"),
    gpr=_t("TUR GRC"),
    exposures=(
        Exposure("party", _t("TUR GRC"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("CYP"),
            "Разделённый остров с турецкими войсками на севере; Греция — гарант Кипра.",
            "A divided island with Turkish troops in the north; Greece is a guarantor of Cyprus.",
        ),
        Exposure(
            "economic",
            tuple(c for c in EU if c not in ("GRC", "CYP")),
            "Члены ЕС: статья 42.7 и отношения ЕС с Турцией.",
            "EU members: Article 42.7 and EU relations with Turkey.",
        ),
        Exposure(
            "ally",
            _t("USA"),
            "Союзник обеих сторон по НАТО и главный посредник.",
            "NATO ally of both sides and the main mediator.",
        ),
    ),
)

SAHEL = (
    "MLI",
    "BFA",
    "NER",
    "TCD",
)
SAHEL_COUPS = Scenario(
    key="sahel_coups",
    title_ru="Переворот в одной из стран Сахеля",
    title_en="A coup in one of the Sahel states",
    event_ru=(
        "Успешный военный переворот (власть сменилась и удержана не меньше 7 дней) в Мали, "
        "Буркина-Фасо, Нигере или Чаде."
    ),
    event_en=(
        "A successful military coup (power changes hands and is held for at least 7 days) in "
        "Mali, Burkina Faso, Niger or Chad."
    ),
    polarity=1,
    expert=(0.25, 0.12, 0.45),
    expert_basis_ru=(
        "С 2012 года в этих четырёх странах было восемь успешных переворотов или захватов "
        "власти военными (Мали 2012, 2020, 2021; Буркина-Фасо 2014, 2022 дважды; Чад 2021; "
        "Нигер 2023), то есть около 0,6 в год. После 2023 года все попытки подавлены (в том "
        "числе в Нигере в августе 2026 года при помощи российского «Африканского корпуса»), "
        "поэтому оценка ниже частоты прошлых лет. Оценка GeoIntel: около 25% в год."
    ),
    expert_basis_en=(
        "Since 2012 these four states have seen eight successful coups or military takeovers "
        "(Mali 2012, 2020, 2021; Burkina Faso 2014 and twice in 2022; Chad 2021; Niger 2023), "
        "about 0.6 a year. Since 2023 every attempt has failed (including Niger in August 2026, "
        "with help from Russia's Africa Corps), so the estimate is below the past rate. GeoIntel "
        "judgement: about 25% a year."
    ),
    market_queries=("coup Mali", "coup Burkina Faso", "coup Niger"),
    market_groups=(("coup",), ("mali", "burkina", "niger", "chad", "sahel")),
    market_exclude=("nigeria",),
    use_history=False,
    risk="coup_attempt",
    exposures=(
        Exposure(
            "party",
            SAHEL,
            "Страны сценария: военные режимы (Мали, Буркина-Фасо, Нигер) и Чад.",
            "Scenario countries: military regimes (Mali, Burkina Faso, Niger) and Chad.",
        ),
        Exposure(
            "frontline",
            _t("BEN TGO GHA CIV SEN MRT DZA NGA"),
            "Соседи: распространение джихадистских группировок и беженцы.",
            "Neighbours: spread of jihadist groups and refugees.",
        ),
        Exposure(
            "economic",
            _t("RUS FRA"),
            "Россия охраняет режимы («Африканский корпус»); Франция ушла из региона в 2022–2023 "
            "годах.",
            "Russia protects the regimes (Africa Corps); France left the region in 2022–2023.",
        ),
    ),
    warnings=(
        Warning(
            "2026-08-30",
            "Al Jazeera",
            "https://www.aljazeera.com/amp/news/2026/8/30/nigers-military-led-government-says-it-contained-mutiny-what-next",
            1,
            "Военные власти Нигера подавили мятеж на базе 101 в Ниамее; Минобороны России "
            "подтвердило участие своих сил.",
            "Niger's military government put down a mutiny at Base 101 in Niamey; Russia's "
            "defence ministry confirmed its forces took part.",
        ),
    ),
)

US_GUARANTEE = Scenario(
    key="us_guarantee",
    title_ru="Ослабление гарантий безопасности США в Европе",
    title_en="Weakening of US security guarantees in Europe",
    event_ru=(
        "США официально объявляют о выходе из НАТО, либо президент США публично отказывается "
        "защищать союзника по статье 5, либо войска США в Европе сокращаются ниже 76 000 — "
        "минимума, установленного Конгрессом в законе об оборонном бюджете на 2026 год."
    ),
    event_en=(
        "The US formally announces withdrawal from NATO, or the US President publicly refuses "
        "to defend an ally under Article 5, or US troops in Europe fall below 76,000 — the floor "
        "set by Congress in the 2026 defence authorisation act."
    ),
    polarity=1,
    expert=(0.1, 0.04, 0.25),
    expert_basis_ru=(
        "В мае 2026 года США объявили о выводе 5000 военных из Германии и отменили размещение "
        "ракет дальнего действия; президент ставил под сомнение статью 5 после разногласий из-за "
        "войны с Ираном. Конгресс законом ограничил сокращение войск, а глава военного комитета "
        "НАТО не ждёт новых сокращений. Оценка GeoIntel: около 10% в год."
    ),
    expert_basis_en=(
        "In May 2026 the US announced the withdrawal of 5,000 troops from Germany and cancelled "
        "a long-range missile deployment; the President questioned Article 5 after disputes over "
        "the Iran war. Congress has limited troop cuts by law, and NATO's top military officer "
        "expects no further drawdowns. GeoIntel judgement: about 10% a year."
    ),
    market_queries=("US withdraw NATO", "leave NATO"),
    market_groups=(("nato",), ("withdraw", "leave", "exit", "quit")),
    market_exclude=("ukraine join", "sweden", "finland"),
    metaculus_queries=("United States NATO withdrawal",),
    use_history=False,
    use_signs=False,  # warning signs near Russia say nothing about US policy
    exposures=(
        Exposure(
            "party",
            _t("USA"),
            "Решение принимают США.",
            "The decision is the United States'.",
        ),
        Exposure(
            "frontline",
            _t("EST LVA LTU POL FIN ROU DEU"),
            "Страны восточного фланга и Германия, где стоят основные войска США.",
            "Eastern-flank states and Germany, where most US troops are based.",
        ),
        Exposure(
            "ally",
            tuple(c for c in NATO if c not in _t("USA EST LVA LTU POL FIN ROU DEU")),
            "Остальные союзники по НАТО: сдерживание держится на ядерном зонтике США.",
            "Other NATO allies: deterrence rests on the US nuclear umbrella.",
        ),
        Exposure(
            "economic",
            _t("UKR"),
            "Поставки оружия и разведданных.",
            "Supplies of weapons and intelligence.",
        ),
    ),
    warnings=(
        Warning(
            "2026-05-01",
            "EU Institute for Security Studies",
            "https://www.iss.europa.eu/node/3835",
            1,
            "Пентагон подтвердил вывод около 5000 военных из Германии; общая численность войск "
            "США в Европе остаётся выше 76 000 — минимума, заданного Конгрессом.",
            "The Pentagon confirmed the withdrawal of about 5,000 troops from Germany; total US "
            "forces in Europe remain above the 76,000 floor set by Congress.",
        ),
    ),
)

EXTRA: tuple[Scenario, ...] = (
    MOLDOVA,
    BELARUS,
    SERBIA_KOSOVO,
    VENEZUELA_GUYANA,
    TURKEY_GREECE,
    SAHEL_COUPS,
    US_GUARANTEE,
)

ARMENIA_AZERBAIJAN = Scenario(
    key="armenia_azerbaijan",
    title_ru="Вооружённое столкновение Армении и Азербайджана",
    title_en="Armed clash between Armenia and Azerbaijan",
    event_ru=(
        "Обмен огнём между армиями Армении и Азербайджана с погибшими или наступление на "
        "территорию другой стороны."
    ),
    event_en=(
        "An exchange of fire between the Armenian and Azerbaijani armies causing deaths, or an "
        "advance into the other side's territory."
    ),
    polarity=1,
    expert=(0.04, 0.01, 0.12),
    expert_basis_ru=(
        "До 2023 года столкновения шли почти ежегодно, но после Вашингтонских договорённостей "
        "августа 2025 года граница спокойна, в апреле 2026 года согласованы проекты "
        "делимитации; Азербайджан ждёт изменения конституции Армении для подписания договора. "
        "История до 2023 года плохо описывает новую ситуацию, поэтому не используется. "
        "Оценка GeoIntel: около 4% в год."
    ),
    expert_basis_en=(
        "Clashes happened almost every year until 2023, but since the August 2025 Washington "
        "accords the border has been quiet; draft delimitation documents were agreed in April "
        "2026, and Azerbaijan awaits a change to Armenia's constitution before signing the treaty. "
        "Pre-2023 history describes the new situation poorly and is not used. GeoIntel judgement: "
        "about 4% a year."
    ),
    side_a=_t("AZE"),
    side_b=_t("ARM"),
    market_queries=("Armenia Azerbaijan",),
    market_groups=(("armenia",), ("azerbaijan",), ("war", "clash", "attack", "invade")),
    market_exclude=("peace deal signed", "football", "eurovision"),
    use_history=False,
    milex=_t("ARM AZE"),
    gpr=_t("ARM AZE"),
    exposures=(
        Exposure("party", _t("ARM AZE"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("GEO IRN TUR"),
            "Соседи: транзит через Грузию, граница Ирана с Сюником, союз Турции с Азербайджаном.",
            "Neighbours: transit via Georgia, Iran's border with Syunik, Turkey's alliance with "
            "Azerbaijan.",
        ),
        Exposure(
            "economic",
            _t("RUS USA"),
            "Россия теряет роль посредника; США продвигают транспортный маршрут TRIPP.",
            "Russia is losing its mediator role; the US is promoting the TRIPP transit route.",
        ),
    ),
)

ISRAEL_HEZBOLLAH = Scenario(
    key="israel_hezbollah",
    title_ru="Возобновление войны Израиля и «Хезболлы»",
    title_en="Renewed war between Israel and Hezbollah",
    event_ru=(
        "«Хезболла» обстреливает территорию Израиля, или Израиль расширяет наземную операцию в "
        "Ливане за пределы своей нынешней зоны безопасности, или израильские удары за сутки "
        "убивают в Ливане не меньше 25 человек."
    ),
    event_en=(
        "Hezbollah fires on Israeli territory, or Israel extends its ground operation in Lebanon "
        "beyond its current security zone, or Israeli strikes kill at least 25 people in Lebanon "
        "in a day."
    ),
    polarity=1,
    expert=(0.5, 0.3, 0.75),
    expert_basis_ru=(
        "После войны марта–апреля 2026 года действует перемирие (с июня), но Израиль продолжает "
        "удары по «Хезболле», в сентябре прошла волна смертоносных ударов, а «Хезболла» "
        "соглашение не признаёт. Пока продолжается противостояние США и Ирана, новая вспышка "
        "вероятна. Оценка GeoIntel: около 50% в год."
    ),
    expert_basis_en=(
        "A truce has held since June after the March–April 2026 war, but Israel keeps striking "
        "Hezbollah, a wave of deadly strikes came in September, and Hezbollah does not accept the "
        "deal. While the US–Iran confrontation lasts, a new flare-up is likely. GeoIntel "
        "judgement: about 50% a year."
    ),
    side_a=_t("ISR"),
    side_b=_t("LBN"),
    market_queries=("Israel Hezbollah", "Israel Lebanon"),
    market_groups=(("israel",), ("hezbollah", "lebanon"), ("war", "strike", "invade", "ground")),
    market_exclude=("ceasefire holds", "election"),
    use_history=False,
    gpr=_t("ISR LBN"),
    exposures=(
        Exposure("party", _t("ISR LBN"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("SYR"),
            "Соседняя страна и бывший путь снабжения «Хезболлы».",
            "Neighbouring state and former supply route for Hezbollah.",
        ),
        Exposure(
            "ally",
            _t("IRN USA"),
            "Иран поддерживает «Хезболлу»; США — союзник Израиля и посредник перемирия.",
            "Iran backs Hezbollah; the US is Israel's ally and brokered the truce.",
        ),
        Exposure(
            "economic",
            _t("CYP JOR EGY"),
            "Беженцы, авиасообщение, морские пути Восточного Средиземноморья.",
            "Refugees, air routes, Eastern Mediterranean shipping.",
        ),
    ),
)

HORMUZ_REOPENING = Scenario(
    key="hormuz_reopening",
    title_ru="Восстановление судоходства через Ормузский пролив",
    title_en="Shipping through the Strait of Hormuz returns to normal",
    event_ru=(
        "Не меньше 30 дней подряд коммерческие суда проходят через Ормузский пролив без "
        "нападений, а число проходов не ниже трёх четвертей довоенного (до 28 февраля 2026 года)."
    ),
    event_en=(
        "For at least 30 days in a row commercial ships transit the Strait of Hormuz without "
        "attacks, at no less than three quarters of the pre-war level (before 28 February 2026)."
    ),
    polarity=-1,
    expert=(0.3, 0.1, 0.6),
    expert_basis_ru=(
        "С начала войны 28 февраля 2026 года пролив почти закрыт: Иран ограничивает проход, США "
        "блокируют иранские порты и проводят суда по южному коридору; нападения на танкеры "
        "продолжаются и в ноябре 2026 года. Нормализация требует соглашения США и Ирана. "
        "Оценка GeoIntel: около 30% в год."
    ),
    expert_basis_en=(
        "Since the war began on 28 February 2026 the strait has been almost closed: Iran restricts "
        "passage, the US blockades Iranian ports and escorts ships through a southern corridor, "
        "and attacks on tankers continued in November 2026. Normal traffic needs a US–Iran deal. "
        "GeoIntel judgement: about 30% a year."
    ),
    side_a=_t("IRN"),
    side_b=_t("USA"),
    market_queries=("Strait of Hormuz", "Hormuz reopen"),
    market_groups=(("hormuz",), ("reopen", "open", "normal", "resume")),
    market_exclude=("close", "closed"),
    use_history=False,
    gpr=_t("IRN SAU ARE"),
    war_context=_t("IRN USA ISR"),
    exposures=(
        Exposure("party", _t("IRN USA"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("OMN ARE SAU QAT KWT BHR IRQ"),
            "Страны Залива: экспорт нефти и газа через пролив, удары по инфраструктуре.",
            "Gulf states: oil and gas exports through the strait, strikes on infrastructure.",
        ),
        Exposure(
            "economic",
            _t("CHN IND JPN KOR PAK"),
            "Крупнейшие покупатели нефти и газа из Залива.",
            "Largest buyers of Gulf oil and gas.",
        ),
        Exposure(
            "economic",
            tuple(EU),
            "Цены на энергию в ЕС.",
            "Energy prices in the EU.",
        ),
    ),
)

GEORGIA_CRISIS = Scenario(
    key="georgia_crisis",
    title_ru="Острый политический кризис в Грузии",
    title_en="Acute political crisis in Georgia",
    event_ru=(
        "Внеочередная смена правительства или президента, введение чрезвычайного положения, либо "
        "гибель участников протестов при их разгоне."
    ),
    event_en=(
        "An irregular change of government or president, a state of emergency, or protesters "
        "killed when protests are dispersed."
    ),
    polarity=1,
    expert=(0.07, 0.03, 0.15),
    expert_basis_ru=(
        "С ноября 2024 года в Тбилиси идут ежедневные протесты против «Грузинской мечты»; власти "
        "ужесточили законы о собраниях, правозащитники насчитывают около 90–120 политзаключённых. "
        "Протесты к 2026 году ослабли, правительство контролирует силовиков. Оценка GeoIntel: "
        "около 7% в год."
    ),
    expert_basis_en=(
        "Daily protests against Georgian Dream have run in Tbilisi since November 2024; the "
        "authorities have tightened assembly laws and rights groups count about 90–120 political "
        "prisoners. Protests had weakened by 2026 and the government controls the security forces. "
        "GeoIntel judgement: about 7% a year."
    ),
    market_queries=("Georgia protests", "Georgian Dream"),
    market_groups=(("georgia", "georgian"), ("protest", "resign", "government", "emergency")),
    market_exclude=("atlanta", "bulldogs", "senate", "governor"),
    use_history=False,
    risk="political_crisis",
    exposures=(
        Exposure(
            "party",
            _t("GEO"),
            "Страна сценария.",
            "Scenario country.",
        ),
        Exposure(
            "frontline",
            _t("RUS ARM AZE TUR"),
            "Соседи; Россия занимает Абхазию и Южную Осетию.",
            "Neighbours; Russia occupies Abkhazia and South Ossetia.",
        ),
        Exposure(
            "economic",
            tuple(EU),
            "Грузия — кандидат в ЕС; переговоры о вступлении приостановлены её правительством.",
            "Georgia is an EU candidate; its government suspended accession talks.",
        ),
    ),
)

IRAQ_STRIKES = Scenario(
    key="iraq_strikes",
    title_ru="Удары по Ираку в войне вокруг Ирана",
    title_en="Strikes in Iraq in the war around Iran",
    event_ru=(
        "Удары США, Израиля или Саудовской Аравии по территории Ирака с погибшими, либо атаки "
        "иракских группировок, убившие военных или граждан США."
    ),
    event_en=(
        "Strikes by the US, Israel or Saudi Arabia on Iraqi territory causing deaths, or attacks "
        "by Iraqi armed groups killing US troops or citizens."
    ),
    polarity=1,
    expert=(0.6, 0.35, 0.85),
    expert_basis_ru=(
        "В 2026 году такие удары уже были: по данным CENTCOM, с февраля по апрель группировки в "
        "Ираке предприняли более 600 попыток атак на американцев, а 28–29 июля США и "
        "Саудовская Аравия ударили по базам «Хашд аш-Шааби» в семи провинциях. Пока война США и "
        "Ирана не закончена, повторение вероятно. Оценка GeoIntel: около 60% в год."
    ),
    expert_basis_en=(
        "Such strikes already happened in 2026: CENTCOM counted over 600 attempted militia attacks "
        "on Americans in Iraq from February to April, and on 28–29 July the US and Saudi Arabia "
        "struck Popular Mobilisation Forces bases in seven provinces. While the US–Iran war lasts, "
        "a repeat is likely. GeoIntel judgement: about 60% a year."
    ),
    side_a=_t("USA SAU ISR"),
    side_b=_t("IRQ"),
    market_queries=("strike Iraq", "Iraq militia"),
    market_groups=(("iraq",), ("strike", "attack", "militia")),
    market_exclude=("election", "oil price"),
    use_history=False,
    war_context=_t("IRN USA"),
    exposures=(
        Exposure("party", _t("IRQ"), "Территория сценария.", "Scenario territory."),
        Exposure(
            "party",
            _t("USA SAU ISR IRN"),
            "Участники противостояния на территории Ирака.",
            "Parties to the confrontation on Iraqi soil.",
        ),
        Exposure(
            "frontline",
            _t("SYR JOR KWT"),
            "Соседи с базами США или ударами по ним.",
            "Neighbours hosting US bases or hit by attacks.",
        ),
    ),
    warnings=(
        Warning(
            "2026-07-29",
            "Al Jazeera",
            "https://aljazeera.com/news/2026/7/29/saudi-arabia-us-carry-out-strikes-on-iran-backed-groups-in-iraq",
            1,
            "Совместные удары США и Саудовской Аравии по базам «Хашд аш-Шааби»: по данным "
            "группировки, не меньше 20 погибших.",
            "Joint US–Saudi strikes on Popular Mobilisation Forces bases: at least 20 killed, "
            "according to the group.",
        ),
    ),
)

US_IRAN = Scenario(
    key="us_iran",
    title_ru="Удары США по территории Ирана",
    title_en="US strikes on Iranian territory",
    event_ru=(
        "Вооружённые силы США наносят удар по территории Ирана (не только по судам в море) после "
        "последней паузы в боевых действиях."
    ),
    event_en=(
        "US forces strike Iranian territory (not only ships at sea) after the latest pause in "
        "fighting."
    ),
    polarity=1,
    expert=(0.45, 0.2, 0.75),
    expert_basis_ru=(
        "США вели войну с Ираном с 28 февраля 2026 года, после перемирия снова нанесли удары в "
        "конце июля и 1 сентября. По данным New York Times (конец декабря), самолёты США за "
        "последний месяц почти через день били по ракетным позициям на берегу Ормузского "
        "пролива; военные называют это оборонительными ударами. Блокада иранских портов и "
        "нападения на суда продолжаются. Удар Израиля по Ирану с высокой вероятностью втянет и "
        "США. Оценка GeoIntel: около 45% в год."
    ),
    expert_basis_en=(
        "The US fought Iran from 28 February 2026 and struck again in late July after a truce "
        "and on 1 September. The New York Times reported in late December that US aircraft had "
        "hit missile sites on the Strait of Hormuz coast almost every other day for a month; "
        "the military calls the strikes defensive. The blockade of Iranian ports and attacks on "
        "ships continue. An Israeli strike on Iran is likely to draw in the US too. GeoIntel "
        "judgement: about 45% a year."
    ),
    side_a=_t("USA"),
    side_b=_t("IRN"),
    market_queries=("US strike Iran",),
    market_groups=(("iran",), ("us ", "u.s.", "united states", "american"), ("strike", "attack")),
    market_exclude=("nuclear deal", "regime", "leader"),
    use_history=False,
    gpr=_t("IRN SAU"),
    war_context=_t("IRN USA ISR"),
    exposures=(
        Exposure("party", _t("USA IRN"), _PARTIES, _PARTIES_EN),
        Exposure(
            "frontline",
            _t("QAT BHR KWT ARE SAU IRQ JOR OMN"),
            "Страны с базами США — вероятные цели ответных ударов Ирана.",
            "Countries hosting US bases — likely targets of Iranian retaliation.",
        ),
        Exposure(
            "ally",
            _t("ISR GBR"),
            "Союзники США, участвующие в обороне региона.",
            "US allies taking part in regional defence.",
        ),
    ),
)

EXTRA = (
    *EXTRA,
    US_IRAN,
    ARMENIA_AZERBAIJAN,
    ISRAEL_HEZBOLLAH,
    HORMUZ_REOPENING,
    GEORGIA_CRISIS,
    IRAQ_STRIKES,
)
