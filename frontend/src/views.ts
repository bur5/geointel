// Scenario, links and migration views (rendered into the shell built by main.ts).
import { band, roundRange, scenarioHidesNumber, scenarioText, scenarioWord, shownScenarios } from './data';
import { alertCard } from './alerts';
import type { HorizonKey, Lang, LinksFile, Probability, Scenario, ScenarioFile, ScenarioRole } from './data';
import { CHAIN_EVENTS, effect, formatPeople, linksOf } from './chains';
import type { ChainEvent, CountryLink, LinkKind } from './chains';
import { dayText, plural, signValue, sourceText } from './plain';
import { mapControls } from './ui';
import { branchTree, stageSteps } from './charts/paths';
import { compareTable } from './charts/compare';
import { probabilityScale } from './charts/probability';

export interface ViewContext {
  lang: Lang;
  esc: (value: string) => string;
  name: (iso3: string) => string;
  pct: (p: number) => string;
}

const ru = {
  scenariosTitle: 'Сценарии',
  scenariosLead: 'Конкретные события вместо средней частоты. Вероятность каждого сценария собрана из нескольких независимых источников, рядом — признаки обострения и страны, которых он коснётся, с объяснением почему.',
  allScenarios: 'Все сценарии',
  scenariosAnswer: (n: number, all: number) => (n ? `На ближайший год ${plural(n, 'вероятен', 'вероятны', 'вероятны')} ${n}\u00a0из\u00a0${all} сценариев` : `На ближайший год ни один из ${all} сценариев не назван вероятным`),
  moreIndicators: (n: number) => `Ещё ${n} ${plural(n, 'признак', 'признака', 'признаков')}`,
  definition: 'Что считается наступлением сценария',
  deescalation: 'Это хороший сценарий: чем выше вероятность, тем лучше.',
  componentsTitle: 'Из чего складывается вероятность',
  componentsLead: 'Каждый источник показан отдельно. Итог — среднее по источникам (у надёжных вес больше), затем поправка по признакам. Диапазон показывает разброс между источниками.',
  colSource: 'Источник',
  colAnnual: 'За год',
  colRange: 'Диапазон',
  colWeight: 'Вес',
  kind: { history: 'История конфликтов сторон (UCDP/PRIO)', expert: 'Экспертная оценка GeoIntel до учёта признаков', market: 'Рынок прогнозов (Polymarket)', official: 'Официальная оценка разведки (по шкале формулировок)', community: 'Сообщество прогнозистов (Metaculus)', panel: 'Анкета экспертов GeoIntel' },
  communityOff: 'Metaculus не подключён (нужен токен) — источник не участвует.',
  communityNone: 'Подходящего вопроса Metaculus со сроком от 4 месяцев не нашлось.',
  combo: 'Активны признаки из трёх и более групп подготовки — дополнительный коэффициент × 1,5.',
  inCountries: 'где',
  factor: (x: string) => `Поправка по признакам: шансы × ${x}`,
  pooled: 'Промежуточный итог',
  finalNote: (x: string) => `Окончательное число на год — вверху страницы: ${x}. В нём учтены ещё известные даты (выборы, решения судов, окончание перемирий) и то, что влияние сегодняшних признаков со временем слабеет.`,
  marketNone: 'Подходящего рынка прогнозов со сроком от 4 месяцев не нашлось — источник не участвует (рынки на ближайшие недели показаны среди признаков).',
  marketOff: 'Рынки прогнозов сегодня недоступны — источник не участвует.',
  candidates: 'Найденные рынки (для проверки)',
  inverse: 'обратный вопрос, вероятность сценария',
  indicatorsTitle: 'Признаки обострения и разрядки',
  indicatorsLead: 'Признаки, которые сдвигают оценку, с коэффициентом: во сколько раз каждый меняет шансы. Подробнее — на странице «Сигналы».',
  dir: { 1: 'обострение', 0: 'нейтрально', [-1]: 'разрядка' } as Record<number, string>,
  warningsTitle: 'Официальные оценки и события',
  affectedTitle: 'Кого затронет и почему',
  affectedLead: 'Роли стран: стороны сценария, передовая (граница, войска, логистика), союзники с обязательствами и экономически связанные страны.',
  role: { party: 'Сторона', frontline: 'Передовая', ally: 'Союзник с обязательствами', economic: 'Экономические последствия' } as Record<ScenarioRole, string>,
  uncalibrated: 'Оценки сценариев не откалиброваны: прецедентов мало, проверить точность на истории пока нельзя. Это ориентир для сравнения сценариев и отслеживания сдвигов, а не точный прогноз.',
  confidence: { low: 'низкая', medium: 'средняя' },
  confidenceLabel: 'Уверенность',
  inCountryTitle: 'Сценарии, затрагивающие страну',
  inCountryLead: 'Роль страны в каждом сценарии и вероятность сценария.',
  inCountryNone: 'Ни один сценарий из каталога пока не затрагивает эту страну напрямую.',
  openScenario: 'Открыть сценарий',
  perYear: 'за год',
  in5y: 'за 5 лет',
  linksTitle: 'Связи и цепочки последствий',
  linksLead: 'Если в стране случится событие, через какие связи оно дойдёт до других стран и что там произойдёт. Связи: границы, союзы, торговля, беженцы и миграционные маршруты.',
  chainEvent: { conflict: 'Вооружённый конфликт', political: 'Политический кризис', economic: 'Экономический кризис', disaster: 'Стихийное бедствие', migration: 'Миграционный всплеск' } as Record<ChainEvent, string>,
  linkKind: { border: 'граница', bloc: 'союз', market: 'рынок сбыта', supplier: 'поставщик', diaspora: 'беженцы', route: 'маршрут' } as Record<LinkKind, string>,
  ifEvent: (event: string, country: string) => `Если в стране ${country}: ${event.toLowerCase()}`,
  consequences: 'Что произойдёт',
  blocRest: (n: number, e: string) => `Ещё ${n} — связь только через общий союз: ${e}.`,
  noLinks: 'Данных о связях для этой страны пока нет.',
  tradeNote: (year: string) => `Торговля: UN Comtrade${year ? ', ' + year : ''}; импорт — по зеркальным данным экспорта партнёров.`,
  migrationTitle: 'Миграция и беженцы',
  hosted: 'Принимает беженцев и просителей убежища',
  perThousand: (v: string) => `${v} на 1000 жителей`,
  abroad: 'Беженцы и просители убежища из страны за рубежом',
  idps: 'Внутренне перемещённые',
  fromWhere: 'Откуда',
  whereTo: 'Где находятся',
  asylumEu: 'Первичные заявления на убежище (Eurostat), за 12 мес.',
  vsPrev: (v: string) => `${v} к предыдущим 12 мес.`,
  routesHere: 'Миграционные маршруты',
  routeFrom: 'отсюда',
  routeTo: 'сюда',
  unhcrNote: (year: string) => `UNHCR, конец ${year} года: беженцы, просители убежища и другие нуждающиеся в международной защите.`,
  migrationNone: 'Данных UNHCR по стране нет.',
  migPageTitle: 'Миграция',
  migPageLead: 'Где живут беженцы и просители убежища, откуда они, как меняется число заявлений на убежище в Европе и по каким маршрутам идут люди.',
  migMapHosted: 'Принимают (на 1000 жителей)',
  migMapAbroad: 'Покинули страну (на 1000 жителей)',
  migLegend: 'На 1000 жителей',
  migNoData: 'Нет данных',
  euTableTitle: 'Заявления на убежище в Европе',
  euTableLead: 'Первичные заявления за последние 12 месяцев и изменение к предыдущим 12 (Eurostat, ежемесячно).',
  colCountry: 'Страна',
  colLast12: 'За 12 мес.',
  colChange: 'Изменение',
  colTrend: '24 месяца',
  routesTitle: 'Основные маршруты нерегулярной миграции',
  routesLead: 'Маршруты по классификации Frontex и пограничных служб США. Это связи «откуда — куда», без оценки объёма.',
  topHosts: 'Больше всего принимают',
  topOrigins: 'Больше всего покинули',
  milexTitle: 'Военные расходы',
  milexNote: (y: number, d: string) => `% ВВП, ${y}; изменение за 5 лет: ${d} п. п. (SIPRI)`,
  loading: 'Загружаем…',
  unavailable: 'Данные пока не опубликованы. Они появятся после ближайшего ежедневного обновления.',
  treeTitle: 'Как риск меняется со временем',
  treeInputs: (a: string, b: string, c: string, u: string) => `Сейчас с учётом признаков: ${a} в год; без текущих признаков: ${b} в год — влияние сегодняшних признаков в расчёте затухает вдвое каждые полгода. Прекращение огня в Украине: ${c} в год; ослабление гарантий США: ${u} в год (из соответствующих сценариев).`,
  treeYear: 'Год', treeAnnual: 'Риск в этот год', treeCum: 'Накопленно',
  treeBranches: 'Ветви сценария', treeBranch: 'Ветвь', treeWeight: 'Вероятность ветви', treeP5: 'За 5 лет', treeP10: 'За 10 лет',
  ukraine: { war: 'Война в Украине идёт все 10 лет', cease_early: 'Прекращение огня в ближайшие 2 года', cease_late: 'Прекращение огня через 2–10 лет' } as Record<string, string>,
  us: { us_firm: 'гарантии США сохраняются', us_weak: 'гарантии США ослабевают' } as Record<string, string>,
};

