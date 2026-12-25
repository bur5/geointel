import './style.css';
import './charts/charts.css';
import './map/map.css';
import { band, changesSince, scenarioText, shownScenarios, loadAccuracy, loadBacktest, loadRealBacktest, loadHazards, loadLinks, loadScenarios, loadSignals, loadSnapshot, percent, readVisit, writeVisit } from './data';
import type {
  AccuracyFile, BacktestFile, RealBacktestFile, Change, CountryEntry, EventTypeEntry, HazardDetails, HazardSummary, HorizonKey, Lang, LinksFile, Probability, Risk,
  ScenarioFile, SignalsFile,
  Snapshot, VisitMemory,
} from './data';
import { countryScenarios, linksSection, migrationClass, migrationPage, migrationSection, roleClass, scenariosPage, vt } from './views';
import type { ViewContext } from './views';
import { countrySignals, factorClass, signalsPage, st, strongestSigns } from './signalsView';
import { accuracyPage } from './accuracyView';
import { lensesPage, surveyAnswer } from './lensesView';
import type { ChainEvent } from './chains';
import { dictionaries } from './i18n';
import { businessVerdict, levelLabel, relocationHorizon, relocationLevelLabel, relocationNote, relocationRegional, relocationVerdict, spillover, travelVerdict } from './insights';
import type { Ongoing } from './insights';
import { alertCard } from './alerts';
import { humanitarianCard, humanitarianLine } from './humanitarian';
import { mountAssistant, openAssistant, refreshAssistant } from './assistant';
import { animationToggle, brandHat, garland, initMotion, introHeading, skyLayer, themeFade, toggleMotion } from './motion';
import { holdMap, reveal } from './reveal';
import { wirePrint } from './print';
import { trainedSection, type TrainedFile } from './trainedView';
import { explain } from './explain';
import { ALIASES, SHORT_RU } from './aliases';
import { changeScale } from './charts/compare';
import { levelHistory } from './charts/levels';
import { confidence, probabilityScale, scaleMax, scaleTicks } from './charts/probability';
import { wireChartTips } from './charts/tips';
import { alignFigures, applyFolds, buildNav, labelTables, scrollRegions, spySections, toggleFold } from './layout';
import { dayText, hazardName, lowerFirst, plural, severityText, sourceVersion } from './plain';
import { skillOf, timeMachineSection, type HoldoutFile, type TimeMachineFile } from './timeMachineView';
import { applyTheme, currentTheme, mapControls, menuOpen, menuTab, picker, pins, searchBox, setMenu, setTheme, themeSaved, themeSwitch, togglePicker, togglePin, wireSearch } from './ui';
import type { Theme } from './ui';
import { assessLabels, dangerBadge, dangerBrief, dangerName, dangerTexts, dangerTile, dangerWhy, levelMeaning, levelPlate, levelRatings, ministriesCard, trendChip } from './danger';
import type { DangerInfo } from './danger';
import type { MapTip } from './map';
import { BLOCS, REGIONS, groupName, groupNote, groupsOf } from './groups';
import type { Group } from './groups';
import type { Level, Verdict } from './insights';

const pages = [
  ['overview', 'navOverview'],
  ['scenarios', 'navScenarios'],
  ['signals', 'navSignals'],
  ['accuracy', 'navAccuracy'],
  ['lenses', 'navLenses'],
  ['country', 'navCountry'],
  ['migration', 'navMigration'],
  ['changes', 'navChanges'],
  ['assistant', 'navAssistant'],
  ['method', 'navMethod'],
] as const;
type Page = typeof pages[number][0];
// Main menu: four sections; everything else stays one click away under "More".
const MAIN_NAV: Page[] = ['overview', 'country', 'accuracy', 'method'];
const MORE_NAV: Page[] = ['scenarios', 'signals', 'lenses', 'migration', 'assistant', 'changes'];

const root = document.querySelector<HTMLElement>('#app')!;
const stored = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* ignore */ } };

let lang: Lang = (new URLSearchParams(location.search).get('lang') ?? stored('geointel.lang')) === 'en' ? 'en' : 'ru';
let eventType = stored('geointel.type') ?? 'view_danger';
let theme = currentTheme();
applyTheme(theme);
let horizon: HorizonKey = (stored('geointel.horizon') as HorizonKey | null) ?? '1y';
let selected = stored('geointel.country') ?? 'UKR';
let lens: 'countries' | 'regions' | 'blocs' = (stored('geointel.lens') as 'regions' | 'blocs' | null) ?? 'countries';
let selectedGroup = stored('geointel.group') ?? 'eu';
let snapshot: Snapshot | undefined;
let previousVisit: VisitMemory | undefined;
let loadError = false;
let updateMapSelection: ((key: string) => void) | undefined;
let hazardsData: HazardDetails | undefined;
let scenariosData: ScenarioFile | undefined;
let linksData: LinksFile | undefined;
let signalsData: SignalsFile | undefined;
let backtestData: BacktestFile | undefined;
let realBacktestData: RealBacktestFile | undefined;
let accuracyData: AccuracyFile | undefined;
let trainedData: TrainedFile | undefined;
let timeMachineData: TimeMachineFile | undefined;
let holdoutData: HoldoutFile | undefined;
let btCase = stored('geointel.btcase') ?? 'ukraine_2022';
let currentScenario = stored('geointel.scenario') ?? 'russia_nato';
let chainEvent: ChainEvent = (stored('geointel.chain') as ChainEvent | null) ?? 'conflict';
let migMode: 'hosted' | 'abroad' = stored('geointel.migmode') === 'abroad' ? 'abroad' : 'hosted';
const VIEWS = ['view_danger', 'view_travel', 'view_business', 'view_political'] as const;
const isView = (key: string) => (VIEWS as readonly string[]).includes(key);
const levelClass = (level: Level) => (['', 'low', 'elevated', 'high', 'critical'] as const)[level];

const t = () => dictionaries[lang];
const escape = (value: string) => value.replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]!));
// #assistant is no longer a page: the floating chat opens instead (old links keep working).
// A country and a scenario have their own address (#country/MEX, #scenarios/china_taiwan): the link
// can be sent to someone, and Back returns to the previous country. The short #country still works.
const route = () => { const [page = '', arg = ''] = location.hash.slice(1).split('/'); return { page, arg }; };
const currentPage = (): Page => { const p = pages.find(([key]) => key === route().page)?.[0]; return p && p !== 'assistant' ? p : 'overview'; };
function applyRoute() {
  const { page, arg } = route();
  if (page === 'country' && /^[a-z]{3}$/i.test(arg) && (!snapshot || byIso().has(arg.toUpperCase()))) { selected = arg.toUpperCase(); store('geointel.country', selected); }
  if (page === 'scenarios' && /^[a-z_]+$/.test(arg)) { currentScenario = arg; store('geointel.scenario', arg); }
}
/** Writes the shown country or scenario into the address without a new history entry. */
function syncAddress() {
  const page = currentPage();
  const shown = page === 'country' ? selected : page === 'scenarios' ? shownScenarios(scenariosData).find((s) => s.key === currentScenario)?.key : undefined;
  if (shown && location.hash !== `#${page}/${shown}`) history.replaceState(null, '', `${location.pathname}${location.search}#${page}/${shown}`);
}

// The world map code and its country shapes (d3-geo, topojson, world-atlas) are a separate
// download, fetched only by pages that draw a map; text pages do not wait for them.
type MapLib = typeof import('./map');
const MAP_PAGES: Page[] = ['overview', 'country', 'scenarios', 'signals', 'migration'];
let mapLib: MapLib | undefined;
let mapPromise: Promise<MapLib | undefined> | undefined;
function loadMap(): Promise<MapLib | undefined> {
  mapPromise ??= import('./map').then((lib) => {
    mapLib = lib;
    // The page is already there: only add its map. A country page also lists land neighbours from it.
    if (currentPage() === 'country') render(); else if (MAP_PAGES.includes(currentPage())) drawMaps();
    return lib;
  }).catch(() => { mapPromise = undefined; return undefined; });
  return mapPromise;
}
const formatDate = (value: string, withTime = true) => new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', {
  day: 'numeric', month: 'long', year: 'numeric',
  ...(withTime ? { hour: '2-digit', minute: '2-digit', timeZoneName: 'short' } : {}),
}).format(new Date(value));
const pct = (p: number) => percent(p, lang);
const modelVersion = () => (snapshot as unknown as { model_version?: string } | undefined)?.model_version;

let regionNames: Intl.DisplayNames | undefined;
function countryName(country: CountryEntry | undefined, fallback = ''): string {
  if (!country) return fallback;
  if (lang === 'ru' && SHORT_RU[country.iso3]) return SHORT_RU[country.iso3];
  try {
    regionNames ??= new Intl.DisplayNames([lang], { type: 'region' });
    // ICU writes "Конго - Киншаса" / "Congo - Kinshasa": a hyphen with spaces that can start a line.
    return (regionNames.of(country.iso2) ?? country.name).replace(' - ', '\u00a0– ');
  } catch {
    return country.name;
  }
}

/** Names the search also answers to: the other language, everyday names and the two-letter code. */
const otherNames = (() => {
  const cache = new Map<string, string[]>();
  return (c: CountryEntry): string[] => {
    if (!cache.has(c.iso3)) {
      const official = (['ru', 'en'] as const).map((l) => { try { return new Intl.DisplayNames([l], { type: 'region' }).of(c.iso2) ?? ''; } catch { return ''; } });
      cache.set(c.iso3, [...official, c.name, c.iso2, ...(ALIASES[c.iso3] ?? [])].filter(Boolean));
    }
    return cache.get(c.iso3)!;
  };
})();

const byIso = () => new Map((snapshot?.countries ?? []).map((c) => [c.iso3, c]));
function shapeToIso(): Map<string, string> {
  const map = new Map<string, string>();
  for (const c of snapshot?.countries ?? []) if (c.numeric) map.set(c.numeric, c.iso3);
  map.set('name:Kosovo', 'XKX');
  return map;
}
const typeEntry = (key: string) => snapshot?.event_types.find((e) => e.key === key);
const typeLabel = (entry: EventTypeEntry | undefined) => entry ? (lang === 'ru' ? entry.label_ru : entry.label_en) : '';
const horizonLabel = (key: string) => {
  const h = snapshot?.horizons.find((item) => item.key === key);
  return h ? (lang === 'ru' ? h.label_ru : h.label_en) : key;
};
const isConflict = (key: string) => key.endsWith('conflict');
const nameOf = (iso3: string) => countryName(byIso().get(iso3), iso3);
const viewContext = (): ViewContext => ({ lang, esc: escape, name: nameOf, pct });
const horizonLabels = () => Object.fromEntries((snapshot?.horizons ?? []).map((h) => [h.key, lang === 'ru' ? h.label_ru : h.label_en])) as Record<HorizonKey, string>;
const neighbourCodes = (iso3: string) => {
  const country = byIso().get(iso3);
  return country ? neighbourCountries(country).map((c) => c.iso3) : [];
};
const labelOf = (key: string) => typeLabel(typeEntry(key));
// Advice must never contradict the danger level: verdicts are floored by it (capped at 4).
const dangerOf = (c: CountryEntry) => signalsData?.countries[c.iso3]?.danger;
const floorLevel = (level: number, c: CountryEntry) => Math.max(level, Math.min(4, dangerOf(c)?.level ?? 1)) as 1 | 2 | 3 | 4;
/** The range behind a yearly figure in "Why this level": the sign-adjusted one where signs moved it, else the base one. */
function yearRangeOf(c: CountryEntry, risk: string, p12: number) {
  const close = (v?: Probability) => !!v && Math.abs(v.p - p12) < 0.0015;
  const adj = signalsData?.countries[c.iso3]?.adjusted?.[risk];
  const adjusted = adj?.horizons?.['1y'];
  if (close(adjusted)) return { low: adjusted!.low, high: adjusted!.high, signs: Math.abs(adj!.factor - 1) > 0.001 };
  const base = c.risks[risk]?.horizons?.['1y'];
  return close(base) ? { low: base!.low, high: base!.high, signs: false } : undefined;
}
/** Ongoing events as the danger level sees them: conflict intensity and humanitarian severity. */
const ongoingOf = (c: CountryEntry): Ongoing => {
  const drivers = dangerOf(c)?.drivers ?? [];
  const internal = drivers.find((d) => d.risk === 'internal_armed_conflict' && d.active);
  const humanitarian = drivers.find((d) => d.risk === 'humanitarian_crisis' && d.active);
  const home = drivers.filter((d) => d.risk === 'fresh_fighting' || (d.active && !d.abroad && (d.risk === 'internal_armed_conflict' || d.risk === 'interstate_conflict')));
  return {
    warIntensity: internal ? internal.intensity ?? undefined : undefined, // unknown counts as war
    humanitarianLevel: humanitarian?.level,
    homeWarLevel: home.length ? Math.max(...home.map((d) => d.level)) : 0,
  };
};
/** Visitor advice follows the ministries' median (the "for visitors" assessment, 1.20.0) and is
 * floored only by fighting on the country's own territory, not by its whole danger level. */
const homeFloor = (c: CountryEntry) => Math.max(1, ...(dangerOf(c)?.drivers ?? [])
  .filter((d) => d.risk === 'fresh_fighting' || (d.active && !d.abroad && d.risk !== 'humanitarian_crisis')).map((d) => Math.min(4, d.level)));
const travelOf = (c: CountryEntry) => {
  const v = travelVerdict(c, labelOf, lang, hazardsData, t().months, undefined, ongoingOf(c));
  const tr = dangerOf(c)?.travel;
  if (tr?.status === 'ok' && tr.level) return { ...v, level: Math.max(tr.level, homeFloor(c), mapLevelOf(c) >= 4 ? 3 : 1) as 1 | 2 | 3 | 4 };
  return { ...v, level: floorLevel(v.level, c) };
};
const businessOf = (c: CountryEntry) => { const v = businessVerdict(c, labelOf, lang, hazardsData, undefined, ongoingOf(c)); return { ...v, level: floorLevel(v.level, c) }; };
const viewVerdict = (c: CountryEntry): Verdict => (eventType === 'view_travel' ? travelOf(c) : businessOf(c));
const viewKind = () => (eventType === 'view_travel' ? 'travel' : 'business') as 'travel' | 'business';
// Map colour: the higher of the two assessments (1.20.0+); the GeoIntel level with older data.
const mapLevelOf = (c: CountryEntry) => { const d = dangerOf(c); return d ? (d.map_level ?? d.level) : 0; };
/** "in some regions up to 5 (4% of the population)" for a country with regions above its own level. */
const regionsText = ({ regional: r }: DangerInfo) => (lang === 'ru'
  ? `в отдельных регионах до ${r!.max}${r!.max_population_share != null ? ` (там ${pct(r!.max_population_share)} населения)` : ''}`
  : `in some regions up to ${r!.max}${r!.max_population_share != null ? ` (${pct(r!.max_population_share)} of the population)` : ''}`);
/** "Threats in the country (GeoIntel) 3 · for visitors (ministries) 4 · colour from the ministries" for tooltips. */
function assessText(d: DangerInfo) {
  const a = assessLabels(lang);
  // Big countries: one number for the country, the worst regions next to it (owner's decision
  // on Fable round 7, #3): "country 2 · in some regions up to 5 (4% of the population)".
  const regions = d.regional && d.regional.max > d.level ? ' · ' + regionsText(d) : '';
  const model = `${a.model}: ${d.level} — ${dangerName(d.level, lang)}${regions}`;
  if (!d.travel) return model;
  const visitors = `${a.visitors}: ${d.travel.status === 'ok' && d.travel.level ? a.of4(d.travel.level) : a.noData}`;
  return `${model}; ${visitors}${d.map_by === 'ministries' ? ` (${a.colourByMinistries})` : ''}`;
}
/** The same facts for the map's tooltip: level, what sets it, what has changed. */
function mapTip(c: CountryEntry): MapTip | undefined {
  const name = countryName(c);
  if (eventType === 'view_danger') {
    const d = dangerOf(c);
    if (!d) return undefined;
    const a = assessLabels(lang), brief = dangerBrief(d, lang, labelOf, pct, (risk, p12) => yearRangeOf(c, risk, p12)), by = d.map_by === 'ministries';
    const now = mapLevelOf(c), before = prevMapLevel(c.iso3);
    const visitors = d.travel?.status === 'ok' && d.travel.level ? a.of4(d.travel.level) : a.noData;
    const update = snapshot?.changes.find((x) => x.iso3 === c.iso3 && x.kind === 'probability_change');
    return { name, level: { n: now, name: dangerName(now, lang), note: by ? a.colourByMinistries : undefined }, facts: [
      { label: by ? `${a.model}: ${d.level} — ${dangerName(d.level, lang)}` : brief.heading, text: brief.reason },
      ...(d.travel ? [{ label: a.visitors, text: visitors }] : []),
      ...(d.regional && d.regional.max > d.level ? [{ text: regionsText(d) }] : []),
      levelChanged(c.iso3) ? { label: hl().changesTitle, text: `${before} → ${now}`, mark: now > before! ? 'up' as const : 'down' as const }
        : { label: lang === 'ru' ? 'Что изменилось' : 'What changed', text: brief.trend.replace(/^[^\p{L}]+/u, ''), mark: d.trend.direction === 'flat' ? undefined : d.trend.direction },
      ...(update ? [{ text: `${typeLabel(typeEntry(update.event_type))}, ${horizonLabel(update.horizon ?? '').toLowerCase()}: ${pct(Number(update.from))} → ${pct(Number(update.to))}` }] : []),
    ] };
  }
  if (isView(eventType)) {
    if (eventType === 'view_political') return undefined;
    const v = viewVerdict(c);
    return { name, level: { n: v.level, name: levelLabel(viewKind(), v.level, lang) }, facts: v.reasons.slice(0, 2).map((text) => ({ text })) };
  }
  const risk = c.risks[eventType];
  const what = `${typeLabel(typeEntry(eventType))}, ${horizonLabel(horizon).toLowerCase()}`;
  if (!risk || isHidden(risk, horizon)) return { name, facts: [{ label: what, text: risk ? hiddenNote() : t().legendNoData }] };
  if (risk.question === 'onset_within' && risk.display) return { name, facts: [{ label: what, text: risk.display.mode === 'group' ? groupText(risk) : statusNote() }] };
  const v = risk.horizons[horizon], average = worldAverage(eventType, horizon);
  return { name, chance: { ...v, text: pct(v.p), range: `${pct(v.low)} – ${pct(v.high)}`, tone: risk.active ? 'active' : band(v.p),
    average: !risk.active && average ? { p: average, text: lang === 'ru' ? 'среднее по миру' : 'world average' } : undefined }, facts: [{ label: what, text: questionText(eventType, risk) },
    ...(risk.active && risk.question !== 'active_at_end' ? [{ text: t().ongoing.charAt(0).toUpperCase() + t().ongoing.slice(1) }] : []),
    { text: `${t().confidence}: ${confidenceText(risk.confidence)}` }] };
}
const relocBadge = (level: Level) =>
  `<span class="level level-${levelClass(level)}" title="${escape(relocationHorizon('mid', lang))}"><b>${level}</b>${escape(relocationLevelLabel(level, lang))}</span>`;
const levelBadge = (kind: 'travel' | 'business', level: Level) =>
  `<span class="level level-${levelClass(level)}"><b>${level}</b>${escape(levelLabel(kind, level, lang))}</span>`;
