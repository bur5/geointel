// Absolute danger level 1–5 (how dangerous it is here) and a separate trend arrow
// (whether it got worse than usual). Advice for every audience follows the level only.
import type { Lang } from './data';
import { lowerFirst } from './plain';

export type DangerLevel = 1 | 2 | 3 | 4 | 5;
export interface DangerDriver {
  risk: string; class: 'A' | 'B' | 'C'; level: number; p12?: number; active?: boolean; group?: 'elevated' | 'background'; ratio?: number | null;
  intensity?: number | null; abroad?: boolean; regional?: boolean; regional_level?: number;
  /** other_violence (1.22.0): deaths between armed groups and against civilians in 12 months. */
  deaths?: number;
  /** humanitarian_crisis: the INFORM Severity entry behind the level. */
  severity?: { score?: number };
}
export interface DangerInfo {
  level: DangerLevel; model_level: number; drivers: DangerDriver[];
  ministries: { key: string; level: number; url?: string | null }[];
  ministry_median: number | null; raised_by_ministries: boolean; divergence: number | null;
  foreigners: { key: string; ru: string; en: string }[];
  trend: { direction: 'up' | 'flat' | 'down'; ratio: number; risk?: string | null };
  /** For visitors: the lower median of the foreign ministries (1.20.0+); never shown as level 1 without data. */
  travel?: { level: number | null; ministries: number; updated: string | null; status: 'ok' | 'no_data' };
  /** Map colour: the higher of the GeoIntel level and the ministries' level, and which one set it. */
  map_level?: number; map_by?: 'model' | 'ministries';
  /** Level by day, for the small history line; older data do not have it. */
  history?: import('./charts/levels').LevelHistory;
  regional?: { median: number; max: number; max_regions: { code: string; en: string; ru: string }[]; max_population_share: number | null; unplaced_share?: number | null };
}

interface LevelText { name: string; meaning: string; residents: string[]; travel: string[]; business: string[]; relocation: string[] }

const RU: Record<DangerLevel, LevelText> = {
  1: {
    name: 'Обычный',
    meaning: 'Серьёзных угроз для жизни и привычного уклада по имеющимся данным нет.',
    residents: ['Жить обычной жизнью.', 'Раз в год проверять документы и аптечку.'],
    travel: ['Обычные меры предосторожности.', 'Следить за рекомендациями МИД своей страны.'],
    business: ['Обычное планирование.', 'Иметь общий план на случай перебоев (поставки, связь, расчёты).'],
    relocation: ['Переезд можно планировать в обычном порядке.', 'Сравнить долгосрочные риски на 5 и 10 лет (ниже).'],
  },
  2: {
    name: 'Повышенный',
    meaning: 'Есть заметный риск тяжёлых событий или идут локальные конфликты. Жизнь в целом идёт обычно, но нужна подготовка.',
    residents: [
      'Проверить срок действия паспортов, держать копии документов в облаке.',
      'Держать запас воды, еды и лекарств на 3 дня, зарядки для телефона.',
      'Знать официальные каналы оповещения.',
    ],
    travel: [
      'Брать билеты с возможностью возврата и страховку, покрывающую отмену поездки.',
      'Зарегистрироваться в консульской системе своей страны, проверить, в какие регионы не стоит ехать.',
    ],
    business: [
      'Проверить план непрерывности: запасные поставщики, удалённая работа, резервные копии.',
      'Оценить долю выручки и поставок, завязанных на страну, и запас ликвидности.',
    ],
    relocation: [
      'Переезжать можно, но не сжигать мосты: сохранить жильё, счёт и документы для возвращения.',
      'Выбирать гибкий договор аренды, держать часть сбережений вне страны.',
    ],
  },
  3: {
    name: 'Высокий',
    meaning: 'Высокая вероятность событий, опасных для жизни или резко меняющих жизнь (война, переворот, тяжёлый кризис), или такие события уже идут.',
    residents: [
      'Собрать «тревожный рюкзак»: документы, наличные, лекарства, зарядки, вода на 3 дня.',
      'Договориться с близкими о месте встречи и связи без мобильной сети.',
      'Знать несколько маршрутов выезда, следить за официальными заявлениями каждый день.',
    ],
    travel: [
      'Отложить необязательные поездки.',
      'Если поездка нужна — иметь обратный билет и план выезда, следить за закрытием неба и границ.',
    ],
    business: [
      'Сократить запасы и платежи, завязанные на страну, перенести критичные данные и функции.',
      'Подготовить план эвакуации персонала, проверить страховку от политических рисков.',
    ],
    relocation: [
      'Отложить переезд, если он ещё не начат.',
      'Если вы уже переехали — держать «план Б»: куда и как уехать за 24–48 часов.',
    ],
  },
  4: {
    name: 'Очень высокий',
    meaning: 'Идёт война или крупный вооружённый конфликт, либо вероятность такого события очень высока.',
    residents: [
      'Если есть возможность — уехать из приграничных и стратегических районов.',
      'Выполнять указания властей, держать при себе документы и наличные.',
      'Не публиковать в сети фото и данные о военных объектах и передвижениях.',
    ],
    travel: [
      'Не ехать. Если вы на месте — уезжать, пока работают рейсы и пункты пропуска.',
      'Связаться с консульством, сообщить о своём местонахождении.',
    ],
    business: [
      'Эвакуировать персонал и семьи или не направлять их в страну.',
      'Перенести управление и расчёты за пределы страны, проверить санкционные ограничения.',
    ],
    relocation: ['Не переезжать.', 'Если вы уже там — выезжать по заранее подготовленному плану.'],
  },
  5: {
    name: 'Чрезвычайный',
    meaning: 'В регионе идут боевые действия с погибшими.',
    residents: ['Уходить из зоны боёв по безопасным маршрутам, выполнять указания властей.', 'Держаться укрытий во время обстрелов.'],
    travel: ['Не ехать ни при каких условиях.', 'Если вы на месте — немедленно связаться с консульством.'],
    business: ['Остановить деятельность в регионе, эвакуировать людей.'],
    relocation: ['Не переезжать.'],
  },
};

