// Practical implications derived transparently from the snapshot: travel, business, spillover.
// Principle: country-wide verdicts come from official advisories; model signals are shown as
// specific reasons and regional notes, never as blanket bans on a whole country.
import { percent } from './data';
import type { CountryEntry, HazardDetails, Lang } from './data';

export type Level = 1 | 2 | 3 | 4;
export interface Verdict { level: Level; official: boolean; reasons: string[]; regional: string[] }
/** What the danger level already knows about ongoing events (from its drivers): the
 * intensity of an internal conflict (2 = war, 1 = minor, regional) and the level of an active
 * humanitarian crisis from INFORM severity (2 or 3). Advice follows these, so one event has
 * one meaning everywhere (audit 2026-11-29, F2 and F8). */
export interface Ongoing { warIntensity?: number; humanitarianLevel?: number; homeWarLevel?: number }
const isWar = (o: Ongoing | undefined) => (o?.warIntensity ?? 2) >= 2;
const humanitarianLevel = (o: Ongoing | undefined): Level => ((o?.humanitarianLevel ?? 3) >= 3 ? 3 : 2);
const elevated = (c: CountryEntry, key: string) => c.risks[key]?.display?.mode === 'group' && c.risks[key]?.display?.group === 'elevated';

const T = {
  ru: {
    travel: ['', 'Обычные меры предосторожности', 'Повышенная осторожность', 'Пересмотрите необходимость поездки', 'Не ехать'],
    business: ['', 'Низкий риск', 'Умеренный риск', 'Высокий риск', 'Критический риск'],
    usLevel: (l: number, label: string) => `Госдепартамент США: уровень ${l} — «${label}».`,
    ukWhole: (l: number) => l >= 4 ? 'МИД Великобритании не рекомендует любые поездки в страну.' : 'МИД Великобритании рекомендует ездить в страну только при крайней необходимости.',
    ukParts: 'МИД Великобритании не рекомендует поездки в отдельные районы страны (список ниже); остальная территория — без особых ограничений.',
    ukNone: 'МИД Великобритании не вводит ограничений на поездки.',
    internalActive: 'В отдельных районах страны идёт вооружённый конфликт. Уточните, какие районы затронуты, в официальных рекомендациях.',
    interstateActive: 'Страна — сторона межгосударственного вооружённого конфликта. Само по себе это не означает опасности на её территории: ориентируйтесь на официальные рекомендации.',
    onset: (t: string, p: string) => `${t}: вероятность начала в ближайший год — ${p}.`,
    humanitarian: 'Действует гуманитарный план ООН: перебои с услугами, логистикой и безопасностью в пострадавших районах.',
    regional: (t: string, where: string, season: string) => `${t}: ${where}${season}.`,
    regionalNoPlace: 'места событий не определены',
    seasonPart: (months: string) => ` — чаще всего в ${months}`,
    soon: ' (сезон уже скоро)',
    calm: 'Существенных факторов риска по имеющимся данным не выявлено.',
    noOfficial: 'Официальных оценок нет — уровень рассчитан моделью GeoIntel.',
    interstateBusiness: 'Страна — сторона межгосударственного конфликта: риски санкций, ответных ударов, кибератак и перебоев в экспорте.',
    internalBusiness: 'Идёт внутренний вооружённый конфликт: угроза активам, персоналу и логистике в затронутых районах.',
    internalBusinessMinor: 'В отдельных районах идёт вооружённый конфликт малой интенсивности: проверьте, затронуты ли ваши площадки и маршруты (раздел «Регионы»).',
    economicElevated: 'Риск экономического кризиса повышен — заметно выше среднего по миру (точной вероятности нет).',
    imf: (parts: string) => `Прогноз МВФ: ${parts}.`,
    imfGrowth: (y: string, v: string) => `рост ВВП в ${y} г. ${v}`,
    imfInfl: (y: string, v: string) => `инфляция в ${y} г. ${v}`,
    hazardBusiness: (t: string, where: string) => `${t}: возможны перебои в логистике и поставках (${where}).`,
    trade: (x: string) => `Экономика сильно зависит от внешней торговли (${x} ВВП) — чувствительна к сбоям в портах и санкциям.`,
    fuelImports: (x: string) => `Топливо — ${x} импорта: рост мировых цен на нефть быстро бьёт по экономике.`,
    foodImports: (x: string) => `Продовольствие — ${x} импорта: уязвимость к росту мировых цен на зерно.`,
    tourism: (x: string) => `Туризм — ${x} экспорта: кризисы и бедствия быстро бьют по доходам страны.`,
    remittances: (x: string) => `Денежные переводы мигрантов — ${x} ВВП: зависимость от экономик стран, где работают мигранты.`,
    election: (name: string, when: string) => `Предстоят выборы: ${name} (${when}). Возможны протесты и волатильность.`,
    oil: (x: string) => `Крупный экспортёр топлива (${x} экспорта): обострение здесь отражается на мировых ценах на нефть и газ.`,
    food: (x: string) => `Крупный экспортёр продовольствия (${x} экспорта): кризис может поднять мировые цены на еду.`,
    bigEconomy: (x: string) => `${x} мирового ВВП: проблемы здесь заметно отразятся на мировой торговле и рынках.`,
    neighboursAtWar: (names: string) => `На территории соседних стран идёт вооружённый конфликт: ${names}. Возможны беженцы, закрытие границ и рост напряжённости.`,
    exportsInstability: (names: string) => `Внутренний конфликт может затронуть соседей: ${names} — беженцы, торговля, безопасность границ.`,
    noSpillover: 'Заметных каналов влияния на другие страны по имеющимся данным не видно.',
  },
  en: {
    travel: ['', 'Exercise normal precautions', 'Exercise increased caution', 'Reconsider travel', 'Do not travel'],
    business: ['', 'Low risk', 'Moderate risk', 'High risk', 'Critical risk'],
    usLevel: (l: number, label: string) => `U.S. State Department: level ${l} — “${label}”.`,
    ukWhole: (l: number) => l >= 4 ? 'The UK FCDO advises against all travel to the country.' : 'The UK FCDO advises against all but essential travel to the country.',
    ukParts: 'The UK FCDO advises against travel to parts of the country (see below); elsewhere there are no special restrictions.',
    ukNone: 'The UK FCDO has no travel restrictions.',
    internalActive: 'Armed conflict is ongoing in parts of the country. Check official advice for the affected areas.',
    interstateActive: 'The country is a party to an interstate armed conflict. This alone does not mean danger on its territory: follow official advice.',
    onset: (t: string, p: string) => `${t}: ${p} probability of onset within a year.`,
    humanitarian: 'A UN humanitarian plan is active: disrupted services, logistics and security in affected areas.',
    regional: (t: string, where: string, season: string) => `${t}: ${where}${season}.`,
    regionalNoPlace: 'locations not determined',
    seasonPart: (months: string) => ` — most often in ${months}`,
    soon: ' (season starting soon)',
    calm: 'No significant risk factors in the available data.',
    noOfficial: 'No official advisory — level estimated by the GeoIntel model.',
    interstateBusiness: 'Party to an interstate conflict: risks of sanctions, retaliation, cyberattacks and export disruption.',
    internalBusiness: 'Internal armed conflict: threats to assets, staff and logistics in affected areas.',
    internalBusinessMinor: 'A low-intensity armed conflict in parts of the country: check whether your sites and routes are affected (see Regions).',
    economicElevated: 'Economic-crisis risk is elevated, well above the world average (no exact probability).',
    imf: (parts: string) => `IMF projection: ${parts}.`,
    imfGrowth: (y: string, v: string) => `GDP growth in ${y} ${v}`,
    imfInfl: (y: string, v: string) => `inflation in ${y} ${v}`,
    hazardBusiness: (t: string, where: string) => `${t}: possible logistics and supply disruption (${where}).`,
    trade: (x: string) => `The economy depends heavily on trade (${x} of GDP): sensitive to port disruption and sanctions.`,
    fuelImports: (x: string) => `Fuel is ${x} of imports: higher world oil prices hit the economy quickly.`,
    foodImports: (x: string) => `Food is ${x} of imports: vulnerable to higher world grain prices.`,
    tourism: (x: string) => `Tourism is ${x} of exports: crises and disasters hit national income quickly.`,
    remittances: (x: string) => `Remittances are ${x} of GDP: dependent on the economies where migrants work.`,
    election: (name: string, when: string) => `Upcoming election: ${name} (${when}). Protests and volatility are possible.`,
    oil: (x: string) => `Major fuel exporter (${x} of exports): escalation here moves world oil and gas prices.`,
    food: (x: string) => `Major food exporter (${x} of exports): a crisis could raise world food prices.`,
    bigEconomy: (x: string) => `${x} of world GDP: problems here noticeably affect world trade and markets.`,
    neighboursAtWar: (names: string) => `Armed conflict on the territory of neighbouring countries: ${names}. Refugees, border closures and tension are possible.`,
    exportsInstability: (names: string) => `The internal conflict may affect neighbours: ${names} — refugees, trade, border security.`,
    noSpillover: 'No notable channels of impact on other countries in the available data.',
  },
};
export const levelLabel = (kind: 'travel' | 'business', level: Level, lang: Lang) => T[lang][kind][level];

