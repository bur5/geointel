import './style.css';
import './charts/charts.css';
import './styles/charts.css';
import { band, changesSince, scenarioText, shownScenarios, loadAccuracy, loadBacktest, loadRealBacktest, loadHazards, loadLinks, loadScenarios, loadSignals, loadSnapshot, percent, readVisit, writeVisit } from './data';
import type {
  AccuracyFile, BacktestFile, RealBacktestFile, Change, CountryEntry, EventTypeEntry, HazardDetails, HazardSummary, HorizonKey, Lang, LinksFile, Probability, Risk,
  ScenarioFile, SignalsFile,
  Snapshot, VisitMemory,
} from './data';
import { countryScenarios, linksSection, migrationClass, migrationPage, migrationSection, roleClass, scenariosPage, vt } from './views';
import type { ViewContext } from './views';
import { countrySignals, factorClass, signalsPage, st } from './signalsView';
import { accuracyPage } from './accuracyView';
import { lensesPage, surveyAnswer } from './lensesView';
import type { ChainEvent } from './chains';
import { dictionaries } from './i18n';
import { businessVerdict, levelLabel, relocationHorizon, relocationLevelLabel, relocationNote, relocationRegional, relocationVerdict, spillover, travelVerdict } from './insights';
import type { Ongoing } from './insights';
import { alertCard } from './alerts';
import { humanitarianCard, humanitarianLine } from './humanitarian';
import { mountAssistant, openAssistant, refreshAssistant } from './assistant';
import { animationToggle, brandHat, garland, initMotion, motionOn, skyLayer, themeFade, toggleMotion } from './motion';
import { trainedSection, type TrainedFile } from './trainedView';
import { explain } from './explain';
import { ALIASES, SHORT_RU } from './aliases';
import { changeScale } from './charts/compare';
import { levelHistory } from './charts/levels';
import { confidence, probabilityScale, scaleMax, scaleTicks } from './charts/probability';
import { wireChartTips } from './charts/tips';
import { applyFolds, labelTables, scrollRegions, toggleFold } from './layout';
import { dayText, hazardName, lowerFirst, plural, severityText, sourceVersion } from './plain';
import { skillOf, timeMachineSection, type HoldoutFile, type TimeMachineFile } from './timeMachineView';
import { applyTheme, currentTheme, mapControls, picker, pins, setTheme, themeSwitch, togglePicker, togglePin } from './ui';
import type { SearchItem, Theme } from './ui';
import { mountPalette, openPalette, SHORTCUT } from './palette';
import type { Command } from './palette';
import { ICON, ss, tabBar } from './shell';
import { mountSheet, restSheet } from './sheet';
import { DISPUTED, MAP_NAMES } from './places';
import type { WorldMap } from './map';
import { assessLabels, dangerBadge, dangerName, dangerReasons, dangerTexts, dangerTile, dangerWhy, levelHero, ministriesCard, trendChip } from './danger';
import type { DangerInfo } from './danger';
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
// Working sections stand in the top bar; reference pages are one click away under "More".
const MAIN_NAV: Page[] = ['overview', 'country', 'scenarios', 'signals', 'changes', 'accuracy'];
const MORE_NAV: Page[] = ['method', 'migration', 'lenses'];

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
/** The world map of the home page and the maps of the other pages; stopped before a rebuild. */
let homeMap: WorldMap | undefined;
let pageMaps: WorldMap[] = [];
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
  // #overview/UKR — the map with this country's panel open; #country/UKR — its full page.
  if ((page === 'country' || page === 'overview') && /^[a-z]{3}$/i.test(arg) && (!snapshot || byIso().has(arg.toUpperCase()))) { selected = arg.toUpperCase(); store('geointel.country', selected); }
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
    if (MAP_PAGES.includes(currentPage())) render();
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
/** The two assessments for the map tooltip: "Threats in the country (GeoIntel): 3 — High…" and
 * "For visitors (ministries): 4 of 4 (colour from the ministries)". */
function assessLines(d: DangerInfo): [string, string | null] {
  const a = assessLabels(lang);
  // Big countries: one number for the country, the worst regions next to it (owner's decision
  // on Fable round 7, #3): "country 2 · in some regions up to 5 (4% of the population)".
  const r = d.regional;
  const regions = r && r.max > d.level ? (lang === 'ru'
    ? `, в отдельных регионах до ${r.max}${r.max_population_share != null ? ` (там ${pct(r.max_population_share)} населения)` : ''}`
    : `, in some regions up to ${r.max}${r.max_population_share != null ? ` (${pct(r.max_population_share)} of the population)` : ''}`) : '';
  const model = `${a.model}: ${d.level} — ${dangerName(d.level, lang)}${regions}`;
  if (!d.travel) return [model, null];
  const visitors = `${a.visitors}: ${d.travel.status === 'ok' && d.travel.level ? a.of4(d.travel.level) : a.noData}`;
  return [model, `${visitors}${d.map_by === 'ministries' ? ` (${a.colourByMinistries})` : ''}`];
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

// ------------------------------------------------------------------ home page: the map as a workspace
// Wide screens: overview on the left, the map over the rest of the screen, a country in a panel on the
// right. Phones: the map on top, everything else in a sheet below it, actions under the thumb.
const wide = window.matchMedia('(min-width: 901px)');
/** A low window: the note under the scale folds, so that the map keeps its height. */
const low = window.matchMedia('(min-width: 901px) and (max-height: 760px)');
type ListFilter = 'all' | 'worse' | 'mine';
let listFilter: ListFilter = 'all';
let levelFilter = 0;
let changesExpanded = false;
const openLevels = new Set<number>();

/** Country open in the panel over the map: its code is part of the address (#overview/UKR). */
const openIso = () => { const { page, arg } = route(); const iso = arg.toUpperCase(); return (!page || page === 'overview') && byIso().has(iso) ? iso : undefined; };
const groupOpen = () => lens !== 'countries' && !isView(eventType) && !openIso() && !!currentGroup();

/** Colour class of a country on the current map layer. */
function mapClass(country: CountryEntry | undefined): string {
  if (!country) return '';
  if (eventType === 'view_danger') return !signalsData ? '' : mapLevelOf(country) ? 'd-' + mapLevelOf(country) + (dangerOf(country)?.map_by === 'ministries' ? ' by-mfa' : '') + (levelChanged(country.iso3) ? ' changed' : '') : 'nodata';
  if (eventType === 'view_political') return signalsData?.political_crisis?.[country.iso3]?.confirmed ? 'active' : 'minimal';
  if (isView(eventType)) return 'v-' + levelClass(viewVerdict(country).level);
  const group = lens !== 'countries' ? currentGroup() : undefined;
  if (group && !group.members.includes(country.iso3)) return 'dimmed';
  const risk = country.risks[eventType];
  if (!risk) return 'nodata';
  if (isHidden(risk, horizon)) return '';
  // Group-only types (coups, economic crises): coloured by group, not by the hidden number.
  if (risk.display?.mode === 'group' && risk.question === 'onset_within') return risk.display.group === 'elevated' ? 'elevated' : 'minimal';
  return risk.question === 'active_at_end' ? 'active' : band(risk.horizons[horizon].p);
}

/** A shape without a country on the site: disputed territories say so, the others have no data. */
const noEstimate = (key: string) => (!DISPUTED.has(key) ? t().legendNoData
  : (lang === 'ru' ? 'Статус оспаривается, отдельной оценки нет.' : 'Status disputed, no separate estimate.')
    + (key === 'name:Crimea' ? (lang === 'ru' ? ' Полосы — цвета Украины и России.' : ' The stripes are the colours of Ukraine and Russia.') : ''));
const bordersNote = () => (lang === 'ru' ? 'Пунктир — спорные границы и линии контроля: это не позиция GeoIntel о статусе территорий.' : 'Dashed lines are disputed borders and lines of control: they are not a GeoIntel position on the status of territories.');
/** What the map says about a country under the pointer (HTML). */
function mapTip(country: CountryEntry | undefined, fallback: string, key = ''): string {
  const label = `<b>${escape(country ? countryName(country) : fallback)}</b>`;
  const line = (text: string, level?: number) => `<span>${level ? dangerTile(level, lang) : ''}${text}</span>`;
  if (!country) return label + line(noEstimate(key));
  const risk = country?.risks[eventType];
  if (country && eventType === 'view_danger') {
    const d = dangerOf(country);
    if (!d) return label + line(t().legendNoData);
    const [model, visitors] = assessLines(d);
    return label + line(escape(model), d.level) + (visitors ? line(escape(visitors), d.travel?.status === 'ok' ? d.travel.level ?? undefined : undefined) : '');
  }
  if (country && eventType === 'view_political') { const p = signalsData?.political_crisis?.[country.iso3]; return label + line(escape(p ? (p.events[0] ? (lang === 'ru' ? p.events[0].summary_ru : p.events[0].summary_en) : '') : lang === 'ru' ? 'событий не обнаружено' : 'no events detected')); }
  if (country && isView(eventType)) return label + line(escape(levelLabel(viewKind(), viewVerdict(country).level, lang)), viewVerdict(country).level);
  if (!risk) return label + line(t().legendNoData);
  if (isHidden(risk, horizon)) return label + line(hiddenNote());
  if (risk.display?.mode === 'group' && risk.question === 'onset_within') return label + line(escape(groupText(risk)));
  const v = risk.horizons[horizon];
  // A natural hazard's country figure means "somewhere in the country" (audit L7).
  const somewhere = typeEntry(eventType)?.group === 'natural' ? line(lang === 'ru' ? 'где-нибудь в стране; по регионам — на странице страны' : 'somewhere in the country; by region on the country page') : '';
  return `${label}<span><strong>${pct(v.p)}</strong> (${pct(v.low)} – ${pct(v.high)})${risk.active ? ', ' + t().ongoing : ''}</span>${somewhere}`;
}

/** Colour is never the only sign: the level is written after the name, level 1 too. */
const figureNote = () => (lang === 'ru' ? 'Цифра после названия страны — её уровень.' : 'The figure after a country name is its level.');
const tickNote = () => (lang === 'ru' ? 'Засечка на шкале — одна страна; высокая — хуже обычного.' : 'Each mark on the scale is one country; a tall one is worse than usual.');
const layerNote = () => (eventType === 'view_political' ? politicalNote() : eventType === 'view_danger' ? `${figureNote()} ${tickNote()} ${dangerNote()}` : eventType === 'view_travel' ? `${figureNote()} ${t().viewTravelNote}` : eventType === 'view_business' ? `${figureNote()} ${t().viewBusinessNote}` : (snapshot?.countries ?? []).some((c) => c.risks[eventType]?.display?.mode === 'group') ? cp().groupNote : t().rankingHint);

// Every country is one tick of the scale: its colour is the level, a taller tick is a country that
// looks worse than usual (or, on probability layers, a higher probability).
interface Tick { iso: string; cls: string; h: number }
const ticks = (items: Tick[]) => `<span class="ticks" aria-hidden="true">${items.map((x) => `<i data-iso="${x.iso}" class="${x.cls}" style="--h:${x.h.toFixed(2)}"></i>`).join('')}</span>`;

/** Level 5 (regions only) and "no data": beside the scale on wide screens, under "What the colour means" on phones. */
function rareLevels() {
  const h = hl();
  const extra = (sw: string, title: string, note: string) => `<li class="lg-extra"><i class="${sw}"></i><span class="lg-name">${title}</span><span class="lg-note">${note}</span></li>`;
  return `<ul class="lg-rest" aria-label="${ss(lang).legend}">${extra('sw-d5', `<b>5</b> ${escape(dangerName(5, lang))}`, signalsData ? h.onlyRegions(dangerEntries().filter(([, d]) => fiveRegions(d) > 0).length) : '')}
    ${extra('sw-none', h.noData, h.noDataNote)}</ul>`;
}
function dangerLegend() {
  const h = hl();
  const entries = dangerEntries();
  return `<div class="danger-legend"><ul class="lg-levels" aria-label="${ss(lang).scale}">${[1, 2, 3, 4].map((l) => {
      const here = entries.filter(([, d]) => (d.map_level ?? d.level) === l).sort((a, b) => Number(b[1].trend.direction === 'up') - Number(a[1].trend.direction === 'up') || b[1].trend.ratio - a[1].trend.ratio);
      return `<li style="--n:${Math.max(here.length, 1)}"${levelFilter && levelFilter !== l ? ' class="is-dim"' : ''}>${ticks(here.map(([iso, d]) => ({ iso, cls: `d-${l}${levelChanged(iso) ? ' changed' : ''}`, h: d.trend.direction === 'up' ? 0.62 + Math.min(0.38, (d.trend.ratio - 1) * 0.32) : 0.42 })))}
        <button type="button" data-level="${l}" aria-pressed="${levelFilter === l}" title="${escape(signalsData ? ss(lang).only(dangerName(l, lang), h.count(here.length)) : '')}"><b class="danger-tile danger-${l}">${l}</b><span class="lg-name">${escape(dangerName(l, lang))}</span><span class="lg-note">${signalsData ? `${here.length}<span class="lg-unit">${h.count(here.length).replace(/^\d+/, '')}</span>` : ''}</span></button></li>`;
    }).join('')}</ul>${wide.matches ? rareLevels() : ''}</div>`;
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function legend() {
  if (eventType === 'view_political') {
    return `<div class="legend"><span class="legend-key"><i class="swatch-active"></i>${lang === 'ru' ? 'Событие кризиса, сообщают 2+ издания' : 'Crisis event, 2+ outlets'}</span><span class="legend-key"><i class="sw-minimal"></i>${lang === 'ru' ? 'Не обнаружено или не подтверждено (это не гарантия)' : 'None detected or unconfirmed (not a guarantee)'}</span></div>`;
  }
  if (eventType === 'view_danger') return dangerLegend();
  const countries = snapshot?.countries ?? [];
  if (isView(eventType)) {
    const kind = viewKind();
    return `<div class="danger-legend is-plain"><ul class="lg-levels">${([1, 2, 3, 4] as Level[]).map((l) => {
      const here = countries.filter((c) => viewVerdict(c).level === l);
      return `<li style="--n:${Math.max(here.length, 1)}">${ticks(here.map((c) => ({ iso: c.iso3, cls: `v-${levelClass(l)}`, h: 0.42 })))}<span class="lg-row"><b class="danger-tile danger-${l}">${l}</b><span class="lg-name">${escape(levelLabel(kind, l, lang))}</span><span class="lg-note">${here.length}</span></span></li>`;
    }).join('')}</ul></div>`;
  }
  const steps = [['minimal', '0'], ['low', '1%'], ['elevated', '5%'], ['high', '20%'], ['critical', '50%']];
  const members = groupOpen() ? currentGroup()!.members : undefined;
  const visible = countries.filter((c) => c.risks[eventType] && !isHidden(c.risks[eventType], horizon));
  if (!visible.length) return `<p>${hiddenNote()}</p>`;
  // Coups and economic crises have two states instead of a percentage, so the scale has two as well.
  const onset = visible.map((c) => c.risks[eventType]).filter((r) => r.question === 'onset_within');
  const grouped = onset.some((r) => r.display?.mode === 'group');
  const shown = visible.filter((c) => (!members || members.includes(c.iso3)) && (c.risks[eventType].question === 'active_at_end' || !c.risks[eventType].display));
  const strip = shown.length > 20 ? ticks(shown.sort((a, b) => Number(!!a.risks[eventType].active) - Number(!!b.risks[eventType].active) || a.risks[eventType].horizons[horizon].p - b.risks[eventType].horizons[horizon].p)
    .map((c) => ({ iso: c.iso3, cls: mapClass(c), h: Math.max(0.08, c.risks[eventType].horizons[horizon].p) }))) : '';
  return `${strip}<div class="legend">
    ${grouped ? `<span class="legend-key"><i class="sw-minimal"></i>${capital(cp().background)}</span><span class="legend-key"><i class="sw-elevated"></i>${capital(cp().elevated)}</span>`
    : onset.length ? `<div class="legend-scale"><span class="legend-title">${t().legendProbability}</span>
      <div class="ramp">${steps.map(([cls, label]) => `<span class="${cls}"><i></i><small>${label}</small></span>`).join('')}<span class="ramp-end"><small>100%</small></span></div></div>` : ''}
    ${countries.some((c) => c.risks[eventType]?.active) ? `<span class="legend-key"><i class="swatch-active"></i>${t().legendActive}</span>` : ''}
    <span class="legend-key"><i class="swatch-none"></i>${t().legendNoData}</span>
  </div>`;
}

const groupsForLens = () => (lens === 'blocs' ? BLOCS : REGIONS);
const currentGroup = (): Group | undefined => groupsForLens().find((g) => g.key === selectedGroup) ?? groupsForLens()[0];

function lensSwitch() {
  const items = [['countries', t().lensCountries], ['regions', t().lensRegions], ['blocs', t().lensBlocs]] as const;
  return `<div class="lens-switch"><span id="lens-label">${t().lensTitle}</span><div class="segmented" role="group" aria-labelledby="lens-label">${items.map(([key, label]) =>
    `<button type="button" data-lens="${key}" aria-pressed="${key === lens}">${label}</button>`).join('')}</div></div>`;
}

function mapTools() {
  return `${picker(t().eventType, eventType, pickGroups())}${isView(eventType) ? '' : `${horizonSwitch()}${lensSwitch()}`}${mapControls(lang)}`;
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
  if (!g) return '';
  const st = groupStats(g);
  const note = groupNote(g, lang);
  return `<div class="panel-scroll"><header class="panel-head"><h2>${escape(groupName(g, lang))}</h2></header>
    <p class="muted-text">${t().groupMembers(st.members.length)}${note ? ' ' + escape(note) : ''}</p>
    <div class="group-any"><span>${t().groupAny(escape(lowerFirst(typeLabel(typeEntry(eventType)))), escape(horizonLabel(horizon).toLowerCase()))}</span><strong>${st.any === null ? groupedNote() : pct(st.any)}</strong></div>
    ${st.active.length ? `<p class="muted-text">${t().groupActive}: ${st.active.map((c) => escape(countryName(c))).join(', ')}</p>` : ''}
    <ul class="brief-list">${st.top.slice(0, 8).map((c) => `<li><div class="brief-row-head"><a href="#overview/${c.iso3}">${escape(countryName(c))}</a>${c.risks[eventType].active ? ongoingTag() : ''}</div>${value(c.risks[eventType], horizon)}</li>`).join('')}</ul>
    <p class="caveat">${t().groupCaveat}</p></div>`;
}

function groupGrid() {
  return `<section class="side-block" aria-labelledby="groups-h"><div class="side-head"><h2 id="groups-h">${lens === 'blocs' ? t().blocsTitle : t().regionsTitle}</h2></div>
    <p class="muted-text small">${escape(typeLabel(typeEntry(eventType)))}, ${escape(horizonLabel(horizon).toLowerCase())}.</p>
    <div class="group-grid">${groupsForLens().map((g) => {
      const st = groupStats(g);
      return `<button type="button" class="group-card${g.key === currentGroup()?.key ? ' is-selected' : ''}" data-group="${g.key}" aria-pressed="${g.key === currentGroup()?.key}">
        <span class="g-name">${escape(groupName(g, lang))}</span><span class="g-any">${st.any === null ? '—' : pct(st.any)}</span>
        <span class="g-meta">${t().groupMembers(st.members.length)}${st.active.length ? ` ${t().groupActive}: ${st.active.length}.` : ''} ${st.top.slice(0, 3).map((c) => escape(countryName(c))).join(', ')}</span></button>`;
    }).join('')}</div></section>`;
}

/** Order of the countries in the list on the left: the arrows in the panel go through it. */
function listOrder(): string[] {
  const names = (list: string[]) => list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang));
  if (eventType === 'view_danger') {
    if (listFilter === 'mine') return pins().filter((iso) => byIso().has(iso));
    if (listFilter === 'worse') return worseNow().map(([iso]) => iso);
    return [4, 3, 2, 1].filter((l) => !levelFilter || l === levelFilter).flatMap((l) => names(dangerEntries().filter(([, d]) => (d.map_level ?? d.level) === l).map(([iso]) => iso)));
  }
  if (eventType === 'view_political') return Object.keys(signalsData?.political_crisis ?? {});
  return isView(eventType) ? rankedByView().map((x) => x.c.iso3) : rankedByRisk().map((x) => x.c.iso3);
}