const EN: Record<DangerLevel, LevelText> = {
  1: {
    name: 'Normal',
    meaning: 'No serious threats to life or normal routines in the available data.',
    residents: ['Live normally.', 'Once a year, check documents and the first-aid kit.'],
    travel: ['Normal precautions.', "Follow your foreign ministry's advice."],
    business: ['Normal planning.', 'Keep a general plan for disruptions (supplies, communications, payments).'],
    relocation: ['A move can be planned as usual.', 'Compare long-term risks at 5 and 10 years (below).'],
  },
  2: {
    name: 'Elevated',
    meaning: 'There is a noticeable risk of severe events, or local conflicts are under way. Life goes on as usual, but preparation is wise.',
    residents: [
      'Check passport expiry dates and keep copies of documents in the cloud.',
      'Keep a 3-day supply of water, food and medicine, and phone chargers.',
      'Know the official alert channels.',
    ],
    travel: [
      'Buy refundable tickets and insurance that covers cancellation.',
      "Register with your country's consular service and check which regions to avoid.",
    ],
    business: [
      'Review the continuity plan: backup suppliers, remote work, backups.',
      'Check the share of revenue and supplies tied to the country and the liquidity buffer.',
    ],
    relocation: [
      "A move is possible, but don't burn bridges: keep housing, an account and documents for a return.",
      'Choose a flexible lease and keep part of your savings outside the country.',
    ],
  },
  3: {
    name: 'High',
    meaning: 'A high probability of events that threaten life or sharply disrupt it (war, coup, severe crisis), or such events are under way.',
    residents: [
      'Pack a grab bag: documents, cash, medicine, chargers, 3 days of water.',
      'Agree with family on a meeting place and a way to communicate without mobile networks.',
      'Know several exit routes and follow official statements daily.',
    ],
    travel: [
      'Postpone non-essential trips.',
      'If the trip is necessary, have a return ticket and an exit plan; watch for airspace and border closures.',
    ],
    business: [
      'Reduce inventory and payments tied to the country; move critical data and functions elsewhere.',
      'Prepare a staff evacuation plan and check political-risk insurance.',
    ],
    relocation: [
      'Postpone the move if it has not started.',
      'If you have moved, keep a plan B: where and how to leave within 24–48 hours.',
    ],
  },
  4: {
    name: 'Very high',
    meaning: 'A war or major armed conflict is under way, or the probability of one is very high.',
    residents: [
      'If you can, leave border and strategic areas.',
      'Follow official instructions; keep documents and cash on you.',
      "Don't post photos or details of military sites and movements online.",
    ],
    travel: ["Don't go. If you are there, leave while flights and border crossings work.", 'Contact your consulate and report your location.'],
    business: ['Evacuate staff and families or do not send them.', 'Move management and payments outside the country and check sanctions.'],
    relocation: ["Don't move.", 'If you are there, leave following the plan prepared in advance.'],
  },
  5: {
    name: 'Extreme',
    meaning: 'Fighting with fatalities is under way in the region.',
    residents: ['Leave the combat zone by safe routes and follow official instructions.', 'Stay in shelters during shelling.'],
    travel: ['Do not go under any circumstances.', 'If you are there, contact your consulate immediately.'],
    business: ['Stop operations in the region and evacuate people.'],
    relocation: ["Don't move."],
  },
};