type Dict = typeof ru;
const en: Dict = {
  scenariosTitle: 'Scenarios',
  scenariosLead: 'Concrete events instead of average frequencies. Each scenario\'s probability combines several independent sources, next to escalation signals and the countries it would hit, with the reasons why.',
  allScenarios: 'All scenarios',
  scenariosAnswer: (n: number, all: number) => (n ? `${n} of ${all} scenarios ${n === 1 ? 'is' : 'are'} likely within a year` : `None of the ${all} scenarios is rated likely within a year`),
  moreIndicators: (n: number) => `${n} more sign${n === 1 ? '' : 's'}`,
  definition: 'What counts as the scenario happening',
  treeTitle: 'How the risk changes over time',
  treeInputs: (a: string, b: string, c: string, u: string) => `Now, with warning signs: ${a} a year; without today's signs: ${b} a year — the effect of today's signs halves every six months in the calculation. Ceasefire in Ukraine: ${c} a year; weaker US guarantees: ${u} a year (from those scenarios).`,
  treeYear: 'Year', treeAnnual: 'Risk in that year', treeCum: 'Cumulative',
  treeBranches: 'Scenario branches', treeBranch: 'Branch', treeWeight: 'Branch probability', treeP5: 'Within 5 years', treeP10: 'Within 10 years',
  ukraine: { war: 'War in Ukraine continues all 10 years', cease_early: 'Ceasefire within 2 years', cease_late: 'Ceasefire in 2–10 years' } as Record<string, string>,
  us: { us_firm: 'US guarantees hold', us_weak: 'US guarantees weaken' } as Record<string, string>,
  deescalation: 'De-escalation scenario: a high probability is good news.',
  componentsTitle: 'What the probability is made of',
  componentsLead: 'Each source is shown separately. The result is a weighted average of the sources, then adjusted by the indicators. The range shows the spread between sources.',
  colSource: 'Source',
  colAnnual: 'Per year',
  colRange: 'Range',
  colWeight: 'Weight',
  kind: { history: 'Conflict history of the sides (UCDP/PRIO)', expert: 'GeoIntel expert estimate before the signs', market: 'Prediction market (Polymarket)', official: 'Official intelligence judgement (wording scale)', community: 'Forecasting community (Metaculus)', panel: 'GeoIntel expert questionnaire' },
  communityOff: 'Metaculus is not connected (token needed), so this source is not used.',
  communityNone: 'No matching Metaculus question running 4+ months was found.',
  combo: 'Signs from three or more preparation groups are active, adding a further × 1.5.',
  inCountries: 'where',
  factor: (x: string) => `Indicator adjustment: odds × ${x}`,
  pooled: 'Interim result',
  finalNote: (x: string) => `The final one-year figure is at the top of the page: ${x}. It also counts known dates (elections, court rulings, ends of truces) and the fading effect of today's signs.`,
  marketNone: 'No matching prediction market running at least 4 months was found, so this source is not used (near-term markets appear among the indicators).',
  marketOff: 'Prediction markets were unavailable today, so this source is not used.',
  candidates: 'Markets found (for checking)',
  inverse: 'inverse question, scenario probability',
  indicatorsTitle: 'Escalation and de-escalation indicators',
  indicatorsLead: 'Signs that shift the estimate, with the factor by which each changes the odds. More on the Signals page.',
  dir: { 1: 'escalation', 0: 'neutral', [-1]: 'de-escalation' } as Record<number, string>,
  warningsTitle: 'Official assessments and events',
  affectedTitle: 'Who it affects and why',
  affectedLead: 'Country roles: parties, the front line (borders, troops, logistics), allies with obligations and economically exposed countries.',
  role: { party: 'Party', frontline: 'Front line', ally: 'Ally with obligations', economic: 'Economic effects' },
  uncalibrated: 'Scenario estimates are not calibrated: precedents are few and accuracy cannot yet be checked against history. Use them to compare scenarios and track shifts, not as exact forecasts.',
  confidence: { low: 'low', medium: 'medium' },
  confidenceLabel: 'Confidence',
  inCountryTitle: 'Scenarios that involve this country',
  inCountryLead: 'The country\'s role in each scenario and the scenario\'s probability.',
  inCountryNone: 'No scenario in the catalogue involves this country directly yet.',
  openScenario: 'Open scenario',
  perYear: 'per year',
  in5y: 'in 5 years',
  linksTitle: 'Links and impact chains',
  linksLead: 'If something happens in this country, which links carry it to other countries and what happens there. Links: borders, alliances, trade, refugees and migration routes.',
  chainEvent: { conflict: 'Armed conflict', political: 'Political crisis', economic: 'Economic crisis', disaster: 'Natural disaster', migration: 'Migration surge' },
  linkKind: { border: 'border', bloc: 'alliance', market: 'export market', supplier: 'supplier', diaspora: 'refugees', route: 'route' },
  ifEvent: (event: string, country: string) => `If ${country} has ${/^[aeiou]/i.test(event) ? 'an' : 'a'} ${event.toLowerCase()}`,
  consequences: 'What happens',
  blocRest: (n: number, e: string) => `${n} more linked only through a shared alliance: ${e}.`,
  noLinks: 'No link data for this country yet.',
  tradeNote: (year: string) => `Trade: UN Comtrade${year ? ', ' + year : ''}; imports from partners' reported exports (mirror data).`,
  migrationTitle: 'Migration and refugees',
  hosted: 'Hosts refugees and asylum seekers',
  perThousand: (v: string) => `${v} per 1,000 residents`,
  abroad: 'Refugees and asylum seekers from the country abroad',
  idps: 'Internally displaced',
  fromWhere: 'From',
  whereTo: 'Where they are',
  asylumEu: 'First-time asylum applications (Eurostat), last 12 months',
  vsPrev: (v: string) => `${v} vs the previous 12 months`,
  routesHere: 'Migration routes',
  routeFrom: 'from here',
  routeTo: 'to here',
  unhcrNote: (year: string) => `UNHCR, end of ${year}: refugees, asylum seekers and others in need of international protection.`,
  migrationNone: 'No UNHCR data for this country.',
  migPageTitle: 'Migration',
  migPageLead: 'Where refugees and asylum seekers live, where they come from, how asylum applications in Europe are changing and which routes people take.',
  migMapHosted: 'Hosting (per 1,000 residents)',
  migMapAbroad: 'Left the country (per 1,000 residents)',
  migLegend: 'Per 1,000 residents',
  migNoData: 'No data',
  euTableTitle: 'Asylum applications in Europe',
  euTableLead: 'First-time applications in the last 12 months and the change from the previous 12 (Eurostat, monthly).',
  colCountry: 'Country',
  colLast12: 'Last 12 months',
  colChange: 'Change',
  colTrend: '24 months',
  routesTitle: 'Main irregular migration routes',
  routesLead: 'Routes as named by Frontex and US border agencies. They are "from – to" links without volumes.',
  topHosts: 'Largest hosts',
  topOrigins: 'Largest origins',
  milexTitle: 'Military spending',
  milexNote: (y: number, d: string) => `% of GDP, ${y}; 5-year change: ${d} pp (SIPRI)`,
  loading: 'Loading…',
  unavailable: 'Not published yet. It will appear after the next daily update.',
};
const dicts: Record<Lang, Dict> = { ru, en };
export const vt = (lang: Lang) => dicts[lang];