/** Country panel over the map: the answer first, then why, what to do and the figures. */
function countryPanel(iso: string) {
  const country = byIso().get(iso)!;
  const s = ss(lang);
  const a = assessLabels(lang);
  const d = dangerOf(country);
  const order = listOrder();
  const at = order.indexOf(iso);
  const rows = (snapshot?.event_types ?? []).filter((e) => e.available && country.risks[e.key]).map((e) => {
    const r = country.risks[e.key];
    return `<li><div class="brief-row-head"><span>${escape(typeLabel(e))}</span>${r.active ? ongoingTag() : ''}</div>${value(r, horizon)}</li>`;
  }).join('');
  const own = isView(eventType) ? undefined : country.risks[eventType];
  const verdict = (label: string, badge: string) => `<div><span>${label}</span>${badge}</div>`;
  return `<div class="panel-bar"><button type="button" class="panel-back" data-close-panel>${ICON.back}${s.backToList}</button>
      ${at >= 0 && order.length > 1 ? `<span class="panel-step"><button type="button" class="icon-button" data-step="-1" aria-label="${s.prev}"${at === 0 ? ' disabled' : ''}>${ICON.back}</button><button type="button" class="icon-button" data-step="1" aria-label="${s.next}"${at === order.length - 1 ? ' disabled' : ''}>${ICON.next}</button><span>${s.of(at + 1, order.length)}</span></span>` : '<span></span>'}
      <button type="button" class="icon-button panel-close" data-close-panel aria-label="${s.closePanel}">${ICON.close}</button></div>
    <div class="panel-scroll">
      <header class="panel-head"><h2 id="brief-heading" tabindex="-1">${escape(countryName(country, iso))}</h2>${pinButton(iso)}</header>
      ${d ? `<div class="assess"><div class="assess-row">${dangerTile(d.level, lang, 'md')}<div><span class="muted-text">${d.travel ? a.model : s.scale}</span><strong>${escape(dangerName(d.level, lang))}</strong></div>${trendChip(d, lang)}</div>
        ${d.travel ? `<div class="assess-row brief-travel">${d.travel.status === 'ok' && d.travel.level ? dangerTile(d.travel.level, lang, 'md') : '<span class="danger-tile tile-md tile-none" aria-hidden="true">?</span>'}<div><span class="muted-text">${a.visitors}</span><strong>${d.travel.status === 'ok' && d.travel.level ? a.of4(d.travel.level) : a.noData}</strong></div>${d.map_by === 'ministries' ? `<span class="muted-text small">${a.colourByMinistries}</span>` : ''}</div>` : ''}
        ${d.regional && d.regional.max > d.level ? `<div class="assess-row is-region">${dangerTile(Math.min(d.regional.max, 5), lang, 'md')}<span>${escape(lang === 'ru'
          ? `в отдельных регионах до ${d.regional.max}${d.regional.max_population_share != null ? ` (там ${pct(d.regional.max_population_share)} населения)` : ''}`
          : `in some regions up to ${d.regional.max}${d.regional.max_population_share != null ? ` (${pct(d.regional.max_population_share)} of the population)` : ''}`)}</span></div>` : ''}</div>
      <p class="brief-meaning">${escape(dangerTexts(d.level, lang).meaning)}</p>` : `<p class="muted-text">${signalsData ? cp().noLevel : t().loading}</p>`}
      ${own ? `<section class="panel-part"><h3>${escape(typeLabel(typeEntry(eventType)))}, ${escape(horizonLabel(horizon).toLowerCase())}</h3>${value(own, horizon)}</section>` : ''}
      ${d ? `<section class="panel-part"><h3>${dangerWhyTitle(d.level)}</h3><ul class="why-list">${dangerReasons(d, lang, labelOf, pct, escape, (risk, p12) => yearRangeOf(country, risk, p12))}</ul></section>` : ''}
      <section class="panel-part"><h3>${s.advice}</h3><div class="brief-verdicts">${verdict(t().forTravel, levelBadge('travel', travelOf(country).level))}
        ${verdict(t().forBusiness, levelBadge('business', businessOf(country).level))}${verdict(t().forRelocation, relocBadge(relocationParts(country)[1].level))}</div></section>
      <details class="brief-more"${wide.matches && window.innerHeight > 980 ? ' open' : ''}><summary>${s.estimates}</summary>${horizonSwitch()}
        <div class="brief-summary">${summarySentences(country, horizon)}</div>
        <ul class="brief-list">${rows}</ul></details>
    </div>
    <div class="panel-actions"><a class="button" href="#country/${escape(iso)}">${s.full}</a><button type="button" class="button button-outline ask-short" data-ask-ai aria-label="${lang === 'ru' ? 'Спросить ИИ об этой стране' : 'Ask AI about this country'}">${ICON.ask}</button></div>`;
}
const dangerWhyTitle = (level: number) => (lang === 'ru' ? `Почему уровень ${level}` : `Why level ${level}`);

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
  const head = `<div class="side-head"><h2 id="list-h">${lang === 'ru' ? 'Политический кризис: события за 60 дней' : 'Political crisis: events in the last 60 days'}</h2></div>
    <p class="muted-text small">${lang === 'ru' ? 'Вероятности политического кризиса пока не считаем: для всех стран нет истории таких событий за 2000–2025 годы нужного качества. Ниже — то, что уже произошло, по сообщениям СМИ (заголовки разобраны ИИ, страна и цитата проверены правилом).' : 'We do not compute political crisis probabilities yet: there is no history of such events for all countries for 2000–2025 of sufficient quality. Below is what already happened, as reported by the media (headlines classified by AI, country and quote checked by rule).'}</p>`;
  const def = entry ? `<details><summary>${t().definition}</summary><p>${escape(lang === 'ru' ? entry.resolution_ru : entry.resolution_en)}</p></details>` : '';
  if (!rows.length) return `<section class="side-block" aria-labelledby="list-h">${head}${def}<p class="muted-text">${lang === 'ru' ? 'За 60 дней событий не обнаружено. Новостной поток мог пропустить события: это не гарантия.' : 'No events detected in 60 days. The news feed can miss events: this is not a guarantee.'}</p></section>`;
  return `<section class="side-block" aria-labelledby="list-h">${head}${def}<ul class="political-list">${rows.map(([iso3, p]) => `<li><a href="#overview/${iso3}">${escape(countryName(byIso().get(iso3) ?? { iso3, name: iso3 } as CountryEntry))}</a>
    <span class="muted-text small">${p.confirmed ? (lang === 'ru' ? `${p.outlets} изданий` : `${p.outlets} outlets`) : (lang === 'ru' ? 'одно издание, не подтверждено' : 'one outlet, unconfirmed')}</span>
    <ul class="plain small">${p.events.map((e) => `<li>${escape(dayText(e.date, lang))} — <a href="${escape(e.url)}" target="_blank" rel="noopener">${escape(lang === 'ru' ? e.summary_ru : e.summary_en)}</a></li>`).join('')}</ul></li>`).join('')}</ul></section>`;
}