const H = {
  ru: {
    title: 'Уровень опасности',
    residents: 'Жителям', travel: 'Путешественникам', business: 'Бизнесу', relocation: 'Переезжающим',
    drivers: 'Что определяет уровень',
    trend: { up: 'хуже обычного', flat: 'как обычно', down: 'спокойнее обычного' },
    trendNote: 'Стрелка сравнивает текущий риск с обычным уровнем этой страны; на уровень опасности она не влияет.',
    war: (i?: number | null) => (i == null ? 'идёт вооружённый конфликт (сила по последним данным неизвестна)' : i >= 2 ? 'идёт война (больше 1000 погибших в боях за год)' : 'идёт вооружённый конфликт (25–999 погибших в год)'),
    abroad: 'страна воюет за рубежом',
    humanitarian: (x?: string) => `идёт сейчас${x ? ` (тяжесть ${x} из 10 по индексу INFORM)` : ''}`,
    regionalWar: 'идёт локально, в отдельных регионах',
    freshFighting: 'Бои на территории страны',
    freshDeaths: (n: number) => `${n} погибших за 12 месяцев (UCDP). В годовой список конфликтов они ещё не вошли, но на истории 2000–2020 годов в половине таких случаев бои продолжались и в следующие 12 месяцев`,
    otherViolence: 'Насилие между вооружёнными группами и против мирных жителей',
    otherDeaths: (n: number) => `${n} погибших за 12 месяцев (UCDP)`,
    year: (p: string) => `${p} за 12 месяцев`,
    withSigns: '; с учётом признаков',
    group: 'повышенный риск — заметно выше среднего по миру (точной вероятности нет)',
    regional: 'Только в отдельных регионах (на уровень страны не влияет)',
    ministries: (m: string, n: number) => `Общая оценка — ${m} из 4: ${n > 2 ? 'средняя по порядку из оценок министерств (медиана), при чётном числе — меньшая из двух средних' : n === 2 ? 'меньшая из двух оценок' : 'есть совет только одного министерства'}. На уровень GeoIntel она не влияет: на архиве 2019–2020 годов советы МИДов не помогали предсказывать конфликты.`,
    divergenceUp: (m: number, x: number) => `МИД оценивают опасность выше (${m} из 4), чем наша модель (${x}). Часто это риски для иностранцев, которые модель не считает: задержания, терроризм, преступность.`,
    divergenceDown: (m: number, x: number) => `Наша модель оценивает опасность выше (${x}), чем МИД (${m} из 4).`,
    foreigners: 'Риски для иностранцев (по текстам МИД)',
    ministryNames: { us: 'Госдеп США', uk: 'МИД Великобритании', ca: 'МИД Канады', au: 'МИД Австралии', de: 'МИД Германии' } as Record<string, string>,
    scale: 'Шкала: 1 — обычный, 2 — повышенный, 3 — высокий, 4 — очень высокий, 5 — чрезвычайный (бои в регионе; бывает только у регионов, у страны в целом самый высокий уровень — 4). Уровень считается по самой тяжёлой угрозе; события разной тяжести имеют разные пороги.',
  },
  en: {
    title: 'Danger level',
    residents: 'Residents', travel: 'Travellers', business: 'Business', relocation: 'Relocating',
    drivers: 'What sets the level',
    trend: { up: 'worse than usual', flat: 'as usual', down: 'calmer than usual' },
    trendNote: "The arrow compares current risk with this country's usual level; it does not change the danger level.",
    war: (i?: number | null) => (i == null ? 'an armed conflict is under way (intensity not yet known)' : i >= 2 ? 'a war is under way (1,000+ battle deaths a year)' : 'an armed conflict is under way (25–999 deaths a year)'),
    abroad: 'the country fights abroad',
    humanitarian: (x?: string) => `going on now${x ? ` (severity ${x} of 10 on the INFORM index)` : ''}`,
    regionalWar: 'local, in some regions',
    freshFighting: 'Fighting on the country\'s territory',
    freshDeaths: (n: number) => `${n} deaths in 12 months (UCDP). Not yet in the yearly list of conflicts, but in 2000–2020 half of such cases saw the fighting go on over the next 12 months`,
    otherViolence: 'Violence between armed groups and against civilians',
    otherDeaths: (n: number) => `${n} deaths in 12 months (UCDP)`,
    year: (p: string) => `${p} within 12 months`,
    withSigns: '; including warning signs',
    group: 'elevated risk, well above the world average (no exact probability)',
    regional: 'Only in some regions (does not change the country level)',
    ministries: (m: string, n: number) => `Overall rating ${m} of 4: ${n > 2 ? 'the middle one of the ministries\' ratings (median); with an even number, the lower of the two middle ones' : n === 2 ? 'the lower of the two' : 'only one ministry gives advice'}. It does not change the GeoIntel level: on the 2019–2020 archive ministry advice did not help predict conflicts.`,
    divergenceUp: (m: number, x: number) => `Foreign ministries rate the danger higher (${m} of 4) than our model (${x}). Often these are risks to foreigners the model does not measure: detention, terrorism, crime.`,
    divergenceDown: (m: number, x: number) => `Our model rates the danger higher (${x}) than foreign ministries (${m} of 4).`,
    foreigners: 'Risks to foreigners (from ministry texts)',
    ministryNames: { us: 'US State Department', uk: 'UK FCDO', ca: 'Global Affairs Canada', au: 'Australia DFAT', de: 'German Foreign Office' } as Record<string, string>,
    scale: 'Scale: 1 normal, 2 elevated, 3 high, 4 very high, 5 extreme (fighting in the region; only regions get it; for a whole country the highest level is 4). The level follows the most severe threat; events of different severity have different thresholds.',
  },
};