const ROLE_ORDER: ScenarioRole[] = ['party', 'frontline', 'ally', 'economic'];
const ROLE_CLASS: Record<ScenarioRole, string> = { party: 'role-party', frontline: 'role-frontline', ally: 'role-ally', economic: 'role-economic' };
export const roleClass = (role: ScenarioRole) => ROLE_CLASS[role];
const num = (v: number, lang: Lang, digits = 1) => v.toFixed(digits).replace('.', lang === 'ru' ? ',' : '.');
const signed = (v: number, lang: Lang) => (v > 0 ? '+' : v < 0 ? '−' : '') + num(Math.abs(v), lang);
const title = (s: Scenario, lang: Lang) => (lang === 'ru' ? s.title_ru : s.title_en);
const probClass = (s: Scenario, p: number) => (s.polarity < 0 ? 'good' : band(p));

const bar = (v: { p?: number; low: number; high: number }, cls: string, ticks = false) => probabilityScale(v, { tone: cls, ticks });
const probability = (ctx: ViewContext, s: Scenario, v: Probability, size: 'lg' | 'sm' = 'sm') =>
  `<div class="value value-${size}"><span class="num">${ctx.pct(v.p)}</span>${bar(v, probClass(s, v.p), size === 'lg')}<span class="range">${ctx.pct(v.low)} – ${ctx.pct(v.high)}</span></div>`;

// Scenario numbers follow the display rule (1.20.0): a word and a range; the exact
// probability only where an outside forecast is matched. Older data keeps the number.
const NOTE = { ru: 'экспертная оценка, не проверена на истории', en: 'expert judgement, not checked against history' };
const scenarioNote = (ctx: ViewContext, s: Scenario) => {
  if (!s.display) return '';
  const n = ctx.esc(ctx.lang === 'ru' ? s.display.note_ru : s.display.note_en) || NOTE[ctx.lang];
  return n.charAt(0).toUpperCase() + n.slice(1) + '.';
};
// Colour by the word (or the exact number where it may be shown), not by a hidden exact value.
const shownClass = (s: Scenario, h: HorizonKey) => {
  if (!s.display?.horizons[h] || s.display.number) return probClass(s, s.horizons[h].p);
  if (s.polarity < 0) return 'good';
  const w = s.display.horizons[h]!.word_en;
  return w === 'likely' ? 'high' : w === 'possible' ? 'elevated' : 'low';
};
function scenarioValue(ctx: ViewContext, s: Scenario, h: HorizonKey, size: 'lg' | 'sm' = 'sm') {
  const v = s.horizons[h];
  if (!s.display?.horizons[h]) return probability(ctx, s, v, size);
  const x = scenarioText(s, h, ctx.lang);
  const d = s.display.horizons[h]!;
  const band = { p: x.exact ? v.p : (d.low + d.high) / 2, low: d.low, high: d.high };
  return `<div class="value value-${size} value-word"><span class="num">${ctx.esc(x.exact ?? x.word)}</span>${bar(x.exact ? band : { low: d.low, high: d.high }, x.exact ? probClass(s, v.p) : shownClass(s, h), size === 'lg')}<span class="range">${x.exact ? ctx.esc(x.word) + ', ' : ''}${x.range}</span></div>`;
}

// Any scenario-derived number in the detail tables: a word (and a rounded range) unless the
// scenario may show exact numbers. Outside forecasts (markets, Metaculus) keep their own numbers.
const sv = (ctx: ViewContext, s: Scenario, p: number) => (scenarioHidesNumber(s) ? scenarioWord(p, ctx.lang) : ctx.pct(p));
const sr = (ctx: ViewContext, s: Scenario, low: number, high: number) => (scenarioHidesNumber(s) ? roundRange(low, high) : `${ctx.pct(low)} – ${ctx.pct(high)}`);
const OUTSIDE = new Set(['market', 'community']);
// The expert prior's prose carries its own number ("Оценка GeoIntel: около 3% в год"): as a word
// where the scenario shows no exact numbers. Ranges and outside sources in the prose stay.
function detailText(s: Scenario, text: string, lang: Lang) {
  if (!scenarioHidesNumber(s)) return text;
  const word = (x: string) => scenarioWord(parseFloat(x.replace(',', '.')) / 100, lang);
  return text.replace(/(Оценка GeoIntel: )около ([\d.,]+)% в год/g, (_m, head: string, x: string) => head + word(x))
    .replace(/(GeoIntel judgement: )about ([\d.,]+)% a year/g, (_m, head: string, x: string) => head + word(x));
}

/** Country codes in the GDELT and UCDP lines ("RUS–EST: 202 события") as names. */
const codesToNames = (ctx: ViewContext, text: string) => text.replace(/\b[A-Z]{3}\b/g, (code) => ctx.name(code));
const isoNames = (ctx: ViewContext, text: string, source: string) => (/^(GDELT|UCDP)/.test(source) ? codesToNames(ctx, text) : text);

const arrow = (d: number) => (d > 0 ? '▲' : d < 0 ? '▼' : '•');

/** The catalogue: one research card per scenario with its word, range and the range drawn on 0–100%. */
export function scenarioTabs(ctx: ViewContext, file: ScenarioFile, current: string) {
  const d = vt(ctx.lang);
  return `<div class="scenario-tabs" id="scenario-list" role="tablist" aria-label="${d.scenariosTitle}">${shownScenarios(file).map((s) => {
    const x = scenarioText(s, '1y', ctx.lang);
    const v = s.display?.horizons['1y'] ?? s.horizons['1y'];
    return `<button type="button" role="tab" data-scenario="${s.key}" aria-selected="${s.key === current}">
      <span class="sc-title">${ctx.esc(title(s, ctx.lang))}</span><b class="${x.exact ? '' : 'is-word'}">${ctx.esc(x.exact ?? x.word)}</b>
      <span class="sc-range" aria-hidden="true"><i class="${shownClass(s, '1y')}" style="left:${v.low * 100}%;width:${Math.max((v.high - v.low) * 100, 1)}%"></i></span>
      <small>${d.perYear}${x.word ? `, ${x.exact ? `${ctx.esc(x.word)}, ` : ''}${x.range}` : ''}</small></button>`;
  }).join('')}</div>`;
}

const INDICATORS_SHOWN = 10;