function neighbourCountries(country: CountryEntry): CountryEntry[] {
  const shapes = shapeToIso();
  const key = country.numeric ?? (country.iso3 === 'XKX' ? 'name:Kosovo' : '');
  const map = byIso();
  if (!mapLib) return [];
  return mapLib.neighboursOf(key).map((k) => map.get(shapes.get(k) ?? '')).filter((c): c is CountryEntry => !!c);
}
const questionText = (key: string, risk: Risk) =>
  risk.question === 'active_at_end' ? t().qActive : isConflict(key) ? t().qOnsetConflict : t().qEvent;
const confidenceText = (value: Risk['confidence']) => ({
  low: t().confidenceLow, medium: t().confidenceMedium, high: t().confidenceHigh,
}[value]);
const ongoingTag = () => `<span class="pill-active">${t().ongoing}</span>`;
const notice = (headline: string, description = '', role = 'status') =>
  `<div class="notice" role="${role}"><strong>${headline}</strong>${description ? `<p>${description}</p>` : ''}</div>`;

/** Mean onset probability across countries (world reference for comparisons). */
function worldAverage(type: string, h: HorizonKey): number | undefined {
  const values = (snapshot?.countries ?? [])
    .map((c) => c.risks[type])
    .filter((r): r is Risk => !!r && r.question === 'onset_within' && !r.display && !isHidden(r, h) && !!r.horizons[h])
    .map((r) => r.horizons[h].p);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}

function comparison(type: string, h: HorizonKey, p: number): string {
  const avg = worldAverage(type, h);
  if (!avg) return '';
  const ratio = p / avg;
  const fmt = (x: number) => (x >= 10 ? x.toFixed(0) : x.toFixed(1).replace(/\.0$/, '')).replace('.', lang === 'ru' ? ',' : '.');
  if (ratio >= 1.5) return t().timesHigher(fmt(ratio));
  if (ratio <= 0.67) return t().timesLower(fmt(1 / ratio));
  return t().aboutAverage;
}

const rangeBar = (v: Probability, cls: string, ticks = false, max = 1, average?: number) => probabilityScale(v, { tone: cls, ticks, max, average });

const isHidden = (risk: Risk | undefined, h: HorizonKey) => !!risk?.hidden_horizons?.includes(h);
const hiddenNote = () => (lang === 'ru' ? 'не показываем: на этом сроке прогноз нельзя проверить' : 'not shown: this horizon cannot be checked');

// Types shown as a group instead of a percentage (no skill over a simple rule; Fable round 5).
const groupText = (risk: Risk) => {
  const d = risk.display;
  if (!d || d.mode !== 'group') return '';
  const ratio = (d.ratio ?? 1).toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
  return d.group === 'elevated'
    ? (lang === 'ru' ? `повышенный (в ${ratio} раза выше среднего по миру)` : `elevated (${ratio}× the world average)`)
    : (lang === 'ru' ? `фоновый (${ratio} от среднего по миру; повышенный — от 2 раз)` : `background (${ratio}× the world average; elevated from 2×)`);
};
const groupedNote = () => (lang === 'ru' ? 'процент не показываем: на прошлом он не точнее средней по миру' : 'no percentage: on past data it is no better than the world average');

const statusNote = () => (lang === 'ru'
  ? 'не идёт. Вероятность по стране не показываем: на прошлом она не точнее простого правила. В мире новые межгосударственные войны начинаются примерно у 1–2 стран из 100 в год; смотрите признаки подготовки ниже.'
  : 'not going on. No per-country probability: on past data it is no better than a simple rule. Worldwide, new interstate wars start in about 1–2 countries in 100 a year; see the preparation signs below.');

function value(risk: Risk, h: HorizonKey, size: 'lg' | 'sm' = 'sm') {
  if (risk.display?.mode === 'status') return `<div class="value value-${size} value-status"><span class="muted-text small">${statusNote()}</span></div>`;
  if (isHidden(risk, h)) return `<div class="value value-${size}"><span class="muted-text" title="${hiddenNote()}" aria-label="${hiddenNote()}">—</span>${probabilityScale(undefined)}</div>`;
  if (risk.display?.mode === 'group' && risk.question === 'onset_within') return `<div class="value value-${size} value-group"><span class="num-text">${groupText(risk)}</span><span class="muted-text small">${groupedNote()}</span></div>`;
  const v = risk.horizons[h];
  const cls = risk.question === 'active_at_end' ? 'active' : band(v.p);
  return `<div class="value value-${size}"><span class="num">${pct(v.p)}</span>${rangeBar(v, cls, size === 'lg')}<span class="range">${pct(v.low)} – ${pct(v.high)}${confidence(risk.confidence, `${t().confidence}: ${confidenceText(risk.confidence)}`)}</span></div>`;
}

function summarySentences(country: CountryEntry | undefined, h: HorizonKey): string {
  if (!country || !snapshot) return '';
  const lines: string[] = [];
  const items = snapshot.event_types
    .filter((e) => e.available && country.risks[e.key] && !isHidden(country.risks[e.key], h))
    .map((e) => ({ e, r: country.risks[e.key] }));
  for (const { e, r } of items.filter((x) => x.r.question === 'active_at_end')) {
    lines.push(t().summaryActive(typeLabel(e), pct(r.horizons[h].p), t().horizonAccusative[h]));
  }
  const elevated = items
    .filter(({ e, r }) => r.question === 'onset_within' && (r.display?.mode === 'group'
      ? r.display.group === 'elevated' : r.horizons[h].p >= (worldAverage(e.key, h) ?? 1) * 1.5))
    .sort((a, b) => (b.r.horizons[h]?.p ?? 0) - (a.r.horizons[h]?.p ?? 0));
  for (const { e, r } of elevated) {
    if (r.display?.mode === 'group') { lines.push(`${typeLabel(e)}: ${groupText(r)}.`); continue; }
    lines.push(t().summaryOnset(typeLabel(e), pct(r.horizons[h].p), t().horizonGenitive[h], comparison(e.key, h, r.horizons[h].p)));
  }
  if (!lines.length) lines.push(t().summaryCalm);
  return lines.map((line) => `<p>${escape(line)}</p>`).join('') + `<p class="caveat">${t().summaryCaveat}</p>`;
}

const dangerNote = () => (lang === 'ru'
  ? 'Цвет — более высокая из двух оценок: уровень по модели GeoIntel (войны, конфликты, перевороты, кризисы) и советы министерств иностранных дел для приезжих. Кто задал цвет, сказано в подсказке и на странице страны.'
  : 'Colour is the higher of two assessments: the GeoIntel model level (wars, conflicts, coups, crises) and foreign-ministry advice for visitors. The tooltip and the country page say which one set it.');

function pickGroups() {
  const groups = [['conflict', t().groupConflict], ['natural', t().groupNatural], ['society', t().groupSociety]] as const;
  const views = { label: escape(t().groupViews), items: [
    { key: 'view_danger', label: lang === 'ru' ? 'Уровень опасности' : 'Danger level' },
    { key: 'view_travel', label: escape(t().viewTravel) },
    { key: 'view_business', label: escape(t().viewBusiness) },
  ] };
  return [views, ...groups.map(([group, label]) => ({
    label: escape(label),
    items: (snapshot?.event_types ?? []).filter((e) => (e.group ?? 'conflict') === group).map((e) => ({
      key: e.key === 'political_crisis' && !e.modeled ? 'view_political' : e.key, label: escape(typeLabel(e)),
      disabled: !e.available && !(e.key === 'political_crisis' && !e.modeled),
      note: e.key === 'political_crisis' && !e.modeled ? (lang === 'ru' ? 'сейчас' : 'now') : !e.modeled ? escape(t().notModeled) : !e.available ? escape(t().unavailable) : undefined,
    })),
  }))].filter((g) => g.items.length);
}

function horizonSwitch() {
  return `<div class="segmented" role="group" aria-label="${t().horizon}">${(snapshot?.horizons ?? []).map((h) =>
    `<button type="button" data-horizon="${h.key}" aria-pressed="${h.key === horizon}">${escape(lang === 'ru' ? h.label_ru : h.label_en)}</button>`).join('')}</div>`;
}

function countryOptions() {
  return (snapshot?.countries ?? [])
    .map((c) => [c.iso3, countryName(c)] as const)
    .sort((a, b) => a[1].localeCompare(b[1], lang))
    .map(([iso3, label]) => `<option value="${iso3}"${iso3 === selected ? ' selected' : ''}>${escape(label)}</option>`).join('');
}

function legend() {
  if (eventType === 'view_political') {
    return `<div class="legend"><span class="legend-key"><i class="swatch-active"></i>${lang === 'ru' ? 'Событие кризиса, сообщают 2+ издания' : 'Crisis event, 2+ outlets'}</span><span class="legend-key"><i class="sw-minimal"></i>${lang === 'ru' ? 'Не обнаружено или не подтверждено (это не гарантия)' : 'None detected or unconfirmed (not a guarantee)'}</span></div>`;
  }
  if (eventType === 'view_danger') return dangerLegend();
  if (isView(eventType)) {
    const kind = viewKind();
    return `<div class="legend">${([1, 2, 3, 4] as Level[]).map((l) => `<span class="legend-key"><i class="sw-${levelClass(l)}"></i>${l} — ${escape(levelLabel(kind, l, lang))}</span>`).join('')}</div>`;
  }
  const steps = [['minimal', '0'], ['low', '1%'], ['elevated', '5%'], ['high', '20%'], ['critical', '50%']];
  return `<div class="legend">
    <div class="legend-scale"><span class="legend-title">${t().legendProbability}</span>
      <div class="ramp">${steps.map(([cls, label]) => `<span class="${cls}"><i></i><small>${label}</small></span>`).join('')}<span class="ramp-end"><small>100%</small></span></div></div>
    ${(snapshot?.countries ?? []).some((c) => c.risks[eventType]?.active) ? `<span class="legend-key"><i class="swatch-active"></i>${t().legendActive}</span>` : ''}
    <span class="legend-key"><i class="swatch-none"></i>${t().legendNoData}</span>
  </div>`;
}

/** The line above the map: what the map shows (a picker set as its title), by what and for how long. */
function atlasBar() {
  return `<div class="atlas-bar">${picker(t().eventType, eventType, pickGroups())}${lensSwitch()}${isView(eventType) ? '' : `<div class="toolbar-group"><span>${t().horizon}</span>${horizonSwitch()}</div>`}</div>`;
}

const atlasNote = () => (eventType === 'view_political' ? politicalNote() : eventType === 'view_danger' ? dangerNote() : eventType === 'view_travel' ? t().viewTravelNote : eventType === 'view_business' ? t().viewBusinessNote : '');

function mapBlock() {
  return `<div class="map-stage" id="map"><svg viewBox="0 0 900 440" role="img" tabindex="0" aria-label="${escape(mapTitle())}">
      <defs><pattern id="hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
        <rect class="hatch-bg" width="6" height="6"/><line class="hatch-line" x1="0" y1="0" x2="0" y2="6" stroke-width="2.2"/></pattern>
        <pattern id="nodata" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
        <rect class="nodata-bg" width="6" height="6"/><line class="nodata-line" x1="0" y1="0" x2="0" y2="6" stroke-width="1.4"/></pattern></defs><g></g></svg>
      <div class="tooltip" hidden></div>
      ${mapControls(lang)}
    </div>`;
}

const groupsForLens = () => (lens === 'blocs' ? BLOCS : REGIONS);
const currentGroup = (): Group | undefined => groupsForLens().find((g) => g.key === selectedGroup) ?? groupsForLens()[0];

function lensSwitch() {
  const items = [['countries', t().lensCountries], ['regions', t().lensRegions], ['blocs', t().lensBlocs]] as const;
  return `<div class="lens-switch"><span id="lens-label">${t().lensTitle}</span><div class="segmented" role="group" aria-labelledby="lens-label">${items.map(([key, label]) =>
    `<button type="button" data-lens="${key}" aria-pressed="${key === lens}">${label}</button>`).join('')}</div></div>`;
}

/** Group aggregate: probability that at least one member sees the event (independence assumed). */
function groupStats(g: Group) {
  const members = (snapshot?.countries ?? []).filter((c) => g.members.includes(c.iso3));
  const withRisk = members.filter((c) => c.risks[eventType] && !isHidden(c.risks[eventType], horizon));
  const active = withRisk.filter((c) => c.risks[eventType].active);
  // Group-only types have no shown probability: no "any member" figure, members ranked by how
  // far above the world average they are (audit F5).
  const grouped = withRisk.some((c) => c.risks[eventType].display?.mode === 'group');
  // "At least one member sees it start": only members not already in it (a different event).
  const any = grouped ? null : 1 - withRisk.filter((c) => !c.risks[eventType].active).reduce((acc, c) => acc * (1 - c.risks[eventType].horizons[horizon].p), 1);
  const score = (c: CountryEntry) => (grouped ? c.risks[eventType].display?.ratio ?? 0 : c.risks[eventType].horizons[horizon].p);
  const top = [...withRisk].sort((a, b) => score(b) - score(a));
  return { members, withRisk, active, any, top };
}

function groupPanel() {
  const g = currentGroup();
  if (!g || isView(eventType)) return briefPanel();
  const st = groupStats(g);
  const note = groupNote(g, lang);
  return `<aside class="brief" id="country-panel">
    <label class="select compact"><span>${lens === 'blocs' ? (lang === 'ru' ? 'Блок' : 'Bloc') : (lang === 'ru' ? 'Регион' : 'Region')}</span><select data-field="group">${groupsForLens().map((x) =>
      `<option value="${x.key}"${x.key === g.key ? ' selected' : ''}>${escape(groupName(x, lang))}</option>`).join('')}</select></label>
    <h2>${escape(groupName(g, lang))}</h2>
    <p class="muted-text">${t().groupMembers(st.members.length)}${note ? ' ' + escape(note) : ''}</p>
    <div class="group-any"><span>${t().groupAny(escape(lowerFirst(typeLabel(typeEntry(eventType)))), escape(horizonLabel(horizon).toLowerCase()))}</span><strong>${st.any === null ? groupedNote() : pct(st.any)}</strong></div>
    ${st.active.length ? `<p class="muted-text">${t().groupActive}: ${st.active.map((c) => escape(countryName(c))).join(', ')}</p>` : ''}
    <ul class="brief-list">${st.top.slice(0, 8).map((c) => `<li><button type="button" class="link" data-select="${c.iso3}">${escape(countryName(c))}</button>${c.risks[eventType].active ? ongoingTag() : ''}${value(c.risks[eventType], horizon)}</li>`).join('')}</ul>
    <p class="caveat">${t().groupCaveat}</p>
  </aside>`;
}

function groupGrid() {
  return `<section class="section"><div class="section-head"><h2>${lens === 'blocs' ? t().blocsTitle : t().regionsTitle}</h2>
    <p>${escape(typeLabel(typeEntry(eventType)))}, ${escape(horizonLabel(horizon).toLowerCase())}. ${t().groupCaveat}</p></div>
    <div class="group-grid">${groupsForLens().map((g) => {
      const st = groupStats(g);
      return `<button type="button" class="group-card${g.key === selectedGroup ? ' is-selected' : ''}" data-group="${g.key}">
        <span class="g-name">${escape(groupName(g, lang))}</span><span class="g-any ${st.any === null ? '' : band(st.any)}">${st.any === null ? '—' : pct(st.any)}</span>
        <span class="g-meta">${t().groupMembers(st.members.length)}${st.active.length ? ' · ' + t().groupActive.toLowerCase() + ': ' + st.active.length : ''}</span>
        <span class="g-top">${st.top.slice(0, 3).map((c) => escape(countryName(c))).join(', ')}</span></button>`;
    }).join('')}</div></section>`;
}

function briefPanel() {
  const country = byIso().get(selected);
  const rows = (snapshot?.event_types ?? []).filter((e) => e.available && country?.risks[e.key]).map((e) => {
    const r = country!.risks[e.key];
    return `<li><div class="brief-row-head"><span>${escape(typeLabel(e))}</span>${r.active ? ongoingTag() : ''}</div>${value(r, horizon)}</li>`;
  }).join('');
  const d = country ? dangerOf(country) : undefined;
  return `<aside class="brief" id="country-panel" aria-labelledby="brief-heading">
    <div class="brief-name"><h2 id="brief-heading">${escape(countryName(country, selected))}</h2><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
      <select data-field="country" aria-label="${t().selectCountry}">${countryOptions()}</select></div>
    ${d ? `<div class="brief-level">${dangerTile(d.level, lang, 'md')}<div><span class="muted-text small">${d.travel ? assessLabels(lang).model : lang === 'ru' ? 'Уровень опасности' : 'Danger level'}</span><strong>${escape(dangerName(d.level, lang))}</strong>${trendChip(d, lang)}</div></div>
      ${d.travel ? `<p class="brief-travel"><span class="muted-text">${assessLabels(lang).visitors}${d.map_by === 'ministries' ? ` (${assessLabels(lang).colourByMinistries})` : ''}</span> ${d.travel.status === 'ok' && d.travel.level ? `<span class="brief-of4">${dangerTile(d.travel.level, lang)} <b>${assessLabels(lang).of4(d.travel.level)}</b></span>` : `<b>${assessLabels(lang).noData}</b>`}</p>` : ''}
      ${d.regional && d.regional.max > d.level ? `<p class="brief-travel brief-regions">${dangerTile(Math.min(d.regional.max, 5), lang)} ${escape(lang === 'ru'
        ? `в отдельных регионах до ${d.regional.max}${d.regional.max_population_share != null ? ` (там ${pct(d.regional.max_population_share)} населения)` : ''}`
        : `in some regions up to ${d.regional.max}${d.regional.max_population_share != null ? ` (${pct(d.regional.max_population_share)} of the population)` : ''}`)}</p>` : ''}
      <p class="brief-meaning">${escape(dangerTexts(d.level, lang).meaning)}</p>` : ''}
    ${country ? `<div class="brief-verdicts"><div><span>${t().forTravel}</span>${levelBadge('travel', travelOf(country).level)}</div>
      <div><span>${t().forBusiness}</span>${levelBadge('business', businessOf(country).level)}</div>
      <div><span>${t().forRelocation}</span>${relocBadge(relocationParts(country)[1].level)}</div></div>` : ''}
    <a class="button" href="#country/${escape(selected)}">${t().openCountry}</a>
    <details class="brief-more"><summary>${lang === 'ru' ? 'Коротко о рисках и все оценки' : 'Risks in brief and all estimates'}</summary>
      <div class="brief-summary">${summarySentences(country, horizon)}</div>
      <ul class="brief-list">${rows}</ul></details>
  </aside>`;
}

const politicalNote = () => (lang === 'ru'
  ? 'Политический кризис — сейчас: страны, где за 60 дней сообщалось о досрочном уходе главы государства или правительства, досрочных выборах, импичменте, чрезвычайном или военном положении по политическим причинам или попытке переворота. Это обнаружение уже случившегося, не прогноз.'
  : 'Political crisis — now: countries where in the last 60 days the media reported an early exit of the head of state or government, an early election, impeachment, political emergency rule or martial law, or a coup attempt. Detection of what already happened, not a forecast.');

