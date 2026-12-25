// Regions of a country: current level by region (alerts, conflicts), how often each hazard
// struck each region, named volcanoes and the highest recorded tsunami wave.
import type { FeatureCollection, MultiPolygon } from 'geojson';
import type { Lang } from './data';
import { dangerBadge, dangerName, dangerTile } from './danger';
import { flatShapes } from './map/flat';
import { hazardName, ruNumbers } from './plain';

export interface RegionRow {
  code: string; en: string; ru: string; population: number; level: number;
  reasons: { kind: string; hazard?: string; name?: string; alert?: string; date?: string; level: number; reason_ru?: string; reason_en?: string }[];
  volcanoes: { name: string; last_eruption: number; elevation?: number | null }[];
  tsunami_max: { height: number; year: number; place: string } | null;
}
export interface RegionalCountry {
  level_median: number; level_max: number; max_regions: { code: string; en: string; ru: string }[];
  max_population_share: number | null; population_known: boolean; regions: RegionRow[];
  hazards: Record<string, { window: [number, number]; country_years: number; regions: { code: string; years: number; p_year: number; band: number; own_estimate: boolean }[] }>;
}
export interface RegionalFile { generated_at: string; countries: Record<string, RegionalCountry> }

// One small file per country (regional/<ISO3>.json, same fields as the whole regional.json with
// only that country under "countries"): the page no longer downloads all countries (1.3 MB).
const regional = new Map<string, Promise<RegionalFile | undefined>>();
export function loadRegional(iso3: string): Promise<RegionalFile | undefined> {
  if (!regional.has(iso3)) {
    regional.set(iso3, fetch(import.meta.env.BASE_URL + `data/regional/${iso3}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() as Promise<RegionalFile> : undefined)).catch(() => undefined));
  }
  return regional.get(iso3)!;
}
const shapes = new Map<string, Promise<FeatureCollection<MultiPolygon> | undefined>>();
function loadShapes(iso3: string) {
  if (!shapes.has(iso3)) {
    shapes.set(iso3, fetch(import.meta.env.BASE_URL + `data/regions/${iso3}.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() as Promise<FeatureCollection<MultiPolygon>> : undefined)).catch(() => undefined));
  }
  return shapes.get(iso3)!;
}