const rankedByView = () => (snapshot?.countries ?? []).map((c) => ({ c, v: viewVerdict(c) }))
  .sort((a, b) => b.v.level - a.v.level || countryName(a.c).localeCompare(countryName(b.c), lang))
  .filter((x) => x.v.level >= 3).slice(0, 40);
const rankedByRisk = () => (snapshot?.countries ?? [])
  .filter((c) => c.risks[eventType] && !isHidden(c.risks[eventType], horizon))
  .map((c) => ({ c, r: c.risks[eventType] }))
  // Group-only types are ranked by how far above the world average they are, not by the
  // hidden probability (audit F5).
  // Countries where the event is under way first (their number means "still going on", not
  // "will start"), then the rest by their own measure (Fable round 7, #2).
  .sort((a, b) => Number(!!b.r.active) - Number(!!a.r.active)
    || (a.r.display?.mode === 'group' ? (b.r.display?.ratio ?? 0) - (a.r.display?.ratio ?? 0) : b.r.horizons[horizon].p - a.r.horizons[horizon].p))
  .slice(0, 20);

function ranking() {
  if (eventType === 'view_political') return politicalList();
  const current = openIso();
  if (isView(eventType)) {
    const kind = viewKind();
    return `<section class="side-block" aria-labelledby="list-h"><div class="side-head"><h2 id="list-h">${kind === 'travel' ? t().rankTravel : t().rankBusiness}</h2></div>
      <ol class="ranking is-short">${rankedByView().map(({ c, v }) => `<li><button type="button" data-select="${c.iso3}"${current === c.iso3 ? ' aria-current="true"' : ''}>
        <span class="rank-name">${escape(countryName(c))}</span>${levelBadge(kind, v.level)}</button></li>`).join('')}</ol></section>`;
  }
  const rows = rankedByRisk();
  return `<section class="side-block" aria-labelledby="list-h"><div class="side-head"><h2 id="list-h">${t().rankingTitle}</h2></div>
      <p class="muted-text small">${escape(typeLabel(typeEntry(eventType)))}, ${escape(horizonLabel(horizon).toLowerCase())}.</p>
    ${rows.length ? '' : `<p class="muted-text">${hiddenNote()}</p>`}
    <ol class="ranking">${rows.map(({ c, r }) => `<li><button type="button" data-select="${c.iso3}"${current === c.iso3 ? ' aria-current="true"' : ''}>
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
    newUp: (n: number, names: string) => `Ещё у ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'страны' : 'стран'} появилась стрелка «хуже обычного»: ${names}.`,
    newVersion: (v: string) => `За это время вышла новая версия модели (${v}). Часть изменений может быть связана с методикой, а не с событиями.`,
    methodLink: 'Как мы считаем',
    allChanges: (n: number) => n ? `Все изменения вероятностей (${n})` : 'Все изменения вероятностей',
    mapTitle: 'Уровень опасности по странам',
    mapNote: 'Синей обводкой отмечены страны, где уровень изменился с вашего визита.',
    mapNoteNy: 'Золотой обводкой отмечены страны, где уровень изменился с вашего визита.',
    count: (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'страна' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'страны' : 'стран'}`,
    onlyRegions: (n: number) => n ? `только регионы: в ${HOME.ru.countIn(n)}` : 'только регионы',
    countIn: (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'стране' : 'странах'}`,
    noData: 'Нет данных', noDataNote: 'не ноль, а пробел',
    byMfa: 'МИД',
    veryHighNote: (model: number, mfa: number) => `${model ? `${model} — по модели GeoIntel: идёт война или крупный вооружённый конфликт либо его вероятность очень высока. ` : ''}${mfa ? `${mfa} — с отметкой «МИД»: красный цвет задали советы министерств иностранных дел («не ездить»), войны по данным модели там может и не быть. ` : ''}`,
    worseNote: 'Страна сравнивается сама с собой; на уровень опасности это не влияет. Число справа — во сколько раз сегодняшние признаки повышают шансы события.',
    worseNone: 'Сейчас ни одна страна не выглядит хуже своего обычного состояния.',
    mineEmpty: 'Здесь будут страны, за которыми вы следите: их уровень и что поменялось с прошлого визита. Список хранится только в этом браузере.',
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
    newUp: (n: number, names: string) => `${n} more ${n === 1 ? 'country' : 'countries'} now show "worse than usual": ${names}.`,
    newVersion: (v: string) => `A new model version (${v}) was released in the meantime. Some changes may come from the method rather than from events.`,
    methodLink: 'How we calculate',
    allChanges: (n: number) => n ? `All probability changes (${n})` : 'All probability changes',
    mapTitle: 'Danger level by country',
    mapNote: 'Countries whose level changed since your visit are outlined in blue.',
    mapNoteNy: 'Countries whose level changed since your visit are outlined in gold.',
    count: (n: number) => `${n} ${n === 1 ? 'country' : 'countries'}`,
    onlyRegions: (n: number) => n ? `regions only: in ${n} ${n === 1 ? 'country' : 'countries'}` : 'regions only',
    noData: 'No data', noDataNote: 'a gap, not zero',
    byMfa: 'ministries',
    veryHighNote: (model: number, mfa: number) => `${model ? `${model} from the GeoIntel model: a war or major armed conflict is under way, or very likely. ` : ''}${mfa ? `${mfa} marked "ministries": red because foreign ministries advise against travel; the model data may show no war there. ` : ''}`,
    worseNote: "Each country is compared with itself; this does not change the danger level. The number shows how many times today's signs raise the odds of the event.",
    worseNone: 'No country currently looks worse than its usual state.',
    mineEmpty: 'Countries you follow will appear here: their level and what changed since your last visit. The list is kept only in this browser.',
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
const worseNow = () => dangerEntries().filter(([, d]) => d.trend.direction === 'up').sort((a, b) => b[1].trend.ratio - a[1].trend.ratio);
const times = (x: number) => '×' + x.toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
/** Countries whose map colour changed since the last visit: the biggest moves first, then those that got worse. */
const movedNow = () => dangerEntries().filter(([iso3]) => levelChanged(iso3))
  .map(([iso3, d]) => ({ iso3, from: prevMapLevel(iso3)!, to: d.map_level ?? d.level, by: changedBy(iso3, d) }))
  .sort((a, b) => Math.abs(b.to - b.from) - Math.abs(a.to - a.from) || b.to - a.to || nameOf(a.iso3).localeCompare(nameOf(b.iso3), lang));
const ARROW = '<svg class="arrow" viewBox="0 0 18 12" aria-hidden="true"><path d="M1 6h15M11 1l5 5-5 5"/></svg>';
/** "1 → 2" as two tiles; `base` is the address the country name leads to. */
const moveRow = (m: ReturnType<typeof movedNow>[number], base = '#overview/') => `<li><a href="${base}${m.iso3}">${escape(nameOf(m.iso3))}</a>
    <span class="chg-word"><span class="chg-dir">${m.to > m.from ? hl().higher : hl().lower}, </span>${m.by === 'ministries' ? hl().byMinistries : hl().byModel}</span>
    <span class="chg-move">${dangerTile(m.from, lang)}${ARROW}<span class="sr-only">${hl().became}</span>${dangerTile(m.to, lang)}</span></li>`;

/** "What changed since your visit": the first thing on the page for someone who comes back. */
function changesBlock() {
  const h = hl();
  const wrap = (inner: string, since = '') => `<section class="side-block changes-block" aria-labelledby="changes-h"><div class="side-head"><h2 id="changes-h">${h.changesTitle}</h2>${since ? `<span class="side-since">${since}</span>` : ''}</div>${inner}</section>`;
  const probs = previousVisit && snapshot ? changesSince(previousVisit, snapshot).length : 0;
  const all = `<a class="more-link" href="#changes">${h.allChanges(probs)}</a>`;
  const welcome = () => wrap(`<p class="muted-text">${h.firstVisit}</p><p class="muted-text">${escape(h.lead(snapshot?.countries.length ?? 0))}</p>`);
  // Someone new gets the text at once: nothing in it waits for the danger levels.
  if (!signalsData) return readMemory(DANGER_KEY) ? wrap(`<p class="muted-text">${t().loading}</p>`) : welcome();
  if (!dangerPrev) return welcome();
  const prev = dangerPrev;
  const moved = movedNow();
  const first = 5;
  const shown = changesExpanded ? moved : moved.slice(0, first);
  const newUp = worseNow().filter(([iso3]) => !prev.up.includes(iso3)).map(([iso3]) => iso3);
  const version = modelVersion();
  return wrap(`${moved.length ? `<ul class="level-changes">${shown.map((m) => moveRow(m)).join('')}</ul>
      ${moved.length > first ? `<button type="button" class="text-button" data-more-changes aria-expanded="${changesExpanded}">${changesExpanded ? ss(lang).showLess : ss(lang).showMore(moved.length - first)}</button>` : ''}
      ${eventType === 'view_danger' ? `<p class="muted-text small chg-key"><i class="chg-swatch" aria-hidden="true"></i>${theme === 'newyear' ? h.mapNoteNy : h.mapNote}</p>` : ''}` : `<p class="muted-text">${h.noLevelChanges}</p>`}
    ${newUp.length ? `<p class="small">${escape(h.newUp(newUp.length, newUp.slice(0, 8).map(nameOf).join(', ')))}</p>` : ''}
    ${version && prev.version && prev.version !== version ? `<p class="version-note">${escape(h.newVersion(version))} <a href="#method">${h.methodLink}</a></p>` : ''}
    ${all}`, h.since(formatDate(prev.at)));
}

function countryRow(iso3: string, d: DangerInfo, tile = false, tail = '') {
  const five = fiveRegions(d);
  const level = d.map_level ?? d.level;
  return `<li><a class="row" href="#overview/${iso3}" data-iso="${iso3}"${openIso() === iso3 ? ' aria-current="true"' : ''}>${tile ? dangerTile(level, lang) : ''}<span class="row-name">${escape(nameOf(iso3))}${levelChanged(iso3) ? `<i class="chg-dot" title="${hl().changesTitle}"></i>` : ''}</span>
    ${five ? `<span class="row-note">${ss(lang).regionsN(five)}</span>` : ''}${d.map_by === 'ministries' ? `<span class="mfa-tag" title="${assessLabels(lang).colourByMinistries}">${hl().byMfa}</span>` : ''}${tail || (d.trend.direction === 'up' ? `<span class="row-up" title="${escape(ss(lang).worse)}">↑ ${times(d.trend.ratio)}</span>` : '')}</a></li>`;
}

/** The list of countries: by level, only those worse than usual, or the visitor's own. */
function countryList() {
  const h = hl();
  const s = ss(lang);
  const entries = dangerEntries();
  const up = worseNow();
  const mine = pins().map((iso) => byIso().get(iso)).filter((c): c is CountryEntry => !!c);
  const tab = (key: ListFilter, label: string, n: number) => `<button type="button" data-filter="${key}" aria-pressed="${listFilter === key}">${label} <span class="n">${n}</span></button>`;
  const tabs = `<div class="segmented list-tabs" role="group" aria-label="${s.filter}">${tab('all', s.all, entries.length)}${tab('worse', s.worse, up.length)}${tab('mine', s.mine, mine.length)}</div>`;
  let body = '';
  if (listFilter === 'worse') {
    body = `<p class="muted-text small">${up.length ? h.worseNote : h.worseNone}</p><ul class="rows">${up.map(([iso3, d]) => countryRow(iso3, d, true, `${d.trend.risk ? `<span class="row-note">${escape(lowerFirst(st(lang).risk[d.trend.risk] ?? labelOf(d.trend.risk)))}</span>` : ''}<span class="row-up">${times(d.trend.ratio)}</span>`)).join('')}</ul>`;
  } else if (listFilter === 'mine') {
    body = mine.length ? `<ul class="rows">${mine.map((c) => { const d = dangerOf(c); return d ? countryRow(c.iso3, d, true, levelChanged(c.iso3) ? `<span class="chg-move">${dangerTile(prevMapLevel(c.iso3)!, lang)}${ARROW}${dangerTile(d.map_level ?? d.level, lang)}</span>` : '') : ''; }).join('')}</ul>`
      : `<p class="muted-text">${h.mineEmpty}</p>`;
  } else {
    body = [4, 3, 2, 1].filter((l) => !levelFilter || l === levelFilter).map((l) => {
      const here = entries.filter(([, d]) => (d.map_level ?? d.level) === l).sort((a, b) => nameOf(a[0]).localeCompare(nameOf(b[0]), lang));
      if (!here.length) return '';
      const mfa = here.filter(([, d]) => d.map_by === 'ministries').length;
      const title = `<h3 id="lvl-${l}">${dangerTile(l, lang)}<span>${escape(dangerName(l, lang))}</span><span class="n">${here.length}</span></h3>`;
      // On a phone the 134 calm countries are one tap away, not eleven screens of scrolling.
      if (!wide.matches && l < 3 && !levelFilter) return `<details class="lvl lvl-${l} lvl-fold" data-level-fold="${l}"${openLevels.has(l) ? ' open' : ''}><summary>${title}</summary><ul class="rows">${here.map(([iso3, d]) => countryRow(iso3, d)).join('')}</ul></details>`;
      return `<section class="lvl lvl-${l}" aria-labelledby="lvl-${l}">${title}
        ${l === 4 ? `<details class="lvl-note"><summary>${lang === 'ru' ? 'Кто задал красный цвет' : 'Who set the red colour'}</summary><p>${escape(h.veryHighNote(here.length - mfa, mfa))}</p></details>` : ''}
        <ul class="rows">${here.map(([iso3, d]) => countryRow(iso3, d)).join('')}</ul></section>`;
    }).join('');
    if (levelFilter) body = `<button type="button" class="text-button" data-clear-level>${s.clear}</button>${body}`;
  }
  return `<section class="side-block list-block" aria-labelledby="list-h"><div class="side-head"><h2 id="list-h">${s.list}</h2></div>${signalsData ? tabs + body : `<p class="muted-text">${t().loading}</p>`}</section>`;
}

function trustBand() {
  const h = hl();
  const withheld = (snapshot?.event_types ?? []).filter((e) => (snapshot?.countries ?? []).some((c) => {
    const r = c.risks[e.key];
    return r?.question === 'onset_within' && (r.display?.mode === 'status' || r.display?.mode === 'group');
  })).map((e) => lowerFirst(typeLabel(e)));
  return `<section class="side-block trust" aria-labelledby="trust-h"><h2 id="trust-h">${h.trustTitle}</h2><p>${escape(h.trust(withheld.join(', ')))}</p>
    <a class="more-link" href="#accuracy">${h.trustCta}</a></section>`;
}

const mapTitle = () => (eventType === 'view_danger' ? hl().mapTitle : isView(eventType) ? (pickGroups()[0].items.find((i) => i.key === eventType)?.label ?? '') : typeLabel(typeEntry(eventType)));

const sideList = () => (eventType === 'view_danger' ? countryList() : groupOpen() || (lens !== 'countries' && !isView(eventType)) ? groupGrid() : ranking());
/** The panel over the map: a country (its code is in the address), a group of countries, or nothing. */
function panelAttrs() { const iso = openIso(); return iso ? ` data-open="country" data-iso="${iso}" aria-labelledby="brief-heading"` : groupOpen() ? ' data-open="group" data-iso=""' : ' data-open="" data-iso="" inert'; }
const panelBody = () => { const iso = openIso(); return iso ? countryPanel(iso) : groupOpen() ? groupPanel() : ''; };
const dockBody = () => (snapshot ? `${legend()}<details class="layer-note"${wide.matches && !low.matches ? ' open' : ''}><summary>${ss(lang).legend}</summary>${!wide.matches && eventType === 'view_danger' ? rareLevels() : ''}<p>${layerNote()} ${bordersNote()}</p></details>` : '');

const footer = () => `<footer class="footer"><p>${t().brand}. ${t().summaryCaveat}</p>${snapshot ? `<p>${t().updated} ${formatDate(snapshot.generated_at)}${modelVersion() ? `, ${t().modelVersion} ${escape(modelVersion()!)}` : ''}</p>` : ''}</footer>`;

/** Everything in the left column, replaced in one piece: no block jumps when the danger levels arrive. */
const homeSide = () => `${changesBlock()}${sideList()}`;
const homeEnd = () => (signalsData ? trustBand() + footer() : '');
function overview() {
  const s = ss(lang);
  const h = hl();
  const status = loadError ? notice(t().loadError, `<button class="button" data-retry>${t().retry}</button>`, 'alert') : !snapshot ? `<div class="loading" role="status">${t().loading}</div>` : '';
  return `<header class="side-top"><h1>${t().heroTitle}</h1>${snapshot ? `<p class="updated-line">${t().updated} ${formatDate(snapshot.generated_at)}<span>, ${h.often}</span></p>` : ''}</header>
    <section class="ws-side" aria-label="${s.side}">
      ${status ? status + footer() : `<div id="home-side">${homeSide()}</div><div id="home-table"></div><div id="home-end">${homeEnd()}</div>`}
    </section>
    <section class="ws-map" aria-labelledby="map-heading"><h2 id="map-heading" class="sr-only">${escape(mapTitle())}</h2>
      <div class="map-stage" id="map"><svg role="img" tabindex="0" aria-label="${escape(mapTitle())}. ${lang === 'ru' ? 'Все страны есть и в списке.' : 'Every country is also in the list.'}"></svg><div class="tooltip" hidden></div></div></section>
    <button type="button" class="sheet-grab" aria-label="${s.grab}"></button>
    <div class="ws-tools">${snapshot ? mapTools() : ''}</div>
    <div class="ws-dock">${dockBody()}</div>
    <aside class="ws-panel" id="country-panel"${snapshot ? panelAttrs() : ' data-open="" inert'}>${snapshot ? panelBody() : ''}</aside>`;
}

function pinButton(iso3: string) {
  const on = pins().includes(iso3);
  const label = lang === 'ru' ? (on ? '★ Вы следите' : '☆ Следить за страной') : (on ? '★ Following' : '☆ Follow this country');
  return `<button type="button" class="pin-button" data-pin="${iso3}" aria-pressed="${on}" title="${lang === 'ru' ? 'Страна появится в «Моих странах» на главной; список хранится только в этом браузере' : 'The country appears under "My countries" on the home page; kept only in this browser'}">${label}</button>`;
}

// ------------------------------------------------------------------ country page
const CP = {
  ru: {
    other: 'Другая страна', updated: 'обновлено', onPage: 'На этой странице',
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
    other: 'Another country', updated: 'updated', onPage: 'On this page',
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
    ? [['brief', 'Коротко'], ['why', 'Почему такой уровень'], ['regional', 'Регионы'], ['events', 'Что может случиться'], ['country-signals', 'Признаки'], ['assistant', 'Спросить ИИ'], ['country-scenarios', 'Сценарии'], ['neighbours', 'Соседи'], ['country-links', 'Связи'], ['hazards', 'Бедствия'], ['country-migration', 'Миграция'], ['context', 'Экономика и выборы'], ['all-risks', 'Все риски']]
    : [['brief', 'In brief'], ['why', 'Why this level'], ['regional', 'Regions'], ['events', 'What could happen'], ['country-signals', 'Signs'], ['assistant', 'Ask AI'], ['country-scenarios', 'Scenarios'], ['neighbours', 'Neighbours'], ['country-links', 'Links'], ['hazards', 'Hazards'], ['country-migration', 'Migration'], ['context', 'Economy and elections'], ['all-risks', 'All risks']];
  return `<nav class="section-nav" aria-label="${cp().onPage}">${items.map(([id, label]) => id === 'assistant' ? `<a href="#assistant" data-ask-ai>${label}</a>` : `<a href="#${id}" data-jump="${id}">${label}</a>`).join('')}</nav>`;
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
      ${list(texts.residents.slice(0, 2))}${more(texts.residents.slice(2))}</article>`
    : `<article class="verdict aud"><h3>${c.who.residents}</h3><p class="muted-text">${signalsData ? c.noLevel : t().loading}</p></article>`;
  return `<h2 class="sr-only">${c.adviceTitle}</h2><div class="aud-grid">${residents}
    <article class="verdict aud"><h3>${c.who.travel}</h3><div class="aud-verdict">${levelBadge('travel', travel.level)}</div>
      ${list(texts ? dangerTexts(travel.level, lang).travel.slice(0, 2) : [])}${why(`<ul>${travel.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>${travelExtra}`)}</article>
    <article class="verdict aud"><h3>${c.who.business}</h3><div class="aud-verdict">${levelBadge('business', business.level)}</div>
      ${list(texts ? dangerTexts(business.level, lang).business.slice(0, 2) : [])}${why(`<ul>${business.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>`)}</article>
    <article class="verdict aud relocation"><h3>${c.who.relocation}</h3><div class="aud-verdict">${relocBadge(parts[1].level)}</div>
      ${list(texts ? dangerTexts(parts[1].level, lang).relocation.slice(0, 2) : [])}${why(`${parts.map((p) => `<div class="reloc-part"><h4 class="sub">${escape(relocationHorizon(p.horizon, lang))}</h4>
        <span class="level level-${levelClass(p.level)}"><b>${p.level}</b>${escape(relocationLevelLabel(p.level, lang))}</span><ul>${p.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>${(p.notes ?? []).map((n) => `<p class="muted-text small">${escape(n)}</p>`).join('')}</div>`).join('')}
        ${relocationHazards(country)}${relocationPolicy(country.iso3)}<p class="muted-text small">${escape(relocationNote(lang))}</p>`)}</article>
  </div>`;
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
  const monthCard = mc ? `<div class="card ev-card"><h3>${escape(lang === 'ru' ? 'Бои в ближайший месяц' : 'Fighting this month')}</h3>
    <span class="ev-sub">${escape(lang === 'ru' ? 'Хотя бы один погибший в боях с участием государства (внутренний конфликт или война с другой страной)' : 'At least one death in fighting involving a state (internal conflict or war with another country)')}: <b>${pct(mc.p)}</b> (${range(mc)})</span>
    <span class="ev-sub muted-text small">${escape(lang === 'ru' ? `Помесячная модель, проверена на 2000–2020 годах. Основа — сколько людей погибло в боях за последние известные три месяца (UCDP): ${mc.deaths_m2_m4 ? mc.deaths_m2_m4.toLocaleString('ru-RU') : 'никого'}.` : `Monthly model, checked on 2000–2020. Based on battle deaths in the last three known months (UCDP): ${mc.deaths_m2_m4 ? mc.deaths_m2_m4.toLocaleString('en-GB') : 'none'}.`)}</span></div>` : '';
  // Going on now: the continuation question, plus the humanitarian situation.
  const ongoing = types.filter((e) => risk(e).question === 'active_at_end').map((e) => {
    const r = risk(e);
    const v = r.horizons[h];
    return `<div class="ev-now"><div class="ev-now-head"><b>${escape(typeLabel(e))}</b><span class="pill-active">${c.goingOn}</span></div>
      ${isHidden(r, h) ? hiddenRow : `<span class="ev-sub">${escape(c.stillGoing(t().horizonAccusative[h]))}: <b>${pct(v.p)}</b> (${range(v)})</span>${worseNote(e.key, 'continuation')}`}</div>`;
  });
  const hum = humanitarianLine(country.humanitarian_severity, lang);
  if (hum) ongoing.push(`<div class="ev-now"><div class="ev-now-head"><b>${escape(hum.title)}</b><span class="hum-pill hum-${hum.band}">${escape(hum.state.toLowerCase())}</span></div>
    <span class="ev-sub">${escape(hum.text)} <a href="#humanitarian" data-jump="humanitarian">${lang === 'ru' ? 'Подробнее' : 'More'}</a></span></div>`);
  const status = types.filter((e) => risk(e).question === 'onset_within' && risk(e).display?.mode === 'status');
  const nowCard = ongoing.length ? `<div class="card ev-card"><h3>${c.nowTitle}</h3>${ongoing.join('')}</div>` : '';
  const warCards = status.map((e) => `<div class="card ev-card"><div class="ev-now-head"><h3>${escape(e.key === 'interstate_conflict' ? c.warTitle : typeLabel(e))}</h3><span class="status-pill">${c.notGoing}</span></div>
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
  const onsetCard = onset.length ? `<div class="card ev-card ev-wide"><div class="ev-card-head"><h3>${escape(c.onsetTitle(t().horizonGenitive[h]))}</h3><span class="muted-text small">${c.onsetHint}</span></div>
    ${shown.some((e) => !isHidden(risk(e), h)) ? `<div class="ev-row gi-ev-axis" aria-hidden="true"><span></span><span></span><span class="ev-bar">${scaleTicks(evMax)}</span><span class="ev-range gi-tip-key">${lang === 'ru' ? 'среднее по миру' : 'world average'}</span></div>` : ''}
    ${shown.map(row).join('')}
    ${lower.length ? `<p class="ev-lower"><b>${c.lower}:</b> ${lower.map((e) => `${escape(lowerFirst(typeLabel(e)))} ${pct(risk(e).horizons[h].p)} (${range(risk(e).horizons[h])})`).join(', ')}.</p>` : ''}</div>` : '';
  // Shown as a group only.
  const grouped = types.filter((e) => risk(e).question === 'onset_within' && risk(e).display?.mode === 'group');
  const groupCell = (e: EventTypeEntry) => {
    const r = risk(e);
    const d = r.display!;
    const x = (d.ratio ?? 1).toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
    const text = isHidden(r, h) ? c.hiddenShort(hLabel) : d.group === 'elevated' ? `${c.elevated} — ${c.timesAvg(x)}${e.key === 'coup_attempt' ? `; ${c.coupNote}` : ''}` : `${c.background} — ${c.ofAvg(x)}`;
    return `<div class="ev-group${d.group === 'elevated' && !isHidden(r, h) ? ' is-elevated' : ''}"><b>${escape(typeLabel(e))}</b><span>${escape(text)}</span></div>`;
  };
  const groupCard = grouped.length ? `<div class="card ev-card ev-wide"><div class="ev-card-head"><h3>${c.groupTitle}</h3><span class="muted-text small">${c.groupHint}</span></div>
    <div class="ev-groups">${grouped.map(groupCell).join('')}</div><p class="muted-text small">${c.groupNote}</p></div>` : '';
  const missing = (snapshot?.event_types ?? []).filter((e) => !(e.available && country.risks[e.key]));
  // A modelled type that is missing today lost its source (e.g. GDACS timed out): say so, not "not estimated yet".
  const offToday = missing.filter((e) => e.modeled && !e.available);
  const notYet = missing.filter((e) => !offToday.includes(e));
  const typeList = (list: EventTypeEntry[]) => list.map((e) => escape(lowerFirst(typeLabel(e)))).join(', ');
  return `<section class="events" id="events" aria-labelledby="ev-h">
    <div class="events-head"><div><h2 id="ev-h">${c.eventsTitle}</h2><p>${c.eventsLead}</p></div>${horizonSwitch()}</div>
    <div class="ev-grid">${nowCard}${monthCard}${warCards}${onsetCard}${groupCard}</div>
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
    return `<article class="risk-block"><div class="risk-head"><h3>${escape(typeLabel(entry))}</h3>${risk.active ? ongoingTag() : ''}</div>
      <p class="question">${escape(questionText(entry.key, risk))}</p>
      ${sameForAll ? `<div class="risk-same">${value(risk, horizons.find((h) => !isHidden(risk, h.key))?.key ?? '1y', 'lg')}</div>`
        : `<div class="horizon-grid">${horizons.map((h) => `<div><span class="h-label">${escape(lang === 'ru' ? h.label_ru : h.label_en)}</span>${value(risk, h.key, 'lg')}</div>`).join('')}</div>
      ${horizons.some((h) => isHidden(risk, h.key)) ? `<p class="muted-text small">${escape(t().dashNote)}</p>` : ''}`}
      ${explainBlock(entry, risk)}
      <p class="basis">${escape(t().basis(risk.basis.exposure_years, risk.basis.event_years, risk.basis.last_event_year))} ${t().confidence}: ${confidenceText(risk.confidence)}.</p>
      ${entry.key === 'internal_armed_conflict' ? viewsNote(country!, risk) : ''}
      <details><summary>${t().definition}</summary><p>${escape(lang === 'ru' ? entry.resolution_ru : entry.resolution_en)}</p></details>
    </article>`;
  };
  const types = snapshot?.event_types ?? [];
  const groups = [['conflict', t().groupConflict], ['natural', t().groupNatural], ['society', t().groupSociety]] as const;
  const blocks = groups.map(([group, label]) => {
    const inGroup = types.filter((e) => (e.group ?? 'conflict') === group);
    const ready = inGroup.filter((e) => e.available && country?.risks[e.key]);
    const missing = inGroup.filter((e) => !(e.available && country?.risks[e.key]));
    if (!inGroup.length) return '';
    return `<div class="risk-group"><h3 class="group-title">${escape(label)}</h3>${ready.map(block).join('')}
      ${missing.length ? `<p class="missing">${missing.map((e) => `${escape(typeLabel(e))} — ${!e.modeled ? t().inProgress : t().unavailable}`).join(' · ')}</p>` : ''}</div>`;
  }).join('');
  const c = cp();
  const d = country ? dangerOf(country) : undefined;
  const top = !country ? '' : d ? levelHero(d, lang, pct, escape) + historyCard(d) : signalsData ? countryAlert(country) : '';
  return `<div class="cp">
    <section class="country-head">
      <p class="crumbs"><a href="#overview/${escape(selected)}">${ICON.back}${t().navOverview}</a></p>
      <div class="country-title"><h1>${escape(countryName(country, selected))}</h1>${country ? pinButton(country.iso3) : ''}</div>
      <label class="select compact other-country"><span>${c.other}</span><select data-field="country">${countryOptions()}</select></label>
      ${snapshot ? `<p class="cp-updated">${c.updated} ${formatDate(snapshot.generated_at)}</p>` : ''}
    </section>
    ${country ? sectionNav() : ''}
    <div class="cp-main">
      <div class="cp-top"><div class="cp-lead"><div class="cp-brief" id="brief">${top}${country ? audienceTiles(country) : ''}</div>${country && d ? dangerWhy(d, lang, labelOf, pct, escape, (risk, p12) => yearRangeOf(country, risk, p12)) : ''}</div>
        <div class="cp-side"><section class="section" id="regional" aria-live="polite"></section>${country && d ? ministriesCard(d, lang, escape) : ''}</div></div>
      ${country ? eventsSection(country) : ''}
      ${country ? humanitarianCard(country.humanitarian_severity, lang, escape) : ''}
      <section class="section" id="country-signals">${countrySignals(viewContext(), signalsData, country)}</section>
      ${country ? askCard(country) : ''}
      <section class="section" id="country-scenarios">${countryScenarios(viewContext(), scenariosData, selected)}</section>
      ${country ? neighboursCard(country) : ''}
      <section class="section" id="country-links">${linksSection(viewContext(), selected, chainEvent, neighbourCodes(selected), linksData)}</section>
      <section class="section hazards" id="hazards" aria-live="polite"><div class="section-head"><h2>${t().hazardsTitle}</h2><p>${t().hazardsLead}</p></div>
        <div class="loading-inline">${t().hazardsLoading}</div></section>
      <section class="section" id="country-migration">${migrationSection(viewContext(), selected, linksData)}</section>
      ${country ? contextSection(country) : ''}
      <section class="section" id="all-risks"><div class="section-head"><h2>${t().allRisks}</h2><p>${t().intervalText}</p></div><div class="risk-blocks">${blocks}</div></section>
    </div></div>`;
}

/** How the level has moved; shown once the data carry a history (danger.history). */
function historyCard(d: DangerInfo) {
  if (!d.history) return '';
  const ru = lang === 'ru', title = ru ? 'Как менялся уровень' : 'How the level has moved';
  const chart = levelHistory(d.history, { label: title, day: (iso) => dayText(iso, lang).replace(/ \d{4}.*$/, ''), none: ru ? 'нет данных' : 'no data',
    level: (n) => `${ru ? 'уровень' : 'level'} ${n} — ${dangerName(n, lang).toLowerCase()}`, version: (v) => (ru ? `новая версия модели ${v}: скачок в этот день может быть от методики` : `new model version ${v}: a jump on this day may come from the method`) });
  return chart && `<div class="gi-history-card"><div><h2>${title}</h2>${d.history.versions?.length ? `<p class="muted-text small gi-version-key">${ru ? 'новая версия модели' : 'new model version'}</p>` : ''}</div>${chart}</div>`;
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
  return `<svg class="spark" viewBox="0 0 200 42" aria-hidden="true"><polyline points="${pts}"/></svg>`;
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

/** Changes of probability. The same move in many countries (a source updated its list) is one line
 * with their names: 316 lines about drought were 12 different changes. */
function changeList(changes: Change[]) {
  if (!changes.length) return notice(t().noChanges);
  const same = new Map<string, { change: Change; countries: string[] }>();
  for (const change of changes) {
    const key = [change.event_type, change.kind, change.horizon, typeof change.from === 'number' ? pct(change.from) : change.from, typeof change.to === 'number' ? pct(change.to) : change.to].join('|');
    const known = same.get(key);
    if (known) known.countries.push(change.iso3); else same.set(key, { change, countries: [change.iso3] });
  }
  const link = (iso3: string) => `<button type="button" class="link" data-select="${iso3}">${escape(nameOf(iso3))}</button>`;
  const names = (codes: string[]) => {
    const list = [...codes].sort((a, b) => nameOf(a).localeCompare(nameOf(b), lang));
    return list.length <= 8 ? list.map(link).join(', ')
      : `<details class="chg-more"><summary>${hl().count(list.length)}: ${list.slice(0, 5).map((c) => escape(nameOf(c))).join(', ')}…</summary><p>${list.map(link).join(', ')}</p></details>`;
  };
  const types = [...new Set([...same.values()].map((x) => x.change.event_type))];
  // The range of the new value, when it is the same in every country of the line.
  const rangeNow = (change: Change, countries: string[]) => {
    const all = countries.map((iso3) => byIso().get(iso3)?.risks[change.event_type]?.horizons[change.horizon as HorizonKey]);
    return all[0] && all.every((v) => v && pct(v.low) === pct(all[0]!.low) && pct(v.high) === pct(all[0]!.high)) ? { low: all[0].low, high: all[0].high } : {};
  };
  // One scale for the whole list, so the lines can be compared.
  const max = scaleMax([...same.values()].flatMap(({ change, countries }) => (change.kind === 'state_change' ? [] : [Number(change.from), Number(change.to), rangeNow(change, countries).high ?? 0])));
  return types.map((type, n) => `<h3 class="chg-type">${escape(typeLabel(typeEntry(type)))}</h3>${n || changes.every((c) => c.kind === 'state_change') ? '' : `<div class="chg-axis" aria-hidden="true"><span></span><span></span>${scaleTicks(max)}</div>`}<ul class="changes">${[...same.values()].filter((x) => x.change.event_type === type).map(({ change, countries }) => {
    if (change.kind === 'state_change') {
      return `<li><strong class="${change.to === 'active_at_end' ? 'up' : 'down'}">${change.to === 'active_at_end' ? t().stateStarted : t().stateEnded}</strong><div class="chg-where">${names(countries)}</div></li>`;
    }
    const delta = change.delta ?? 0;
    const from = Number(change.from), to = Number(change.to);
    const pp = (Math.abs(delta) * 100).toFixed(1).replace('.', lang === 'ru' ? ',' : '.');
    return `<li><span class="chg-h">${escape(horizonLabel(change.horizon ?? ''))}</span><span class="chg-p">${pct(from)} <span aria-hidden="true">→</span> <strong>${pct(to)}</strong></span>
      ${changeScale(from, to, { ...rangeNow(change, countries), max })}
      <span class="chg-pp ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '+' : '−'}${pp} ${t().pp}</span><div class="chg-where">${names(countries)}</div></li>`;
  }).join('')}</ul>`).join('');
}

function changesPage() {
  if (!snapshot) return '';
  const h = hl();
  const moved = dangerPrev ? movedNow() : [];
  const levels = dangerPrev ? `<section class="section"><div class="section-head"><h2>${lang === 'ru' ? 'Уровень опасности' : 'Danger level'}</h2><p>${h.changesLead}</p></div>
      ${moved.length ? `<ul class="level-changes">${moved.map((m) => moveRow(m)).join('')}</ul>` : `<p class="muted-text">${h.noLevelChanges}</p>`}</section>` : '';
  const visit = previousVisit
    ? `<p class="period">${formatDate(previousVisit.generated_at)} — ${formatDate(snapshot.generated_at)}</p>${changeList(changesSince(previousVisit, snapshot))}`
    : notice(t().firstVisitNote);
  const data = snapshot.previous_generated_at
    ? `<p class="period">${formatDate(snapshot.previous_generated_at)} — ${formatDate(snapshot.generated_at)}</p>${changeList(snapshot.changes)}`
    : notice(t().firstSnapshot);
  return `<section class="page-head"><h1>${t().changesTitle}</h1><p>${t().changesLead}</p></section>
    <div class="columns changes-columns">${levels}
    <section class="section"><div class="section-head"><h2>${t().changesVisit}</h2></div>${visit}</section>
    <section class="section"><div class="section-head"><h2>${t().changesData}</h2></div>${data}</section></div>`;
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
    <td>${e.data_window ? `${t().window} ${e.data_window[0]}–${e.data_window[1]}` : ''}<br><small>${escape(lang === 'ru' ? e.resolution_ru : e.resolution_en)}</small></td></tr>`).join('');
  return `<section class="page-head"><h1>${t().methodTitle}</h1><p>${t().methodLead}</p></section>
    <section class="section prose"><h2>${t().method}</h2><p>${escape(lang === 'ru' ? snapshot.method.description_ru : snapshot.method.description_en)}</p>
      <h3>${t().interval}</h3><p>${t().intervalText}</p><h3>${t().calibration}</h3><p>${t().notCalibrated}</p><h3>${t().protestTitle}</h3><p>${t().protestText}</p></section>
    <section class="section"><div class="section-head"><h2>${t().eventTypes}</h2></div><table class="table"><tbody>${types}</tbody></table></section>
    <section class="section"><div class="section-head"><h2>${t().sources}</h2></div><table class="table"><tbody>${sources}</tbody></table></section>`;
}

function body(page: Page) {
  if (page === 'overview') return overview();
  if (loadError) return notice(t().loadError, `<button class="button" data-retry>${t().retry}</button>`, 'alert');
  if (!snapshot) return `<div class="loading" role="status">${t().loading}</div>`;
  if (page === 'country') return countryPage();
  if (page === 'scenarios') return scenariosPage(viewContext(), scenariosData, currentScenario, horizonLabels());
  if (page === 'lenses') return lensesPage(viewContext(), scenariosData);
  if (page === 'accuracy') return accuracyPage(viewContext(), accuracyData, backtestData, realBacktestData, btCase, timeMachineSection(timeMachineData, lang, escape, holdoutData) + anomaliesSection() + trainedSection(trainedData, lang, escape), timeMachineData, scenariosData);
  if (page === 'signals') return signalsPage(viewContext(), signalsData);
  if (page === 'migration') return migrationPage(viewContext(), linksData, migMode);
  if (page === 'changes') return changesPage();
  return methodPage();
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

const pageLabel = (key: Page) => t()[pages.find(([k]) => k === key)![1]];

function topBar(page: Page) {
  const s = ss(lang);
  const inMore = MORE_NAV.includes(page);
  const link = (key: Page) => `<a href="#${key}"${key === page ? ' aria-current="page"' : ''}>${pageLabel(key)}</a>`;
  return `<header class="topbar">${skyLayer()}${garland()}
      <a class="brand" href="#overview" aria-label="${t().brand}">${brandHat()}<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><ellipse cx="12" cy="12" rx="4.2" ry="10"/><path d="M2 12h20"/></svg><span>${t().brand}</span></a>
      <nav class="main-nav" aria-label="${t().navLabel}">${MAIN_NAV.map(link).join('')}
        <details class="nav-more"><summary${inMore ? ' class="is-current"' : ''}>${inMore ? pageLabel(page) : t().navMore}${ICON.down}</summary>
          <div class="nav-more-panel">${MORE_NAV.map(link).join('')}</div></details></nav>
      <div class="topbar-meta"><button type="button" class="find" data-search aria-keyshortcuts="Control+K">${ICON.search}<span class="find-long">${s.find}</span><span class="find-short">${s.search}</span><kbd aria-hidden="true">${SHORTCUT}</kbd></button>
        <button type="button" class="lang" data-lang lang="${lang === 'ru' ? 'en' : 'ru'}">${t().langSwitch}</button>
        <details class="nav-more view-menu"><summary aria-label="${s.view}" title="${s.view}">${ICON.view}</summary><div class="nav-more-panel">${themeSwitch(theme, lang)}${animationToggle(lang)}</div></details></div>
    </header>`;
}

// Menu of a phone: every section and the display settings, opened from the bar at the bottom.
const menu = document.createElement('dialog');
menu.className = 'menu-sheet';
document.body.append(menu);
function openMenu() {
  const s = ss(lang);
  const page = currentPage();
  menu.setAttribute('aria-label', s.menu);
  menu.innerHTML = `<div class="menu-box"><header><h2>${s.menu}</h2><button type="button" class="icon-button" data-close-menu aria-label="${s.close}">${ICON.close}</button></header>
    <nav aria-label="${s.sections}">${[...MAIN_NAV, ...MORE_NAV].map((key) => `<a href="#${key}"${key === page ? ' aria-current="page"' : ''}>${pageLabel(key)}</a>`).join('')}</nav>
    <div class="menu-view">${themeSwitch(theme, lang)}<div>${animationToggle(lang)}<button type="button" class="lang" data-lang lang="${lang === 'ru' ? 'en' : 'ru'}">${t().langSwitch}</button></div></div></div>`;
  menu.showModal();
}
menu.addEventListener('click', (event) => {
  const target = event.target as HTMLElement;
  if (target === menu || target.closest('a, [data-close-menu], [data-lang]')) menu.close();
  onAction(event);
});

function render() {
  const page = currentPage();
  if (snapshot) syncAddress();
  if (MAP_PAGES.includes(page)) void loadMap();
  if (snapshot) ensureData(page);
  const sameLang = document.documentElement.lang === lang;
  document.documentElement.lang = lang;
  document.documentElement.dataset.page = page;
  regionNames = undefined;
  markTitle();
  const skip = document.querySelector<HTMLAnchorElement>('a.skip');
  if (skip) skip.textContent = ss(lang).skip;
  // The workspace is refreshed in place: the map keeps its view, the list its scroll position.
  if (page === 'overview' && sameLang && root.querySelector('main.ws')) { refreshHome(); refreshAssistant(); return; }
  homeMap?.destroy(); homeMap = undefined;
  pageMaps.forEach((m) => m.destroy()); pageMaps = [];
  root.innerHTML = `${topBar(page)}<main id="workspace" tabindex="-1" class="${page === 'overview' ? 'ws' : `page page-${page}`}">${body(page)}</main>${page === 'overview' ? '' : footer()}${tabBar(lang, page)}`;
  if (page === 'country' && snapshot) {
    void fillHazards(selected);
    const iso = selected;
    void import('./regionalView').then(({ fillRegional }) => fillRegional(root, iso, lang, (p) => percent(p, lang), escape, () => currentPage() === 'country' && selected === iso, signalsData?.countries[iso]?.danger?.regional?.unplaced_share, countryLevelReasons(iso))).then(() => { hideMissingSections(); balanceCountry(); }).catch(() => undefined);
  }
  if (snapshot) applyFolds(root, lang);
  if (page === 'country' && snapshot) { hideMissingSections(); watchSections(); }
  labelTables(root);
  scrollRegions(root);
  refreshAssistant();
  drawExtraMaps();
  if (page === 'overview') drawHomeMap();
  root.querySelector('.scenario-tabs [aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}
/** Tab title: the page, or the country it is about. */
function markTitle() {
  const page = currentPage();
  const iso = page === 'country' ? selected : openIso();
  const where = iso && snapshot ? countryName(byIso().get(iso), iso) : page === 'overview' ? '' : pageLabel(page);
  document.title = `${where ? where + ' — ' : ''}GeoIntel${lang === 'ru' ? ' — карта геополитических рисков' : ' — geopolitical risk map'}`;
}

// ------------------------------------------------------------------ home page: updates in place
/** Focus stays on the same control when the block around it is redrawn. */
function keepFocus(update: () => void) {
  const el = document.activeElement as HTMLElement | null;
  const attr = el && root.contains(el) ? ['data-horizon', 'data-lens', 'data-level', 'data-filter', 'data-group', 'data-more-changes', 'data-step', 'data-pin', 'data-picker-toggle', 'data-select', 'data-iso'].find((a) => el.hasAttribute(a)) : undefined;
  const again = attr ? `[${attr}="${CSS.escape(el!.getAttribute(attr) ?? '')}"]` : '';
  update();
  if (again && !(document.activeElement && root.contains(document.activeElement))) root.querySelector<HTMLElement>(again)?.focus({ preventScroll: true });
}
function refreshHome() {
  if (!root.querySelector('#home-side') || !snapshot) {
    // First data (or a failed load): the frame is there, its contents are drawn for the first time.
    const next = document.createElement('main');
    next.innerHTML = body('overview');
    for (const cls of ['.side-top', '.ws-side', '.ws-tools', '.ws-dock', '.ws-panel']) { const now = root.querySelector(cls), then = next.querySelector(cls); if (now && then) now.replaceWith(then); }
    drawPanel();
  } else {
    keepFocus(() => {
      const put = (sel: string, markup: string) => { const node = root.querySelector(sel); if (node) node.innerHTML = markup; };
      put('#home-side', homeSide());
      put('#home-end', homeEnd());
      put('.ws-tools', mapTools());
      put('.ws-dock', dockBody());
      drawPanel();
    });
  }
  const heading = root.querySelector('#map-heading');
  if (heading) heading.textContent = mapTitle();
  drawHomeMap();
}
function drawPanel() {
  const panel = root.querySelector<HTMLElement>('#country-panel');
  if (!panel || !snapshot) return;
  const iso = openIso();
  const kind = iso ? 'country' : groupOpen() ? 'group' : '';
  if (kind) {
    const same = panel.dataset.iso === (iso ?? '');
    const top = same ? panel.querySelector('.panel-scroll')?.scrollTop ?? 0 : 0;
    const opened = same ? panel.querySelector<HTMLDetailsElement>('.brief-more')?.open : undefined;
    panel.innerHTML = panelBody();
    if (opened !== undefined) panel.querySelector('.brief-more')?.toggleAttribute('open', opened);
    const box = panel.querySelector('.panel-scroll');
    if (box) box.scrollTop = top;
  }
  panel.dataset.open = kind;
  panel.dataset.iso = iso ?? '';
  panel.toggleAttribute('inert', !kind);
  if (iso) panel.setAttribute('aria-labelledby', 'brief-heading'); else panel.removeAttribute('aria-labelledby');
  root.querySelector('main')!.dataset.panel = kind;
}
/** Parts of the map covered by the tools, the scale and the panel: countries are kept clear of them. */
function mapInsets() {
  if (!wide.matches) return { top: openIso() ? 14 : 58, right: 10, bottom: 26, left: 10 }; // the page title stands on the sea above the land
  const size = (sel: string, side: 'offsetHeight' | 'offsetWidth') => root.querySelector<HTMLElement>(sel)?.[side] ?? 0;
  // In a narrow window the country stands on the left, in place of the list, and covers no map.
  const over = (openIso() || groupOpen()) && (root.querySelector<HTMLElement>('.ws-panel')?.offsetLeft ?? 0) > (root.querySelector<HTMLElement>('.ws-map')?.offsetLeft ?? 0);
  return { top: size('.ws-tools', 'offsetHeight') + 24, right: (over ? size('.ws-panel', 'offsetWidth') : 0) + 28, bottom: size('.ws-dock', 'offsetHeight') + 14, left: 28 };
}
// The map as a table: the same words as in the tooltips, in the order of the alphabet.
let refreshTable: (() => void) | undefined;
const tableWords = () => (lang === 'ru' ? { title: (n: number) => `Эта карта таблицей (${hl().count(n)})`, country: 'Страна', value: 'Что показывает карта' }
  : { title: (n: number) => `This map as a table (${hl().count(n)})`, country: 'Country', value: 'What the map shows' });
const tableRows = (says: (c: CountryEntry) => string) => [...(snapshot?.countries ?? [])].sort((a, b) => countryName(a).localeCompare(countryName(b), lang))
  .map((c) => ({ key: c.iso3, name: countryName(c), says: says(c).replace(/^<b>.*?<\/b>/, '') }));
let flownTo = '';
let framed = '';
function drawHomeMap() {
  const box = root.querySelector<HTMLElement>('#map');
  if (!box || !mapLib) return;
  const shapes = shapeToIso();
  const countries = byIso();
  const of = (key: string) => countries.get(shapes.get(key) ?? '');
  const iso = openIso();
  const order = ['minimal', 'low', 'elevated', 'high', 'critical'];
  const options = {
    lang,
    selected: iso ? keyOf(iso) : '',
    classOf: (key: string) => mapClass(of(key)),
    tipOf: (key: string, name: string) => mapTip(of(key), name, key),
    nameOf: (key: string, name: string) => { const c = of(key); return !c ? (DISPUTED.has(key) ? name : '') : mapClass(c) !== 'dimmed' ? MAP_NAMES[lang][c.iso3] ?? countryName(c) : ''; },
    rankOf: (key: string) => { const c = of(key); if (!c) return -1; return eventType === 'view_danger' ? mapLevelOf(c) : isView(eventType) ? (eventType === 'view_political' ? 0 : viewVerdict(c).level) : mapClass(c) === 'active' ? 4 : Math.max(0, order.indexOf(mapClass(c))); },
    figureOf: (key: string) => { const c = of(key); const level = !c ? 0 : eventType === 'view_danger' ? mapLevelOf(c) : eventType === 'view_travel' || eventType === 'view_business' ? viewVerdict(c).level : 0; return level ? String(level) : ''; },
    select: (key: string) => { const c = of(key); if (!c) return false; location.hash = `#overview/${c.iso3}`; return true; },
  };
  const table = root.querySelector<HTMLElement>('#home-table');
  if (table && signalsData && !table.firstChild) refreshTable = mapLib.mapTable(table, tableWords(), () => tableRows((c) => mapTip(c, '')), (key) => selectCountry(key));
  else if (table?.firstChild) refreshTable?.();
  if (homeMap) { homeMap.insets(mapInsets()); homeMap.refresh(options); }
  else {
    homeMap = mapLib.drawMap(box, { ...options, insets: mapInsets(), wheel: 'free', memory: 'home', controls: root, focus: wide.matches ? undefined : PHONE_VIEW,
      avoid: () => [...root.querySelectorAll(wide.matches ? '.ws-tools > *' : '.ws:not([data-panel="country"]) > .side-top')] });
    flownTo = ''; framed = '';
  }
  homeMap.only(onlyKeys());
  if (iso && flownTo !== iso) homeMap.select(keyOf(iso), true);
  flownTo = iso ?? '';
  // A region of the world or a bloc: the map shows it whole, and all the world again afterwards.
  const group = groupOpen() ? currentGroup()!.key : '';
  if (group && group !== framed) homeMap.frame(currentGroup()!.members.map(keyOf));
  else if (!group && framed && !iso) { if (wide.matches) homeMap.world(); else homeMap.home(); }
  framed = group;
}
// A phone screen is taller than the world is: start where most of the red countries are, as large as the
// height allows (zoom 0); the rest is one swipe away.
const PHONE_VIEW: [number, number, number] = [35, 17, 0];
const keyOf = (iso3: string) => [...shapeToIso()].find(([, iso]) => iso === iso3)?.[0] ?? '';
/** The list and the map show the same countries: the others are dimmed. */
function onlyKeys(): Set<string> | null {
  if (eventType !== 'view_danger' || (!levelFilter && listFilter === 'all')) return null;
  return new Set(listOrder().map(keyOf));
}
/** The top of a new page. A smooth scroll that is still running ("On this page") puts its last step over the
 * first call, and the page opened part of the way down: repeat it in the next frames. */
function toTop(frames = 3) {
  window.scrollTo(0, 0);
  if (frames) requestAnimationFrame(() => toTop(frames - 1));
}
/** The address changed between "whole map" and a country: move the map, slide the panel. */
function syncHome() {
  const iso = openIso();
  const had = root.querySelector<HTMLElement>('#country-panel')?.dataset.iso;
  const inside = !!document.activeElement?.closest('#country-panel');
  markTitle();
  drawPanel();
  root.querySelectorAll('.ws-side [aria-current="true"]').forEach((el) => el.removeAttribute('aria-current'));
  const row = iso ? root.querySelector<HTMLElement>(`.ws-side [data-iso="${iso}"], .ws-side [data-select="${iso}"]`) : null;
  row?.setAttribute('aria-current', 'true');
  if (wide.matches) row?.scrollIntoView({ block: 'nearest' }); else { restSheet(root); toTop(); }
  if (homeMap) {
    homeMap.insets(mapInsets(), false);
    homeMap.select(iso ? keyOf(iso) : '', !!iso);
    flownTo = iso ?? '';
    if (!iso) { if (wide.matches) homeMap.world(); else homeMap.home(); }
  }
  if (iso) root.querySelector<HTMLElement>('#brief-heading')?.focus({ preventScroll: true });
  else if (inside && had) root.querySelector<HTMLElement>(`.ws-side [data-iso="${had}"]`)?.focus({ preventScroll: true });
  refreshAssistant();
}
for (const query of [wide, low]) query.addEventListener?.('change', () => { if (currentPage() === 'overview') render(); });

/** "On this page": the section being read is marked in the list. */
let sectionWatch: IntersectionObserver | undefined;
function watchSections() {
  sectionWatch?.disconnect();
  const links = new Map([...root.querySelectorAll<HTMLElement>('.section-nav [data-jump]')].map((a) => [a.dataset.jump!, a]));
  const seen = new Set<string>();
  sectionWatch = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) seen.add(e.target.id); else seen.delete(e.target.id);
    const first = [...links.keys()].find((id) => seen.has(id));
    if (!first) return;
    links.forEach((a, id) => { if (id === first) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
  }, { rootMargin: '-80px 0px -55% 0px' });
  for (const id of links.keys()) { const section = root.querySelector(`#${id}`); if (section) sectionWatch.observe(section); }
}

/** The two columns at the top of a country page end together. "Why this level" and the ministries stand in the
 * shorter column, the map of regions takes up the rest, and only then the last regions of a long list fold. */
let balancedAt = 0;
function balanceCountry() {
  const lead = root.querySelector<HTMLElement>('.cp-lead'), side = root.querySelector<HTMLElement>('.cp-side');
  if (!lead || !side) return;
  balancedAt = window.innerWidth;
  const why = root.querySelector<HTMLElement>('#why'), mfa = root.querySelector<HTMLElement>('.mfa-card');
  const list = side.querySelector<HTMLElement>('.region-reasons'), map = side.querySelector<SVGSVGElement>('.regional-map svg');
  const rest = side.querySelector<HTMLDetailsElement>('.region-rest');
  if (rest) { list?.append(...rest.querySelectorAll('li')); rest.remove(); }
  side.style.removeProperty('--region-map');
  const place = (whySide: boolean, mfaLead: boolean) => { if (why) (whySide ? side : lead).append(why); if (mfa) (mfaLead ? lead : side).append(mfa); };
  place(false, false);
  if (getComputedStyle(lead.parentElement!).gridTemplateColumns.split(' ').length < 2) return; // one column: the plain reading order
  const end = (el: HTMLElement) => (el.lastElementChild?.getBoundingClientRect().bottom ?? 0) - el.getBoundingClientRect().top;
  const height = map?.getBoundingClientRect().height ?? 0;
  const least = map ? Math.min(height, 280) - height : 0, most = map ? 150 : 0;
  const rows = list ? [...list.children].slice(3) : [];
  const spare = rows.length > 1 ? rows.reduce((sum, li) => sum + li.getBoundingClientRect().height, 0) - 40 : 0;
  let best = { cost: Infinity, whySide: false, mfaLead: false, diff: 0 };
  for (const [whySide, mfaLead] of [[false, false], [false, true], [true, false], [true, true]] as const) {
    if ((whySide && !why) || (mfaLead && !mfa)) continue;
    place(whySide, mfaLead);
    const diff = end(lead) - end(side); // above zero: the right column is the shorter one
    const left = diff > 0 ? Math.max(0, diff - most) : Math.max(0, least - diff);
    const folded = diff > 0 ? 0 : Math.min(left, spare);
    const cost = left - folded + folded * 0.4 + Math.abs(diff) * 0.05 + (whySide ? 20 : 0);
    if (cost < best.cost) best = { cost, whySide, mfaLead, diff };
  }
  place(best.whySide, best.mfaLead);
  if (map) side.style.setProperty('--region-map', `${Math.round(height + Math.max(least, Math.min(most, best.diff)))}px`);
  let over = -best.diff + least;
  if (over > 24 && spare > 0) {
    const more = document.createElement('details');
    more.className = 'region-rest';
    const hidden: Element[] = [];
    for (const li of [...rows].reverse()) { if (over <= -16) break; if (!hidden.length) over += 40; over -= li.getBoundingClientRect().height; hidden.unshift(li); }
    more.innerHTML = `<summary>${lang === 'ru' ? `Ещё ${hidden.length} ${plural(hidden.length, 'регион', 'региона', 'регионов')}` : `${hidden.length} more region${hidden.length === 1 ? '' : 's'}`}</summary><ul class="region-reasons"></ul>`;
    more.querySelector('ul')!.append(...hidden);
    list!.after(more);
  }
}
let balanceTimer = 0;
window.addEventListener('resize', () => { window.clearTimeout(balanceTimer); balanceTimer = window.setTimeout(() => { if (currentPage() === 'country' && window.innerWidth !== balancedAt) balanceCountry(); }, 160); });

// Initial map view per scenario: [longitude, latitude, zoom].
const SCENARIO_FOCUS: Record<string, [number, number, number]> = {
  russia_nato: [21, 52, 3.8], ukraine_ceasefire: [28, 50, 3.6], china_taiwan: [122, 24, 3],
  iran_strikes: [48, 29, 3.4], india_pakistan: [74, 28, 3], korea: [128, 37, 3.2],
  russia_nato_war: [22, 56, 2.6], moldova_transnistria: [29, 47, 5], belarus_front: [27, 53, 4],
  serbia_kosovo: [21, 43, 6], venezuela_guyana: [-61, 6, 4], turkey_greece: [27, 38, 4.5],
  sahel_coups: [5, 15, 3], us_guarantee: [-42, 47, 2.2],
  armenia_azerbaijan: [46, 40, 6], israel_hezbollah: [35.5, 33, 7], hormuz_reopening: [54, 26, 4],
  georgia_crisis: [43.5, 42, 6], iraq_strikes: [44, 33, 4.5],
};

function drawExtraMaps() {
  if (!snapshot || !mapLib) return;
  const { drawMap } = mapLib;
  const shapes = shapeToIso();
  const isoAt = (key: string) => shapes.get(key) ?? '';
  const place = (key: string, fallback: string) => { const iso = isoAt(key); return `<b>${escape(iso ? nameOf(iso) : fallback)}</b>${!iso && DISPUTED.has(key) ? `<span>${noEstimate(key)}</span>` : ''}`; };
  const mapName = (iso: string) => MAP_NAMES[lang][iso] ?? nameOf(iso);
  const select = (key: string) => { const iso = isoAt(key); if (iso) location.hash = `#country/${iso}`; return !!iso; };
  for (const map of root.querySelectorAll<HTMLElement>('#scenario-map, #signals-map, #migration-map')) {
    const box = map.parentElement!;
    if (box.querySelector('.borders-note')) continue;
    const note = document.createElement('p');
    note.className = 'muted-text small borders-note';
    note.textContent = bordersNote();
    (box.querySelector('.legend') ?? map).after(note);
  }
  const scenarioMap = root.querySelector<HTMLElement>('#scenario-map');
  const scenario = shownScenarios(scenariosData).find((s) => s.key === currentScenario) ?? shownScenarios(scenariosData)[0];
  if (scenarioMap && scenario) {
    const roles = new Map(scenario.affected.map((a) => [a.iso3, a.role]));
    const rank = { party: 5, frontline: 3, ally: 2, economic: 1 };
    pageMaps.push(drawMap(scenarioMap, {
      lang,
      classOf: (key) => { const role = roles.get(isoAt(key)); return role ? roleClass(role) : ''; },
      tipOf: (key, name) => { const role = roles.get(isoAt(key)); return place(key, name) + (role ? `<span>${escape(vt(lang).role[role])}</span>` : ''); },
      nameOf: (key) => (roles.has(isoAt(key)) ? mapName(isoAt(key)) : ''),
      rankOf: (key) => { const role = roles.get(isoAt(key)); return role ? rank[role] : 0; },
      sparse: true, select, focus: SCENARIO_FOCUS[scenario.key], wheel: 'ctrl', memory: `scenario-${scenario.key}`,
    }));
  }
  const signalsMap = root.querySelector<HTMLElement>('#signals-map');
  if (signalsMap && signalsData) {
    const of = (key: string) => signalsData?.countries[isoAt(key)];
    const steps = ['', 'minimal', 'low', 'elevated', 'high', 'critical'];
    pageMaps.push(drawMap(signalsMap, {
      lang,
      classOf: (key) => factorClass(of(key)?.max_factor),
      tipOf: (key, name) => { const c = of(key); return place(key, name) + (!isoAt(key) ? '' : c ? `<span>×${c.max_factor.toFixed(2).replace('.', lang === 'ru' ? ',' : '.')}, ${escape(st(lang).activeSigns(c.active))}</span>` : `<span>${t().legendNoData}</span>`); },
      nameOf: (key) => ((of(key)?.max_factor ?? 0) >= 1.5 ? mapName(isoAt(key)) : ''),
      rankOf: (key) => steps.indexOf(factorClass(of(key)?.max_factor)) - 1,
      select, wheel: 'ctrl', memory: 'signals',
    }));
  }
  const migrationMap = root.querySelector<HTMLElement>('#migration-map');
  if (migrationMap && linksData) {
    const per = (key: string) => linksData?.countries[isoAt(key)]?.migration?.[migMode === 'hosted' ? 'hosted_per_1000' : 'abroad_per_1000'];
    pageMaps.push(drawMap(migrationMap, {
      lang,
      classOf: (key) => (per(key) === undefined && isoAt(key) ? 'nodata' : migrationClass(per(key))),
      tipOf: (key, name) => { const v = per(key); return !isoAt(key) && DISPUTED.has(key) ? place(key, name) : `${place(key, name)}<span>${escape(v === undefined ? vt(lang).migNoData : vt(lang).perThousand(v.toFixed(1).replace('.', lang === 'ru' ? ',' : '.')))}</span>`; },
      nameOf: (key) => ((per(key) ?? 0) >= 5 ? mapName(isoAt(key)) : ''),
      rankOf: (key) => { const v = per(key) ?? 0; return v >= 50 ? 4 : v >= 20 ? 3 : v >= 5 ? 2 : 0; },
      select, wheel: 'ctrl', memory: 'migration',
    }));
  }
}

function selectCountry(iso3: string) {
  selected = iso3;
  store('geointel.country', iso3);
  // A new history entry in both cases: Back returns to the previous country or to the whole map.
  const next = currentPage() === 'overview' ? `#overview/${iso3}` : `#country/${iso3}`;
  if (location.hash === next) { if (currentPage() === 'overview') syncHome(); else window.scrollTo(0, 0); } else location.hash = next;
}
const closePopovers = (except?: Element | null) => root.querySelectorAll<HTMLDetailsElement>('.nav-more[open]').forEach((d) => { if (d !== except) d.removeAttribute('open'); });

function onAction(event: Event) {
  const target = event.target as HTMLElement;
  const askAi = target.closest<HTMLElement>('[data-ask-ai], a[href="#assistant"]');
  if (askAi) { event.preventDefault(); closePopovers(); openAssistant(askAi); return; }
  if (target.closest('[data-search]')) { openPalette(); return; }
  if (target.closest('[data-menu]')) { openMenu(); return; }
  const themeKey = target.closest<HTMLElement>('[data-theme-set]')?.dataset.themeSet as Theme | undefined;
  if (themeKey) { themeFade(); theme = setTheme(themeKey); applyTheme(theme); markTheme(); return; }
  if (target.closest('[data-anim-toggle]')) { toggleMotion(); return; }
  closePopovers(target.closest('.nav-more'));
  if (target.closest('[data-picker-toggle]')) { togglePicker(root); return; }
  const pick = target.closest<HTMLElement>('[data-pick]')?.dataset.pick;
  if (pick) { setLayer(pick); return; }
  if (!target.closest('.picker')) togglePicker(root, false);
  if (target.closest('[data-close-panel]')) { location.hash = '#overview'; return; }
  const step = target.closest<HTMLElement>('[data-step]')?.dataset.step;
  if (step) { const order = listOrder(); const next = order[order.indexOf(openIso() ?? '') + Number(step)]; if (next) selectCountry(next); return; }
  const tick = target.closest<HTMLElement>('.ticks [data-iso]')?.dataset.iso;
  if (tick) { selectCountry(tick); return; }
  const level = target.closest<HTMLElement>('[data-level]')?.dataset.level;
  if (level) { levelFilter = levelFilter === Number(level) ? 0 : Number(level); listFilter = 'all'; render(); return; }
  if (target.closest('[data-clear-level]')) { levelFilter = 0; render(); root.querySelector<HTMLElement>('[data-filter="all"]')?.focus({ preventScroll: true }); return; }
  const filter = target.closest<HTMLElement>('[data-filter]')?.dataset.filter as ListFilter | undefined;
  if (filter) { listFilter = filter; levelFilter = 0; render(); return; }
  if (target.closest('[data-more-changes]')) { changesExpanded = !changesExpanded; render(); return; }
  const pin = target.closest<HTMLElement>('[data-pin]')?.dataset.pin;
  if (pin) { togglePin(pin); render(); return; }
  const fold = target.closest<HTMLElement>('[data-fold]')?.dataset.fold;
  if (fold) { toggleFold(root, fold, lang); return; }
  const jump = target.closest<HTMLElement>('[data-jump]')?.dataset.jump;
  if (jump) { event.preventDefault(); toggleFold(root, jump, lang, true); root.querySelector(`#${jump}`)?.scrollIntoView({ behavior: motionOn() ? 'smooth' : 'auto', block: 'start' }); return; }
  const select = target.closest<HTMLElement>('[data-select]')?.dataset.select;
  if (select) { selectCountry(select); return; }
  const scenarioKey = target.closest<HTMLElement>('[data-scenario]')?.dataset.scenario;
  if (scenarioKey) {
    currentScenario = scenarioKey;
    store('geointel.scenario', scenarioKey);
    event.preventDefault();
    if (currentPage() === 'scenarios') {
      const strip = root.querySelector('.scenario-tabs')?.scrollLeft ?? 0;
      history.pushState(null, '', `#scenarios/${scenarioKey}`);
      render();
      const tabs = root.querySelector('.scenario-tabs');
      if (tabs) { tabs.scrollLeft = strip; tabs.querySelector<HTMLElement>('[aria-selected="true"]')?.focus({ preventScroll: true }); }
      // The chosen scenario opens from its top, wherever the previous one was being read.
      const detail = root.querySelector<HTMLElement>('#scenario-detail');
      if (detail && detail.getBoundingClientRect().top < 0) detail.scrollIntoView({ block: 'start' });
    } else location.hash = `#scenarios/${scenarioKey}`;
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
  if (lensKey) { lens = lensKey; store('geointel.lens', lens); if (openIso() && lens !== 'countries') location.hash = '#overview'; else render(); return; }
  const groupKey = target.closest<HTMLElement>('[data-group]')?.dataset.group;
  if (groupKey) { selectedGroup = groupKey; store('geointel.group', groupKey); if (openIso()) location.hash = '#overview'; else render(); return; }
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
}
/** Shows another layer on the map (from the picker or from the quick search). */
function setLayer(key: string) {
  eventType = key;
  store('geointel.type', key);
  levelFilter = 0; listFilter = 'all';
  if (currentPage() !== 'overview') { location.hash = '#overview'; return; }
  togglePicker(root, false);
  render();
  root.querySelector<HTMLElement>('[data-picker-toggle]')?.focus({ preventScroll: true });
}
root.addEventListener('click', onAction);
wireChartTips(root);
root.addEventListener('toggle', (event) => {
  const fold = event.target as HTMLDetailsElement;
  const level = Number(fold.dataset?.levelFold ?? 0);
  if (level) { if (fold.open) openLevels.add(level); else openLevels.delete(level); }
}, true);

// A row of the list or a tick of the scale lights up its country on the map.
root.addEventListener('pointerover', (event) => {
  const node = (event.target as HTMLElement).closest?.<HTMLElement>('.ws-side [data-iso], .ws-side [data-select], .ticks [data-iso]');
  const iso = node?.dataset.iso ?? node?.dataset.select;
  homeMap?.hover(iso ? keyOf(iso) : null);
  const dock = root.querySelector<HTMLElement>('.ws-dock');
  let tip = dock?.querySelector<HTMLElement>('.tick-tip');
  if (!dock) return;
  if (!node?.closest('.ticks') || !iso) { tip?.remove(); return; }
  if (!tip) { tip = document.createElement('span'); tip.className = 'tick-tip'; tip.setAttribute('aria-hidden', 'true'); dock.append(tip); }
  tip.innerHTML = mapTip(byIso().get(iso), iso);
  const a = node.getBoundingClientRect(), b = dock.getBoundingClientRect();
  tip.style.left = `${Math.max(0, Math.min(b.width - tip.offsetWidth, a.left - b.left - tip.offsetWidth / 2))}px`;
  tip.style.bottom = `${b.bottom - a.top + 10}px`;
});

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
  if (event.key === 'Escape') {
    const picker = root.querySelector<HTMLElement>('.picker-panel:not([hidden])');
    const more = root.querySelector<HTMLDetailsElement>('.nav-more[open]');
    if (picker) { togglePicker(root, false); root.querySelector<HTMLElement>('[data-picker-toggle]')?.focus(); }
    else if (more) { more.removeAttribute('open'); more.querySelector('summary')?.focus(); }
    else if (openIso()) location.hash = '#overview';
  }
  const node = (event.target as Element).closest?.('g[data-select]') as SVGGElement | null;
  if (node && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    selectCountry(node.dataset.select!);
    window.scrollTo(0, 0);
  }
});

// The theme is pure CSS: only the switch state changes, the page is not rebuilt.
function markTheme() {
  document.querySelectorAll<HTMLElement>('[data-theme-set]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.themeSet === theme)));
}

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
  if (currentPage() === 'overview' && root.querySelector('main.ws')) { syncHome(); return; }
  render(); toTop();
  if (currentPage() === 'overview' && openIso()) syncHome(); else root.querySelector<HTMLElement>('main')?.focus({ preventScroll: true });
});

// Each data file is downloaded the first time a page that shows it is opened, not all of them on
// every page (site audit 10 Dec, В4). signals.json is used on every page (the search box levels,
// the AI assistant's general context), so it is loaded everywhere.
const ALL_PAGES = pages.map(([key]) => key);
const json = <T>(name: string) => () => fetch(import.meta.env.BASE_URL + 'data/' + name, { cache: 'no-cache' })
  .then((r) => (r.ok ? r.json() as Promise<T> : undefined)).catch(() => undefined);
const DATA: { pages: Page[]; load: () => Promise<unknown>; set: (data: never) => void; started?: boolean }[] = [
  { pages: ALL_PAGES, load: loadSignals, set: (data: SignalsFile | undefined) => { signalsData = data; rememberDanger(); } },
  { pages: ['overview', 'country'], load: loadHazards, set: (data: HazardDetails | undefined) => { hazardsData = data; } },
  { pages: ['overview', 'country', 'scenarios', 'lenses', 'accuracy'], load: loadScenarios, set: (data: ScenarioFile | undefined) => { scenariosData = data; } },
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
    void item.load().then((data) => {
      (item.set as (d: unknown) => void)(data);
      // The plain map shows only the danger levels: hazards and scenarios matter once a country or an advice layer is open.
      const unused = currentPage() === 'overview' && item.load !== loadSignals && !openIso() && eventType !== 'view_travel' && eventType !== 'view_business';
      if (item.pages.includes(currentPage()) && !unused) render();
    });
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
mountAssistant({
  lang: () => lang,
  country: () => ((currentPage() === 'country' && byIso().has(selected)) || openIso() ? countryName(byIso().get(selected)) : null),
  context: () => (currentPage() === 'country' || openIso() ? assistantContext() : generalContext()),
});
mountSheet(root);
const searchItem = (c: CountryEntry): SearchItem => ({ iso3: c.iso3, name: countryName(c), level: mapLevelOf(c) || undefined, alt: otherNames(c) });
mountPalette({
  lang: () => lang,
  countries: () => (snapshot?.countries ?? []).map(searchItem),
  pinned: () => pins().map((iso) => byIso().get(iso)).filter((c): c is CountryEntry => !!c).map(searchItem),
  scenarios: () => shownScenarios(scenariosData).map((x): Command => ({ id: x.key, label: lang === 'ru' ? x.title_ru : x.title_en, run: () => { location.hash = `#scenarios/${x.key}`; } })),
  pages: () => [...MAIN_NAV, ...MORE_NAV].map((key): Command => ({ id: key, label: pageLabel(key), run: () => { location.hash = `#${key}`; } })),
  layers: () => pickGroups().flatMap((g) => g.items.filter((i) => !('disabled' in i && i.disabled)).map((i): Command => ({ id: i.key, label: i.label.replace(/&amp;/g, '&'), note: g.label, run: () => setLayer(i.key) }))),
  // On the map the country opens in the panel; elsewhere its page opens.
  pick: (iso) => selectCountry(iso),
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