export const dangerName = (level: number, lang: Lang) => (lang === 'ru' ? RU : EN)[(Math.min(5, Math.max(1, level)) as DangerLevel)].name;
export const dangerTexts = (level: number, lang: Lang) => (lang === 'ru' ? RU : EN)[(Math.min(5, Math.max(1, level)) as DangerLevel)];

export function dangerBadge(level: number, lang: Lang) {
  return `<span class="danger-badge danger-${level}"><b>${level}</b>${dangerName(level, lang)}</span>`;
}

/** The level number alone, as a small coloured tile (the name goes in the accessible label). */
export function dangerTile(level: number, lang: Lang, size: 'sm' | 'md' = 'sm') {
  return `<span class="danger-tile danger-${level} tile-${size}" role="img" aria-label="${H[lang].title} ${level}: ${dangerName(level, lang)}">${level}</span>`;
}

/** Five-step scale with the current level raised, as on the map and in lists. */
export function dangerScale(level: number, lang: Lang) {
  return `<span class="danger-scale" role="img" aria-label="${H[lang].title} ${level} / 5">${[1, 2, 3, 4, 5].map((n) =>
    `<span class="step${n === level ? ' on' : ''}"><i class="sw-d${n}"></i><small>${n}</small></span>`).join('')}</span>`;
}


const ARROW = '<svg class="trend-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 14V2.5M3 7.5l5-5 5 5"/></svg>';
export function trendChip(info: DangerInfo, lang: Lang) {
  return `<span class="trend-chip trend-${info.trend.direction}" title="${H[lang].trendNote}">${ARROW}${H[lang].trend[info.trend.direction]}</span>`;
}