const pct = (x: number, lang: Lang) => percent(x / 100, lang);
const hazardOrder = ['tropical_cyclone', 'flood', 'major_earthquake', 'tsunami', 'volcano', 'wildfire', 'drought'];

/** Regional notes: where each hazard hits and in which months (never a whole-country ban). */
export function regionalNotes(
  country: CountryEntry, hazards: HazardDetails | undefined, label: (key: string) => string,
  lang: Lang, monthNames: string[], now = new Date(),
): string[] {
  const t = T[lang];
  const data = hazards?.countries[country.iso3];
  if (!data) return [];
  const next = [0, 1, 2].map((k) => (now.getUTCMonth() + k) % 12);
  return hazardOrder.flatMap((type) => {
    const h = data[type];
    if (!h || h.count < 2) return [];
    const where = (h.regions ?? []).slice(0, 4).map((r) => (lang === 'ru' ? r.ru : r.en)).join(', ') || t.regionalNoPlace;
    const total = h.months.reduce((a, b) => a + b, 0);
    const peak = h.months.map((n, m) => [n, m] as const).filter(([n]) => total >= 4 && n / total >= 0.15).map(([, m]) => m);
    const soon = peak.some((m) => next.includes(m)) ? t.soon : '';
    const season = peak.length && peak.length <= 6 ? t.seasonPart(peak.map((m) => monthNames[m]).join(', ')) + soon : '';
    return [t.regional(label(type), where, season)];
  });
}