export function scenarioDetail(ctx: ViewContext, s: Scenario, horizonLabels: Record<HorizonKey, string>) {
  const d = vt(ctx.lang);
  const { esc, lang } = ctx;
  const horizons = (Object.keys(horizonLabels) as HorizonKey[]).map((h) =>
    `<div${h === '1y' ? ' class="is-main"' : ''}><span class="h-label">${esc(horizonLabels[h])}</span>${scenarioValue(ctx, s, h, 'lg')}</div>`).join('');
  const rows = s.components.map((c) => `<tr class="main-row"><th scope="row">${esc(d.kind[c.kind])}</th>
      <td class="numcell">${OUTSIDE.has(c.kind) ? ctx.pct(c.annual) : sv(ctx, s, c.annual)}</td><td class="numcell">${OUTSIDE.has(c.kind) ? `${ctx.pct(c.low)} – ${ctx.pct(c.high)}` : sr(ctx, s, c.low, c.high)}</td><td class="numcell">${num(c.weight, lang)}</td></tr>
      <tr class="detail-row"><td colspan="4" class="detail">${esc(detailText(s, lang === 'ru' ? c.detail_ru : c.detail_en, lang))}${c.url ? ` <a href="${esc(c.url)}" rel="noreferrer">${lang === 'ru' ? 'источник' : 'source'}</a>` : ''}</td></tr>`).join('');
  const communityRow = s.community_status === 'matched' ? '' : `<tr class="main-row muted-row"><th scope="row">${esc(d.kind.community)}</th><td colspan="3">${s.community_status === 'no_match' ? d.communityNone : d.communityOff}</td></tr>`;
  const marketRow = s.market_status === 'matched' ? '' : `<tr class="main-row muted-row"><th scope="row">${esc(d.kind.market)}</th><td colspan="3">${s.market_status === 'unavailable' ? d.marketOff : d.marketNone}</td></tr>`;
  const indicators = s.indicators.map((i) => `<li class="ind dir-${i.direction > 0 ? 'up' : i.direction < 0 ? 'down' : 'flat'}">
      <span class="ind-arrow" aria-label="${esc(d.dir[i.direction])}">${i.lr && i.lr !== 1 ? '×' + num(i.lr, lang, i.lr >= 10 ? 0 : 2).replace(/[,.]00$/, '') : arrow(i.direction)}</span>
      <span class="ind-label">${esc(lang === 'ru' ? i.label_ru : i.label_en)}</span>
      <span class="ind-value">${esc(isoNames(ctx, signValue((lang === 'ru' ? i.value_ru : i.value_en) ?? i.value, lang), i.source))}${i.countries?.length ? ` <span class="muted-text">(${d.inCountries}: ${i.countries.map((c) => esc(ctx.name(c))).join(', ')})</span>` : ''}${i.url ? ` <a href="${esc(i.url)}" rel="noreferrer">${lang === 'ru' ? 'источник' : 'source'}</a>` : ''}</span><span class="ind-source">${esc(sourceText(i.source, lang))}</span></li>`);
  const warnings = s.warnings.map((w) => `<li><time>${esc(dayText(w.date, lang))}</time><div><p>${esc(lang === 'ru' ? w.summary_ru : w.summary_en)}</p>
      <a href="${esc(w.url)}" rel="noreferrer">${esc(w.source)}</a></div></li>`).join('');
  const affected = ROLE_ORDER.map((role) => {
    const items = s.affected.filter((a) => a.role === role);
    if (!items.length) return '';
    const byReason = new Map<string, string[]>();
    for (const a of items) {
      const reason = lang === 'ru' ? a.reason_ru : a.reason_en;
      byReason.set(reason, [...(byReason.get(reason) ?? []), a.iso3]);
    }
    return `<div class="role-group"><h4><i class="${roleClass(role)}"></i>${esc(d.role[role])}</h4><ul>${[...byReason].map(([reason, codes]) =>
      `<li><span class="role-countries">${codes.map((c) => `<button type="button" class="link" data-select="${c}">${esc(ctx.name(c))}</button>`).join(', ')}</span><span class="muted-text">${esc(reason)}</span></li>`).join('')}</ul></div>`;
  }).join('');
  const candidates = s.market_candidates.length ? `<details><summary>${d.candidates}</summary><ul class="candidates">${s.market_candidates.map((m) =>
    `<li><a href="https://polymarket.com/event/${esc(m.slug)}" rel="noreferrer" lang="en">${esc(m.question)}</a> — ${m.inverse ? d.inverse + ' ' : ''}${ctx.pct(m.p)}, ${lang === 'ru' ? 'до' : 'until'} ${esc(dayText(m.end, lang))}</li>`).join('')}</ul></details>` : '';
  const tree = s.tree ? treeSection(ctx, s) : '';
  const alert = s.alert ? alertCard(scenarioHidesNumber(s) ? { ...s.alert, p1m: null } : s.alert, lang, ctx.pct, esc) : '';
  const extra = ladderSection(ctx, s) + profileSection(ctx, s) + networkSection(ctx, s);
  const rest = indicators.length - INDICATORS_SHOWN;
  return `<article class="scenario" id="scenario-detail" tabindex="-1">
    <header class="scenario-head"><div><p class="crumbs"><a href="#scenarios" data-jump="scenario-list">${d.allScenarios}</a></p><h2>${esc(title(s, lang))}</h2>
      ${s.display ? `<p class="expert-note">${scenarioNote(ctx, s)}</p>` : ''}<p class="muted-text">${d.confidenceLabel}: ${d.confidence[s.confidence]}.${s.polarity < 0 ? ' ' + d.deescalation : ''}</p></div>
      <details open><summary>${d.definition}</summary><p>${esc(lang === 'ru' ? s.event_ru : s.event_en)}</p>${s.resolution ? `<p><b>${lang === 'ru' ? 'Кто решает, сбылось ли' : 'Who decides whether it happened'}:</b> ${esc(lang === 'ru' ? s.resolution.source_ru : s.resolution.source_en)}</p><p><b>${lang === 'ru' ? 'Окно проверки' : 'Resolution window'}:</b> ${Object.entries(s.resolution.window).map(([h, w]) => `${esc(horizonLabels[h as HorizonKey] ?? h)} — ${lang === 'ru' ? 'до' : 'until'} ${esc(dayText(w.to, lang))}`).join('; ')}</p>` : ''}</details></header>
    <div class="horizon-grid is-table">${horizons}</div>
    <div class="report"><nav class="section-nav" aria-label="${lang === 'ru' ? 'На этой странице' : 'On this page'}"></nav><div class="report-body">
      <section class="sub-section" id="sc-parts"><h3>${d.componentsTitle}</h3><p class="muted-text">${d.componentsLead}</p>
        <div class="table-wrap"><table class="table comp stack"><thead><tr><th>${d.colSource}</th><th>${d.colAnnual}</th><th>${d.colRange}</th><th>${d.colWeight}</th></tr></thead>
        <tbody>${rows}${marketRow}${communityRow}<tr class="main-row pooled"><th scope="row">${d.pooled}</th><td class="numcell">${sv(ctx, s, s.annual.p)}</td><td class="numcell">${sr(ctx, s, s.annual.low, s.annual.high)}</td><td></td></tr>
        <tr class="detail-row"><td colspan="4" class="detail">${esc(d.factor(num(s.indicator_factor, lang, 2)))}.${s.profile?.length ? ` ${esc(d.finalNote(scenarioText(s, '1y', lang).text))}` : ''}</td></tr></tbody></table></div>${candidates}</section>
      <section class="sub-section" id="sc-signs"><h3>${d.indicatorsTitle}</h3><p class="muted-text">${d.indicatorsLead}</p><ul class="indicators">${indicators.slice(0, INDICATORS_SHOWN).join('')}</ul>
        ${rest > 0 ? `<details class="more-signs"><summary>${d.moreIndicators(rest)}</summary><ul class="indicators">${indicators.slice(INDICATORS_SHOWN).join('')}</ul></details>` : ''}${s.sign_combo ? `<p class="muted-text small">${d.combo}</p>` : ''}</section>
      ${warnings ? `<section class="sub-section" id="sc-warnings"><h3>${d.warningsTitle}</h3><ul class="warnings">${warnings}</ul></section>` : ''}
      ${alert}${tree}${extra}
      <section class="sub-section" id="sc-affected"><h3>${d.affectedTitle}</h3><p class="muted-text">${d.affectedLead}</p>
        <div class="affected-layout"><div class="map-stage scenario-map" id="scenario-map"><svg viewBox="0 0 900 440" role="img" tabindex="0" aria-label="${esc(d.affectedTitle)}"><g></g></svg>
          <div class="tooltip" hidden></div>
          ${mapControls(ctx.lang)}</div>
        <div class="legend">${ROLE_ORDER.map((r) => `<span class="legend-key"><i class="${roleClass(r)}"></i>${esc(d.role[r])}</span>`).join('')}</div>
        <div class="roles">${affected}</div></div></section>
      <p class="caveat">${d.uncalibrated}</p></div></div>
  </article>`;
}

const LADDER = {
  ru: { title: 'Стадия подготовки', lead: 'Нападению обычно предшествуют стадии. Чем выше стадия, тем ближе событие.', stages: ['Признаков подготовки нет', 'Войска, техника, риторика, кибератаки', 'Мобилизация, логистика, отмена отпусков', 'Последние признаки: эвакуация посольств, закрытие неба, госпитали'] },
  en: { title: 'Stage of preparation', lead: 'An attack is usually preceded by stages. The higher the stage, the closer the event.', stages: ['No signs of preparation', 'Troops, equipment, rhetoric, cyberattacks', 'Mobilisation, logistics, leave cancelled', 'Last signs: embassy evacuations, airspace closures, hospitals'] },
};
const PROFILE = {
  ru: { title: 'Риск по месяцам', lead: 'Риск не делится поровну по месяцам: сегодняшние признаки сильнее всего говорят о ближайших неделях, а известные даты (решения судов, окончание перемирий, распутица) поднимают или опускают отдельные месяцы.', month: 'Месяц', p: 'Вероятность', relative: 'Риск относительно других месяцев', why: 'Почему' },
  en: { title: 'Risk by month', lead: "Risk is not split evenly across months: today's signs say most about the coming weeks, and known dates (court rulings, truce deadlines, mud season) raise or lower particular months.", month: 'Month', p: 'Probability', relative: 'Risk compared with other months', why: 'Why' },
};
const NETWORK = {
  ru: { title: 'Кого ещё затронет: сеть связей', lead: 'Если сценарий произойдёт: вероятность военного участия других стран (по договорам об обороне, базам на их территории и положению на передовой) и экономический удар (торговля со сторонами, энергия; второй круг — торговля со странами, которых сильно задело). Правило GeoIntel, а не прогноз решений правительств.', country: 'Страна', involve: 'Военное участие', econ: 'Экономический удар', why: 'Почему', ring2: 'второй круг' },
  en: { title: 'Who else is affected: the network', lead: "If the scenario happens: the chance of other countries' military involvement (defence treaties, bases on their soil, front-line position) and the economic hit (trade with the parties, energy; second ring: trade with countries hit hard). A GeoIntel rule of thumb, not a forecast of governments' decisions.", country: 'Country', involve: 'Military involvement', econ: 'Economic hit', why: 'Why', ring2: 'second ring' },
};