const T = {
  ru: {
    title: 'По регионам',
    lead: 'Опасность редко одинакова по всей стране. Карта показывает текущий уровень по регионам; ниже — где чаще всего случаются стихийные бедствия.',
    noData: 'нет данных', disputed: 'статус оспаривается',
    crimea: { RUS: 'Пунктиром обведены Крым и Севастополь: их статус оспаривается. В данных Natural Earth они стоят среди регионов России; это не позиция GeoIntel.',
      UKR: 'Крыма на этой карте нет: в данных Natural Earth он стоит среди регионов России. Его статус оспаривается; это не позиция GeoIntel.' } as Record<string, string>,
    most: (lvl: string) => `Большинство населения живёт в регионах с уровнем ${lvl}.`,
    worst: (lvl: string, names: string, share: string) => `Выше всего — ${names}: ${lvl}${share ? ` (${share} населения)` : ''}.`,
    even: 'Сейчас уровень по регионам одинаковый.',
    noHigher: 'Регионов с более высоким уровнем сейчас нет.',
    above: (l: number, why: string) => `Уровень страны выше — ${l}: он учитывает и то, что не привязано к одному региону${why ? ` (${why})` : ''}.`,
    noPop: 'Данных о населении регионов нет: регионы считаются равными.',
    more: 'Стихийные бедствия по регионам',
    often: 'Где чаще всего',
    perYear: (p: string) => `${p} в год`,
    stormTrack: 'По регионам не показываем: источник (GDACS) отмечает у каждого шторма только последнюю точку пути, а не места, где он ударил.',
    countryEst: 'оценка по стране — в самом регионе мало событий',
    volcanoes: 'Вулканы, извергавшиеся с 1900 года',
    erupted: (y: number) => `последнее извержение — ${y}`,
    tsunami: 'Самая высокая зафиксированная волна цунами',
    wave: (h: string, place: string, y: number) => `${h} м — ${place}, ${y}`,
    alert: (name: string, alert: string) => `${name}: тревога GDACS «${alert === 'Red' ? 'красная' : 'оранжевая'}»`,
    window: (a: number, b: number) => `по событиям ${a}–${b} гг.`,
    hazard: {
      major_earthquake: 'Сильные землетрясения', tsunami: 'Цунами', tropical_cyclone: 'Тропические циклоны',
      flood: 'Крупные наводнения', volcano: 'Извержения вулканов', drought: 'Засухи', wildfire: 'Лесные пожары',
    } as Record<string, string>,
    unplaced: (p: string) => `${p} погибших за 12 месяцев UCDP указывает только с точностью до страны — в регионах они не учтены, поэтому уровни регионов могут быть занижены.`,
    source: 'Источники: границы регионов — Natural Earth; население — GeoNames (города от 15 000 жителей); события — USGS, GDACS, NOAA NCEI; вулканы — Smithsonian GVP.',
  },
  en: {
    title: 'By region',
    lead: 'Danger is rarely the same across a country. The map shows the current level by region; below, where natural hazards strike most often.',
    noData: 'no data', disputed: 'status disputed',
    crimea: { RUS: 'Crimea and Sevastopol are outlined with a dashed line: their status is disputed. Natural Earth lists them among the regions of Russia; this is not a GeoIntel position.',
      UKR: 'Crimea is not on this map: Natural Earth lists it among the regions of Russia. Its status is disputed; this is not a GeoIntel position.' } as Record<string, string>,
    most: (lvl: string) => `Most of the population lives in regions at ${lvl}.`,
    worst: (lvl: string, names: string, share: string) => `Highest in ${names}: ${lvl}${share ? ` (${share} of the population)` : ''}.`,
    even: 'The level is currently the same across regions.',
    noHigher: 'No region is currently at a higher level.',
    above: (l: number, why: string) => `The country level is higher, ${l}: it also counts what is not tied to one region${why ? ` (${why})` : ''}.`,
    noPop: 'No regional population data: regions are weighted equally.',
    more: 'Natural hazards by region',
    often: 'Where most often',
    perYear: (p: string) => `${p} a year`,
    stormTrack: 'Not shown by region: the source (GDACS) marks only the last point of each storm\'s track, not the places it hit.',
    countryEst: 'country estimate — few events in the region itself',
    volcanoes: 'Volcanoes that erupted since 1900',
    erupted: (y: number) => `last eruption ${y}`,
    tsunami: 'Highest recorded tsunami wave',
    wave: (h: string, place: string, y: number) => `${h} m — ${place}, ${y}`,
    alert: (name: string, alert: string) => `${name}: GDACS ${alert.toLowerCase()} alert`,
    window: (a: number, b: number) => `from events in ${a}–${b}`,
    hazard: {
      major_earthquake: 'Strong earthquakes', tsunami: 'Tsunamis', tropical_cyclone: 'Tropical cyclones',
      flood: 'Major floods', volcano: 'Volcanic eruptions', drought: 'Droughts', wildfire: 'Wildfires',
    } as Record<string, string>,
    unplaced: (p: string) => `UCDP places ${p} of the conflict deaths of the last 12 months only to the country as a whole: they are not counted in any region, so regional levels may be understated.`,
    source: 'Sources: region borders — Natural Earth; population — GeoNames (cities of 15,000+); events — USGS, GDACS, NOAA NCEI; volcanoes — Smithsonian GVP.',
  },
};

/** Crimea and Sevastopol: the borders in the data list them among the regions of Russia only. */
const DISPUTED_REGIONS = new Set(['RUS-283', 'RUS-5482']);