export function travelVerdict(
  country: CountryEntry, label: (key: string) => string, lang: Lang,
  hazards?: HazardDetails, monthNames: string[] = [], now = new Date(), ongoing?: Ongoing,
): Verdict {
  const t = T[lang];
  const reasons: string[] = [];
  const us = country.advisory?.level;
  const uk = country.advisory_uk;
  if (us) reasons.push(t.usLevel(us, t.travel[us]));
  if (uk) reasons.push(uk.level >= 3 ? t.ukWhole(uk.level) : uk.partial ? t.ukParts : t.ukNone);
  let model: Level = 1;
  if (country.risks.internal_armed_conflict?.active) { reasons.push(t.internalActive); model = isWar(ongoing) ? 3 : 2; }
  if (country.risks.interstate_conflict?.active) reasons.push(t.interstateActive);
  if (country.risks.humanitarian_crisis?.active) { reasons.push(t.humanitarian); model = Math.max(model, humanitarianLevel(ongoing)) as Level; }
  const officialLevels = [us, uk?.level].filter((x): x is Level => !!x);
  const official = officialLevels.length > 0;
  if (!official) reasons.push(t.noOfficial);
  if (!reasons.length) reasons.push(t.calm);
  return {
    level: official ? (Math.max(...officialLevels) as Level) : model,
    official,
    reasons,
    regional: regionalNotes(country, hazards, label, lang, monthNames, now),
  };
}