function ladderSection(ctx: ViewContext, s: Scenario) {
  if (s.stage === undefined || s.polarity < 0) return '';
  const d = LADDER[ctx.lang];
  return `<section class="sub-section" id="sc-stage"><h3>${d.title}</h3><p class="muted-text">${d.lead}</p>
    ${stageSteps(d.stages, s.stage, { now: ctx.lang === 'ru' ? 'сейчас' : 'now' })}</section>`;
}

function profileSection(ctx: ViewContext, s: Scenario) {
  if (!s.profile?.length) return '';
  const d = PROFILE[ctx.lang];
  const top = Math.max(...s.profile.map((r) => r.p), 1e-6);
  const hide = scenarioHidesNumber(s);
  const rows = s.profile.map((r) => `<tr><th scope="row">${ctx.esc(dayText(r.month, ctx.lang, true))}</th><td><span class="tree-bar" style="width:${Math.round((r.p / top) * 60)}%"></span>${hide ? '' : ctx.pct(r.p)}</td>
    <td class="muted-text">${ctx.esc((ctx.lang === 'ru' ? r.why_ru : r.why_en).join('; '))}</td></tr>`).join('');
  return `<section class="sub-section tree" id="scenario-profile"><h3>${d.title}</h3><p class="muted-text">${d.lead}</p>
    <div class="table-wrap"><table class="table"><thead><tr><th>${d.month}</th><th>${hide ? d.relative : d.p}</th><th>${d.why}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

// The economic hit is an exposure score (trade shares plus role weights), not a chance, so it
// gets a strength word rather than the probability words used for scenarios.
function econWord(lang: 'ru' | 'en', x: number) {
  const words = lang === 'ru' ? ['слабый', 'заметный', 'сильный'] : ['weak', 'noticeable', 'strong'];
  return words[x < 0.1 ? 0 : x < 0.3 ? 1 : 2];
}

function networkSection(ctx: ViewContext, s: Scenario) {
  if (!s.network?.length) return '';
  const d = NETWORK[ctx.lang];
  const rows = s.network.slice(0, 20).map((n) => `<tr><th scope="row"><button type="button" class="link" data-select="${n.iso3}">${ctx.esc(ctx.name(n.iso3))}</button>${n.ring === 2 ? ` <span class="muted-text small">(${d.ring2})</span>` : ''}</th>
    <td class="numcell">${n.involve ? sv(ctx, s, n.involve) : '—'}</td><td class="numcell">${n.econ ? econWord(ctx.lang, n.econ) : '—'}</td>
    <td class="muted-text small">${ctx.esc(codesToNames(ctx, (ctx.lang === 'ru' ? n.why_ru : n.why_en).join(' · ')))}</td></tr>`).join('');
  return `<section class="sub-section" id="scenario-network"><h3>${d.title}</h3><p class="muted-text">${d.lead}</p>
    <div class="table-wrap"><table class="table stack"><thead><tr><th>${d.country}</th><th>${d.involve}</th><th>${d.econ}</th><th>${d.why}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function treeSection(ctx: ViewContext, s: Scenario) {
  const d = vt(ctx.lang);
  const t = s.tree!;
  const start = new Date().getFullYear();
  const top = Math.max(...t.yearly.map((y) => y.annual), 1e-6);
  const years = t.yearly.map((y) => `<tr><th scope="row">${start + y.year - 1}</th>
    <td><span class="tree-bar" style="width:${Math.round((y.annual / top) * 60)}%"></span>${sv(ctx, s, y.annual)}</td><td class="numcell">${sv(ctx, s, y.cumulative)}</td></tr>`).join('');
  const branches = [...t.branches].sort((a, b) => b.weight - a.weight).map((b) => `<tr><th scope="row">${ctx.esc(d.ukraine[b.ukraine])}; ${ctx.esc(d.us[b.us])}</th>
    <td class="numcell">${sv(ctx, s, b.weight)}</td><td class="numcell">${sv(ctx, s, b.p5y)}</td><td class="numcell">${sv(ctx, s, b.p10y)}</td></tr>`).join('');
  return `<section class="sub-section tree" id="scenario-tree"><h3>${d.treeTitle}</h3>
    <p class="muted-text">${ctx.esc(ctx.lang === 'ru' ? t.basis_ru : t.basis_en)}</p>
    <p class="muted-text">${ctx.esc(d.treeInputs(sv(ctx, s, t.inputs.annual_now), sv(ctx, s, t.inputs.annual_base ?? t.inputs.annual_now), sv(ctx, s, t.inputs.ceasefire_annual), sv(ctx, s, t.inputs.us_weak_annual)))}</p>
    ${branchTree(t.branches.map((b) => ({ path: [d.ukraine[b.ukraine], d.us[b.us]], weight: b.weight, ends: [sv(ctx, s, b.p5y), sv(ctx, s, b.p10y)] })), { root: title(s, ctx.lang), label: d.treeBranches, ends: [d.treeP5, d.treeP10], weight: (w) => sv(ctx, s, w) })}
    <div class="scenario-cols"><div class="table-wrap"><table class="table"><thead><tr><th>${d.treeYear}</th><th>${d.treeAnnual}</th><th>${d.treeCum}</th></tr></thead><tbody>${years}</tbody></table></div>
    <div class="table-wrap"><table class="table stack"><caption>${d.treeBranches}</caption><thead><tr><th>${d.treeBranch}</th><th>${d.treeWeight}</th><th>${d.treeP5}</th><th>${d.treeP10}</th></tr></thead><tbody>${branches}</tbody></table></div></div>
    ${t.sensitivity?.length ? `<div class="table-wrap"><table class="table"><caption>${ctx.lang === 'ru' ? 'Насколько результат зависит от допущений (каждое меняется отдельно, от низкого к высокому значению)' : 'How much the result depends on assumptions (each varied alone, low to high)'}</caption>
      <thead><tr><th>${ctx.lang === 'ru' ? 'Допущение' : 'Assumption'}</th><th>${d.treeP5}</th><th>${d.treeP10}</th></tr></thead><tbody>${t.sensitivity.map((r) => `<tr><th scope="row">${ctx.esc(ctx.lang === 'ru' ? r.label_ru : r.label_en)}</th><td class="numcell">${sr(ctx, s, r.p5y[0], r.p5y[1])}</td><td class="numcell">${sr(ctx, s, r.p10y[0], r.p10y[1])}</td></tr>`).join('')}</tbody></table>
      <p class="muted-text small">${ctx.lang === 'ru' ? 'Диапазоны на 5 и 10 лет на этой странице включают эти разбросы. Горизонты 5 и 10 лет — сценарная оценка: проверить её в обозримый срок нельзя.' : 'The 5- and 10-year ranges on this page include these spreads. The 5- and 10-year horizons are a scenario estimate that cannot be checked any time soon.'}</p></div>` : ''}</section>`;
}

/** All scenarios on one scale. An exact mark only where the site may show the number. */
function compareSection(ctx: ViewContext, list: Scenario[], current: string) {
  if (list.length < 2) return '';
  const ru = ctx.lang === 'ru', d = vt(ctx.lang);
  const horizons = ['1y', '5y'] as const;
  const cell = (s: Scenario, h: HorizonKey) => {
    const x = scenarioText(s, h, ctx.lang), v = s.display?.horizons[h] ?? s.horizons[h];
    // Colour by the word in every row, or the same word would come in two colours.
    const tone = s.polarity < 0 ? 'good' : !x.word ? probClass(s, s.horizons[h].p) : { unlikely: 'low', possible: 'elevated' }[s.display!.horizons[h]!.word_en] ?? 'high';
    return { low: v.low, high: v.high, p: x.exact ? s.horizons[h].p : undefined, tone, text: x.word ? x.text : `${x.exact} (${x.range})` };
  };
  // Order by the middle of the range the reader sees, never by a number that is not shown.
  const middle = (s: Scenario) => { const c = cell(s, '1y'); return c.p ?? (c.low + c.high) / 2; };
  const rows = [...list].sort((a, b) => middle(b) - middle(a)).map((s) => ({ title: title(s, ctx.lang), href: `#scenarios/${s.key}`, current: s.key === current,
    note: s.polarity < 0 ? (ru ? 'хорошая новость, если сбудется' : 'good news if it happens') : undefined, cells: horizons.map((h) => cell(s, h)) }));
  return `<section class="section" id="scenario-compare"><div class="section-head"><h2>${ru ? 'Все сценарии на одной шкале' : 'All scenarios on one scale'}</h2>
    <p>${ru ? 'Полоса — диапазон оценки. Точка стоит только там, где число можно показать; в остальных случаях есть слово и диапазон.' : 'The bar is the range of the estimate. A mark appears only where the number may be shown; elsewhere there is a word and a range.'}</p></div>
    ${compareTable(rows, { first: ru ? 'Сценарий' : 'Scenario', columns: [d.perYear, d.in5y].map((x) => x.charAt(0).toUpperCase() + x.slice(1)), label: ru ? 'Все сценарии на одной шкале' : 'All scenarios on one scale' })}</section>`;
}

export function scenariosPage(ctx: ViewContext, file: ScenarioFile | undefined, current: string, horizonLabels: Record<HorizonKey, string>) {
  const d = vt(ctx.lang);
  const page = (answer = '') => `<section class="page-head"><h1>${d.scenariosTitle}</h1>${answer ? `<p class="page-answer">${answer}</p>` : ''}<p>${d.scenariosLead}</p></section>`;
  const head = page();
  if (!file) return head + `<div class="notice" role="status"><strong>${d.unavailable}</strong></div>`;
  const list = shownScenarios(file);
  const s = list.find((x) => x.key === current) ?? list[0];
  if (!s) return head + `<div class="notice" role="status"><strong>${d.unavailable}</strong></div>`;
  // The conclusion counts the words the cards show ("вероятно" for the next year), nothing new.
  const likely = list.filter((x) => x.display?.horizons['1y']?.word_en === 'likely').length;
  const worded = list.every((x) => x.display?.horizons['1y']);
  return page(worded ? d.scenariosAnswer(likely, list.length) : '') + scenarioTabs(ctx, file, s.key) + scenarioDetail(ctx, s, horizonLabels) + compareSection(ctx, list, s.key);
}

export function countryScenarios(ctx: ViewContext, file: ScenarioFile | undefined, iso3: string) {
  const d = vt(ctx.lang);
  const head = `<div class="section-head"><h2>${d.inCountryTitle}</h2><p>${d.inCountryLead}</p></div>`;
  if (!file) return head + `<p class="muted-text">${d.unavailable}</p>`;
  const items = shownScenarios(file).flatMap((s) => s.affected.filter((a) => a.iso3 === iso3).map((a) => ({ s, a })));
  if (!items.length) return head + `<p class="muted-text">${d.inCountryNone}</p>`;
  items.sort((x, y) => ROLE_ORDER.indexOf(x.a.role) - ROLE_ORDER.indexOf(y.a.role) || y.s.horizons['1y'].p - x.s.horizons['1y'].p);
  // The same note on every card is said once, above them.
  const notes = new Set(items.map(({ s }) => (s.display ? scenarioNote(ctx, s) : '')));
  const oneNote = notes.size === 1 ? [...notes][0] : '';
  return head.replace('</p></div>', `${oneNote ? ` ${oneNote}` : ''}</p></div>`) + `<div class="sc-cards">${items.map(({ s, a }) => `<article class="sc-card">
      <h3>${ctx.esc(title(s, ctx.lang))}</h3>
      <p class="role-badge"><i class="${roleClass(a.role)}"></i>${ctx.esc(d.role[a.role])}</p>
      <p>${ctx.esc(ctx.lang === 'ru' ? a.reason_ru : a.reason_en)}</p>
      <div class="sc-probs">${(['1y', '5y'] as const).map((h) => { const x = scenarioText(s, h, ctx.lang); return `<span><b class="${h === '1y' ? shownClass(s, '1y') + '-text' : ''}">${ctx.esc(x.exact ?? x.word)}</b> ${h === '1y' ? d.perYear : d.in5y}${x.word ? ` <small>${x.range}</small>` : ''}</span>`; }).join('')}</div>
      ${s.display && !oneNote ? `<p class="muted-text small">${scenarioNote(ctx, s)}</p>` : ''}
      <a class="link" href="#scenarios/${s.key}" data-scenario="${s.key}">${d.openScenario}</a></article>`).join('')}</div>`;
}

// ---------------------------------------------------------------------------- links graph

const KIND_ORDER: LinkKind[] = ['border', 'bloc', 'market', 'supplier', 'diaspora', 'route'];

export function linksSection(
  ctx: ViewContext, iso3: string, event: ChainEvent, neighbours: string[], data: LinksFile | undefined,
) {
  const d = vt(ctx.lang);
  const { esc, lang } = ctx;
  const switcher = `<div class="segmented wrap" role="group" aria-label="${esc(d.linksTitle)}">${CHAIN_EVENTS.map((e) =>
    `<button type="button" data-chain="${e}" aria-pressed="${e === event}">${esc(d.chainEvent[e])}</button>`).join('')}</div>`;
  const head = `<div class="section-head"><h2>${d.linksTitle}</h2><p>${d.linksLead}</p></div>${switcher}`;
  const all = linksOf(iso3, event, neighbours, data, ctx.name);
  if (!all.length) return head + `<p class="muted-text">${d.noLinks}</p>`;
  // Alliance-only ties are many and alike: show direct ties first and summarise the rest.
  const direct = all.filter((l) => l.reasons.some((r) => r.kind !== 'bloc'));
  const blocOnly = all.filter((l) => l.reasons.every((r) => r.kind === 'bloc'));
  const links = [...direct, ...blocOnly.slice(0, Math.max(0, 6 - direct.length))].slice(0, 14);
  const rest = blocOnly.slice(Math.max(0, 6 - direct.length));
  const restLine = rest.length ? `<p class="muted-text small">${esc(d.blocRest(rest.length, effect(event, 'bloc', lang)))}</p>` : '';
  const list = links.map((link) => {
    const kinds = [...new Set(link.reasons.map((r) => r.kind))];
    return `<li><button type="button" class="link" data-select="${link.iso3}">${esc(ctx.name(link.iso3))}</button>
      <span class="chips">${link.reasons.slice(0, 3).map((r) => `<span class="chip k-${r.kind}" title="${esc(d.linkKind[r.kind])}">${esc(lang === 'ru' ? r.ru : r.en)}</span>`).join('')}</span>
      <p class="effects">→ ${esc(kinds.slice(0, 3).map((k) => effect(event, k, lang)).join('; '))}</p></li>`;
  }).join('');
  const year = data?.countries[iso3]?.trade?.year ?? Object.values(data?.countries ?? {}).find((c) => c.trade?.year)?.trade?.year;
  return head + `<div class="links-layout">${graph(ctx, iso3, links)}
    <div><h3 class="sub">${esc(d.ifEvent(d.chainEvent[event], ctx.name(iso3)))}</h3><ul class="link-list">${list}</ul>${restLine}
    <p class="muted-text small">${esc(d.tradeNote(year ? String(year) : ''))}</p></div></div>
    <div class="legend">${KIND_ORDER.map((k) => `<span class="legend-key"><i class="k-${k}"></i>${esc(d.linkKind[k])}</span>`).join('')}</div>`;
}

function graph(ctx: ViewContext, iso3: string, links: CountryLink[]) {
  const w = 720, h = 440, cx = w / 2, cy = h / 2; // wide enough for the longest names on both sides
  const max = Math.max(...links.map((l) => l.score));
  const nodes = links.map((link, i) => {
    const angle = (i / links.length) * Math.PI * 2 - Math.PI / 2;
    const r = 120 + (1 - link.score / max) * 70;
    return { link, x: cx + Math.cos(angle) * r * 1.15, y: cy + Math.sin(angle) * r * 0.92, size: 10 + (link.score / max) * 12 };
  });
  const edges = nodes.map((n) => `<line x1="${cx}" y1="${cy}" x2="${n.x.toFixed(1)}" y2="${n.y.toFixed(1)}" class="edge k-${n.link.reasons[0].kind}" stroke-width="${(1 + (n.link.score / max) * 5).toFixed(1)}"/>`).join('');
  const dots = nodes.map((n) => {
    const name = ctx.esc(ctx.name(n.link.iso3));
    const anchor = n.x < cx - 10 ? 'end' : n.x > cx + 10 ? 'start' : 'middle';
    const dx = anchor === 'end' ? -(n.size + 5) : anchor === 'start' ? n.size + 5 : 0;
    const dy = anchor === 'middle' ? (n.y < cy ? -(n.size + 6) : n.size + 14) : 4;
    return `<g class="node" data-select="${n.link.iso3}" tabindex="0" role="button" aria-label="${name}">
      <circle cx="${n.x.toFixed(1)}" cy="${n.y.toFixed(1)}" r="${n.size.toFixed(1)}" class="k-${n.link.reasons[0].kind}"/>
      <text x="${(n.x + dx).toFixed(1)}" y="${(n.y + dy).toFixed(1)}" text-anchor="${anchor}">${name}</text></g>`;
  }).join('');
  return `<svg class="link-graph" viewBox="0 0 ${w} ${h}" role="group" aria-label="${ctx.esc(vt(ctx.lang).linksTitle)}">${edges}${dots}
    <circle cx="${cx}" cy="${cy}" r="30" class="center"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="center-label">${ctx.esc(ctx.name(iso3)).slice(0, 14)}</text></svg>`;
}

// ---------------------------------------------------------------------------- migration

function spark(values: number[]) {
  if (values.length < 2) return '';
  const max = Math.max(...values, 1), min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 120).toFixed(1)},${(26 - ((v - min) / (max - min || 1)) * 24).toFixed(1)}`).join(' ');
  return `<svg class="spark small" viewBox="0 0 120 28" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