function anomaliesSection() {
  const a = (signalsData as unknown as { anomalies?: { generated_at: string; items: { kind: string; iso3?: string; ru: string; en: string }[] } } | undefined)?.anomalies;
  if (!a) return '';
  const ru = lang === 'ru';
  const items = a.items.filter((x) => x.kind !== 'source_failed');
  const failed = a.items.filter((x) => x.kind === 'source_failed').length;
  return `<section class="section" id="acc-oddities"><div class="section-head"><h2>${ru ? 'Ежедневная проверка странностей' : 'Daily oddity check'}</h2>
    <p>${ru ? 'Программа каждый день ищет в цифрах то, что похоже на ошибку модели: скачки уровня на 2+ ступени за день, одинаковые вероятности у многих стран, риск переворота у демократии выше, чем у автократий, сильные расхождения с МИД. Это не обязательно ошибки, но каждую мы разбираем.' : 'Every day a program looks for numbers that resemble a model error: level jumps of 2+ steps in a day, many countries with the same probability, a democracy with a higher coup risk than autocracies, large gaps with foreign ministries. Not all are errors, but each is reviewed.'}</p></div>
    ${items.length ? `<ul class="plain small">${items.slice(0, 30).map((x) => `<li>${x.iso3 ? `<button type="button" class="link" data-select="${x.iso3}">${escape(countryName(byIso().get(x.iso3) ?? { iso3: x.iso3, name: x.iso3 } as CountryEntry))}</button>: ` : ''}${escape(ru ? x.ru : x.en)}</li>`).join('')}</ul>` : `<p class="muted-text">${ru ? 'Сегодня ничего подозрительного.' : 'Nothing suspicious today.'}</p>`}
    ${failed ? `<p class="muted-text small">${ru ? `Не загрузились источники: ${failed}.` : `Sources failed: ${failed}.`}</p>` : ''}</section>`;
}

function politicalList() {
  const data = signalsData?.political_crisis ?? {};
  const rows = Object.entries(data).sort((a, b) => Number(b[1].confirmed) - Number(a[1].confirmed) || (b[1].events[0]?.date ?? '').localeCompare(a[1].events[0]?.date ?? ''));
  const entry = typeEntry('political_crisis');
  const head = `<div class="section-head"><h2>${lang === 'ru' ? 'Политический кризис: события за 60 дней' : 'Political crisis: events in the last 60 days'}</h2>
    <p>${lang === 'ru' ? 'Вероятности политического кризиса пока не считаем: для всех стран нет истории таких событий за 2000–2025 годы нужного качества. Ниже — то, что уже произошло, по сообщениям СМИ (заголовки разобраны ИИ, страна и цитата проверены правилом).' : 'We do not compute political crisis probabilities yet: there is no history of such events for all countries for 2000–2025 of sufficient quality. Below is what already happened, as reported by the media (headlines classified by AI, country and quote checked by rule).'}</p></div>`;
  const def = entry ? `<details><summary>${t().definition}</summary><p>${escape(lang === 'ru' ? entry.resolution_ru : entry.resolution_en)}</p></details>` : '';
  if (!rows.length) return `<section class="section">${head}${def}<p class="muted-text">${lang === 'ru' ? 'За 60 дней событий не обнаружено. Новостной поток мог пропустить события: это не гарантия.' : 'No events detected in 60 days. The news feed can miss events: this is not a guarantee.'}</p></section>`;
  return `<section class="section">${head}${def}<ul class="political-list">${rows.map(([iso3, p]) => `<li><button type="button" class="link" data-select="${iso3}">${escape(countryName(byIso().get(iso3) ?? { iso3, name: iso3 } as CountryEntry))}</button>
    <span class="muted-text small">${p.confirmed ? (lang === 'ru' ? `${p.outlets} изданий` : `${p.outlets} outlets`) : (lang === 'ru' ? 'одно издание, не подтверждено' : 'one outlet, unconfirmed')}</span>
    <ul class="plain small">${p.events.map((e) => `<li>${escape(dayText(e.date, lang))} — <a href="${escape(e.url)}" target="_blank" rel="noopener">${escape(lang === 'ru' ? e.summary_ru : e.summary_en)}</a></li>`).join('')}</ul></li>`).join('')}</ul></section>`;
}

function ranking() {
  if (eventType === 'view_political') return politicalList();
  if (eventType === 'view_danger') return '';
  if (isView(eventType)) {
    const kind = viewKind();
    const rows = (snapshot?.countries ?? []).map((c) => ({ c, v: viewVerdict(c) }))
      .sort((a, b) => b.v.level - a.v.level || countryName(a.c).localeCompare(countryName(b.c), lang))
      .filter((x) => x.v.level >= 3).slice(0, 40);
    return `<section class="section"><div class="section-head"><h2>${kind === 'travel' ? t().rankTravel : t().rankBusiness}</h2></div>
      <ol class="ranking">${rows.map(({ c, v }) => `<li><button type="button" data-select="${c.iso3}">
        <span class="rank-name">${escape(countryName(c))}</span>${levelBadge(kind, v.level)}</button></li>`).join('')}</ol></section>`;
  }
  const rows = (snapshot?.countries ?? [])
    .filter((c) => c.risks[eventType] && !isHidden(c.risks[eventType], horizon))
    .map((c) => ({ c, r: c.risks[eventType] }))
    // Group-only types are ranked by how far above the world average they are, not by the
    // hidden probability (audit F5).
    // Countries where the event is under way first (their number means "still going on", not
    // "will start"), then the rest by their own measure (Fable round 7, #2).
    .sort((a, b) => Number(!!b.r.active) - Number(!!a.r.active)
      || (a.r.display?.mode === 'group' ? (b.r.display?.ratio ?? 0) - (a.r.display?.ratio ?? 0) : b.r.horizons[horizon].p - a.r.horizons[horizon].p))
    .slice(0, 20);
  return `<section class="section"><div class="section-head"><h2>${t().rankingTitle}</h2>
      <p>${escape(typeLabel(typeEntry(eventType)))}, ${escape(horizonLabel(horizon).toLowerCase())}. ${t().rankingHint}</p></div>
    <ol class="ranking">${rows.map(({ c, r }) => `<li><button type="button" data-select="${c.iso3}">
      <span class="rank-name">${escape(countryName(c))}${r.active ? ongoingTag() : ''}</span>${value(r, horizon)}</button></li>`).join('')}</ol></section>`;
}

// ------------------------------------------------------------------ home page
const HOME = {
  ru: {
    lead: (n: number) => `Уровень опасности от 1 до 4 для каждой из ${n} стран и до 5 — для регионов внутри страны. Нажмите на страну, чтобы узнать, что это значит для жителей, путешественников, бизнеса и переезжающих.`,
    often: 'данные обновляются ежедневно',
    changesTitle: 'Что изменилось с вашего визита',
    since: (d: string) => `с ${d}`,
    firstVisit: 'Вы здесь впервые с этого браузера. При следующем визите здесь появятся страны, где уровень опасности изменился. Список хранится только в этом браузере.',
    noLevelChanges: 'Уровень опасности ни у одной страны не изменился.',
    higher: 'выше', lower: 'ниже', became: 'стало', byModel: 'модель GeoIntel', byMinistries: 'МИДы',
    changesLead: 'Цвет на карте: более высокая из оценок «угрозы в стране» (модель GeoIntel) и «для приезжих» (МИДы). У каждого изменения указано, какая оценка его сдвинула.',
    more: (n: number) => `и ещё ${n}`,
    newUp: (n: number, names: string) => `Ещё у ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'страны' : 'стран'} появилась стрелка «хуже обычного»: ${names}.`,
    newVersion: (v: string) => `За это время вышла новая версия модели (${v}). Часть изменений может быть связана с методикой, а не с событиями.`,
    methodLink: 'Как мы считаем',
    allChanges: (n: number) => n ? `Все изменения (${n})` : 'Все изменения вероятностей',
    mapTitle: 'Уровень опасности по странам',
    verdict: (n: number) => n ? `В ${HOME.ru.countIn(n)} уровень опасности очень высокий` : 'Стран с очень высоким уровнем опасности сейчас нет',
    deck: (model: number, mfa: number, worse: number) => `${model || mfa ? `${[model ? `${model} — по модели GeoIntel` : '', mfa ? `${mfa} — по советам министерств иностранных дел` : ''].filter(Boolean).join(', ')}. ` : ''}${worse ? `Хуже обычного для себя сейчас ${HOME.ru.countLook(worse)}.` : 'Ни одна страна сейчас не выглядит хуже своего обычного состояния.'}`,
    countLook: (n: number) => `${plural(n, 'выглядит', 'выглядят', 'выглядят')} ${HOME.ru.count(n)}`,
    dataChanges: 'С прошлого обновления данных',
    mapNote: 'Контуром обведены страны, где уровень изменился с вашего визита.',
    levelsTitle: 'Страны по уровням', levelsTotal: 'Всего стран',
    count: (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'страна' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'страны' : 'стран'}`,
    onlyRegions: (n: number) => n ? `только регионы, в ${HOME.ru.countIn(n)}` : 'только регионы',
    countIn: (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'стране' : 'странах'}`,
    noData: 'Нет данных', noDataNote: 'не ноль, а пробел',
    veryHigh: (n: number) => plural(n, 'страна с очень высоким уровнем', 'страны с очень высоким уровнем', 'стран с очень высоким уровнем'),
    byModelTitle: 'По модели GeoIntel', byMfaTitle: 'По советам МИДов',
    modelNote: 'Идёт война или крупный вооружённый конфликт либо его вероятность очень высока. В скобках — число регионов уровня 5.',
    mfaNote: 'Красный цвет задали советы министерств иностранных дел («не ездить»), войны по данным модели там может и не быть.',
    worse: (n: number) => plural(n, 'страна хуже обычного для себя', 'страны хуже обычного для себя', 'стран хуже обычного для себя'),
    colCountry: 'Страна', colRisk: 'Какой риск вырос', colOdds: 'Шансы события',
    worseNote: 'Страна сравнивается сама с собой; на уровень опасности это не влияет. Число справа — во сколько раз сегодняшние признаки повышают шансы события.',
    worseNone: 'Сейчас ни одна страна не выглядит хуже своего обычного состояния.',
    mine: 'Мои страны',
    mineEmpty: 'Здесь будут страны, за которыми вы следите: их уровень и что поменялось с прошлого визита. Список хранится только в этом браузере.',
    mineCta: 'Открыть страну и нажать «Следить»',
    trustTitle: 'Насколько нам верить',
    trust: (hidden: string) => `Мы проверяем модель на прошлых годах и показываем результат, в том числе там, где она проигрывает простому правилу.${hidden ? ` Где прогноз не точнее простого правила (${hidden}), процента нет: показываем только статус или «фоновый / повышенный».` : ''}`,
    trustCta: 'Проверка точности',
  },
  en: {
    lead: (n: number) => `Danger level 1 to 4 for each of ${n} countries, and up to 5 for regions within a country. Select a country to see what it means for residents, travellers, business and people relocating.`,
    often: 'data are updated daily',
    changesTitle: 'What changed since your visit',
    since: (d: string) => `since ${d}`,
    firstVisit: 'This is your first visit from this browser. Next time, countries whose danger level changed will appear here. The list is kept only in this browser.',
    noLevelChanges: 'No country changed its danger level.',
    higher: 'higher', lower: 'lower', became: 'became', byModel: 'GeoIntel model', byMinistries: 'ministries',
    changesLead: 'Map colour: the higher of "threats in the country" (GeoIntel model) and "for visitors" (ministries). Each change says which assessment moved it.',
    more: (n: number) => `and ${n} more`,
    newUp: (n: number, names: string) => `${n} more ${n === 1 ? 'country' : 'countries'} now show "worse than usual": ${names}.`,
    newVersion: (v: string) => `A new model version (${v}) was released in the meantime. Some changes may come from the method rather than from events.`,
    methodLink: 'How we calculate',
    allChanges: (n: number) => n ? `All changes (${n})` : 'All probability changes',
    mapTitle: 'Danger level by country',
    verdict: (n: number) => n ? `${n} ${n === 1 ? 'country is' : 'countries are'} at a very high danger level` : 'No country is at a very high danger level now',
    deck: (model: number, mfa: number, worse: number) => `${model || mfa ? `${[model ? `${model} by the GeoIntel model` : '', mfa ? `${mfa} by foreign-ministry advice` : ''].filter(Boolean).join(', ')}. ` : ''}${worse ? `${HOME.en.count(worse)} now ${worse === 1 ? 'looks' : 'look'} worse than usual.` : 'No country currently looks worse than its usual state.'}`,
    countLook: (n: number) => `${n}`,
    dataChanges: 'Since the previous data update',
    mapNote: 'Countries whose level changed since your visit are outlined.',
    levelsTitle: 'Countries by level', levelsTotal: 'All countries',
    count: (n: number) => `${n} ${n === 1 ? 'country' : 'countries'}`,
    onlyRegions: (n: number) => n ? `regions only, in ${n} ${n === 1 ? 'country' : 'countries'}` : 'regions only',
    countIn: (n: number) => `${n}`,
    noData: 'No data', noDataNote: 'a gap, not zero',
    veryHigh: (n: number) => (n === 1 ? 'country at a very high level' : 'countries at a very high level'),
    byModelTitle: 'By the GeoIntel model', byMfaTitle: 'By foreign-ministry advice',
    modelNote: 'A war or major armed conflict is under way, or very likely. In brackets: regions at level 5.',
    mfaNote: 'Red because foreign ministries advise against travel; the model data may show no war there.',
    worse: (n: number) => (n === 1 ? 'country worse than usual' : 'countries worse than usual'),
    colCountry: 'Country', colRisk: 'Which risk rose', colOdds: 'Odds of the event',
    worseNote: "Each country is compared with itself; this does not change the danger level. The number shows how many times today's signs raise the odds of the event.",
    worseNone: 'No country currently looks worse than its usual state.',
    mine: 'My countries',
    mineEmpty: 'Countries you follow will appear here: their level and what changed since your last visit. The list is kept only in this browser.',
    mineCta: 'Open a country and press "Follow"',
    trustTitle: 'How far to trust us',
    trust: (hidden: string) => `We test the model on past years and show the result, including where it loses to a simple rule.${hidden ? ` Where a forecast is no better than a simple rule (${hidden}), there is no percentage: only a status or "background / elevated".` : ''}`,
    trustCta: 'Accuracy check',
  },
};
const hl = () => HOME[lang];

// Danger levels remembered per visit, in this browser only, for "what changed since your visit".
// `levels` is the GeoIntel level; `map` and `by` (1.20.0+) the map colour and who set it.
// Before 1.20.0 the map colour was the GeoIntel level, so an old record's `levels` stands for its colour.
interface DangerMemory { at: string; version?: string; levels: Record<string, number>; map?: Record<string, number>; by?: Record<string, 'model' | 'ministries'>; up: string[] }
const DANGER_KEY = 'geointel.dangerVisit.v1';
const DANGER_PREV = 'geointel.dangerPrev.v1';
let dangerPrev: DangerMemory | undefined;
let dangerRemembered = false;
const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
function readMemory(key: string): DangerMemory | undefined {
  try {
    const m: unknown = JSON.parse(stored(key) ?? 'null');
    if (!isRecord(m) || typeof m.at !== 'string' || !isRecord(m.levels)) return undefined;
    return { at: m.at, version: typeof m.version === 'string' ? m.version : undefined, levels: m.levels as Record<string, number>,
      map: isRecord(m.map) ? m.map as Record<string, number> : undefined, by: isRecord(m.by) ? m.by as DangerMemory['by'] : undefined,
      up: Array.isArray(m.up) ? m.up.filter((x): x is string => typeof x === 'string') : [] };
  } catch { return undefined; }
}
function rememberDanger() {
  if (dangerRemembered || !signalsData) return;
  dangerRemembered = true;
  const now: DangerMemory = { at: signalsData.generated_at, version: modelVersion(), levels: {}, map: {}, by: {}, up: [] };
  for (const [iso, c] of Object.entries(signalsData.countries)) {
    if (!c.danger) continue;
    now.levels[iso] = c.danger.level;
    now.map![iso] = c.danger.map_level ?? c.danger.level;
    now.by![iso] = c.danger.map_by ?? 'model';
    if (c.danger.trend.direction === 'up') now.up.push(iso);
  }
  const last = readMemory(DANGER_KEY);
  if (last && last.at === now.at) dangerPrev = readMemory(DANGER_PREV);
  else { dangerPrev = last; if (last) store(DANGER_PREV, JSON.stringify(last)); }
  store(DANGER_KEY, JSON.stringify(now));
}
/** Map colour level remembered from the previous visit. */
const prevMapLevel = (iso3: string) => { const v = dangerPrev?.map?.[iso3] ?? dangerPrev?.levels[iso3]; return typeof v === 'number' ? v : undefined; };
const levelChanged = (iso3: string) => {
  const before = prevMapLevel(iso3);
  const d = signalsData?.countries[iso3]?.danger;
  return before !== undefined && !!d && before !== (d.map_level ?? d.level);
};
/** Which assessment moved the colour: the GeoIntel model or the ministries. */
function changedBy(iso3: string, d: DangerInfo): 'model' | 'ministries' {
  const prevBy = dangerPrev?.by?.[iso3] ?? 'model';
  const nowBy = d.map_by ?? 'model';
  const modelMoved = dangerPrev?.levels[iso3] !== undefined && dangerPrev.levels[iso3] !== d.level;
  if (nowBy === 'ministries') return 'ministries';
  return prevBy === 'ministries' && !modelMoved ? 'ministries' : 'model';
}
const dangerEntries = () => Object.entries(signalsData?.countries ?? {})
  .map(([iso3, c]) => [iso3, c.danger] as const).filter((x): x is readonly [string, DangerInfo] => !!x[1]);
const fiveRegions = (d: DangerInfo) => (d.regional?.max === 5 ? d.regional.max_regions.length : 0);
const openLink = (iso3: string) => `<a href="#country/${iso3}" data-open="${iso3}">${escape(nameOf(iso3))}</a>`;

/** Countries whose map colour moved since the previous visit: the largest moves first. */
const levelMoves = () => (dangerPrev ? dangerEntries().filter(([iso3]) => levelChanged(iso3))
  .map(([iso3, d]) => ({ iso3, from: prevMapLevel(iso3)!, to: d.map_level ?? d.level, by: changedBy(iso3, d) }))
  .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || b.to - a.to || nameOf(a.iso3).localeCompare(nameOf(b.iso3), lang)) : []);
const ARROW = (label: string) => `<svg class="arrow" viewBox="0 0 18 12" aria-label="${label}" role="img"><path d="M1 6h15M11 1l5 5-5 5"/></svg>`;
function levelMoveList(moves: ReturnType<typeof levelMoves>) {
  const h = hl();
  return `<ul class="level-changes">${moves.map((m) => `<li>${openLink(m.iso3)}
    <span class="move">${dangerTile(m.from, lang)}${ARROW(h.became)}${dangerTile(m.to, lang)}</span>
    <span class="chg-word">${m.to > m.from ? h.higher : h.lower}<small>${m.by === 'ministries' ? h.byMinistries : h.byModel}</small></span></li>`).join('')}</ul>`;
}