export function businessVerdict(
  country: CountryEntry, label: (key: string) => string, lang: Lang,
  hazards?: HazardDetails, now = new Date(), ongoing?: Ongoing,
): Verdict {
  const t = T[lang];
  const reasons: string[] = [];
  let level: Level = 1;
  const raise = (to: Level) => { level = Math.max(level, to) as Level; };
  const internal = country.risks.internal_armed_conflict;
  const humanitarian = country.risks.humanitarian_crisis?.active;
  if (internal?.active) {
    const war = isWar(ongoing);
    reasons.push(war ? t.internalBusiness : t.internalBusinessMinor);
    raise(war ? (humanitarian && humanitarianLevel(ongoing) >= 3 ? 4 : 3) : 2);
  } else if (internal && !internal.display && internal.horizons['1y'] && internal.horizons['1y'].p >= 0.1) {
    reasons.push(t.onset(label('internal_armed_conflict'), percent(internal.horizons['1y'].p, lang))); raise(2);
  }
  if (country.risks.interstate_conflict?.active) { reasons.push(t.interstateBusiness); raise(2); }
  if (humanitarian) { reasons.push(t.humanitarian); raise(humanitarianLevel(ongoing)); }
  // Economic crisis is shown as a group without a percentage (no skill over the world rate).
  if (elevated(country, 'economic_crisis')) { reasons.push(t.economicElevated); raise(2); }
  const o = country.outlook;
  if (o?.projects_crisis?.length) {
    const parts = o.projects_crisis.flatMap((y) => [
      o.growth?.[y] !== undefined && o.growth[y] < -3 ? t.imfGrowth(y, pct(o.growth[y], lang)) : '',
      o.inflation?.[y] !== undefined && o.inflation[y] > 40 ? t.imfInfl(y, pct(o.inflation[y], lang)) : '',
    ]).filter(Boolean);
    reasons.push(t.imf(parts.join('; ')));
    raise(3);
  }
  const data = hazards?.countries[country.iso3];
  for (const key of ['tropical_cyclone', 'flood', 'major_earthquake']) {
    const p = country.risks[key]?.horizons['1y'].p ?? 0;
    if (p >= 0.5) {
      const where = (data?.[key]?.regions ?? []).slice(0, 3).map((r) => (lang === 'ru' ? r.ru : r.en)).join(', ');
      reasons.push(t.hazardBusiness(label(key), where || t.regionalNoPlace));
    }
  }
  const soon = (country.elections ?? []).find((e) => {
    const days = (new Date(e.date).getTime() - now.getTime()) / 864e5;
    return days >= -7 && days <= 180;
  });
  if (soon) reasons.push(t.election((lang === 'ru' ? soon.name_ru : null) ?? soon.name_en, soon.date.slice(0, soon.precision === 'day' ? 10 : soon.precision === 'month' ? 7 : 4)));
  const pr = country.profile ?? {};
  const v = (k: string) => pr[k]?.value;
  if ((v('trade_gdp') ?? 0) > 100) reasons.push(t.trade(pct(v('trade_gdp')!, lang)));
  if ((v('fuel_imports_share') ?? 0) > 20) reasons.push(t.fuelImports(pct(v('fuel_imports_share')!, lang)));
  if ((v('food_imports_share') ?? 0) > 20) reasons.push(t.foodImports(pct(v('food_imports_share')!, lang)));
  if ((v('tourism_exports_share') ?? 0) > 20) reasons.push(t.tourism(pct(v('tourism_exports_share')!, lang)));
  if ((v('remittances_gdp') ?? 0) > 10) reasons.push(t.remittances(pct(v('remittances_gdp')!, lang)));
  if (!reasons.length) reasons.push(t.calm);
  return { level, official: false, reasons, regional: [] };
}

export function spillover(
  country: CountryEntry, neighbours: CountryEntry[], name: (c: CountryEntry) => string, lang: Lang,
): string[] {
  const t = T[lang];
  const lines: string[] = [];
  const pr = country.profile ?? {};
  const v = (k: string) => pr[k]?.value ?? 0;
  if (v('fuel_exports_share') > 40 || v('oil_rents_gdp') > 10) lines.push(t.oil(pct(Math.max(v('fuel_exports_share'), 0), lang)));
  if (v('food_exports_share') > 30) lines.push(t.food(pct(v('food_exports_share'), lang)));
  if (v('world_gdp_share') >= 1) lines.push(t.bigEconomy(pct(v('world_gdp_share'), lang)));
  const atWar = neighbours.filter((n) => n.risks.internal_armed_conflict?.active);
  if (atWar.length) lines.push(t.neighboursAtWar(atWar.map(name).join(', ')));
  if (country.risks.internal_armed_conflict?.active && neighbours.length) {
    lines.push(t.exportsInstability(neighbours.map(name).join(', ')));
  }
  if (!lines.length) lines.push(t.noSpillover);
  return lines;
}

// --------------------------------------------------------------------------------------
// Relocation: for people moving for a few months, for 1–5 years, or for longer.