export function migrationSection(ctx: ViewContext, iso3: string, data: LinksFile | undefined) {
  const d = vt(ctx.lang);
  const { esc, lang } = ctx;
  const head = `<div class="section-head"><h2>${d.migrationTitle}</h2></div>`;
  if (!data) return head + `<p class="muted-text">${d.unavailable}</p>`;
  const entry = data.countries[iso3] ?? {};
  const m = entry.migration;
  const cards: string[] = [];
  const list = (items: { iso3: string; n: number }[] = []) => `<ul class="mig-list">${items.slice(0, 6).map((x) =>
    `<li><button type="button" class="link" data-select="${x.iso3}">${esc(ctx.name(x.iso3))}</button><span>${formatPeople(x.n, lang)}</span></li>`).join('')}</ul>`;
  if (m?.hosted) {
    cards.push(`<article class="ctx"><h3>${d.hosted}</h3><p class="big">${formatPeople(m.hosted, lang)}</p>
      ${m.hosted_per_1000 !== undefined ? `<p class="muted-text small">${d.perThousand(num(m.hosted_per_1000, lang))}</p>` : ''}
      <h4 class="sub">${d.fromWhere}</h4>${list(m.hosted_from)}</article>`);
  }
  if (m?.abroad) {
    cards.push(`<article class="ctx"><h3>${d.abroad}</h3><p class="big">${formatPeople(m.abroad, lang)}</p>
      ${m.abroad_per_1000 !== undefined ? `<p class="muted-text small">${d.perThousand(num(m.abroad_per_1000, lang))}</p>` : ''}
      <h4 class="sub">${d.whereTo}</h4>${list(m.abroad_in)}</article>`);
  }
  if (m?.diaspora) {
    const x = m.diaspora;
    const first = Object.keys(x.series)[0];
    cards.push(`<article class="ctx"><h3>${lang === 'ru' ? 'Уроженцы страны за рубежом' : 'Born here, living abroad'}</h3><p class="big">${formatPeople(x.total, lang)}</p>
      ${x.per_1000 !== undefined ? `<p class="muted-text small">${d.perThousand(num(x.per_1000, lang))}</p>` : ''}
      ${first && first !== String(x.year) ? `<p class="muted-text small">${lang === 'ru' ? `в ${first} году: ` : `in ${first}: `}${formatPeople(x.series[first], lang)}</p>` : ''}
      ${diasporaPeriods(x.series, lang)}
      ${destinationTable(x.destinations, ctx)}
      <h4 class="sub">${d.whereTo}</h4>${list(x.top.map(([iso3, n]) => ({ iso3, n })))}
      <p class="muted-text small">${lang === 'ru' ? `Оценка ООН (UN DESA) на середину ${x.year} года: все эмигранты, не только беженцы. Для многих стран оценка модельная.` : `UN DESA estimate for mid-${x.year}: all emigrants, not only refugees. Modelled for many countries.`}</p></article>`);
  }
  if (m?.irregular) {
    const x = m.irregular;
    const title = lang === 'ru' ? 'Нелегальные мигранты в стране' : 'Irregular migrants in the country';
    let body = '';
    if (x.kind === 'estimate') {
      body = `<p class="big">${formatPeople(x.low!, lang)} – ${formatPeople(x.high!, lang)}</p>
        <p class="muted-text small">${lang === 'ru' ? `Оценка численности, ${esc(x.years ?? '')}. ` : `Population estimate, ${esc(x.years ?? '')}. `}${esc((lang === 'ru' ? x.note_ru : x.note_en) ?? '')}</p>
        <ul class="plain small">${(x.sources ?? []).map(([label, url]) => `<li><a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a></li>`).join('')}</ul>`;
    } else if (x.kind === 'indirect') {
      body = `<p class="big">${formatPeople(x.found!, lang)}</p>
        <p class="muted-text small">${lang === 'ru' ? `Только косвенные данные: столько иностранцев из стран вне ЕС выявлено незаконно находящимися за ${esc(x.year ?? '')} год (Eurostat). Это не численность: один человек может быть выявлен несколько раз, а невыявленные не учтены.` : `Indirect data only: non-EU nationals found illegally present in ${esc(x.year ?? '')} (Eurostat). This is not a population count: one person can be counted more than once and those not found are missing.`}</p>`;
    } else {
      body = `<p class="big muted-text">${lang === 'ru' ? 'Оценок нет' : 'No estimates'}</p><p class="muted-text small">${lang === 'ru' ? 'Надёжных оценок численности или косвенных данных по этой стране мы не нашли. Это не значит, что нелегальных мигрантов нет.' : 'We found no reliable population estimates or indirect data for this country. This does not mean there are none.'}</p>`;
    }
    cards.push(`<article class="ctx"><h3>${title}</h3>${body}</article>`);
  }
  if (m?.policy && m.policy.entries.length) {
    const p = m.policy;
    const dir = (v: number) => v > 0 ? (lang === 'ru' ? 'ужесточение' : 'tightening') : v < 0 ? (lang === 'ru' ? 'смягчение' : 'easing') : (lang === 'ru' ? 'без явного направления' : 'no clear direction');
    cards.push(`<article class="ctx"><h3>${lang === 'ru' ? 'Миграционная политика' : 'Migration policy'}</h3>
      <p>${lang === 'ru' ? `3 месяца: ${dir(p.d90)}; 12 месяцев: ${dir(p.d365)}` : `3 months: ${dir(p.d90)}; 12 months: ${dir(p.d365)}`}</p>
      <ul class="plain small">${p.entries.map((e) => `<li>${esc(dayText(e.date, lang))} · ${e.sign === 'migration_tighten' ? '▲' : '▼'} <a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(lang === 'ru' ? e.summary_ru : e.summary_en)}</a></li>`).join('')}</ul>
      <p class="muted-text small">${lang === 'ru' ? 'Сообщается в СМИ (заголовки, разобранные ИИ); официального подтверждения мы не проверяли.' : 'Reported in the media (headlines classified by AI); not checked against official sources.'}</p></article>`);
  }
  if (m?.idps) cards.push(`<article class="ctx"><h3>${d.idps}</h3><p class="big">${formatPeople(m.idps, lang)}</p></article>`);
  if (m?.asylum_eu) {
    const a = m.asylum_eu;
    cards.push(`<article class="ctx"><h3>${d.asylumEu}</h3><p class="big">${formatPeople(a.last12, lang)}</p>${spark(a.values)}
      ${a.change !== null ? `<p class="muted-text small ${a.change > 0 ? 'up' : 'down'}">${d.vsPrev(signed(a.change * 100, lang) + '%')}</p>` : ''}</article>`);
  }
  if (entry.milex) {
    cards.push(`<article class="ctx"><h3>${d.milexTitle}</h3><p class="big">${num(entry.milex.value, lang)}%</p>${spark(entry.milex.series.map(([, v]) => v))}
      <p class="muted-text small">${d.milexNote(entry.milex.year, entry.milex.change5 === null ? '—' : signed(entry.milex.change5, lang))}</p></article>`);
  }
  const routes = data.routes.filter((r) => r.from.includes(iso3) || r.to.includes(iso3));
  if (routes.length) {
    cards.push(`<article class="ctx"><h3>${d.routesHere}</h3><ul class="plain">${routes.map((r) =>
      `<li><strong>${esc(lang === 'ru' ? r.ru : r.en)}</strong> — ${r.from.includes(iso3) ? d.routeFrom : d.routeTo}</li>`).join('')}</ul></article>`);
  }
  if (!cards.length) return head + `<p class="muted-text">${d.migrationNone}</p>`;
  return head + `<div class="ctx-grid">${cards.join('')}</div>${m?.year ? `<p class="muted-text small">${esc(d.unhcrNote(String(m.year)))}</p>` : ''}`;
}