// Seven rows fit beside the map on a wide screen, five on a smaller one (home.css hides the rest).
const ASIDE_ROWS = 7, ASIDE_ROWS_SMALL = 5;
function changesAside() {
  const h = hl();
  const head = (since = '') => `<div class="aside-head"><h2 id="changes-h">${h.changesTitle}</h2>${since ? `<p>${since}</p>` : ''}</div>`;
  const probs = previousVisit && snapshot ? changesSince(previousVisit, snapshot).length : 0;
  const all = `<a class="more-link" href="#changes">${h.allChanges(probs)}</a>`;
  if (!signalsData) return `<aside class="changes-aside" aria-labelledby="changes-h">${head()}<p class="muted-text">…</p>${all}</aside>`;
  if (!dangerPrev) {
    // A first visit has nothing of its own to compare: the last data update stands in for it.
    const recent = (snapshot?.changes ?? []).filter((x) => x.kind === 'probability_change').slice(0, 3).map((x) => `<li>${openLink(x.iso3)}
      <span class="move-type">${escape(lowerFirst(typeLabel(typeEntry(x.event_type))))}, ${escape(horizonLabel(x.horizon ?? '').toLowerCase())}</span>
      <span class="move move-p">${pct(Number(x.from))}${ARROW(h.became)}<b>${pct(Number(x.to))}</b></span></li>`).join('');
    return `<aside class="changes-aside" aria-labelledby="changes-h">${head()}<p class="muted-text">${h.firstVisit}</p>
      ${recent ? `<h3 class="aside-sub">${h.dataChanges}</h3><ul class="level-changes">${recent}</ul>` : ''}${all}</aside>`;
  }
  const prev = dangerPrev;
  const moved = levelMoves();
  const newUp = dangerEntries().filter(([iso3, d]) => d.trend.direction === 'up' && !prev.up.includes(iso3)).map(([iso3]) => iso3);
  const version = modelVersion();
  return `<aside class="changes-aside" aria-labelledby="changes-h">${head(h.since(formatDate(prev.at)))}
    ${moved.length ? levelMoveList(moved.slice(0, ASIDE_ROWS)) : `<p class="muted-text">${h.noLevelChanges}</p>`}
    <p class="aside-more">${moved.length > ASIDE_ROWS ? `<span class="more-wide">${h.more(moved.length - ASIDE_ROWS)}</span>` : ''}${moved.length > ASIDE_ROWS_SMALL ? `<span class="more-small">${h.more(moved.length - ASIDE_ROWS_SMALL)}</span>` : ''}${all}</p>
    ${newUp.length ? `<p class="aside-text">${escape(h.newUp(newUp.length, newUp.slice(0, 8).map(nameOf).join(', ')))}</p>` : ''}
    ${version && prev.version && prev.version !== version ? `<p class="version-note">${escape(h.newVersion(version))} <a href="#method">${h.methodLink}</a></p>` : ''}</aside>`;
}

/** The map key, set as a small financial table: countries by level with a total under a double
 * rule. Level 5 (regions only) and "no data" are notes below it, never part of the sum. */
function dangerLegend() {
  const h = hl();
  const entries = dangerEntries();
  const count = (l: number) => entries.filter(([, d]) => (d.map_level ?? d.level) === l).length;
  const most = Math.max(1, ...[1, 2, 3, 4].map(count));
  const regions5 = entries.filter(([, d]) => fiveRegions(d) > 0).length;
  const row = (l: number) => `<tr><th scope="row"><button type="button" class="gi-step" data-map-step="d-${l}"><i class="sw-d${l}"></i><b>${l}</b>${escape(dangerName(l, lang))}</button></th>
    <td><span class="lv-bar" aria-hidden="true"><i class="sw-d${l}" style="width:${(count(l) / most) * 100}%"></i></span>${signalsData ? count(l) : ''}</td></tr>`;
  return `<div class="levels" data-map-legend><table data-map-cover><caption>${h.levelsTitle}</caption>
    <tbody>${[4, 3, 2, 1].map(row).join('')}</tbody>
    ${signalsData ? `<tfoot><tr><th scope="row">${h.levelsTotal}</th><td>${entries.length}</td></tr></tfoot>` : ''}</table>
    <div class="levels-notes"><p><i class="sw-d5"></i><span><b>5</b> ${escape(dangerName(5, lang))}: ${signalsData ? h.onlyRegions(regions5) : ''}</span></p>
      <p><i class="sw-none"></i><span>${h.noData}: ${h.noDataNote}</span></p></div></div>`;
}

const isFour = (d: DangerInfo) => (d.map_level ?? d.level) === 4;
const worseNow = () => dangerEntries().filter(([, d]) => d.trend.direction === 'up').sort((a, b) => b[1].trend.ratio - a[1].trend.ratio);

/** The day's conclusion in one sentence, from the same counts the page shows below. */
function verdictLine() {
  const h = hl();
  if (!signalsData) return `<p class="verdict-line is-pending" aria-hidden="true">${h.verdict(25)}</p><p class="hero-deck is-pending" aria-hidden="true">${h.deck(15, 10, 12)}</p>`;
  const four = dangerEntries().filter(([, d]) => isFour(d));
  const mfa = four.filter(([, d]) => d.map_by === 'ministries').length;
  return `<p class="verdict-line" id="verdict">${escape(h.verdict(four.length))}</p><p class="hero-deck">${escape(h.deck(four.length - mfa, mfa, worseNow().length))}</p>`;
}

function homeCards() {
  const h = hl();
  const four = dangerEntries().filter(([, d]) => isFour(d)).sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0]), lang));
  const up = worseNow();
  const ratio = (x: number) => '×' + x.toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
  const run = (list: typeof four) => list.map(([iso3, d]) => `${openLink(iso3)}${fiveRegions(d) ? `\u00a0<span class="five">(${fiveRegions(d)})</span>` : ''}`).join(', ');
  const group = (title: string, note: string, list: typeof four) => list.length ? `<div class="register-group"><h3>${title} <span>${list.length}</span></h3>
    <p class="country-run">${run(list)}</p><p class="muted-text">${note}</p></div>` : '';
  const figure = (id: string, n: number, words: string) => `<h2 id="${id}" class="figure-head"><span class="figure" data-reveal="figure"><span>${n}</span></span> <span class="figure-words">${words}</span></h2>`;
  const veryHigh = four.length ? `<section class="statement" aria-labelledby="vh-h">${figure('vh-h', four.length, h.veryHigh(four.length))}
    <div class="register">${group(h.byModelTitle, h.modelNote, four.filter(([, d]) => d.map_by !== 'ministries'))}${group(h.byMfaTitle, h.mfaNote, four.filter(([, d]) => d.map_by === 'ministries'))}</div></section>` : '';
  const topRatio = Math.max(1.01, ...up.map(([, d]) => d.trend.ratio));
  const worse = `<section class="statement" aria-labelledby="up-h">${figure('up-h', up.length, h.worse(up.length))}
    <div>${up.length ? `<table class="table odds-table"><thead><tr><th scope="col">${h.colCountry}</th><th scope="col">${h.colRisk}</th><th scope="col">${h.colOdds}</th></tr></thead><tbody>${up.slice(0, 8).map(([iso3, d]) => `<tr><th scope="row">${openLink(iso3)}</th>
        <td>${d.trend.risk ? escape(lowerFirst(st(lang).risk[d.trend.risk] ?? labelOf(d.trend.risk))) : ''}</td>
        <td><span class="odds"><span class="odds-bar" aria-hidden="true"><i data-reveal="bar" style="width:${((d.trend.ratio / topRatio) * 100).toFixed(1)}%"></i></span><b>${ratio(d.trend.ratio)}</b></span></td></tr>`).join('')}</tbody></table>`
      : `<p class="muted-text">${h.worseNone}</p>`}${up.length > 8 ? `<p class="table-more">${h.more(up.length - 8)}: ${up.slice(8).map(([iso3]) => openLink(iso3)).join(', ')}</p>` : ''}
      <p class="table-note">${h.worseNote}</p></div></section>`;
  const list = pins().map((iso) => byIso().get(iso)).filter((c): c is CountryEntry => !!c);
  const mine = list.length
    ? `<section class="mine" aria-labelledby="mine-h"><h2 id="mine-h">${h.mine}</h2><ul class="mine-list">${list.map((c) => {
      const d = dangerOf(c);
      return `<li>${openLink(c.iso3)}${d ? `<span class="mine-level">${levelChanged(c.iso3) ? `${dangerTile(prevMapLevel(c.iso3)!, lang)}${ARROW(h.became)}` : ''}${dangerTile(d.map_level ?? d.level, lang)} ${escape(dangerName(d.map_level ?? d.level, lang))}</span>${trendChip(d, lang)}` : ''}</li>`;
    }).join('')}</ul></section>`
    : `<section class="mine is-empty" aria-labelledby="mine-h"><h2 id="mine-h">${h.mine}</h2><p>${h.mineEmpty}</p><a class="button button-outline" href="#country">${h.mineCta}</a></section>`;
  // Followed countries come first for those who follow some; the empty invitation comes last.
  return list.length ? mine + veryHigh + worse : veryHigh + worse + mine;
}

function trustBand() {
  const h = hl();
  const withheld = (snapshot?.event_types ?? []).filter((e) => (snapshot?.countries ?? []).some((c) => {
    const r = c.risks[e.key];
    return r?.question === 'onset_within' && (r.display?.mode === 'status' || r.display?.mode === 'group');
  })).map((e) => lowerFirst(typeLabel(e)));
  return `<section class="trust" aria-labelledby="trust-h"><h2 id="trust-h">${h.trustTitle}</h2><div><p>${escape(h.trust(withheld.join(', ')))}</p>
    <a class="button button-outline" href="#accuracy">${h.trustCta}</a></div></section>`;
}

const mapTitle = () => (eventType === 'view_danger' ? hl().mapTitle : isView(eventType) ? (pickGroups()[0].items.find((i) => i.key === eventType)?.label ?? '') : typeLabel(typeEntry(eventType)));

function overview() {
  const grouped = lens !== 'countries' && !isView(eventType);
  const h = hl();
  const levels = eventType === 'view_danger';
  const note = atlasNote();
  return `<div class="front">
      <section class="hero"><div class="hero-line"><h1>${t().heroTitle}</h1>
        <p class="updated-line"><span class="live-dot" aria-hidden="true"></span>${t().updated} ${snapshot ? formatDate(snapshot.generated_at) : ''}, ${h.often}</p></div>${verdictLine()}</section>
      <section class="atlas" data-map-scope aria-labelledby="map-heading">
        <h2 id="map-heading" class="sr-only">${escape(mapTitle())}</h2>
        ${atlasBar()}
        <div class="atlas-stage${levels ? ' has-levels' : ''}">${mapBlock()}${legend()}</div>
        <div class="atlas-notes"><p>${escape(h.lead(snapshot?.countries.length ?? 0))}</p>${note ? `<p>${escape(note)}</p>` : ''}${levels && dangerPrev && levelMoves().length ? `<p>${h.mapNote}</p>` : ''}</div>
      </section>
      <div class="side">${changesAside()}${grouped ? groupPanel() : briefPanel()}</div>
    </div>
    ${grouped ? groupGrid() : ranking()}
    ${homeCards()}
    ${trustBand()}`;
}

function pinButton(iso3: string) {
  const on = pins().includes(iso3);
  const label = lang === 'ru' ? (on ? 'Вы следите' : 'Следить<span class="wide"> за страной</span>') : (on ? 'Following' : 'Follow<span class="wide"> this country</span>');
  return `<button type="button" class="pin-button" data-pin="${iso3}" aria-pressed="${on}" title="${lang === 'ru' ? 'Страна появится в «Моих странах» на главной; список хранится только в этом браузере' : 'The country appears under "My countries" on the home page; kept only in this browser'}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.6l2.3 4.7 5.2.8-3.8 3.6.9 5.2L10 14.5l-4.6 2.4.9-5.2L2.5 8.1l5.2-.8z"/></svg><span>${label}</span></button>`;
}
const printButton = () => `<button type="button" class="print-button" data-print><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5v9.5M6 8.5l4 4 4-4M3.5 15v2.5h13V15"/></svg><span><span class="wide">${cp().print} </span>PDF</span></button>`;

// ------------------------------------------------------------------ country page
const CP = {
  ru: {
    other: 'Другая страна', updated: 'обновлено', onPage: 'На этой странице', print: 'Сохранить в', report: 'Отчёт о стране',
    changeTitle: 'Что может изменить оценку',
    changeLead: 'Уровень ставится по самой тяжёлой угрозе: он сдвинется, когда сдвинется она.',
    changeSigns: 'Признаки, которые сейчас двигают вероятности', noSigns: 'Активных признаков нет: оценки равны базовым.', allSigns: 'Все признаки',
    changeDates: 'Известные даты', noDates: 'Дат выборов в данных нет.',
    changeScenarios: 'Сценарии с участием страны', scenariosNote: 'Экспертная оценка, на уровень не влияет.', noScenarios: 'Ни один сценарий из каталога не затрагивает страну напрямую.', perYear: 'за год',
    sourcesTitle: 'Источники отчёта',
    sourcesText: (n: number, bad: number) => `Отчёт собран автоматически из ${n} ${plural(n, 'источника', 'источников', 'источников')} данных${bad ? `, из них сейчас ${plural(bad, 'недоступен', 'недоступны', 'недоступны')} ${bad}` : ''}.`,
    sourcesList: 'Список источников', methodLink: 'Как мы считаем', accuracyLink: 'Проверка точности',
    noLevel: 'Уровень опасности для этой страны пока не рассчитан, поэтому советов жителям нет.',
    who: { residents: 'Жителям', travel: 'Путешественникам', business: 'Бизнесу', relocation: 'Переезжающим' },
    adviceTitle: 'Что делать: советы по ролям', whyAdvice: 'Почему такой совет', moreAdvice: 'Ещё советы',
    eventsTitle: 'Что может случиться',
    eventsLead: 'Каждое событие показано так, как его можно честно оценить: где-то процентом с диапазоном, где-то только «фоновый или повышенный», а войну между странами — только статусом.',
    nowTitle: 'Идёт сейчас',
    stillGoing: (h: string) => `Будет ли ещё идти через ${h}`,
    goingOn: 'идёт',
    warTitle: 'Война с другой страной', notGoing: 'не идёт',
    warText: 'Процент для отдельной страны не показываем: на прошлом он не точнее простого правила. В мире новые такие войны начинаются примерно у 1–2 стран из 100 в год.',
    signsLink: 'Признаки подготовки — в разделе «Признаки»',
    onsetTitle: (h: string) => `Вероятность, что событие начнётся в течение ${h}`,
    onsetHint: 'полоса — диапазон оценки (90%); точка — наша оценка',
    lower: 'Ниже среднего по миру',
    groupTitle: 'Без процента: обычный фон или повышенный риск',
    groupHint: 'на прошлом процент по стране не точнее средней по миру',
    groupNote: '«Повышенный» — когда риск страны хотя бы вдвое выше среднего по миру; тогда пишем, во сколько раз.',
    hidden: (h: string) => `На срок «${h}» не показываем: такой прогноз нельзя проверить.`,
    hiddenShort: (h: string) => `на срок «${h}» не показываем`,
    notYet: 'Пока не считаем',
    offToday: 'Сегодня без оценки — источник данных не загрузился, вернётся со следующим обновлением',
    details: 'Подробно по каждому событию — в разделе «Все риски» ниже.',
    neighbours: 'Соседи и последствия',
    background: 'фоновый', elevated: 'повышенный',
    timesAvg: (x: string) => `в ${x} раза выше среднего по миру`,
    coupNote: 'проверка на 2016–2020 годах этого не подтвердила, поэтому на уровень опасности не влияет',
    ofAvg: (x: string) => `${x} от среднего по миру`,
  },
  en: {
    other: 'Another country', updated: 'updated', onPage: 'On this page', print: 'Save as', report: 'Country report',
    changeTitle: 'What could change the rating',
    changeLead: 'The level follows the most severe threat: it moves when that threat moves.',
    changeSigns: 'Signs moving the probabilities now', noSigns: 'No active signs: estimates equal the base rates.', allSigns: 'All signs',
    changeDates: 'Known dates', noDates: 'No election dates in the data.',
    changeScenarios: 'Scenarios that involve the country', scenariosNote: 'An expert judgement; it does not change the level.', noScenarios: 'No scenario in the catalogue involves this country directly.', perYear: 'per year',
    sourcesTitle: 'Sources of this report',
    sourcesText: (n: number, bad: number) => `The report is compiled automatically from ${n} data ${n === 1 ? 'source' : 'sources'}${bad ? `, ${bad} of them unavailable now` : ''}.`,
    sourcesList: 'List of sources', methodLink: 'How we calculate', accuracyLink: 'Accuracy check',
    noLevel: 'No danger level has been computed for this country yet, so there is no advice for residents.',
    who: { residents: 'Residents', travel: 'Travellers', business: 'Business', relocation: 'Relocating' },
    adviceTitle: 'What to do: advice by role', whyAdvice: 'Why this advice', moreAdvice: 'More advice',
    eventsTitle: 'What could happen',
    eventsLead: 'Each event is shown as honestly as it can be estimated: some with a percentage and a range, some only as "background or elevated", and a war with another country only as a status.',
    nowTitle: 'Going on now',
    stillGoing: (h: string) => `Still going on in ${h}`,
    goingOn: 'going on',
    warTitle: 'War with another country', notGoing: 'not going on',
    warText: 'No per-country percentage: on past data it is no better than a simple rule. Worldwide, new wars of this kind start in about 1–2 countries in 100 a year.',
    signsLink: 'Preparation signs are under "Signs"',
    onsetTitle: (h: string) => `Chance the event starts within ${h}`,
    onsetHint: 'bar — estimate range (90%); dot — our estimate',
    lower: 'Below the world average',
    groupTitle: 'No percentage: background or elevated',
    groupHint: 'on past data a per-country percentage is no better than the world average',
    groupNote: '"Elevated" means at least twice the world average; then we say how many times.',
    hidden: (h: string) => `Not shown for "${h}": such a forecast cannot be checked.`,
    hiddenShort: (h: string) => `not shown for "${h}"`,
    notYet: 'Not estimated yet',
    offToday: 'No estimate today: the data source failed to load; back with the next update',
    details: 'Details for every event are in "All risks" below.',
    neighbours: 'Neighbours and knock-on effects',
    background: 'background', elevated: 'elevated',
    timesAvg: (x: string) => `${x}× the world average`,
    coupNote: 'not confirmed on 2016–2020, so it does not change the danger level',
    ofAvg: (x: string) => `${x}× the world average`,
  },
};
const cp = () => CP[lang];

function sectionNav() {
  const items = lang === 'ru'
    ? [['why', 'Почему такой уровень'], ['change', 'Что может изменить'], ['advice', 'Что делать'], ['ministries', 'Советы МИДов'], ['humanitarian', 'Гуманитарная ситуация'], ['regional', 'Регионы'], ['events', 'Что может случиться'], ['country-signals', 'Признаки'], ['assistant', 'Спросить ИИ'], ['country-scenarios', 'Сценарии'], ['neighbours', 'Соседи'], ['country-links', 'Связи'], ['hazards', 'Бедствия'], ['country-migration', 'Миграция'], ['context', 'Экономика и выборы'], ['all-risks', 'Все риски'], ['sources', 'Источники']]
    : [['why', 'Why this level'], ['change', 'What could change'], ['advice', 'What to do'], ['ministries', 'Ministry advice'], ['humanitarian', 'Humanitarian situation'], ['regional', 'Regions'], ['events', 'What could happen'], ['country-signals', 'Signs'], ['assistant', 'Ask AI'], ['country-scenarios', 'Scenarios'], ['neighbours', 'Neighbours'], ['country-links', 'Links'], ['hazards', 'Hazards'], ['country-migration', 'Migration'], ['context', 'Economy and elections'], ['all-risks', 'All risks'], ['sources', 'Sources']];
  return `<nav class="section-nav" aria-label="${cp().onPage}"><p>${cp().onPage}</p>${items.map(([id, label]) => id === 'assistant' ? `<a href="#assistant" data-ask-ai>${label}</a>` : `<a href="#${id}" data-jump="${id}">${label}</a>`).join('')}</nav>`;
}

/** "What could change the rating": what moves the probabilities now, the dates already known and the
 * scenarios that involve the country. Everything here is shown in full further down the page. */