// ------------------------------------------------------------------ country page pieces
const W = {
  ru: {
    model: 'Угрозы в стране (модель GeoIntel)', visitors: 'Для приезжих (советы МИДов)', noData: 'нет данных',
    whose: 'Оценка МИДов США, Великобритании, Канады и Германии для их собственных граждан. Для граждан других стран риски могут быть другими (например, риск задержания).',
    spread: (lo: number, hi: number) => `мнения МИДов: от ${lo} до ${hi}`,
    reasons: 'Причины по текстам МИДов',
    byMinistries: 'Цвет на карте — по оценке МИДов (она выше нашей).',
    ministriesInfo: (n: number, d: string) => `${n} ${n === 1 ? 'МИД' : n < 5 ? 'МИДа' : 'МИДов'}${d ? `, обновлено ${d}` : ''}`,
    ministriesFew: (n: number) => n ? `рекомендация только одного МИДа: этого мало для оценки` : 'рекомендаций МИДов нет',
    why: (l: number) => `Почему уровень ${l}`,
    whyLead: 'Уровень ставится по самой тяжёлой угрозе. Остальное — для полноты картины.',
    calm: 'Серьёзных угроз по имеющимся данным не видно.',
    byRegions: 'Большинство населения живёт в регионах с таким уровнем; причина названа ниже, в блоке «По регионам».',
    regionalOnly: 'Только в отдельных регионах',
    regionalTail: 'на уровень страны не влияет',
    ministriesTitle: 'Что говорят министерства иностранных дел',
    of4: (n: number) => `${n} из 4`,
    noMinistries: 'Рекомендаций министерств для этой страны нет.',
    regionChip: (names: string, l: number, share: string) => `В отдельных регионах до ${l}: ${names}${share ? ` (там живёт ${share} населения)` : ''}`,
    ratings: 'Оценки страны', usual: 'По сравнению с обычным', inside: 'Внутри страны', noteTitle: 'Почему оценки расходятся', colourTitle: 'Цвет на карте',
  },
  en: {
    model: 'Threats in the country (GeoIntel model)', visitors: 'For visitors (foreign-ministry advice)', noData: 'no data',
    whose: 'The assessment of the US, UK, Canadian and German foreign ministries for their own citizens. For citizens of other countries the risks may differ (for example, the risk of detention).',
    spread: (lo: number, hi: number) => `ministries range from ${lo} to ${hi}`,
    reasons: 'Reasons in the ministry texts',
    byMinistries: "Map colour from the ministries' assessment (it is higher than ours).",
    ministriesInfo: (n: number, d: string) => `${n} ${n === 1 ? 'ministry' : 'ministries'}${d ? `, updated ${d}` : ''}`,
    ministriesFew: (n: number) => n ? 'advice from only one ministry: too little for an assessment' : 'no foreign-ministry advice',
    why: (l: number) => `Why level ${l}`,
    whyLead: 'The level follows the most severe threat. The rest is for the full picture.',
    calm: 'No serious threats in the available data.',
    byRegions: 'Most of the population lives in regions at this level; the reason is named below, under "By region".',
    regionalOnly: 'Only in some regions',
    regionalTail: 'does not change the country level',
    ministriesTitle: 'What foreign ministries say',
    of4: (n: number) => `${n} of 4`,
    noMinistries: 'No foreign-ministry advice for this country.',
    regionChip: (names: string, l: number, share: string) => `In some regions up to ${l}: ${names}${share ? ` (home to ${share} of the population)` : ''}`,
    ratings: 'Country ratings', usual: 'Compared with usual', inside: 'Within the country', noteTitle: 'Why the ratings differ', colourTitle: 'Map colour',
  },
};

const PIN = '<svg viewBox="0 0 14 16" aria-hidden="true"><path d="M7 15s5-4.6 5-8.5A5 5 0 0 0 2 6.5C2 10.4 7 15 7 15z"/><circle cx="7" cy="6.5" r="1.6"/></svg>';

/** The coloured plate of the report cover: the level as one big figure, its name and its place on
 * the 1–5 scale. The colour never stands alone: the figure, the word and the boxed step say the same. */
export function levelPlate(info: DangerInfo, lang: Lang) {
  const w = W[lang];
  const label = info.travel ? w.model : H[lang].title;
  return `<div class="cover-plate"><p class="plate-label">${label}</p>
      <div class="plate-level"><span class="plate-figure" data-reveal="figure" aria-hidden="true"><span>${info.level}</span></span>
        <p class="plate-name"><span class="sr-only">${label}: ${info.level}, </span>${dangerName(info.level, lang)}</p></div>
      ${dangerScale(info.level, lang)}</div>`;
}

export const levelMeaning = (info: DangerInfo, lang: Lang) => dangerTexts(info.level, lang).meaning;