// Growth of the emigrant stock between UN DESA estimate years, closest to the periods
// before 2014, 2014–2021 and since 2022 (the estimates exist for 2010, 2015, 2020 and 2024).
function diasporaPeriods(series: Record<string, number>, lang: Lang) {
  const at = (y: string) => series[y];
  const pairs: [string, string, string, string][] = [
    ['2010', '2015', 'до и около 2014', 'up to about 2014'],
    ['2015', '2020', '2015–2020', '2015–2020'],
    ['2020', '2024', '2020–2024 (включая 2022)', '2020–2024 (incl. 2022)'],
  ];
  const rows = pairs.filter(([a, b]) => at(a) !== undefined && at(b) !== undefined).map(([a, b, ru, en]) => {
    const d = at(b) - at(a);
    const sign = d >= 0 ? '+' : '−';
    return `<li>${lang === 'ru' ? ru : en}: ${sign}${formatPeople(Math.abs(d), lang)}</li>`;
  });
  if (!rows.length) return '';
  return `<h4 class="sub">${lang === 'ru' ? 'Чистое изменение числа уроженцев страны за рубежом' : 'Net change in the number of natives living abroad'}</h4><ul class="plain small">${rows.join('')}</ul>
    <p class="muted-text small">${lang === 'ru' ? 'Разница между оценками ООН: уехавшие минус вернувшиеся и умершие за рубежом, а не число уехавших за период. При старой эмиграции смертность заметно уменьшает разницу.' : 'Difference between UN estimates: those who left minus those who returned or died abroad, not the number who left in the period. Where emigration is old, deaths shrink the difference noticeably.'}</p>`;
}