export interface RelocationScenario { title: string; role: string; polarity?: number; horizons: Record<string, { p: number }>; text?: (h: '1y' | '5y' | '10y') => string }
export interface RelocationPart { horizon: 'short' | 'mid' | 'long'; level: Level; reasons: string[]; notes?: string[] }

const R = {
  ru: {
    levels: ['', 'Подходит для переезда', 'Можно, с планом Б', 'Серьёзные риски', 'Не рекомендуется'],
    horizon: { short: 'На несколько месяцев (до года)', mid: 'На 1–5 лет', long: 'На 5 лет и больше' },
    activeWar: 'Сейчас в стране идёт вооружённый конфликт.',
    activeMinor: 'В отдельных регионах идёт вооружённый конфликт малой интенсивности: выбирайте регион (см. «Регионы»).',
    activeHumanitarian: 'Действует гуманитарный план ООН: перебои с услугами и безопасностью.',
    risk: (name: string, p: string, h: string) => `${name}: ${p} ${h}.`,
    within: { short: 'в течение года', mid: 'за 5 лет', long: 'за 10 лет' },
    scenario: (title: string, role: string, p: string, h: string) => `Сценарий «${title}» (${role}): ${p} ${h}. Экспертная оценка, на уровень не влияет.`,
    roles: { party: 'страна — сторона', frontline: 'страна на передовой', ally: 'союзник сторон', economic: 'экономическая связь' } as Record<string, string>,
    calm: 'Существенных рисков на этом горизонте по имеющимся данным не видно.',
    elevated: (name: string) => `${name}: повышенный риск — заметно выше среднего по миру (точной вероятности нет: модель здесь не точнее простого правила).`,
    regionalLead: 'Стихийные бедствия бьют по регионам, а не по всей стране: это повод выбрать регион, а не отказаться от страны.',
    note: 'Долгий срок — это не только войны: учитываются перевороты, политические и экономические кризисы; стихийные бедствия показаны по регионам. Для визы, налогов и стоимости жизни нужны отдельные источники.',
  },
  en: {
    levels: ['', 'Suitable for a move', 'Possible, with a plan B', 'Serious risks', 'Not advised'],
    horizon: { short: 'For a few months (up to a year)', mid: 'For 1–5 years', long: 'For 5 years or more' },
    activeWar: 'An armed conflict is under way in the country.',
    activeMinor: 'A low-intensity armed conflict in some regions: choose the region (see Regions).',
    activeHumanitarian: 'A UN humanitarian plan is active: disrupted services and security.',
    risk: (name: string, p: string, h: string) => `${name}: ${p} ${h}.`,
    within: { short: 'within a year', mid: 'within 5 years', long: 'within 10 years' },
    scenario: (title: string, role: string, p: string, h: string) => `Scenario "${title}" (${role}): ${p} ${h}. An expert judgement; it does not change the level.`,
    roles: { party: 'the country is a party', frontline: 'front-line country', ally: 'ally of the parties', economic: 'economic link' } as Record<string, string>,
    calm: 'No significant risks at this horizon in the available data.',
    elevated: (name: string) => `${name}: elevated risk, well above the world average (no exact probability: the model is not more accurate than a simple rule here).`,
    regionalLead: 'Natural hazards strike regions, not the whole country: a reason to choose the region, not to rule out the country.',
    note: 'A long stay is not only about war: coups, political and economic crises are included; natural hazards are shown by region. Visas, taxes and living costs need separate sources.',
  },
};

const RELOCATION_RISKS: [string, [number[], number[]]][] = [
  // risk type, thresholds for levels 2 / 3 / 4 within one year and within five years. Natural
  // hazards are not here: they strike regions, so they are named by region
  // (relocationRegional) and never make a whole country unsuitable (an earthquake somewhere in
  // the USA within 5 years is near-certain, which says nothing about Iowa). Interstate war,
  // coups and economic crises have no shown probability: status or group only (below).
  // Internal conflict: the lowest band sits above the model's floor for a peaceful country
  // (about 1.3% a year, 6% in five years), so a quiet country is not "level 2" by default.
  ['internal_armed_conflict', [[0.05, 0.2, 0.5], [0.15, 0.4, 0.7]]],
  ['interstate_conflict', [[0.05, 0.15, 0.4], [0.15, 0.4, 0.7]]],
  ['coup_attempt', [[0.05, 0.2, 0.5], [0.15, 0.4, 0.7]]],
  ['economic_crisis', [[0.1, 0.3, 0.6], [0.3, 0.6, 0.9]]],
];
const HORIZON_KEY = { short: '1y', mid: '5y', long: '10y' } as const;