function outlookSection(country: CountryEntry) {
  const c = cp();
  const signs = strongestSigns(viewContext(), signalsData, country.iso3, 4);
  const dates = (country.elections ?? []).filter((e) => new Date(e.date).getTime() > Date.now() - 7 * 864e5).slice(0, 3);
  const scenarios = shownScenarios(scenariosData).filter((s) => s.affected.some((a) => a.iso3 === country.iso3 && (a.role === 'party' || a.role === 'frontline'))).slice(0, 3);
  return `<section class="outlook" id="change" aria-labelledby="change-h"><div class="section-head"><h2 id="change-h">${c.changeTitle}</h2><p>${c.changeLead}</p></div>
    <h3>${c.changeSigns}</h3>${signs ? `<ul class="outlook-signs">${signs}</ul><p><a href="#country-signals" data-jump="country-signals">${c.allSigns}</a></p>` : `<p class="muted-text">${signalsData ? c.noSigns : t().loading}</p>`}
    <h3>${c.changeDates}</h3>${dates.length ? `<ul class="outlook-dates">${dates.map((e) => `<li><b>${escape(formatElectionDate(e.date, e.precision))}</b> ${escape((lang === 'ru' ? e.name_ru : null) ?? e.name_en)}</li>`).join('')}</ul>` : `<p class="muted-text">${c.noDates}</p>`}
    <h3>${c.changeScenarios}</h3>${scenarios.length ? `<ul class="outlook-scenarios">${scenarios.map((s) => { const x = scenarioText(s, '1y', lang); return `<li><a href="#scenarios/${s.key}" data-scenario="${s.key}">${escape(lang === 'ru' ? s.title_ru : s.title_en)}</a><span><b>${escape(x.exact ?? x.word)}</b> ${c.perYear}, ${x.range}</span></li>`; }).join('')}</ul><p class="muted-text">${c.scenariosNote}</p>` : `<p class="muted-text">${scenariosData ? c.noScenarios : t().loading}</p>`}
  </section>`;
}

/** The colophon of the report: how many sources it rests on and which of them are missing now. */
function sourcesSection() {
  const c = cp();
  const list = snapshot?.sources ?? [];
  const bad = list.filter((x) => x.status !== 'ok');
  return `<section class="section" id="sources"><div class="section-head"><h2>${c.sourcesTitle}</h2><p>${escape(c.sourcesText(list.length, bad.length))} <a href="#method">${c.methodLink}</a>, <a href="#accuracy">${c.accuracyLink.toLowerCase()}</a>.</p></div>
    <details><summary>${c.sourcesList}</summary><ul class="source-list">${list.map((x) => `<li>${escape(x.name)}${x.status === 'ok' ? '' : ` <span class="status failed">${t().failed}</span>`}</li>`).join('')}</ul></details></section>`;
}

/** Four advice tiles. Actions follow each tile's own level (never below the danger level); reasons and sources fold away. */
function audienceTiles(country: CountryEntry) {
  const c = cp();
  const d = dangerOf(country);
  const texts = d ? dangerTexts(d.level, lang) : undefined;
  const list = (items: string[]) => items.length ? `<ul class="aud-actions">${items.map((i) => `<li>${escape(i)}</li>`).join('')}</ul>` : '';
  const more = (items: string[]) => items.length ? `<details class="aud-more"><summary>${c.moreAdvice}</summary><ul>${items.map((i) => `<li>${escape(i)}</li>`).join('')}</ul></details>` : '';
  const why = (inner: string) => d ? `<details class="aud-more"><summary>${c.whyAdvice}</summary>${inner}</details>` : `<div class="aud-why">${inner}</div>`;
  const travel = travelOf(country);
  const advisory = country.advisory;
  const uk = country.advisory_uk;
  const links = [advisory?.url ? `<a href="${escape(advisory.url)}" rel="noreferrer">travel.state.gov</a>` : '',
    uk?.url ? `<a href="${escape(uk.url)}" rel="noreferrer">gov.uk</a>` : ''].filter(Boolean).join(' · ');
  const travelExtra = `${travel.regional.length ? `<h4 class="sub">${t().regionalTitle}</h4><ul>${travel.regional.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>` : ''}
    <p class="source-line">${travel.official ? t().officialSource : t().modelSource}${links ? ' · ' + links : ''}</p>
    ${uk?.restrictions?.length ? `<details><summary>${t().ukRestrictions}</summary><p lang="en" class="restr">${uk.restrictions.map(escape).join('<br>')}</p></details>` : ''}
    ${advisory?.summary ? `<details><summary>${t().officialText}</summary><p lang="en">${escape(advisory.summary)}</p></details>` : ''}`;
  const business = businessOf(country);
  const parts = relocationParts(country);
  const residents = texts ? `<article class="verdict aud"><h3>${c.who.residents}</h3><div class="aud-verdict">${dangerBadge(d!.level, lang)}</div>
      <div class="aud-text">${list(texts.residents.slice(0, 2))}${more(texts.residents.slice(2))}</div></article>`
    : `<article class="verdict aud"><h3>${c.who.residents}</h3><p class="muted-text aud-text">${signalsData ? c.noLevel : t().loading}</p></article>`;
  return `<section class="advice" id="advice" aria-labelledby="advice-h"><div class="section-head"><h2 id="advice-h">${c.adviceTitle}</h2></div><div class="aud-grid">${residents}
    <article class="verdict aud"><h3>${c.who.travel}</h3><div class="aud-verdict">${levelBadge('travel', travel.level)}</div>
      <div class="aud-text">${list(texts ? dangerTexts(travel.level, lang).travel.slice(0, 2) : [])}${why(`<ul>${travel.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>${travelExtra}`)}</div></article>
    <article class="verdict aud"><h3>${c.who.business}</h3><div class="aud-verdict">${levelBadge('business', business.level)}</div>
      <div class="aud-text">${list(texts ? dangerTexts(business.level, lang).business.slice(0, 2) : [])}${why(`<ul>${business.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>`)}</div></article>
    <article class="verdict aud relocation"><h3>${c.who.relocation}</h3><div class="aud-verdict">${relocBadge(parts[1].level)}</div>
      <div class="aud-text">${list(texts ? dangerTexts(parts[1].level, lang).relocation.slice(0, 2) : [])}${why(`${parts.map((p) => `<div class="reloc-part"><h4 class="sub">${escape(relocationHorizon(p.horizon, lang))}</h4>
        <span class="level level-${levelClass(p.level)}"><b>${p.level}</b>${escape(relocationLevelLabel(p.level, lang))}</span><ul>${p.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>${(p.notes ?? []).map((n) => `<p class="muted-text small">${escape(n)}</p>`).join('')}</div>`).join('')}
        ${relocationHazards(country)}${relocationPolicy(country.iso3)}<p class="muted-text small">${escape(relocationNote(lang))}</p>`)}</div></article>
  </div></section>`;
}

/** Warning next to a forecast that did worse than a simple rule on past data. */
function worseNote(key: string, state: string) {
  const b = skillOf(timeMachineData, key, state);
  if (!b || b[2] >= 0) return '';
  return `<span class="ev-warn">${lang === 'ru'
    ? (state === 'continuation' ? 'На прошлом этот прогноз был хуже правила «идёт — значит продолжится».' : 'На прошлом этот прогноз был хуже простого правила.')
    : (state === 'continuation' ? 'On past data this forecast did worse than the rule "if it is going on, it continues".' : 'On past data this forecast did worse than a simple rule.')} <a href="#accuracy">${lang === 'ru' ? 'Подробнее' : 'More'}</a></span>`;
}

/** "What could happen": event types grouped by how honestly they can be shown. */
function eventsSection(country: CountryEntry) {
  const c = cp();
  const h = horizon;
  const hLabel = horizonLabel(h);
  const types = (snapshot?.event_types ?? []).filter((e) => e.available && country.risks[e.key]);
  const risk = (e: EventTypeEntry) => country.risks[e.key];
  const range = (v: Probability) => `${pct(v.low)} – ${pct(v.high)}`;
  const hiddenRow = `<p class="ev-hidden">${escape(c.hidden(hLabel))}</p>`;
  // 1.22.1: the monthly conflict model on its own line (its own question, checked on 2000–2020).
  const mc = country.monthly_conflict;
  const monthCard = mc ? `<div class="ev-card"><h3>${escape(lang === 'ru' ? 'Бои в ближайший месяц' : 'Fighting this month')}</h3>
    <span class="ev-sub">${escape(lang === 'ru' ? 'Хотя бы один погибший в боях с участием государства (внутренний конфликт или война с другой страной)' : 'At least one death in fighting involving a state (internal conflict or war with another country)')}: <b>${pct(mc.p)}</b> <span class="nowrap">(${range(mc)})</span></span>
    <span class="ev-sub muted-text small">${escape(lang === 'ru' ? `Помесячная модель, проверена на 2000–2020 годах. Основа — сколько людей погибло в боях за последние известные три месяца (UCDP): ${mc.deaths_m2_m4 ? mc.deaths_m2_m4.toLocaleString('ru-RU') : 'никого'}.` : `Monthly model, checked on 2000–2020. Based on battle deaths in the last three known months (UCDP): ${mc.deaths_m2_m4 ? mc.deaths_m2_m4.toLocaleString('en-GB') : 'none'}.`)}</span></div>` : '';
  // Going on now: the continuation question, plus the humanitarian situation.
  const ongoing = types.filter((e) => risk(e).question === 'active_at_end').map((e) => {
    const r = risk(e);
    const v = r.horizons[h];
    return `<div class="ev-now"><div class="ev-now-head"><b>${escape(typeLabel(e))}</b><span class="pill-active">${c.goingOn}</span></div>
      ${isHidden(r, h) ? hiddenRow : `<span class="ev-sub">${escape(c.stillGoing(t().horizonAccusative[h]))}: <b>${pct(v.p)}</b> <span class="nowrap">(${range(v)})</span></span>${worseNote(e.key, 'continuation')}`}</div>`;
  });
  const hum = humanitarianLine(country.humanitarian_severity, lang);
  if (hum) ongoing.push(`<div class="ev-now"><div class="ev-now-head"><b>${escape(hum.title)}</b><span class="hum-pill hum-${hum.band}">${escape(hum.state.toLowerCase())}</span></div>
    <span class="ev-sub">${escape(hum.text)} <a href="#humanitarian" data-jump="humanitarian">${lang === 'ru' ? 'Подробнее' : 'More'}</a></span></div>`);
  const status = types.filter((e) => risk(e).question === 'onset_within' && risk(e).display?.mode === 'status');
  const nowCard = ongoing.length ? `<div class="ev-card"><h3>${c.nowTitle}</h3>${ongoing.join('')}</div>` : '';
  const warCards = status.map((e) => `<div class="ev-card"><div class="ev-now-head"><h3>${escape(e.key === 'interstate_conflict' ? c.warTitle : typeLabel(e))}</h3><span class="status-pill">${c.notGoing}</span></div>
    <p class="ev-sub">${escape(c.warText)}</p><a class="more-link" href="#country-signals" data-jump="country-signals">${c.signsLink}</a></div>`).join('');
  // Onset with a percentage.
  const onset = types.filter((e) => risk(e).question === 'onset_within' && !risk(e).display);
  const shown = onset.filter((e) => isHidden(risk(e), h) || (() => { const avg = worldAverage(e.key, h); return !avg || risk(e).horizons[h].p / avg > 0.67; })())
    .sort((a, b) => Number(isHidden(risk(a), h)) - Number(isHidden(risk(b), h)) || risk(b).horizons[h].p - risk(a).horizons[h].p);
  const lower = onset.filter((e) => !shown.includes(e)).sort((a, b) => risk(b).horizons[h].p - risk(a).horizons[h].p);
  // One scale for all rows of the card, no longer than they need; its figures stand on top.
  const evMax = scaleMax(shown.filter((e) => !isHidden(risk(e), h)).flatMap((e) => [risk(e).horizons[h].high, worldAverage(e.key, h) ?? 0]));
  const row = (e: EventTypeEntry) => {
    const r = risk(e);
    if (isHidden(r, h)) return `<div class="ev-row"><b class="ev-title">${escape(typeLabel(e))}</b><p class="ev-hidden ev-span">${escape(c.hidden(hLabel))}</p></div>`;
    const v = r.horizons[h];
    return `<div class="ev-row"><b class="ev-title">${escape(typeLabel(e))}</b><span class="ev-p">${pct(v.p)}</span>
      <span class="ev-bar" role="img" aria-label="${escape(range(v))}">${rangeBar(v, band(v.p), false, evMax, worldAverage(e.key, h))}</span>
      <span class="ev-range">${range(v)} · ${escape(comparison(e.key, h, v.p) || '')}</span>${worseNote(e.key, 'onset') || worseNote(e.key, 'all')}</div>`;
  };
  const onsetCard = onset.length ? `<div class="ev-card ev-wide"><div class="ev-card-head"><h3>${escape(c.onsetTitle(t().horizonGenitive[h]))}</h3><span class="muted-text small">${c.onsetHint}</span></div>
    ${shown.some((e) => !isHidden(risk(e), h)) ? `<div class="ev-row gi-ev-axis" aria-hidden="true"><span></span><span></span><span class="ev-bar">${scaleTicks(evMax)}</span><span class="ev-range gi-tip-key">${lang === 'ru' ? 'среднее по миру' : 'world average'}</span></div>` : ''}
    ${shown.map(row).join('')}
    ${lower.length ? `<p class="ev-lower"><b>${c.lower}:</b> ${lower.map((e) => `${escape(lowerFirst(typeLabel(e)))} ${pct(risk(e).horizons[h].p)} <span class="nowrap">(${range(risk(e).horizons[h])})</span>`).join(', ')}.</p>` : ''}</div>` : '';
  // Shown as a group only.
  const grouped = types.filter((e) => risk(e).question === 'onset_within' && risk(e).display?.mode === 'group');
  const groupCell = (e: EventTypeEntry) => {
    const r = risk(e);
    const d = r.display!;
    const x = (d.ratio ?? 1).toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
    const text = isHidden(r, h) ? c.hiddenShort(hLabel) : d.group === 'elevated' ? `${c.elevated} — ${c.timesAvg(x)}${e.key === 'coup_attempt' ? `; ${c.coupNote}` : ''}` : `${c.background} — ${c.ofAvg(x)}`;
    return `<div class="ev-group${d.group === 'elevated' && !isHidden(r, h) ? ' is-elevated' : ''}"><b>${escape(typeLabel(e))}</b><span>${escape(text)}</span></div>`;
  };
  const groupCard = grouped.length ? `<div class="ev-card ev-wide"><div class="ev-card-head"><h3>${c.groupTitle}</h3><span class="muted-text small">${c.groupHint}</span></div>
    <div class="ev-groups">${grouped.map(groupCell).join('')}</div><p class="muted-text small">${c.groupNote}</p></div>` : '';
  const missing = (snapshot?.event_types ?? []).filter((e) => !(e.available && country.risks[e.key]));
  // A modelled type that is missing today lost its source (e.g. GDACS timed out): say so, not "not estimated yet".
  const offToday = missing.filter((e) => e.modeled && !e.available);
  const notYet = missing.filter((e) => !offToday.includes(e));
  const typeList = (list: EventTypeEntry[]) => list.map((e) => escape(lowerFirst(typeLabel(e)))).join(', ');
  return `<section class="events" id="events" aria-labelledby="ev-h">
    <div class="events-head"><div><h2 id="ev-h">${c.eventsTitle}</h2><p>${c.eventsLead}</p></div>${horizonSwitch()}</div>
    ${nowCard || monthCard || warCards ? `<div class="ev-cards">${nowCard}${monthCard}${warCards}</div>` : ''}${onsetCard}${groupCard}
    ${offToday.length ? `<p class="muted-text small">${c.offToday}: ${typeList(offToday)}.</p>` : ''}
    ${notYet.length ? `<p class="muted-text small">${c.notYet}: ${typeList(notYet)}.</p>` : ''}
    <p class="muted-text small"><a href="#all-risks" data-jump="all-risks">${c.details}</a></p>
  </section>`;
}

const medianCache = new Map<string, number | null>();
function typeMedian(key: string, h: HorizonKey): number | null {
  const id = `${snapshot?.generated_at}|${key}|${h}`;
  if (!medianCache.has(id)) {
    // Only "will it start" values: for a country at war the same field means "will it still be
    // going on", a different event (Fable round 7, #2).
    const values = (snapshot?.countries ?? []).filter((c) => !c.risks[key]?.active && c.risks[key]?.question !== 'active_at_end')
      .map((c) => c.risks[key]?.horizons[h]?.p).filter((v): v is number => typeof v === 'number').sort((a, b) => a - b);
    medianCache.set(id, values.length ? values[Math.floor(values.length / 2)] : null);
  }
  return medianCache.get(id)!;
}

function explainBlock(entry: EventTypeEntry, risk: CountryEntry['risks'][string]) {
  const h = (snapshot?.horizons ?? []).find((x) => x.key === '1y');
  const cell = risk.horizons['1y'];
  // No "1 in N" comparisons for numbers the site does not show (audit F4).
  if (!h || !cell || risk.display || isHidden(risk, '1y')) return '';
  const lines = explain({
    key: entry.key, sphere: (entry.group ?? 'conflict') as 'conflict' | 'natural' | 'society', p: cell.p,
    horizonLabel: lang === 'ru' ? h.label_ru : h.label_en, median: typeMedian(entry.key, '1y'),
    p10: isHidden(risk, '10y') ? null : risk.horizons['10y']?.p ?? null, active: !!risk.active, lang,
  });
  return `<details class="explain"><summary>${lang === 'ru' ? 'Как понимать эти цифры' : 'How to read these numbers'}</summary><ul>${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul></details>`;
}

function viewsNote(country: CountryEntry, risk: CountryEntry['risks'][string]) {
  const v = country.external?.views;
  if (!v) return '';
  const own = risk.own_horizons?.['1y'];
  if (lang === 'ru') {
    const head = `ViEWS (Уппсала, PRIO), для сравнения: вероятность боевых потерь в стране — ${pct(v.p1m)} в этом месяце, ${pct(v.p12m)} за 12 месяцев (диапазон ${pct(v.p12m_low)}–${pct(v.p12m_high)}).`;
    const tail = risk.model === 'views_blend'
      ? ` Цифры выше — смесь: 70% ViEWS и 30% нашей модели${own ? ` (наша модель отдельно: ${pct(own.p)} за год)` : ''}.`
      : v.skipped === 'interstate_war'
        ? ' ViEWS считает все бои на территории, включая войну с другим государством, поэтому в наш расчёт не входит.'
        : ' Порог события у ViEWS, по-видимому, ниже нашего (возможно, хотя бы один погибший в бою, а не 25 за год), поэтому в наш расчёт не входит, пока определение не подтверждено.';
    return `<p class="basis views-note">${escape(head + tail)}</p>`;
  }
  const head = `ViEWS (Uppsala, PRIO), for comparison: probability of battle deaths in the country — ${pct(v.p1m)} this month, ${pct(v.p12m)} over 12 months (range ${pct(v.p12m_low)}–${pct(v.p12m_high)}).`;
  const tail = risk.model === 'views_blend'
    ? ` The figures above blend 70% ViEWS with 30% our model${own ? ` (our model alone: ${pct(own.p)} per year)` : ''}.`
    : v.skipped === 'interstate_war'
      ? ' ViEWS counts all fighting on the territory, including a war with another state, so it is not used in our figures.'
      : ' The ViEWS event threshold appears lower than ours (possibly one battle death, not 25 a year), so it is not used in our figures until the definition is confirmed.';
  return `<p class="basis views-note">${escape(head + tail)}</p>`;
}

function countryPage() {
  const country = byIso().get(selected);
  const horizons = snapshot?.horizons ?? [];
  const block = (entry: EventTypeEntry) => {
    const risk = country?.risks[entry.key]!;
    // Types without a percentage say the same for every horizon: once is enough.
    const sameForAll = risk.question === 'onset_within' && (risk.display?.mode === 'status' || risk.display?.mode === 'group');
    return `<article class="risk-block"><div class="risk-head"><h4>${escape(typeLabel(entry))}</h4>${risk.active ? ongoingTag() : ''}
      <p class="question">${escape(questionText(entry.key, risk))}</p></div>
      ${sameForAll ? `<div class="risk-same">${value(risk, horizons.find((h) => !isHidden(risk, h.key))?.key ?? '1y', 'lg')}</div>`
        : `<div class="horizon-grid">${horizons.map((h) => `<div${h.key === '1y' ? ' class="is-main"' : ''}><span class="h-label">${escape(lang === 'ru' ? h.label_ru : h.label_en)}</span>${value(risk, h.key, 'lg')}</div>`).join('')}</div>
      `}
      <div class="risk-notes">${!sameForAll && horizons.some((h) => isHidden(risk, h.key)) ? `<p class="basis">${escape(t().dashNote)}</p>` : ''}
      <p class="basis">${escape(t().basis(risk.basis.exposure_years, risk.basis.event_years, risk.basis.last_event_year))} ${t().confidence}: ${confidenceText(risk.confidence)}.</p>
      ${entry.key === 'internal_armed_conflict' ? viewsNote(country!, risk) : ''}
      ${explainBlock(entry, risk)}
      <details><summary>${t().definition}</summary><p>${escape(lang === 'ru' ? entry.resolution_ru : entry.resolution_en)}</p></details></div>
    </article>`;
  };
  const types = snapshot?.event_types ?? [];
  const groups = [['conflict', t().groupConflict], ['natural', t().groupNatural], ['society', t().groupSociety]] as const;
  const blocks = groups.map(([group, label]) => {
    const inGroup = types.filter((e) => (e.group ?? 'conflict') === group);
    const ready = inGroup.filter((e) => e.available && country?.risks[e.key]);
    const missing = inGroup.filter((e) => !(e.available && country?.risks[e.key]));
    if (!inGroup.length) return '';
    return `<div class="risk-group"><div class="risk-cols"><h3 class="group-title">${escape(label)}</h3><div class="risk-cols-h" aria-hidden="true">${horizons.map((h) => `<span class="${h.key === '1y' ? 'is-main' : ''}">${escape(lang === 'ru' ? h.label_ru : h.label_en)}</span>`).join('')}</div></div>${ready.map(block).join('')}
      ${missing.length ? `<p class="missing">${missing.map((e) => `${escape(typeLabel(e))} — ${!e.modeled ? t().inProgress : t().unavailable}`).join(' · ')}</p>` : ''}</div>`;
  }).join('');
  const c = cp();
  const d = country ? dangerOf(country) : undefined;
  const name = countryName(country, selected);
  // The cover: the country, the conclusion in one sentence and the level on a plate in its own colour.
  const cover = `<section class="cover${d ? ` level-hero danger-l${d.level}` : ''}"${d ? ' id="alert-card"' : ''}>
      <div class="cover-text"><p class="crumbs"><a href="#overview">${t().navOverview}</a><span class="crumb-sep"> / </span>${c.report}${snapshot ? `, ${c.updated} ${formatDate(snapshot.generated_at)}` : ''}</p>
        <div class="country-title"><h1${name.length > 16 ? ` class="is-long"` : ''}>${escape(name)}</h1></div>
        ${d ? `<p class="lh-meaning">${escape(levelMeaning(d, lang))}</p>` : ''}
        <div class="cover-actions">${country ? pinButton(country.iso3) : ''}${printButton()}
          <label class="select compact other-country"><span>${c.other}</span><select data-field="country">${countryOptions()}</select></label></div></div>
      ${d ? levelPlate(d, lang) + levelRatings(d, lang, pct, escape) : ''}
    </section>`;
  if (!country) return cover;
  return `${cover}
    <div class="report">${sectionNav()}<div class="report-body">
    ${d ? '' : signalsData ? countryAlert(country) : ''}
    <div class="why-grid">${d ? dangerWhy(d, lang, labelOf, pct, escape, (risk, p12) => yearRangeOf(country, risk, p12)) : ''}${outlookSection(country)}</div>
    ${d ? historyCard(d) : ''}
    ${audienceTiles(country)}
    ${d ? ministriesCard(d, lang, escape) : ''}
    ${humanitarianCard(country.humanitarian_severity, lang, escape)}
    <section class="section" id="regional" aria-live="polite"></section>
    ${eventsSection(country)}
    <section class="section" id="country-signals">${countrySignals(viewContext(), signalsData, country)}</section>
    ${askCard(country)}
    <section class="section" id="country-scenarios">${countryScenarios(viewContext(), scenariosData, selected)}</section>
    ${neighboursCard(country)}
    <section class="section" id="country-links">${linksSection(viewContext(), selected, chainEvent, neighbourCodes(selected), linksData)}</section>
    <section class="section hazards" id="hazards" aria-live="polite"><div class="section-head"><h2>${t().hazardsTitle}</h2><p>${t().hazardsLead}</p></div>
      <div class="loading-inline">${t().hazardsLoading}</div></section>
    <section class="section" id="country-migration">${migrationSection(viewContext(), selected, linksData)}</section>
    ${contextSection(country)}
    <section class="section" id="all-risks"><div class="section-head"><h2>${t().allRisks}</h2><p>${t().intervalText}</p></div><div class="risk-blocks">${blocks}</div></section>
    ${sourcesSection()}
    </div></div>`;
}

/** How the level has moved; shown once the data carry a history (danger.history). */
function historyCard(d: DangerInfo) {
  if (!d.history) return '';
  const ru = lang === 'ru', title = ru ? 'Как менялся уровень' : 'How the level has moved';
  const chart = levelHistory(d.history, { label: title, day: (iso) => dayText(iso, lang).replace(/ \d{4}.*$/, ''), none: ru ? 'нет данных' : 'no data',
    level: (n) => `${ru ? 'уровень' : 'level'} ${n} — ${dangerName(n, lang).toLowerCase()}`, version: (v) => (ru ? `новая версия модели ${v}: скачок в этот день может быть от методики` : `new model version ${v}: a jump on this day may come from the method`) });
  return chart && `<div class="card gi-history-card"><div><h2>${title}</h2>${d.history.versions?.length ? `<p class="muted-text small gi-version-key">${ru ? 'новая версия модели' : 'new model version'}</p>` : ''}</div>${chart}</div>`;
}

function neighboursCard(country: CountryEntry) {
  const lines = spillover(country, neighbourCountries(country), (c) => countryName(c), lang);
  const blocs = groupsOf(country.iso3).filter((g) => g.kind === 'bloc');
  return `<section class="section" id="neighbours"><div class="section-head"><h2>${cp().neighbours}</h2><p>${t().forOthers}</p></div>
    <ul class="plain-list">${lines.map((l) => `<li>${escape(l)}</li>`).join('')}</ul>
    ${blocs.length ? `<h3 class="sub">${t().memberOf}</h3><p class="muted-text">${blocs.map((g) => escape(groupName(g, lang)) + (groupNote(g, lang) ? ` — ${escape(groupNote(g, lang)!)}` : '')).join('<br>')}</p>` : ''}</section>`;
}

function countryAlert(country: CountryEntry) {
  const entry = signalsData?.countries[country.iso3];
  if (!entry) return '';
  const risk = entry.alert?.risk ? labelOf(entry.alert.risk) : '';
  return alertCard(entry.alert, lang, (p) => percent(p, lang), escape, risk ? `${t().alertBy}: ${risk}` : '');
}

function relocationParts(country: CountryEntry) {
  // Only scenarios the site shows (audit F6); good-news scenarios are skipped in the verdict.
  // A country that fights only abroad (e.g. strikes from afar) is not a battleground: its
  // "party" scenarios do not make a move there riskier.
  const abroad = (dangerOf(country)?.drivers ?? []).some((d) => d.risk === 'interstate_conflict' && d.active && d.abroad);
  const scen = shownScenarios(scenariosData).flatMap((s) => s.affected.filter((a) => a.iso3 === country.iso3 && !(abroad && a.role === 'party'))
    .map((a) => ({ title: lang === 'ru' ? s.title_ru : s.title_en, role: a.role, polarity: s.polarity, horizons: s.horizons as Record<string, { p: number }>,
      text: (h: '1y' | '5y' | '10y') => scenarioText(s, h, lang).text })));
  // The headline may sit at most one step above the danger level, which already counts every
  // ongoing event; the short horizon is never below it (audit F1).
  // Bounds come from the map colour (the higher of the two assessments): a red country is never
  // "suitable", a green one never above "plan B" (Fable round 7, #5).
  const danger = Math.min(4, dangerOf(country)?.level ?? 1);
  const map = Math.min(4, dangerOf(country) ? mapLevelOf(country) : 1);
  return relocationVerdict(country, scen, labelOf, lang, ongoingOf(country)).map((p) => ({
    ...p, level: Math.max(p.horizon === 'short' ? danger : 1, map >= 4 ? 3 : 1, Math.min(p.level, map + 1)) as 1 | 2 | 3 | 4,
  }));
}

function relocationHazards(country: CountryEntry) {
  const r = relocationRegional(country, hazardsData, labelOf, lang, t().months);
  if (!r.notes.length) return '';
  return `<div class="reloc-part"><p class="small">${escape(r.lead)}</p><ul>${r.notes.map((n) => `<li>${escape(n)}</li>`).join('')}</ul></div>`;
}

function relocationPolicy(iso3: string) {
  const p = linksData?.countries[iso3]?.migration?.policy;
  if (!p || !p.entries.length) return '';
  const word = p.d365 > 0 ? (lang === 'ru' ? 'ужесточение' : 'tightening') : p.d365 < 0 ? (lang === 'ru' ? 'смягчение' : 'easing') : (lang === 'ru' ? 'изменения в обе стороны' : 'changes both ways');
  const text = lang === 'ru'
    ? `Правила въезда и проживания для иностранцев: за 12 месяцев сообщалось о ${word === 'изменения в обе стороны' ? 'изменениях в обе стороны' : word === 'ужесточение' ? 'ужесточении' : 'смягчении'} (подробнее в разделе «Миграция»).`
    : `Entry and residence rules for foreigners: ${word} reported over 12 months (see Migration).`;
  return `<p class="small">${escape(text)}</p>`;
}

const macro = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1)).replace('.', lang === 'ru' ? ',' : '.') + '%';

function sparkline(values: number[]) {
  const max = Math.max(...values, 1e-9), min = Math.min(...values, 0);
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * 200},${40 - ((v - min) / (max - min || 1)) * 36}`).join(' ');
  return `<svg class="spark" viewBox="0 0 200 42" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

function contextSection(country: CountryEntry) {
  const items: string[] = [];
  const elections = (country.elections ?? []).filter((e) => new Date(e.date).getTime() > Date.now() - 7 * 864e5).slice(0, 4);
  if (elections.length) {
    items.push(`<article class="ctx"><h3>${t().ctxElections}</h3><ul>${elections.map((e) => `<li><strong>${escape(formatElectionDate(e.date, e.precision))}</strong> — ${escape((lang === 'ru' ? e.name_ru : null) ?? e.name_en)}</li>`).join('')}</ul></article>`);
  }
  const o = country.outlook;
  if (o?.growth || o?.inflation) {
    const years = Object.keys({ ...(o.growth ?? {}), ...(o.inflation ?? {}) }).sort();
    items.push(`<article class="ctx"><h3>${t().ctxImf}</h3><table class="mini"><thead><tr><td></td>${years.map((y) => `<th>${y}</th>`).join('')}</tr></thead><tbody>
      <tr><th>${t().ctxGrowth}</th>${years.map((y) => `<td>${o.growth?.[y] !== undefined ? macro(o.growth[y]) : '—'}</td>`).join('')}</tr>
      <tr><th>${t().ctxInflation}</th>${years.map((y) => `<td>${o.inflation?.[y] !== undefined ? macro(o.inflation[y]) : '—'}</td>`).join('')}</tr>
      ${o.debt ? `<tr><th>${t().ctxDebt}</th>${years.map((y) => `<td>${o.debt?.[y] !== undefined ? macro(o.debt[y]) : '—'}</td>`).join('')}</tr>` : ''}</tbody></table>
      <p class="muted-text small">${t().ctxImfNote}</p></article>`);
  }
  if (country.democracy) {
    const v = country.democracy.value;
    items.push(`<article class="ctx"><h3>${t().ctxDemocracy}</h3><p class="big">${v.toFixed(2).replace('.', lang === 'ru' ? ',' : '.')}<small> / 1</small></p>
      <p class="muted-text small">${t().ctxDemocracyNote(country.democracy.year, v)}</p></article>`);
  }
  if (country.gpr && country.gpr.ratio_12m !== null) {
    items.push(`<article class="ctx"><h3>${t().ctxGpr}</h3>${sparkline(country.gpr.values)}
      <p class="muted-text small">${t().ctxGprNote(country.gpr.ratio_12m.toFixed(1).replace('.', lang === 'ru' ? ',' : '.'), country.gpr.latest_month)}</p></article>`);
  }
  return items.length ? `<section class="section" id="context"><div class="section-head"><h2>${t().ctxTitle}</h2><p>${t().ctxLead}</p></div><div class="ctx-grid">${items.join('')}</div></section>` : '';
}

function formatElectionDate(value: string, precision: 'day' | 'month' | 'year') {
  const d = new Date(value);
  if (precision === 'year') return String(d.getUTCFullYear());
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', precision === 'month'
    ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d);
}