function destinationTable(dest: Record<string, Record<string, number>> | undefined, ctx: ViewContext) {
  const { esc, lang } = ctx;
  if (!dest || !Object.keys(dest).length) return '';
  const cols = ['2015', '2020', '2024'];
  const fmt = (n: number | undefined) => (n === undefined ? '—' : formatPeople(n, lang));
  const rows = Object.entries(dest).map(([iso3, s]) => {
    const d = s['2024'] !== undefined && s['2015'] !== undefined ? s['2024'] - s['2015'] : undefined;
    return `<tr><th scope="row"><button type="button" class="link" data-select="${iso3}">${esc(ctx.name(iso3))}</button></th>${cols.map((c) => `<td class="numcell">${fmt(s[c])}</td>`).join('')}<td class="numcell ${d !== undefined && d > 0 ? 'up' : 'down'}">${d === undefined ? '—' : (d >= 0 ? '+' : '−') + formatPeople(Math.abs(d), lang)}</td></tr>`;
  }).join('');
  return `<details class="dest-table"><summary>${lang === 'ru' ? 'По странам назначения: 2015 → 2024' : 'By destination: 2015 → 2024'}</summary>
    <table class="table"><thead><tr><th>${lang === 'ru' ? 'Страна' : 'Country'}</th>${cols.map((c) => `<th>${c}</th>`).join('')}<th>${lang === 'ru' ? 'с 2015' : 'since 2015'}</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="muted-text small">${lang === 'ru' ? 'Оценки ООН на середину года; для многих стран назначения модельные. Изменение с 2015 года — ближайшее к «уехавшим после 2014 года», но это чистое изменение, а не поток.' : 'UN mid-year estimates, modelled for many destinations. The change since 2015 is the closest to "left after 2014" but is a net change, not a flow.'}</p></details>`;
}

export const migrationClass = (v: number | undefined) =>
  v === undefined ? '' : v >= 50 ? 'critical' : v >= 20 ? 'high' : v >= 5 ? 'elevated' : v >= 1 ? 'low' : 'minimal';

export function migrationPage(ctx: ViewContext, data: LinksFile | undefined, mode: 'hosted' | 'abroad') {
  const d = vt(ctx.lang);
  const { esc, lang } = ctx;
  const head = `<section class="page-head"><h1>${d.migPageTitle}</h1><p>${d.migPageLead}</p></section>`;
  if (!data) return head + `<div class="notice" role="status"><strong>${d.unavailable}</strong></div>`;
  const entries = Object.entries(data.countries).filter(([, c]) => c.migration);
  const top = (key: 'hosted' | 'abroad') => entries.filter(([, c]) => c.migration?.[key])
    .sort((a, b) => (b[1].migration![key] ?? 0) - (a[1].migration![key] ?? 0)).slice(0, 10)
    .map(([code, c]) => `<li><button type="button" class="link" data-select="${code}">${esc(ctx.name(code))}</button><span>${formatPeople(c.migration![key]!, lang)}</span></li>`).join('');
  const steps = [['minimal', '0'], ['low', '1'], ['elevated', '5'], ['high', '20'], ['critical', '50']];
  const eu = entries.filter(([, c]) => c.migration?.asylum_eu).sort((a, b) => b[1].migration!.asylum_eu!.last12 - a[1].migration!.asylum_eu!.last12);
  const euRows = eu.map(([code, c]) => {
    const a = c.migration!.asylum_eu!;
    return `<tr><th scope="row"><button type="button" class="link" data-select="${code}">${esc(ctx.name(code))}</button></th><td class="numcell">${a.last12.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB')}</td>
      <td class="numcell ${a.change !== null && a.change > 0 ? 'up' : 'down'}">${a.change === null ? '—' : signed(a.change * 100, lang) + '%'}</td><td>${spark(a.values)}</td></tr>`;
  }).join('');
  const routes = data.routes.map((r) => `<li><strong>${esc(lang === 'ru' ? r.ru : r.en)}</strong>
    <span>${r.from.map((c) => `<button type="button" class="link" data-select="${c}">${esc(ctx.name(c))}</button>`).join(', ')} → ${r.to.map((c) => `<button type="button" class="link" data-select="${c}">${esc(ctx.name(c))}</button>`).join(', ')}</span></li>`).join('');
  return head + `<div class="explorer"><section class="map-card">
      <div class="segmented wrap" role="group" aria-label="${esc(d.migPageTitle)}">${(['hosted', 'abroad'] as const).map((k) =>
        `<button type="button" data-migmode="${k}" aria-pressed="${k === mode}">${k === 'hosted' ? d.migMapHosted : d.migMapAbroad}</button>`).join('')}</div>
      <div class="map-stage" id="migration-map"><svg viewBox="0 0 900 440" role="img" tabindex="0" aria-label="${esc(d.migPageTitle)}"><g></g></svg>
        <div class="tooltip" hidden></div>
        ${mapControls(ctx.lang)}</div>
      <div class="legend"><div class="legend-scale"><span class="legend-title">${d.migLegend}</span>
        <div class="ramp">${steps.map(([cls, label]) => `<span class="${cls}"><i></i><small>${label}</small></span>`).join('')}</div></div>
        <span class="legend-key"><i class="swatch-none"></i>${d.migNoData}</span></div></section>
    <aside class="side-lists"><div><h2 class="aside-title">${d.topHosts}</h2><ul class="mig-list">${top('hosted')}</ul></div><div><h2 class="aside-title">${d.topOrigins}</h2><ul class="mig-list">${top('abroad')}</ul></div></aside></div>
    ${euRows ? `<section class="section"><div class="section-head"><h2>${d.euTableTitle}</h2><p>${d.euTableLead}</p></div>
      <div class="table-wrap"><table class="table"><thead><tr><th>${d.colCountry}</th><th>${d.colLast12}</th><th>${d.colChange}</th><th>${d.colTrend}</th></tr></thead><tbody>${euRows}</tbody></table></div></section>` : ''}
    <section class="section"><div class="section-head"><h2>${d.routesTitle}</h2><p>${d.routesLead}</p></div><ul class="routes">${routes}</ul></section>`;
}