export async function fillRegional(
  root: HTMLElement, iso3: string, lang: Lang, pct: (p: number) => string, esc: (s: string) => string,
  stillCurrent: () => boolean, unplacedShare?: number | null, country?: { level: number; reasons: string[] },
) {
  const node = root.querySelector<HTMLElement>('#regional');
  if (!node) return;
  const [file, geo] = await Promise.all([loadRegional(iso3), loadShapes(iso3)]);
  if (!stillCurrent()) return;
  const data = file?.countries[iso3];
  const t = T[lang];
  if (!data || data.regions.length < 2) { node.remove(); return; }
  const name = (r: { en: string; ru: string }) => (lang === 'ru' ? r.ru || r.en : r.en);
  const byCode = new Map<string, RegionRow>(data.regions.map((r): [string, RegionRow] => [r.code, r]));
  const summary = [
    t.most(dangerBadge(data.level_median, lang)),
    data.level_max > data.level_median
      ? t.worst(dangerBadge(data.level_max, lang), esc(data.max_regions.map(name).join(', ')), data.max_population_share != null ? pct(data.max_population_share) : '')
      : data.regions.every((r) => r.level === data.level_max) ? t.even : t.noHigher,
    country && country.level > data.level_max ? esc(t.above(country.level, country.reasons.join(', '))) : '',
    data.population_known ? '' : t.noPop,
  ].filter(Boolean).map((s) => `<p>${s}</p>`).join('');
  // One drought can bring nine identical alerts: the text is written once, with their number.
  const once = (texts: string[]) => [...new Set(texts)].map((x) => { const n = texts.filter((y) => y === x).length; return n > 1 ? `${x} (×${n})` : x; }).join('; ');
  const reasons = data.regions.filter((r) => r.reasons.length).sort((a, b) => b.level - a.level).slice(0, 8).map((r) => `<li>${dangerTile(r.level, lang)}<span><b>${esc(name(r))}</b>: ${once(r.reasons.map((x) => esc(x.kind === 'alert' ? t.alert(hazardName(x.name, lang), x.alert ?? '') : ruNumbers((lang === 'ru' ? x.reason_ru : x.reason_en) ?? '', lang))))}</span></li>`).join('');
  const hazards = (Object.entries(data.hazards) as [string, RegionalCountry['hazards'][string]][]).map(([key, h]) => {
    const rows = h.regions.slice(0, 4).filter((r) => r.years > 0).map((r) => {
      const reg = byCode.get(r.code);
      return `<li>${esc(reg ? name(reg) : r.code)} — ${t.perYear(pct(r.p_year))}${r.own_estimate ? '' : ` <span class="muted-text small">(${t.countryEst})</span>`}</li>`;
    }).join('');
    // Ian (2022) and Irma (2017) hit Florida but sit in Virginia and Georgia, so Florida had no storms
    // and Maine led the list (site audit 24 Dec).
    if (rows && key === 'tropical_cyclone') return `<div><h4>${esc(t.hazard[key])}</h4><p class="muted-text small">${esc(t.stormTrack)}</p></div>`;
    return rows ? `<div><h4>${esc(t.hazard[key] ?? key)}</h4><p class="muted-text small">${t.window(h.window[0], h.window[1])}</p><ul>${rows}</ul></div>` : '';
  }).join('');
  const volcanoes = data.regions.flatMap((r) => r.volcanoes.map((v) => ({ ...v, region: name(r) })))
    .sort((a, b) => b.last_eruption - a.last_eruption).slice(0, 8)
    .map((v) => `<li><b>${esc(v.name)}</b> — ${esc(v.region)}, ${t.erupted(v.last_eruption)}</li>`).join('');
  const waves = data.regions.filter((r) => r.tsunami_max).sort((a, b) => b.tsunami_max!.height - a.tsunami_max!.height).slice(0, 3)
    .map((r) => `<li>${esc(name(r))}: ${esc(t.wave(String(r.tsunami_max!.height).replace('.', lang === 'ru' ? ',' : '.'), r.tsunami_max!.place, r.tsunami_max!.year))}</li>`).join('');
  node.innerHTML = `<div class="section-head"><h2>${t.title}</h2><p>${t.lead}</p></div>
    <div class="regional-grid"><div class="regional-map">${geo ? `<svg viewBox="0 0 600 380" role="img" aria-label="${esc(t.title)}"></svg>` : ''}${geo && t.crimea[iso3] ? `<p class="muted-text small crimea-note">${t.crimea[iso3]}</p>` : ''}${unplacedShare != null && unplacedShare >= 0.3 ? `<p class="note-line unplaced">${esc(t.unplaced(pct(unplacedShare)))}</p>` : ''}</div>
    <div class="regional-summary">${summary}${reasons ? `<ul class="region-reasons">${reasons}</ul>` : ''}</div></div>
    ${hazards || volcanoes || waves ? `<details class="regional-more"><summary>${t.more}</summary>${hazards ? `<h3 class="sub">${t.often}</h3><div class="regional-hazards">${hazards}</div>` : ''}
    ${volcanoes ? `<h3 class="sub">${t.volcanoes}</h3><ul>${volcanoes}</ul>` : ''}
    ${waves ? `<h3 class="sub">${t.tsunami}</h3><ul>${waves}</ul>` : ''}</details>` : ''}
    <p class="muted-text small">${t.source}</p>`;
  const svg = node.querySelector('svg');
  if (svg && geo) {
    const drawn = flatShapes(geo.features.map((f) => f.geometry.coordinates), 600, 380, 8);
    svg.innerHTML = `<defs><pattern id="rhatch5" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect class="rh-bg" width="6" height="6"/><line class="rh-line" x1="0" y1="0" x2="0" y2="6" stroke-width="2"/></pattern>
      <pattern id="rnodata" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect class="nodata-bg" width="6" height="6"/><line class="nodata-line" x1="0" y1="0" x2="0" y2="6" stroke-width="1.4"/></pattern></defs>` + geo.features.map((f, i) => {
      const { d, edge } = drawn[i];
      const code = String(f.properties?.code ?? ''), row = byCode.get(code), disputed = DISPUTED_REGIONS.has(code);
      const region = (cls: string, tip: string) => `<path class="region ${cls}${edge ? ' is-cut' : ''}${disputed ? ' is-disputed' : ''}" d="${d}" data-gi-tip="${esc(tip + (disputed ? `|${t.disputed}` : ''))}"/>${edge ? `<path class="region-edge" d="${edge}"/>` : ''}`;
      // A region without a data row is "no data", never level 1 (audit L4).
      return row ? region(`d-${row.level}`, `${name(row)}|${row.level} — ${dangerName(row.level, lang)}`) : region('nodata', `${f.properties?.name ?? '—'}|${t.noData}`);
    }).join('');
  }
}