function seasonChart(months: number[]) {
  const max = Math.max(...months, 1);
  return `<div class="season" role="img" aria-label="${escape(t().hazardSeason)}">${months.map((n, i) =>
    `<span><i style="height:${Math.max((n / max) * 100, n ? 8 : 2)}%"${n ? '' : ' class="zero"'}></i><small>${t().months[i]}</small></span>`).join('')}</div>`;
}

function hazardCard(type: string, h: HazardSummary) {
  const entry = typeEntry(type);
  const events = h.events.slice(0, 6).map((e) => `<li><span class="dot ${e.alert === 'Red' ? 'red' : 'orange'}"></span>
    <span class="ev-name">${escape(hazardName(e.name, lang) || typeLabel(entry))}</span>
    <span class="ev-meta">${e.month ? t().months[e.month - 1] + ' ' : ''}${e.year}${(lang === 'ru' ? e.region_ru : e.region_en) ? ' · ' + escape((lang === 'ru' ? e.region_ru : e.region_en)!) : ''}${severityText(e.severity, lang) ? ' · ' + escape(severityText(e.severity, lang)) : ''}</span></li>`).join('');
  const regions = (type === 'tropical_cyclone' ? [] : h.regions ?? []).slice(0, 6).map((r) => `${escape(lang === 'ru' ? r.ru : r.en)} (${r.n})`).join(', ');
  return `<article class="hazard-card"><div class="hazard-head"><h3>${escape(typeLabel(entry))}</h3>
      <p>${escape(t().hazardCount(h.count, h.red, h.first_year, h.last_year))}</p>
      ${regions ? `<p class="where"><strong>${t().hazardWhere}:</strong> ${regions}</p>` : ''}</div>
    <div class="hazard-cols"><div><h4>${t().hazardSeason}</h4>${seasonChart(h.months)}</div>
      <div><h4>${t().hazardEvents}</h4><ul class="events">${events}</ul></div></div>
    <p class="impact"><strong>${t().hazardImpactTitle}.</strong> ${escape(t().impacts[type] ?? '')}</p></article>`;
}

async function fillHazards(iso3: string) {
  const [details, lib] = await Promise.all([loadHazards(), loadMap()]);
  const node = root.querySelector<HTMLElement>('#hazards');
  if (!node || currentPage() !== 'country' || selected !== iso3) return;
  const head = node.querySelector('.section-head')?.outerHTML ?? '';
  const data = details?.countries[iso3];
  const order = ['major_earthquake', 'tsunami', 'tropical_cyclone', 'flood', 'volcano', 'drought', 'wildfire'];
  const kinds = order.filter((k) => data?.[k]?.count);
  if (!data || !kinds.length) {
    node.innerHTML = head + `<p class="muted-text">${t().hazardsNone}</p><p class="muted-text small">${t().tornadoNote}</p>`;
    return;
  }
  const points = kinds.flatMap((k) => data[k].events
    .filter((e) => e.lat !== null && e.lon !== null)
    .map((e) => ({ lat: e.lat!, lon: e.lon!, cls: (e.alert === 'Red' ? 'red' : 'orange') + ' hz-' + k,
      title: `${typeLabel(typeEntry(k))}: ${hazardName(e.name, lang)} (${e.year})${severityText(e.severity, lang) ? ', ' + severityText(e.severity, lang) : ''}` })));
  node.innerHTML = head + `<div class="hazard-layout"><div class="country-map"><svg viewBox="0 0 600 340" role="img" aria-label="${escape(t().hazardsTitle)}"></svg>
      <div class="cm-legend"><span><i class="red"></i>${t().alertRed}</span><span><i class="orange"></i>${t().alertOrange}</span></div></div>
    <div class="hazard-cards">${kinds.map((k) => hazardCard(k, data[k])).join('')}</div></div>
    <p class="muted-text small">${t().tornadoNote}</p>`;
  const svg = node.querySelector<SVGSVGElement>('.country-map svg');
  const country = byIso().get(iso3);
  const key = country?.numeric ?? (iso3 === 'XKX' ? 'name:Kosovo' : '');
  if (svg && (!lib || !lib.drawCountryMap(svg, key, points))) svg.closest('.country-map')?.remove();
}

const CHANGE_ROWS = 6;
/** Changes grouped by event and horizon, the largest moves first: a revised method moves dozens of
 * countries by the same amount, and one list of them said the same line eighty times. */
function changeList(changes: Change[]) {
  if (!changes.length) return notice(t().noChanges);
  const countries = byIso();
  // One scale for the whole list, so the rows can be compared.
  const max = scaleMax(changes.flatMap((c) => (c.kind === 'state_change' ? [] : [Number(c.from), Number(c.to), countries.get(c.iso3)?.risks[c.event_type]?.horizons[c.horizon as HorizonKey]?.high ?? 0])));
  const name = (change: Change) => `<button type="button" class="link" data-select="${change.iso3}">${escape(countryName(countries.get(change.iso3), change.iso3))}</button>`;
  const groups = new Map<string, Change[]>();
  for (const change of changes) {
    const key = change.kind === 'state_change' ? 'state' : `${change.event_type}|${change.horizon ?? ''}`;
    groups.set(key, [...(groups.get(key) ?? []), change]);
  }
  const row = (change: Change) => {
    if (change.kind === 'state_change') {
      return `<li class="is-state">${name(change)}<span class="change-type">${escape(typeLabel(typeEntry(change.event_type)))}</span><strong class="${change.to === 'active_at_end' ? 'up' : 'down'}">${change.to === 'active_at_end' ? t().stateStarted : t().stateEnded}</strong></li>`;
    }
    const delta = change.delta ?? 0;
    const pp = (Math.abs(delta) * 100).toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
    const now = countries.get(change.iso3)?.risks[change.event_type]?.horizons[change.horizon as HorizonKey];
    return `<li>${name(change)}<span class="change-detail">${pct(Number(change.from))}${ARROW(hl().became)}<strong>${pct(Number(change.to))}</strong></span>
      <span class="change-delta ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : '−'}${pp}\u00a0${t().pp}</span>${changeScale(Number(change.from), Number(change.to), { low: now?.low, high: now?.high, max })}</li>`;
  };
  // Conflicts that started or ended come first: they matter more than any shift of a figure.
  const order = [...groups].sort((a, b) => Number(b[0] === 'state') - Number(a[0] === 'state') || Math.abs(b[1][0].delta ?? 0) - Math.abs(a[1][0].delta ?? 0));
  return `<div class="change-groups">${order.map(([key, list]) => {
    const [first] = list;
    const heading = key === 'state' ? t().changesState : `${escape(typeLabel(typeEntry(first.event_type)))}, ${escape(horizonLabel(first.horizon ?? '').toLowerCase())}`;
    const rest = list.slice(CHANGE_ROWS);
    return `<section class="change-group"><h3>${heading} <span>${hl().count(new Set(list.map((x) => x.iso3)).size)}</span></h3>
      ${key === 'state' ? '' : `<div class="gi-change-axis">${scaleTicks(max)}</div>`}
      <ul class="changes">${list.slice(0, CHANGE_ROWS).map(row).join('')}</ul>${rest.length ? `<details><summary>${t().changesRest(rest.length)}</summary><ul class="changes">${rest.map(row).join('')}</ul></details>` : ''}</section>`;
  }).join('')}</div>`;
}