/** Natural hazards for a move: named by region and season, never raising the country verdict. */
export function relocationRegional(
  country: CountryEntry, hazards: HazardDetails | undefined, label: (key: string) => string,
  lang: Lang, monthNames: string[], now = new Date(),
): { lead: string; notes: string[] } {
  return { lead: R[lang].regionalLead, notes: regionalNotes(country, hazards, label, lang, monthNames, now) };
}

export const relocationLevelLabel = (level: Level, lang: Lang) => R[lang].levels[level];
export const relocationNote = (lang: Lang) => R[lang].note;
export const relocationHorizon = (h: 'short' | 'mid' | 'long', lang: Lang) => R[lang].horizon[h];

export function relocationVerdict(
  country: CountryEntry, scenarios: RelocationScenario[], label: (key: string) => string, lang: Lang,
  ongoing?: Ongoing,
): RelocationPart[] {
  const t = R[lang];
  return (['short', 'mid', 'long'] as const).map((horizon) => {
    const hk = HORIZON_KEY[horizon];
    const reasons: string[] = [];
    let level: Level = 1;
    const raise = (to: Level) => { level = Math.max(level, to) as Level; };
    // Fighting on the country's own territory, internal or interstate, as the danger level sees
    // it: war intensity 4, a minor interstate conflict at home 3, a minor internal one 2.
    // 1.22.0: a minor internal conflict gives 3, as in the danger level (experiment D).
    const home = ongoing?.homeWarLevel ?? (country.risks.internal_armed_conflict?.active ? (isWar(ongoing) ? 4 : 3) : 0);
    if (home >= 3) { reasons.push(t.activeWar); raise(home >= 4 ? (horizon === 'long' ? 3 : 4) : 3); }
    else if (home === 2 && country.risks.internal_armed_conflict?.active) { reasons.push(t.activeMinor); raise(2); }
    if (country.risks.humanitarian_crisis?.active) { reasons.push(t.activeHumanitarian); raise(humanitarianLevel(ongoing)); }
    for (const [key, limits] of RELOCATION_RISKS) {
      const risk = country.risks[key];
      if (!risk || risk.active) continue;
      // Numbers the site does not show are not used here either (1.17-1.20): interstate onset
      // is a status only; coups and economic crises are a group without a percentage.
      if (risk.display?.mode === 'status') continue;
      if (risk.display?.mode === 'group') {
        // Coups: "elevated" did not hold on 2016–2020, so it is mentioned, not counted (1.22.0).
        if (risk.display.group === 'elevated') { if (key !== 'coup_attempt') raise(2); reasons.push(t.elevated(label(key))); }
        continue;
      }
      // A hidden 10-year horizon (not checked) falls back to five years, labelled as such;
      // a horizon the site does not show is not used.
      const useMid = horizon === 'long' && !!risk.hidden_horizons?.includes(hk);
      const used = useMid ? '5y' : hk;
      if (risk.hidden_horizons?.includes(used)) continue;
      const p = risk.horizons[used]?.p;
      if (p === undefined) continue;
      const lvl = (limits[used === '1y' ? 0 : 1].filter((x) => p >= x).length + 1) as Level;
      if (lvl > 1) { raise(lvl); reasons.push(t.risk(label(key), percent(p, lang), t.within[useMid ? 'mid' : horizon])); }
    }
    // Scenarios are expert judgements not checked on the past: shown as a note under the
    // advice and never change its level (Owner's decision 1, Fable round 7; done 2026-12-09).
    const notes: string[] = [];
    for (const s of scenarios) {
      if (!['party', 'frontline'].includes(s.role)) continue;
      if ((s.polarity ?? 1) < 0) continue; // a ceasefire or a reopening is good news, not a threat
      const p = s.horizons[hk]?.p;
      if (p === undefined || p < 0.15) continue; // "unlikely" in the site's words
      notes.push(t.scenario(s.title, t.roles[s.role] ?? s.role, s.text ? s.text(hk) : percent(p, lang), t.within[horizon]));
    }
    if (!reasons.length) reasons.push(t.calm);
    return { horizon, level, reasons: reasons.slice(0, 6), notes: notes.slice(0, 3) };
  });
}