/** The rating strip under the cover: the other assessments next to the GeoIntel level, in words. */
export function levelRatings(info: DangerInfo, lang: Lang, pct: (p: number) => string, esc: (s: string) => string) {
  const h = H[lang];
  const w = W[lang];
  const r = info.regional;
  const regionName = (x: { en: string; ru: string }) => (lang === 'ru' ? x.ru || x.en : x.en);
  const cell = (cls: string, title: string, body: string) => `<div class="rating ${cls}"><h2>${title}</h2>${body}</div>`;
  // Since 1.19.0 the ministries never raise the GeoIntel level, so there is no "raised" note.
  const note = info.divergence !== null && info.ministry_median !== null
    ? (info.divergence > 0 ? h.divergenceUp(info.ministry_median, info.model_level) : h.divergenceDown(info.ministry_median, info.model_level)) : '';
  const tr = info.travel;
  // A wide spread of ministry opinions is shown as a range next to the median (Fable round 7, #7).
  const levels = info.ministries.map((m) => m.level);
  const spread = levels.length >= 2 && Math.max(...levels) - Math.min(...levels) >= 2 ? w.spread(Math.min(...levels), Math.max(...levels)) : '';
  const day = (d: string) => { const x = new Date(d + 'T00:00:00Z'); return isNaN(x.getTime()) ? d : new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(x); };
  const travel = tr ? cell('lh-travel', w.visitors, tr.status === 'ok' && tr.level
    ? `<p class="rating-value">${dangerTile(tr.level, lang, 'md')}<strong>${w.of4(tr.level)}</strong></p>
        <p class="rating-note">${esc(w.ministriesInfo(tr.ministries, tr.updated ? day(tr.updated) : ''))}${spread ? `; ${esc(spread)}` : ''}</p>${info.foreigners.length ? `<p class="rating-note">${w.reasons}: ${esc(info.foreigners.map((f) => (lang === 'ru' ? f.ru : f.en)).join(', '))}</p>` : ''}
        <p class="rating-note lh-whose">${w.whose}</p>`
    : `<p class="rating-value"><strong class="lh-nodata">${w.noData}</strong></p><p class="rating-note">${esc(w.ministriesFew(tr.ministries))}</p>`) : '';
  const trend = cell('lh-trend', w.usual, `<p class="rating-value">${trendChip(info, lang)}</p><p class="rating-note">${h.trendNote}</p>`);
  const region = r && r.max > info.level && r.max_regions.length
    ? cell('lh-regions', w.inside, `<p class="rating-value">${dangerTile(Math.min(r.max, 5), lang, 'md')}<strong>${lang === 'ru' ? `до ${r.max}` : `up to ${r.max}`}</strong></p>
        <p class="rating-note">${esc(w.regionChip(r.max_regions.map(regionName).join(', '), r.max, r.max_population_share != null ? pct(r.max_population_share) : ''))}</p>`) : '';
  const colour = info.map_by === 'ministries' ? `<p class="rating-note">${w.byMinistries}</p>` : '';
  const differ = note || colour ? cell('lh-note', note ? w.noteTitle : w.colourTitle, `${colour}${note ? `<p class="rating-note">${esc(note)}</p>` : ''}`) : '';
  return `<div class="cover-ratings" role="group" aria-label="${w.ratings}">${travel}${trend}${region}${differ}</div>`;
}

/** Labels for the two assessments, for the map tooltip and the side panel. */
export const assessLabels = (lang: Lang) => ({ model: W[lang].model, visitors: W[lang].visitors, noData: W[lang].noData, of4: W[lang].of4,
  colourByMinistries: lang === 'ru' ? 'цвет — по оценке МИДов' : "colour from the ministries' assessment" });

/** One threat in words: its name and what is known about it. */
function driverText(d: DangerDriver, lang: Lang, label: (k: string) => string, pct: (p: number) => string, yearNote: (risk: string, p12: number) => string = () => '') {
  const h = H[lang];
  if (d.risk === 'fresh_fighting') return { title: h.freshFighting, what: h.freshDeaths(d.deaths ?? 0) };
  if (d.risk === 'other_violence') return { title: h.otherViolence, what: h.otherDeaths(d.deaths ?? 0) };
  if (d.risk === 'humanitarian_crisis' && d.active) return { title: label(d.risk), what: h.humanitarian(d.severity?.score?.toFixed(1).replace('.', lang === 'ru' ? ',' : '.')) };
  const what = d.active ? (d.abroad ? h.abroad : d.risk === 'internal_armed_conflict' && d.intensity != null && d.intensity < 2 ? `${h.war(d.intensity)}, ${h.regionalWar}` : h.war(d.intensity)) : d.group ? h.group : d.p12 !== undefined ? h.year(pct(d.p12)) + yearNote(d.risk, d.p12) : '';
  return { title: label(d.risk), what };
}