function changesPage() {
  if (!snapshot) return '';
  const h = hl();
  const moves = levelMoves();
  const up = moves.filter((m) => m.to > m.from).length;
  const since = dangerPrev ? formatDate(dangerPrev.at, false) : '';
  const answer = !signalsData ? '' : dangerPrev
    ? `<p class="page-answer">${escape(moves.length ? t().changesAnswer(moves.length, up, since) : t().changesNone(since))}</p>` : '';
  const levels = dangerPrev && moves.length ? `<section class="section" id="ch-levels"><div class="section-head"><h2>${t().changesLevels}</h2><p>${h.changesLead}</p></div>${levelMoveList(moves)}</section>` : '';
  const visit = previousVisit
    ? `<p class="period">${formatDate(previousVisit.generated_at)} — ${formatDate(snapshot.generated_at)}</p>${changeList(changesSince(previousVisit, snapshot))}`
    : notice(t().firstVisitNote);
  const data = snapshot.previous_generated_at
    ? `<p class="period">${formatDate(snapshot.previous_generated_at)} — ${formatDate(snapshot.generated_at)}</p>${changeList(snapshot.changes)}`
    : notice(t().firstSnapshot);
  return `<section class="page-head"><h1>${t().changesTitle}</h1>${answer}<p>${t().changesLead}</p></section>
    <div class="report"><nav class="section-nav" aria-label="${cp().onPage}"></nav><div class="report-body">${levels}
    <section class="section" id="ch-visit"><div class="section-head"><h2>${t().changesVisit}</h2></div>${visit}</section>
    <section class="section" id="ch-data"><div class="section-head"><h2>${t().changesData}</h2></div>${data}</section></div></div>`;
}

/** On a country page: the floating chat, set to this country (the chat itself is not repeated here). */
function askCard(country: CountryEntry) {
  const name = escape(countryName(country));
  const ru = lang === 'ru';
  return `<section class="section ask-card" id="assistant"><div><h2>${ru ? 'Спросить ИИ об этой стране' : 'Ask AI about this country'}</h2>
    <p class="muted-text">${ru ? `Помощник объяснит цифры по стране «${name}» простыми словами. Он видит только данные этой страницы.` : `The assistant explains the figures for ${name} in plain words. It sees only the data on this page.`}</p></div>
    <button type="button" class="button" data-ask-ai>${ru ? 'Спросить ИИ об этой стране' : 'Ask AI about this country'}</button></section>`;
}

// Compact summary of the selected country for the assistant (the only data it sees).
function assistantContext() {
  const country = byIso().get(selected);
  if (!country || !snapshot) return {};
  const d = dangerOf(country);
  const risks: Record<string, unknown> = {};
  for (const e of snapshot.event_types) {
    const r = country.risks[e.key];
    if (!r) continue;
    // Only what the site shows: no probability for status-only types, a group for grouped
    // types, no hidden horizons (the assistant must not quote numbers the site withholds).
    const shown = r.display?.mode === 'status' && r.question === 'onset_within'
      ? { status: 'not going on; no per-country probability (no better than a simple rule)' }
      : r.display?.mode === 'group' && r.question === 'onset_within'
        ? { group: groupText(r) }
        : Object.fromEntries(Object.entries(r.horizons).filter(([h]) => !isHidden(r, h as HorizonKey))
          .map(([h, v]) => [h, `${pct(v.p)} (${pct(v.low)}–${pct(v.high)})`]));
    risks[lang === 'ru' ? e.label_ru : e.label_en] = { ongoing: r.active || undefined, question: r.question, ...shown };
  }
  // Scenarios as the site shows them: only shown ones, a word and a range unless an exact number may be shown.
  const scen = shownScenarios(scenariosData).filter((s) => s.affected.some((a) => a.iso3 === country.iso3)).slice(0, 6)
    .map((s) => ({ title: lang === 'ru' ? s.title_ru : s.title_en, role: s.affected.find((a) => a.iso3 === country.iso3)?.role,
      horizons: Object.fromEntries((Object.keys(s.horizons) as HorizonKey[]).map((h) => [h, scenarioText(s, h, lang).text])),
      note: s.display ? (lang === 'ru' ? s.display.note_ru : s.display.note_en) : undefined }));
  return {
    country: countryName(country), data_date: snapshot.generated_at.slice(0, 10), model_version: (snapshot as unknown as { model_version?: string }).model_version,
    danger_level: d ? { level: d.level, level_is: 'country threat level from the GeoIntel model (conflict, crises, regional alarms)', scale: '1 normal, 2 elevated, 3 high, 4 very high, 5 extreme (fighting in the region)',
      drivers: d.drivers.slice(0, 5), ministries: d.ministries, ministry_median: d.ministry_median,
      regional: d.regional, foreigners: d.foreigners.map((f) => f.en), trend: d.trend,
      for_visitors_ministries_median: d.travel ? (d.travel.status === 'ok' ? { level: d.travel.level, of: 4, ministries: d.travel.ministries, updated: d.travel.updated,
        whose: 'advice of the US, UK, Canadian and German foreign ministries for their own citizens; for citizens of other countries (e.g. Russia, Belarus) the risks may differ, e.g. detention risk' } : 'no data') : undefined,
      map_colour: d.map_level !== undefined ? { level: d.map_level, set_by: d.map_by === 'ministries' ? 'foreign ministries (not the GeoIntel level)' : 'GeoIntel model' } : undefined } : undefined,
    advice_levels: { travel: travelOf(country).level, business: businessOf(country).level, relocation_1_5y: relocationParts(country)[1].level },
    humanitarian: country.humanitarian_severity ?? undefined,
    probabilities: risks, scenarios: scen,
    notes: 'Probabilities: chance of at least one event within the horizon; ranges are 90% intervals. "ongoing" means the state continues.',
  };
}

/** Context outside a country page: only what the home page and the world map show. */
function generalContext() {
  if (!snapshot) return {};
  const entries = dangerEntries().map(([iso3, d]) => ({ name: nameOf(iso3), d }));
  const ratio = (x: number) => Math.round(x * 10) / 10;
  const up = entries.filter((e) => e.d.trend.direction === 'up').sort((a, b) => b.d.trend.ratio - a.d.trend.ratio);
  return {
    scope: 'general (no country selected): the world map and the home page', page: currentPage(),
    data_date: snapshot.generated_at.slice(0, 10), model_version: modelVersion(), countries_covered: snapshot.countries.length,
    map_colour: 'the higher of the GeoIntel conflict level (1 normal, 2 elevated, 3 high, 4 very high; 5 extreme only for regions) and the median of foreign-ministry advice for visitors (1-4)',
    countries_by_map_colour: Object.fromEntries([4, 3, 2, 1].map((l) => [`level_${l}`, entries.filter((e) => (e.d.map_level ?? e.d.level) === l).map((e) => e.name)])),
    colour_set_by_ministries_geointel_level: Object.fromEntries(entries.filter((e) => e.d.map_by === 'ministries').map((e) => [e.name, e.d.level])),
    regions_at_level_5: Object.fromEntries(entries.filter((e) => fiveRegions(e.d)).map((e) => [e.name, fiveRegions(e.d)])),
    worse_than_usual: up.slice(0, 8).map((e) => ({ country: e.name, times_usual: ratio(e.d.trend.ratio), risk: e.d.trend.risk ? labelOf(e.d.trend.risk) : undefined })),
    also_worse_than_usual: up.slice(8).map((e) => e.name),
    notes: 'For per-country probabilities the user should open the country page; this summary has none. "worse than usual" compares a country with its own usual state and does not change its level.',
  };
}