/** For the map's tooltip: the threat that sets the level, the trend, and the headings to use. */
export function dangerBrief(info: DangerInfo, lang: Lang, label: (k: string) => string, pct: (p: number) => string, range: (risk: string, p12: number) => { low: number; high: number } | undefined) {
  const top = info.drivers.filter((d) => !d.regional && d.level > 1).sort((a, b) => b.level - a.level)[0];
  const t = top && driverText(top, lang, label, pct, (risk, p12) => { const r = range(risk, p12); return r ? ` (${pct(r.low)} – ${pct(r.high)})` : ''; });
  return { heading: H[lang].drivers, reason: t && top.level >= info.level ? (t.what ? `${t.title}: ${t.what}` : t.title) : info.level > 1 ? W[lang].byRegions : W[lang].calm, trend: H[lang].trend[info.trend.direction] };
}

/** "Why this level": the drivers, most severe first; hazards that only touch some regions apart. */
export function dangerWhy(info: DangerInfo, lang: Lang, label: (k: string) => string, pct: (p: number) => string, esc: (s: string) => string,
  yearRange?: (risk: string, p12: number) => { low: number; high: number; signs: boolean } | undefined) {
  const h = H[lang];
  const w = W[lang];
  // Every probability carries its range (CLAUDE.md); a number moved by warning signs says so.
  const yearNote = (risk: string, p12: number) => {
    const r = yearRange?.(risk, p12);
    return r ? ` (${pct(r.low)} – ${pct(r.high)}${r.signs ? h.withSigns : ''})` : '';
  };
  const main = info.drivers.filter((d) => !d.regional && d.level > 1).sort((a, b) => b.level - a.level).map((d) => {
    const { title, what } = driverText(d, lang, label, pct, yearNote);
    return `<li>${dangerTile(d.level, lang)}<span><b>${esc(title)}</b>${what ? ': ' + esc(what) : ''}</span></li>`;
  });
  // The regional floor can lift a country above every listed threat (Panama: a drought alert); the
  // card then said "level 2: no serious threats".
  const top = Math.max(1, ...info.drivers.filter((d) => !d.regional).map((d) => d.level));
  if (info.level > top && (info.regional?.median ?? 0) >= info.level) main.unshift(`<li>${dangerTile(info.level, lang)}<span>${esc(w.byRegions)}</span></li>`);
  const regional = info.drivers.filter((d) => d.regional).map((d) => esc(lowerFirst(label(d.risk))));
  return `<section class="why-card" id="why" aria-labelledby="why-h"><h2 id="why-h">${w.why(info.level)}</h2><p class="muted-text">${w.whyLead}</p>
    <ul class="why-list">${main.join('') || `<li>${dangerTile(info.level, lang)}<span>${w.calm}</span></li>`}
    ${regional.length ? `<li><span class="danger-tile tile-pin" aria-hidden="true">${PIN}</span><span><b>${w.regionalOnly}:</b> ${regional.join(', ')} — ${w.regionalTail}</span></li>` : ''}</ul>
    <p class="muted-text small">${h.scale}</p></section>`;
}

/** Foreign-ministry advice, shown next to the level and never added to it. */
export function ministriesCard(info: DangerInfo, lang: Lang, esc: (s: string) => string) {
  const h = H[lang];
  const w = W[lang];
  const tiles = info.ministries.map((m) => {
    const inner = `<span>${esc(h.ministryNames[m.key] ?? m.key)}</span><b>${w.of4(m.level)}</b>`;
    return m.url ? `<a class="mfa" href="${esc(m.url)}" rel="noreferrer">${inner}</a>` : `<span class="mfa">${inner}</span>`;
  }).join('');
  const foreigners = info.foreigners.length
    ? `<p><b>${h.foreigners}:</b> ${info.foreigners.map((f) => esc(lang === 'ru' ? f.ru : f.en)).join(', ')}.</p>` : '';
  return `<section class="mfa-card" id="ministries" aria-labelledby="mfa-h"><h2 id="mfa-h">${w.ministriesTitle}</h2>
    ${tiles ? `<div class="mfa-grid">${tiles}</div><p class="muted-text">${esc(h.ministries(String(info.ministry_median ?? '—'), info.ministries.length))}</p>` : `<p class="muted-text">${w.noMinistries}</p>`}
    ${foreigners}</section>`;
}