/** A long block of text as paragraphs of about three sentences; the words stay as they are. */
function sentences(text: string, per = 3): string[] {
  const parts = text.split(/(?<=[.!?»)])\s+(?=[A-ZА-ЯЁ«"])/);
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += per) out.push(parts.slice(i, i + per).join(' '));
  return out;
}

function methodPage() {
  if (!snapshot) return '';
  // A failed source: when it last loaded (signals.json keeps it), so the gap is visible.
  const lastOk = (key: string) => {
    const when = signalsData?.freshness?.[key]?.last_ok;
    return when ? `<small>${escape(t().lastOk)} ${formatDate(when)}</small>` : '';
  };
  const sources = snapshot.sources.map((s) => `<tr><th scope="row">${escape(s.name)}</th>
    <td><span class="status ${s.status}">${s.status === 'ok' ? t().ok : t().failed}</span></td>
    <td>${escape(sourceVersion(s.version, lang))}${s.retrieved_at ? `${sourceVersion(s.version, lang) ? '<br>' : ''}<small>${escape(t().loadedAt)} ${formatDate(s.retrieved_at)}</small>` : ''}${s.status !== 'ok' ? lastOk(s.key) : ''}</td></tr>`).join('');
  const types = snapshot.event_types.map((e) => `<tr><th scope="row">${escape(typeLabel(e))}</th>
    <td><span class="status ${e.available ? 'ok' : e.modeled ? 'failed' : 'pending'}">${!e.modeled ? t().inProgress : e.available ? t().ok : t().failed}</span></td>
    <td>${e.data_window ? `${t().window} ${e.data_window[0]}–${e.data_window[1]}<br>` : ''}<small>${escape(lang === 'ru' ? e.resolution_ru : e.resolution_en)}</small></td></tr>`).join('');
  const text = lang === 'ru' ? snapshot.method.description_ru : snapshot.method.description_en;
  return `<section class="page-head"><h1>${t().methodTitle}</h1><p>${t().methodLead}</p></section>
    <div class="report"><nav class="section-nav" aria-label="${cp().onPage}"></nav><div class="report-body">
    <section class="section prose" id="m-method"><h2>${t().method}</h2>${sentences(text).map((x) => `<p>${escape(x)}</p>`).join('')}</section>
    <section class="section prose" id="m-interval"><h2>${t().interval}</h2><p>${t().intervalText}</p></section>
    <section class="section prose" id="m-check"><h2>${t().calibration}</h2><p>${t().notCalibrated}</p></section>
    <section class="section prose" id="m-protest"><h2>${t().protestTitle}</h2>${sentences(t().protestText).map((x) => `<p>${escape(x)}</p>`).join('')}</section>
    <section class="section" id="m-types"><div class="section-head"><h2>${t().eventTypes}</h2></div><table class="table ref-table"><tbody>${types}</tbody></table></section>
    <section class="section" id="m-sources"><div class="section-head"><h2>${t().sources}</h2></div><table class="table ref-table"><tbody>${sources}</tbody></table></section></div></div>`;
}

function body(page: Page) {
  if (loadError) return notice(t().loadError, `<button class="button" data-retry>${t().retry}</button>`, 'alert');
  if (!snapshot) return `<div class="loading" role="status">${t().loading}</div>`;
  if (page === 'country') return countryPage();
  if (page === 'scenarios') return scenariosPage(viewContext(), scenariosData, currentScenario, horizonLabels());
  if (page === 'lenses') return lensesPage(viewContext(), scenariosData);
  if (page === 'accuracy') return accuracyPage(viewContext(), accuracyData, backtestData, realBacktestData, btCase, timeMachineSection(timeMachineData, lang, escape, holdoutData) + anomaliesSection() + trainedSection(trainedData, lang, escape), timeMachineData, scenariosData);
  if (page === 'signals') return signalsPage(viewContext(), signalsData);
  if (page === 'migration') return migrationPage(viewContext(), linksData, migMode);
  if (page === 'changes') return changesPage();
  if (page === 'method') return methodPage();
  return overview();
}

/** The country level and the threats that set it, for "why the country is above its regions". */
function countryLevelReasons(iso3: string) {
  const d = signalsData?.countries[iso3]?.danger;
  if (!d) return undefined;
  return { level: d.level, reasons: d.drivers.filter((x) => !x.regional && x.level === d.level)
    .map((x) => (x.risk === 'interstate_conflict' && x.abroad ? (lang === 'ru' ? 'страна воюет за рубежом' : 'the country fights abroad') : lowerFirst(labelOf(x.risk)))).filter(Boolean) };
}
/** A link in "On this page" that leads to a section this country does not have is hidden. */
function hideMissingSections() {
  // The regional block stays empty until its data arrive, so it is only hidden once it is removed.
  root.querySelectorAll<HTMLElement>('.section-nav [data-jump]').forEach((a) => { a.hidden = !root.querySelector(`#${a.dataset.jump}`); });
}

function render() {
  const page = currentPage();
  if (snapshot) syncAddress();
  if (MAP_PAGES.includes(page)) void loadMap();
  if (snapshot) ensureData(page);
  document.documentElement.lang = lang;
  regionNames = undefined;
  const label = (key: Page) => t()[pages.find(([k]) => k === key)![1]];
  // Tab title and skip link follow the language and the page (they were fixed Russian in index.html).
  const where = page === 'country' && snapshot ? countryName(byIso().get(selected), selected) : page === 'overview' ? '' : label(page);
  document.title = `${where ? where + ' — ' : ''}GeoIntel${lang === 'ru' ? ' — карта геополитических рисков' : ' — geopolitical risk map'}`;
  const skip = document.querySelector<HTMLAnchorElement>('a.skip');
  if (skip) skip.textContent = lang === 'ru' ? 'Перейти к содержимому' : 'Skip to content';
  const inMore = MORE_NAV.includes(page);
  const link = (key: Page, inner = label(key)) => (key === 'assistant' ? `<a href="#assistant" data-ask-ai>${inner}</a>` : `<a href="#${key}"${key === page ? ' aria-current="page"' : ''}>${inner}</a>`);
  root.innerHTML = `<header class="topbar">${theme === 'newyear' ? skyLayer() + garland() : ''}
      <a class="brand" href="#overview" aria-label="${t().brand}">${brandHat()}<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.2" ry="10"/><path d="M2 12h20"/></svg><span>${t().brand}</span></a>
      ${snapshot ? `<button type="button" class="bar-button" data-search-toggle aria-label="${t().searchCountry}"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg></button>` : ''}
      <button type="button" class="bar-button" data-menu-toggle aria-controls="site-menu" aria-expanded="false" aria-label="${t().navMenu}"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="m1" d="M3 8.5h18"/><path class="m2" d="M3 15.5h18"/></svg></button>
      <div class="site-menu" id="site-menu">
        <nav class="main-nav" aria-label="${t().navLabel}">${MAIN_NAV.map((key) => link(key)).join('')}
          <details class="nav-more"><summary${inMore ? ' class="is-current"' : ''}>${inMore ? `${t().navMore}: ${label(page)}` : t().navMore}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></summary>
            <div class="nav-more-panel">${MORE_NAV.map((key) => link(key, `<b>${label(key)}</b><small>${t().navAbout[key]}</small>`)).join('')}</div></details></nav>
        <div class="topbar-meta">${snapshot ? searchBox(lang) : ''}<div class="settings">${themeSwitch(theme, lang)}${animationToggle(lang)}<button type="button" class="lang" data-lang lang="${lang === 'ru' ? 'en' : 'ru'}">${t().langSwitch}</button></div></div>
      </div>
    </header>
    <main id="workspace" tabindex="-1" class="p-${page}">${page === 'overview' || page === 'country' || !snapshot ? body(page) : `<div class="page">${body(page)}</div>`}</main>
    <footer class="footer"><div class="footer-about"><p class="footer-brand">${t().brand}</p><p>${t().summaryCaveat}</p>
        ${snapshot ? `<p>${t().updated} ${formatDate(snapshot.generated_at)}${modelVersion() ? `, ${t().modelVersion} ${escape(modelVersion()!)}` : ''}</p>` : ''}</div>
      <nav class="footer-nav" aria-label="${t().navFooter}">${[...MAIN_NAV, ...MORE_NAV].map((key) => link(key)).join('')}</nav></footer>`;
  document.documentElement.classList.remove('menu-open');
  if (snapshot) {
    wireSearch(root, () => (snapshot?.countries ?? []).map((c) => ({ iso3: c.iso3, name: countryName(c), level: mapLevelOf(c) || undefined, alt: otherNames(c) })),
      (iso) => { selected = iso; store('geointel.country', iso); if (location.hash === `#country/${iso}`) { render(); window.scrollTo(0, 0); } else location.hash = `#country/${iso}`; }, lang);
  }
  if (page === 'country' && snapshot) {
    void fillHazards(selected);
    const iso = selected;
    void import('./regionalView').then(({ fillRegional }) => fillRegional(root, iso, lang, (p) => percent(p, lang), escape, () => currentPage() === 'country' && selected === iso, signalsData?.countries[iso]?.danger?.regional?.unplaced_share, countryLevelReasons(iso))).then(hideMissingSections).catch(() => undefined);
  }
  if (snapshot) applyFolds(root, lang);
  buildNav(root, cp().onPage);
  if (page === 'country' && snapshot) hideMissingSections();
  spySections(root);
  labelTables(root);
  alignFigures(root);
  scrollRegions(root);
  introHeading(root);
  reveal(root, page === 'country' ? `country/${selected}` : page);
  refreshAssistant();
  drawMaps();
}

/** The maps of the page: with it, or later, when their code has arrived. */
function drawMaps() {
  drawExtraMaps();
  const map = root.querySelector<HTMLElement>('#map');
  const lib = mapLib;
  if (map && snapshot && lib) {
    const shapes = shapeToIso();
    const countries = byIso();
    updateMapSelection = lib.drawMap(map, [...shapes].find(([, iso]) => iso === selected)?.[0] ?? '',
      (key) => {
        const country = countries.get(shapes.get(key) ?? '');
        if (eventType === 'view_danger') return !country || !signalsData ? '' : mapLevelOf(country) ? 'd-' + mapLevelOf(country) + (dangerOf(country)?.map_by === 'ministries' ? ' by-mfa' : '') + (levelChanged(country.iso3) ? ' changed' : '') + (fiveRegions(dangerOf(country)!) ? ' has-5' : '') : 'nodata';
        if (eventType === 'view_political') { const p = country ? signalsData?.political_crisis?.[country.iso3] : undefined; return !country ? '' : p?.confirmed ? 'active' : 'minimal'; }
        if (isView(eventType)) return country ? 'v-' + levelClass(viewVerdict(country).level) : '';
        const group = lens !== 'countries' ? currentGroup() : undefined;
        if (group && !group.members.includes(country?.iso3 ?? '')) return 'dimmed';
        const risk = country?.risks[eventType];
        if (!risk) return country ? 'nodata' : '';
        if (isHidden(risk, horizon)) return '';
        // Group-only types (coups, economic crises): coloured by group, not by the hidden number.
        if (risk.display?.mode === 'group' && risk.question === 'onset_within') return risk.display.group === 'elevated' ? 'elevated' : 'minimal';
        return risk.question === 'active_at_end' ? 'active' : band(risk.horizons[horizon].p);
      },
      (key, fallback) => {
        const country = countries.get(shapes.get(key) ?? '');
        const risk = country?.risks[eventType];
        const label = country ? countryName(country) : fallback;
        if (country && eventType === 'view_danger') { const d = dangerOf(country); return d ? `${label}. ${assessText(d)}` : `${label}: ${t().legendNoData.toLowerCase()}`; }
        if (country && eventType === 'view_political') { const p = signalsData?.political_crisis?.[country.iso3]; return p ? `${label}: ${p.events[0] ? (lang === 'ru' ? p.events[0].summary_ru : p.events[0].summary_en) : ''}` : `${label}: ${lang === 'ru' ? 'событий не обнаружено' : 'no events detected'}`; }
        if (country && isView(eventType)) return `${label}: ${viewVerdict(country).level} — ${levelLabel(viewKind(), viewVerdict(country).level, lang)}`;
        if (!risk) return label + ': ' + t().legendNoData.toLowerCase();
        if (isHidden(risk, horizon)) return `${label}: ${hiddenNote()}`;
        if (risk.display?.mode === 'group' && risk.question === 'onset_within') return `${label}: ${groupText(risk)}`;
        const v = risk.horizons[horizon];
        // A natural hazard's country figure means "somewhere in the country" (audit L7).
        const somewhere = typeEntry(eventType)?.group === 'natural' ? (lang === 'ru' ? ' — где-нибудь в стране; по регионам — на странице страны' : ' — somewhere in the country; by region on the country page') : '';
        return `${label}: ${pct(v.p)} (${pct(v.low)} – ${pct(v.high)})${risk.active ? ', ' + t().ongoing : ''}${somewhere}`;
      },
      (key) => { const iso = shapes.get(key); if (iso) selectCountry(iso); }, undefined, {
        nameOf: (key) => { const c = countries.get(shapes.get(key) ?? ''); return c && countryName(c); },
        tip: (key) => { const c = countries.get(shapes.get(key) ?? ''); return c && mapTip(c); },
        orderOf: (key) => { const c = countries.get(shapes.get(key) ?? ''); return !c ? 0 : eventType === 'view_danger' ? mapLevelOf(c) : isView(eventType) ? (eventType === 'view_political' ? Number(!!signalsData?.political_crisis?.[c.iso3]?.confirmed) : viewVerdict(c).level) : c.risks[eventType]?.horizons[horizon]?.p ?? 0; },
      });
    holdMap(map, !!signalsData);
  }
}

// Initial map view per scenario: [longitude, latitude, zoom].
const SCENARIO_FOCUS: Record<string, [number, number, number]> = {
  russia_nato: [22, 56, 3], ukraine_ceasefire: [25, 50, 2.6], china_taiwan: [122, 26, 2.6],
  iran_strikes: [48, 28, 2.6], india_pakistan: [74, 28, 3], korea: [128, 37, 3.2],
  russia_nato_war: [22, 56, 2.6], moldova_transnistria: [29, 47, 5], belarus_front: [27, 53, 4],
  serbia_kosovo: [21, 43, 6], venezuela_guyana: [-61, 6, 4], turkey_greece: [27, 38, 4.5],
  sahel_coups: [5, 15, 3], us_guarantee: [10, 50, 1.6],
  armenia_azerbaijan: [46, 40, 6], israel_hezbollah: [35.5, 33, 7], hormuz_reopening: [54, 26, 4],
  georgia_crisis: [43.5, 42, 6], iraq_strikes: [44, 33, 4.5],
};

function drawExtraMaps() {
  if (!snapshot || !mapLib) return;
  const { drawMap } = mapLib;
  const shapes = shapeToIso();
  const names = { nameOf: (key: string) => { const iso = shapes.get(key); return iso && nameOf(iso); }, leaves: true };
  const scenarioMap = root.querySelector<HTMLElement>('#scenario-map');
  const scenario = shownScenarios(scenariosData).find((s) => s.key === currentScenario) ?? shownScenarios(scenariosData)[0];
  if (scenarioMap && scenario) {
    const roles = new Map(scenario.affected.map((a) => [a.iso3, a.role]));
    drawMap(scenarioMap, '', (key) => { const role = roles.get(shapes.get(key) ?? ''); return role ? roleClass(role) : ''; },
      (key, fallback) => {
        const iso = shapes.get(key) ?? '';
        const role = roles.get(iso);
        return `${iso ? nameOf(iso) : fallback}${role ? ': ' + vt(lang).role[role].toLowerCase() : ''}`;
      },
      (key) => { const iso = shapes.get(key); if (iso) location.hash = `#country/${iso}`; },
      SCENARIO_FOCUS[scenario.key], { ...names, empty: 'plain' });
  }
  const signalsMap = root.querySelector<HTMLElement>('#signals-map');
  if (signalsMap && signalsData) {
    const of = (iso: string) => signalsData?.countries[iso];
    drawMap(signalsMap, '', (key) => factorClass(of(shapes.get(key) ?? '')?.max_factor),
      (key, fallback) => {
        const iso = shapes.get(key) ?? '';
        const c = of(iso);
        return `${iso ? nameOf(iso) : fallback}${c ? `: ×${c.max_factor.toFixed(2).replace('.', lang === 'ru' ? ',' : '.')} · ${st(lang).activeSigns(c.active)}` : ''}`;
      },
      (key) => { const iso = shapes.get(key); if (iso) location.hash = `#country/${iso}`; }, undefined, { ...names, orderOf: (key) => of(shapes.get(key) ?? '')?.max_factor ?? 0 });
  }
  const migrationMap = root.querySelector<HTMLElement>('#migration-map');
  if (migrationMap && linksData) {
    const per = (iso: string) => linksData?.countries[iso]?.migration?.[migMode === 'hosted' ? 'hosted_per_1000' : 'abroad_per_1000'];
    drawMap(migrationMap, '', (key) => migrationClass(per(shapes.get(key) ?? '')),
      (key, fallback) => {
        const iso = shapes.get(key) ?? '';
        const v = per(iso);
        return `${iso ? nameOf(iso) : fallback}: ${v === undefined ? vt(lang).migNoData.toLowerCase() : vt(lang).perThousand(v.toFixed(1).replace('.', lang === 'ru' ? ',' : '.'))}`;
      },
      (key) => { const iso = shapes.get(key); if (iso) location.hash = `#country/${iso}`; }, undefined, { ...names, orderOf: (key) => per(shapes.get(key) ?? '') ?? 0 });
  }
}

function selectCountry(iso3: string) {
  selected = iso3;
  store('geointel.country', iso3);
  const panel = root.querySelector<HTMLElement>('#country-panel');
  if (panel && currentPage() === 'overview') {
    panel.outerHTML = briefPanel();
    const key = [...shapeToIso()].find(([, iso]) => iso === iso3)?.[0];
    if (key) updateMapSelection?.(key);
  } else if (currentPage() === 'country') {
    location.hash = `#country/${iso3}`; // a new history entry; the hashchange handler renders
  } else {
    render();
  }
}

const glide = (): ScrollBehavior => (document.documentElement.dataset.anim === 'on' ? 'smooth' : 'auto');
/** The catalogue is a screen or two long: a chosen scenario is brought into view and takes the focus. */
function toScenario(behavior: ScrollBehavior) {
  const detail = root.querySelector<HTMLElement>('#scenario-detail');
  detail?.scrollIntoView({ behavior, block: 'start' });
  detail?.focus({ preventScroll: true });
}

root.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  const askAi = target.closest<HTMLElement>('[data-ask-ai], a[href="#assistant"]');
  if (askAi) {
    event.preventDefault();
    const inMenu = !!askAi.closest('.nav-more');
    if (menuOpen()) setMenu(root, false); else root.querySelector<HTMLDetailsElement>('.nav-more[open]')?.removeAttribute('open');
    openAssistant(inMenu ? root.querySelector<HTMLElement>('[data-menu-toggle]')?.offsetParent ? root.querySelector<HTMLElement>('[data-menu-toggle]') : root.querySelector<HTMLElement>('.nav-more summary') : askAi);
    return;
  }
  const themeKey = target.closest<HTMLElement>('[data-theme-set]')?.dataset.themeSet as Theme | undefined;
  if (themeKey) { themeFade(); theme = setTheme(themeKey); applyTheme(theme); markTheme(); return; }
  if (target.closest('[data-anim-toggle]')) { toggleMotion(); return; }
  if (target.closest('[data-menu-toggle]')) { setMenu(root, !menuOpen()); return; }
  if (target.closest('[data-search-toggle]')) { setMenu(root, true, true); return; }
  // A section of the open phone menu that is already on the screen: the sheet only has to close.
  if (menuOpen() && target.closest<HTMLAnchorElement>('.site-menu a')?.hash === location.hash) setMenu(root, false);
  if (!menuOpen() && !target.closest('.nav-more')) root.querySelector<HTMLDetailsElement>('.nav-more[open]')?.removeAttribute('open');
  if (target.closest('[data-picker-toggle]')) { togglePicker(root); return; }
  const pick = target.closest<HTMLElement>('[data-pick]')?.dataset.pick;
  if (pick) { eventType = pick; store('geointel.type', pick); render(); return; }
  if (!target.closest('.picker')) togglePicker(root, false);
  const pin = target.closest<HTMLElement>('[data-pin]')?.dataset.pin;
  if (pin) { togglePin(pin); render(); return; }
  const fold = target.closest<HTMLElement>('[data-fold]')?.dataset.fold;
  if (fold) { toggleFold(root, fold, lang); return; }
  const jump = target.closest<HTMLElement>('[data-jump]')?.dataset.jump;
  if (jump) { event.preventDefault(); toggleFold(root, jump, lang, true); root.querySelector(`#${jump}`)?.scrollIntoView({ behavior: glide(), block: 'start' }); return; }
  const open = target.closest<HTMLElement>('[data-open]')?.dataset.open;
  if (open) { event.preventDefault(); selected = open; store('geointel.country', open); location.hash = `#country/${open}`; return; }
  const select = target.closest<HTMLElement>('[data-select]')?.dataset.select;
  if (select) {
    selectCountry(select);
    if (currentPage() !== 'overview') location.hash = `#country/${select}`;
    else root.querySelector('#country-panel')?.scrollIntoView({ block: 'nearest', behavior: glide() });
    return;
  }
  const scenarioKey = target.closest<HTMLElement>('[data-scenario]')?.dataset.scenario;
  if (scenarioKey) {
    currentScenario = scenarioKey;
    store('geointel.scenario', scenarioKey);
    event.preventDefault();
    if (currentPage() === 'scenarios') { history.pushState(null, '', `#scenarios/${scenarioKey}`); render(); toScenario(glide()); } else location.hash = `#scenarios/${scenarioKey}`;
    return;
  }
  const chain = target.closest<HTMLElement>('[data-chain]')?.dataset.chain as ChainEvent | undefined;
  if (chain) {
    chainEvent = chain;
    store('geointel.chain', chain);
    const node = root.querySelector<HTMLElement>('#country-links');
    if (node) { node.innerHTML = linksSection(viewContext(), selected, chainEvent, neighbourCodes(selected), linksData); applyFolds(root, lang); }
    return;
  }
  const bt = target.closest<HTMLElement>('[data-btcase]')?.dataset.btcase;
  if (bt) { btCase = bt; store('geointel.btcase', bt); render(); return; }
  const mode = target.closest<HTMLElement>('[data-migmode]')?.dataset.migmode as typeof migMode | undefined;
  if (mode) { migMode = mode; store('geointel.migmode', mode); render(); return; }
  const lensKey = target.closest<HTMLElement>('[data-lens]')?.dataset.lens as typeof lens | undefined;
  if (lensKey) { lens = lensKey; store('geointel.lens', lens); render(); return; }
  const groupKey = target.closest<HTMLElement>('[data-group]')?.dataset.group;
  if (groupKey) { selectedGroup = groupKey; store('geointel.group', groupKey); render(); return; }
  const h = target.closest<HTMLElement>('[data-horizon]')?.dataset.horizon as HorizonKey | undefined;
  if (h) {
    horizon = h; store('geointel.horizon', h);
    const events = root.querySelector<HTMLElement>('#events');
    const country = byIso().get(selected);
    if (events && country && currentPage() === 'country') {
      events.outerHTML = eventsSection(country);
      root.querySelector<HTMLElement>(`#events [data-horizon="${h}"]`)?.focus();
    } else render();
    return;
  }
  if (target.closest('[data-lang]')) { lang = lang === 'ru' ? 'en' : 'ru'; store('geointel.lang', lang); render(); return; }
  if (target.closest('[data-retry]')) void start();
});

wireChartTips(root);

root.addEventListener('submit', (event) => {
  const form = (event.target as HTMLElement).closest<HTMLFormElement>('#expert-form');
  if (!form) return;
  event.preventDefault();
  const { text, ok, fail } = surveyAnswer(form, lang);
  const out = form.querySelector<HTMLTextAreaElement>('#expert-output');
  const status = form.querySelector<HTMLElement>('#expert-status');
  if (out) { out.hidden = false; out.value = text; out.select(); }
  const done = (good: boolean) => { if (status) status.textContent = good ? ok : fail; };
  if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
  else done(false);
});

root.addEventListener('change', (event) => {
  const field = event.target as HTMLSelectElement;
  if (field.dataset.field === 'type') { eventType = field.value; store('geointel.type', eventType); render(); }
  if (field.dataset.field === 'country') selectCountry(field.value);
  if (field.dataset.field === 'group') { selectedGroup = field.value; store('geointel.group', selectedGroup); render(); }
});

root.addEventListener('keydown', (event) => {
  if (event.key === 'Tab' && menuOpen()) menuTab(root, event);
  if (event.key === 'Escape') {
    if (menuOpen() && !(event.target as HTMLElement).matches('#country-search')) { setMenu(root, false); return; }
    togglePicker(root, false);
    const more = root.querySelector<HTMLDetailsElement>('.nav-more[open]');
    if (more) { more.removeAttribute('open'); more.querySelector('summary')?.focus(); }
  }
  const node = (event.target as Element).closest?.('g[data-select]') as SVGGElement | null;
  if (node && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    selectCountry(node.dataset.select!);
    window.scrollTo(0, 0);
  }
});

// The theme is CSS: the switch state and the header decorations change, the page is not rebuilt.
function markTheme() {
  root.querySelectorAll<HTMLElement>('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
  // The header decorations belong to the New Year theme alone, so they are built only with it.
  const bar = root.querySelector<HTMLElement>('.topbar');
  bar?.querySelectorAll(':scope > .sky, :scope > .garland').forEach((x) => x.remove());
  if (theme === 'newyear') bar?.insertAdjacentHTML('afterbegin', skyLayer() + garland());
}

// Without an explicit choice the theme follows the system light/dark setting, also when it changes.
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
  if (themeSaved()) return;
  theme = currentTheme(); applyTheme(theme); markTheme();
});

// Old links to the assistant page open the floating chat over the page the visitor came from.
function assistantRoute(previous = '#overview') {
  if (location.hash !== '#assistant') return false;
  const back = previous.includes('#') && !previous.endsWith('#assistant') ? previous.slice(previous.indexOf('#')) : '#overview';
  history.replaceState(null, '', location.pathname + location.search + back);
  return true;
}

window.addEventListener('hashchange', (event) => {
  applyRoute();
  if (assistantRoute(event.oldURL)) { render(); openAssistant(); return; }
  render(); window.scrollTo(0, 0); root.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
  if (/#scenarios\/./.test(event.newURL)) toScenario('auto');
});

// Each data file is downloaded the first time a page that shows it is opened, not all of them on
// every page (site audit 10 Dec, В4). signals.json is used on every page (the search box levels,
// the AI assistant's general context), so it is loaded everywhere.
const ALL_PAGES = pages.map(([key]) => key);
const json = <T>(name: string) => () => fetch(import.meta.env.BASE_URL + 'data/' + name, { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() as Promise<T> : undefined)).catch(() => undefined);
// `quiet`: the page needs the file (for the advice texts and the AI context) but shows nothing from
// it, so its arrival does not redraw the page.
const DATA: { pages: Page[]; load: () => Promise<unknown>; set: (data: never) => void; started?: boolean; quiet?: Page }[] = [
  { pages: ALL_PAGES, load: loadSignals, set: (data: SignalsFile | undefined) => { signalsData = data; rememberDanger(); } },
  { pages: ['overview', 'country'], quiet: 'overview', load: loadHazards, set: (data: HazardDetails | undefined) => { hazardsData = data; } },
  { pages: ['overview', 'country', 'scenarios', 'lenses', 'accuracy'], quiet: 'overview', load: loadScenarios, set: (data: ScenarioFile | undefined) => { scenariosData = data; } },
  { pages: ['country', 'migration'], load: loadLinks, set: (data: LinksFile | undefined) => { linksData = data; } },
  { pages: ['accuracy'], load: loadBacktest, set: (data: BacktestFile | undefined) => { backtestData = data; } },
  { pages: ['accuracy'], load: loadRealBacktest, set: (data: RealBacktestFile | undefined) => { realBacktestData = data; } },
  { pages: ['accuracy'], load: loadAccuracy, set: (data: AccuracyFile | undefined) => { accuracyData = data; } },
  { pages: ['accuracy'], load: json<HoldoutFile>('backtest_holdout.json'), set: (data: HoldoutFile | undefined) => { holdoutData = data; } },
  { pages: ['accuracy', 'country'], load: json<TimeMachineFile>('backtest_base.json'), set: (data: TimeMachineFile | undefined) => { timeMachineData = data; } },
  { pages: ['accuracy'], load: json<TrainedFile>('trained.json'), set: (data: TrainedFile | undefined) => { trainedData = data; } },
];
function ensureData(page: Page) {
  for (const item of DATA) {
    if (item.started || !item.pages.includes(page)) continue;
    item.started = true;
    void item.load().then((data) => { (item.set as (d: unknown) => void)(data); if (item.pages.includes(currentPage()) && item.quiet !== currentPage()) render(); });
  }
}

async function start() {
  loadError = false;
  render();
  try {
    snapshot = await loadSnapshot();
    previousVisit = readVisit();
    if (previousVisit?.generated_at === snapshot.generated_at) {
      previousVisit = JSON.parse(stored('geointel.prevVisit.v1') ?? 'null') ?? undefined;
    } else if (previousVisit) {
      store('geointel.prevVisit.v1', JSON.stringify(previousVisit));
    }
    writeVisit(snapshot);
    if (!isView(eventType) && !typeEntry(eventType)?.available) eventType = snapshot.event_types.find((e) => e.available)?.key ?? eventType;
    if (!byIso().has(selected)) selected = byIso().has('UKR') ? 'UKR' : snapshot.countries[0]?.iso3 ?? '';
  } catch {
    loadError = true;
  }
  render();
}

initMotion();
wirePrint(root);
mountAssistant({
  lang: () => lang,
  country: () => (currentPage() === 'country' && byIso().has(selected) ? countryName(byIso().get(selected)) : null),
  context: () => (currentPage() === 'country' ? assistantContext() : generalContext()),
});
if (assistantRoute()) openAssistant();
applyRoute();
void start();

/** Advice levels for every country, for the automatic consistency checks (Fable round 7, 3.4):
 * the daily site build and the tests read them; nothing on the page uses this. */
(window as unknown as { __geointelAdvice?: () => unknown }).__geointelAdvice = () => (snapshot?.countries ?? []).map((c) => {
  const d = dangerOf(c);
  const reloc = relocationParts(c);
  return {
    iso3: c.iso3, level: d?.level ?? null, map_level: d ? mapLevelOf(c) : null, map_by: d?.map_by ?? null,
    travel: travelOf(c).level, business: businessOf(c).level,
    relocation: reloc.map((p) => p.level), relocation_reasons: reloc[1].reasons,
    travel_reasons: travelOf(c).reasons, business_reasons: businessOf(c).reasons,
  };
});
