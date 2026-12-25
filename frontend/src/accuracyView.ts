// "How accurate are we" page: historical checks, the live forecast record and honest status.
import type { AccuracyFile, BacktestFile, RealBacktestFile, Scenario, ScenarioFile } from './data';
import { scenarioHidesNumber, scenarioWord } from './data';
import type { ViewContext } from './views';
import { backtestSection, realBacktestSection } from './signalsView';
import { NAMES, STATES, type Skill, type TimeMachineFile } from './timeMachineView';
import { reliabilityPanel } from './charts/reliability';

const ru = {
  title: 'Насколько нам можно верить',
  lead: 'Мы проверяем модель на прошлом: она видит только то, что было известно к 1 января, и предсказывает события этого года. Сравниваем с простым правилом — например, «как часто такое случается в мире». Ниже итог, в том числе там, где модель проигрывает. Вероятности пока не откалиброваны.',
  answer: (good: number, bad: number, all: number) => `Из\u00a0${all} видов прогноза ${good}\u00a0точнее простого правила${bad ? `, ${bad}\u00a0— хуже` : ''}`,
  short: 'Коротко',
  vBetter: 'Получается лучше простого правила', vBetterSo: 'Для них проценты на страницах стран — лучшее, что у нас есть.',
  vUnclear: 'Пока неясно', vUnclearSo: 'Проценты показываем, но с широким диапазоном.',
  vNo: 'Не лучше простого правила', vNoSo: 'Для части таких событий процента на страницах стран нет: только статус «идёт / не идёт» или «фоновый / повышенный».',
  vWorse: 'Хуже простого правила', vWorseSo: 'Рядом с таким прогнозом на странице страны стоит предупреждение.',
  vNone: 'нет',
  levelsOk: 'Уровни опасности упорядочены верно', levelsNotOk: 'Уровни опасности упорядочены не везде',
  levelsText: (l4: string, l3: string) => `В странах уровня 4 в следующем году шёл вооружённый конфликт в ${l4} случаев, уровня 3 — в ${l3}.`,
  signsTitle: (k: number, n: number) => `Сигналы заранее: ${k} ${k === 1 ? 'случай' : k < 5 && k > 0 ? 'случая' : 'случаев'} из ${n}`,
  signsText: (name: string, days: number, missed: number) => `${name}: сигналы заметили за ${days} дн. ${missed ? `Пропущено событий: ${missed}.` : ''}`,
  liveFrom: (d: string) => `Наши живые прогнозы — с ${d}`,
  liveText: (d: string) => `Первая проверка — ${d.replace(/\.$/, '')}. Чтобы проверить, сбываются ли «10%» в одном случае из десяти, нужны годы.`,
  skillTitle: 'Насколько модель точнее простого правила',
  skillLead: (a: number, b: number) => `Проверка на ${a}–${b} годах. Точка — результат, полоса — разброс по странам и годам (95%).`,
  kBetter: 'точно лучше', kUnclear: 'неясно', kWorse: 'точно хуже',
  colEvent: 'Событие · событий / прогнозов', worseRule: 'хуже правила', betterRule: 'лучше правила', gain: 'выигрыш',
  skillNote: 'Простое правило: для начала конфликта — как часто конфликты начинаются среди мирных стран; для продолжения — как часто продолжаются среди воюющих; для остальных событий — средняя частота по миру. Выигрыш — Brier skill score; шкала обрезана на ±70%. Правила проверки записаны до её проведения.',
  clipped: (v: string) => `до ${v}`,
  promiseTitle: 'Держит ли уровень опасности обещание',
  promiseLead: (a: number, b: number) => `Доля стран, где в следующем году шёл вооружённый конфликт, ${a}–${b}. Пунктирная рамка — что обещает уровень.`,
  promised: (a: string, b: string) => `обещано ${a}–${b}`,
  orderBad: 'Доля растёт с уровнем не везде — это нужно исправить.',
  orderGood: 'Доля растёт с уровнем, как и должна.',
  casesShort: 'Заметили ли сигналы заранее',
  casesLead: 'Прошлые события, проверка на архивных новостях и спутниковых снимках.',
  ahead: 'Заранее', days: (n: number) => `за ${n} дн.`, no: 'нет',
  noData: 'Файл с результатами проверки пока не опубликован.',
  statusTitle: 'Что уже проверено и что нет',
  status: [
    'Проверка на реальных архивных данных (GDELT, спутниковый радар Sentinel-1) — семь исторических случаев, таблица ниже.',
    'Отдельная проверка по вручную собранной хронологии подготовки вторжения в Украину в 2021–2022 годах.',
    'Собственные прогнозы GeoIntel сохраняются каждый день и будут оцениваться через 30 дней после каждого прогноза.',
    'Калибровка (совпадают ли 10% в среднем с 1 событием из 10) появится только после десятков оценённых прогнозов и событий — на это нужны годы.',
  ],
  casesTitle: 'Все исторические случаи',
  colCase: 'Случай', colLead: 'Заранее (дней)', colMax: 'Макс. множитель', colBrier: 'Ошибка Брайера', colBase: 'Без сигналов',
  better: 'лучше', worse: 'хуже',
  brierNote: 'Ошибка Брайера — средний квадрат разницы между вероятностью и тем, что произошло (0 — идеально). «Без сигналов» — та же модель только с базовой частотой. Если с сигналами ошибка меньше — сигналы помогают.',
  liveTitle: 'Наши прогнозы на месяц вперёд',
  collecting: (first: string, on: string) => `Собираем прогнозы с ${first}. Первые оценки появятся ${on}, когда пройдут 30 дней после первого прогноза.`,
  scoring: (n: number, ev: number, b: string) => `Оценено прогнозов: ${n}; наступивших событий: ${ev}; средняя ошибка Брайера: ${b}.`,
  waiting: 'Первые прогнозы уже прожили свои 30 дней. Оценка появится, когда мы сверим по источникам, какие события произошли до конца срока: «не проверили» не значит «не случилось».',
  windowRow: (from: string, to: string, n: number, e: string, h: number) => `Прогнозы от ${from} на срок до ${to}: по ${n} сценариям ожидалось ${e} события, произошло ${h}.`,
  resolutions: (d: string) => `Наступление событий проверяется вручную по публичным источникам; последняя проверка: ${d.replace(/\.$/, '')}.`,
  colScenario: 'Сценарий', colN: 'Прогнозов', colEvents: 'Событий', colMeanP: 'Средний прогноз',
  seriesTitle: 'Как менялась годовая вероятность сценариев',
  seriesNone: 'История пока короткая — график появится, когда накопится несколько дней.',
  unavailable: 'Файл с историей прогнозов ещё не опубликован. Он появится после ближайшего ежедневного обновления.',
  hiddenScen: (n: number) => `Ещё ${n} сценариев на сайте не показываются; их прогнозы тоже сохраняются и входят в общую оценку выше.`,
  wordNote: 'Для сценариев без внешнего прогноза средний прогноз показан словом, как и на странице сценариев: это экспертная оценка, не проверенная на истории. Ошибка Брайера — мера точности, она показана числом.',
};
type Dict = typeof ru;
const en: Dict = {
  title: 'How far you can trust us',
  lead: 'We test the model on the past: it sees only what was known by 1 January and forecasts that year\'s events. We compare it with a simple rule, such as "how often this happens worldwide". Below is the result, including where the model loses. The probabilities are not calibrated yet.',
  answer: (good: number, bad: number, all: number) => `${good} of ${all} kinds of forecast beat a simple rule${bad ? `, ${bad} lose to it` : ''}`,
  short: 'In short',
  vBetter: 'Better than a simple rule', vBetterSo: 'For these, the percentages on country pages are the best we have.',
  vUnclear: 'Not clear yet', vUnclearSo: 'We show percentages, with a wide range.',
  vNo: 'No better than a simple rule', vNoSo: 'For some of these, country pages show no percentage: only a status (going on / not) or "background / elevated".',
  vWorse: 'Worse than a simple rule', vWorseSo: 'Country pages show a warning next to such a forecast.',
  vNone: 'none',
  levelsOk: 'Danger levels are in the right order', levelsNotOk: 'Danger levels are not in order everywhere',
  levelsText: (l4: string, l3: string) => `In countries at level 4 an armed conflict was under way the next year in ${l4} of cases; at level 3, in ${l3}.`,
  signsTitle: (k: number, n: number) => `Early signs: ${k} of ${n} cases`,
  signsText: (name: string, days: number, missed: number) => `${name}: signs noticed ${days} days ahead. ${missed ? `Events missed: ${missed}.` : ''}`,
  liveFrom: (d: string) => `Our live forecasts since ${d}`,
  liveText: (d: string) => `First check on ${d}. Checking whether "10%" comes true one time in ten takes years.`,
  skillTitle: 'How much better than a simple rule',
  skillLead: (a: number, b: number) => `Tested on ${a}–${b}. Dot: result; bar: spread over countries and years (95%).`,
  kBetter: 'clearly better', kUnclear: 'unclear', kWorse: 'clearly worse',
  colEvent: 'Event · events / forecasts', worseRule: 'worse than the rule', betterRule: 'better than the rule', gain: 'gain',
  skillNote: 'The simple rule: for onset, how often conflicts start among countries at peace; for continuation, how often they go on among countries at war; for other events, the world frequency. Gain is the Brier skill score; the scale is cut at ±70%. The test rules were written before the test.',
  clipped: (v: string) => `to ${v}`,
  promiseTitle: 'Does the danger level keep its promise',
  promiseLead: (a: number, b: number) => `Share of countries with an armed conflict in the next year, ${a}–${b}. Dashed frame: what the level promises.`,
  promised: (a: string, b: string) => `promised ${a}–${b}`,
  orderBad: 'The share does not rise with every level — this needs fixing.',
  orderGood: 'The share rises with the level, as it should.',
  casesShort: 'Did the signs show up in advance',
  casesLead: 'Past events, tested on archived news and satellite images.',
  ahead: 'Ahead', days: (n: number) => `${n} days`, no: 'no',
  noData: 'The test results file is not published yet.',
  statusTitle: 'What has and has not been checked',
  status: [
    'A check on real archived data (GDELT, Sentinel-1 radar) — seven historical cases, table below.',
    'A separate check against a hand-built timeline of the 2021–2022 build-up to the invasion of Ukraine.',
    'GeoIntel\'s own forecasts are stored every day and will be scored 30 days after each forecast.',
    'Calibration (whether 10% on average matches 1 event in 10) needs dozens of scored forecasts and events — that takes years.',
  ],
  casesTitle: 'All historical cases',
  colCase: 'Case', colLead: 'Ahead (days)', colMax: 'Max factor', colBrier: 'Brier error', colBase: 'Without signs',
  better: 'better', worse: 'worse',
  brierNote: 'The Brier error is the mean squared gap between the probability and what happened (0 is perfect). "Without signs" is the same model with the base rate only. If the error with signs is lower, the signs help.',
  liveTitle: 'Our one-month forecasts',
  collecting: (first: string, on: string) => `Collecting forecasts since ${first}. The first scores appear on ${on}, 30 days after the first forecast.`,
  scoring: (n: number, ev: number, b: string) => `Forecasts scored: ${n}; events that happened: ${ev}; mean Brier error: ${b}.`,
  waiting: 'The first forecasts have run their 30 days. Scores appear once we have checked against sources what happened up to the end of the window: "not checked" does not mean "did not happen".',
  windowRow: (from: string, to: string, n: number, e: string, h: number) => `Forecasts of ${from} for the period to ${to}: across ${n} scenarios ${e} events were expected, ${h} happened.`,
  resolutions: (d: string) => `Whether events happened is checked by hand against public sources; last check: ${d}.`,
  colScenario: 'Scenario', colN: 'Forecasts', colEvents: 'Events', colMeanP: 'Mean forecast',
  seriesTitle: 'How the scenarios\' yearly probability changed',
  seriesNone: 'The history is still short — the chart appears once a few days have accumulated.',
  unavailable: 'The forecast history file is not published yet. It will appear after the next daily update.',
  hiddenScen: (n: number) => `${n} more scenarios are not shown on the site; their forecasts are stored too and are part of the overall score above.`,
  wordNote: 'For scenarios without an outside forecast the mean forecast is shown as a word, as on the scenarios page: it is expert judgement, not checked against history. The Brier error is an accuracy measure and is shown as a number.',
};
const at = (lang: string) => (lang === 'ru' ? ru : en);

function num(v: number, lang: string, digits = 4) {
  return v.toFixed(digits).replace('.', lang === 'ru' ? ',' : '.');
}

function casesTable(ctx: ViewContext, data: RealBacktestFile | undefined) {
  const d = at(ctx.lang);
  if (!data?.cases.length) return '';
  const rows = data.cases.map((c) => {
    const verdict = c.brier === null || c.brier_base === null ? '' : c.brier < c.brier_base ? d.better : d.worse;
    return `<tr><th scope="row">${ctx.esc(ctx.lang === 'ru' ? c.title_ru : c.title_en)}</th>
      <td class="numcell">${c.lead_days ?? '—'}</td><td class="numcell">×${num(c.max_factor, ctx.lang, 2)}</td>
      <td class="numcell">${c.brier === null ? '—' : num(c.brier, ctx.lang)}</td><td class="numcell">${c.brier_base === null ? '—' : num(c.brier_base, ctx.lang)}</td><td>${verdict}</td></tr>`;
  }).join('');
  return `<section class="section" id="acc-cases"><div class="section-head"><h2>${d.casesTitle}</h2><p>${d.brierNote}</p></div>
    <div class="table-wrap"><table class="table stack"><thead><tr><th>${d.colCase}</th><th>${d.colLead}</th><th>${d.colMax}</th><th>${d.colBrier}</th><th>${d.colBase}</th><td></td></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function seriesChart(ctx: ViewContext, acc: AccuracyFile, scen: Map<string, Scenario>) {
  const d = at(ctx.lang);
  const keys = Object.keys(acc.series).filter((k) => acc.series[k].length >= 2 && isShown(scen, k));
  if (!keys.length) return `<p class="muted-text">${d.seriesNone}</p>`;
  const rows = keys.map((k) => {
    const pts = acc.series[k];
    const w = 220, h = 40;
    const max = Math.max(...pts.map((p) => p.p1y), 1e-6) * 1.1;
    const path = pts.map((p, i) => `${i ? 'L' : 'M'}${((i / (pts.length - 1)) * w).toFixed(1)},${(h - (p.p1y / max) * h).toFixed(1)}`).join('');
    const t = acc.titles[k];
    const last = pts[pts.length - 1].p1y, first = pts[0].p1y;
    return `<tr><th scope="row">${ctx.esc((ctx.lang === 'ru' ? t?.title_ru : t?.title_en) ?? k)}</th>
      <td><svg class="spark" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true"><path d="${path}" class="bt-year"/></svg></td>
      <td class="numcell">${!scen.size ? '…' : scenarioHidesNumber(scen.get(k)) ? (scenarioWord(first, ctx.lang) === scenarioWord(last, ctx.lang) ? scenarioWord(last, ctx.lang) : `${scenarioWord(first, ctx.lang)} → ${scenarioWord(last, ctx.lang)}`) : `${ctx.pct(first)} → ${ctx.pct(last)}`}</td></tr>`;
  }).join('');
  return `<div class="table-wrap"><table class="table"><tbody>${rows}</tbody></table></div>`;
}

// Scenarios the site does not show are left out of the per-scenario rows (they stay in the overall score).
const isShown = (scen: Map<string, Scenario>, key: string) => { const x = scen.get(key); return !x?.display || x.display.shown; };

function liveSection(ctx: ViewContext, acc: AccuracyFile | undefined, scen: Map<string, Scenario>) {
  const d = at(ctx.lang);
  const head = `<div class="section-head"><h2>${d.liveTitle}</h2></div>`;
  if (!acc) return `<section class="section">${head}<p class="muted-text">${d.unavailable}</p></section>`;
  const status = acc.status === 'waiting_check'
    ? `<p>${ctx.esc(d.waiting)}</p>`
    : acc.status === 'collecting' || !acc.overall
    ? `<p>${ctx.esc(d.collecting(acc.first_day ?? acc.generated_at, acc.first_score_on ?? '—'))}</p>`
    : `<p>${ctx.esc(d.scoring(acc.overall.n, acc.overall.events, num(acc.overall.brier, ctx.lang)))}</p>${(acc.windows ?? []).map((w) => `<p>${ctx.esc(d.windowRow(w.from, w.to, w.scenarios, num(w.expected, ctx.lang), w.happened))}</p>`).join('')}`;
  const summary = Object.entries(acc.summary).filter(([k]) => isShown(scen, k));
  const hiddenCount = Object.keys(acc.summary).length - summary.length;
  const anyWord = summary.some(([k]) => scenarioHidesNumber(scen.get(k)));
  const table = summary.length ? `<div class="table-wrap"><table class="table stack"><thead><tr><th>${d.colScenario}</th><th>${d.colN}</th><th>${d.colEvents}</th><th>${d.colMeanP}</th><th>${d.colBrier}</th></tr></thead><tbody>${summary.map(([k, s]) =>
    `<tr><th scope="row">${ctx.esc((ctx.lang === 'ru' ? acc.titles[k]?.title_ru : acc.titles[k]?.title_en) ?? k)}</th><td class="numcell">${s.n}</td><td class="numcell">${s.events}</td><td class="numcell">${!scen.size ? '…' : scenarioHidesNumber(scen.get(k)) ? scenarioWord(s.mean_p, ctx.lang) : ctx.pct(s.mean_p)}</td><td class="numcell">${num(s.brier, ctx.lang)}</td></tr>`).join('')}</tbody></table></div>` : '';
  return `<section class="section" id="acc-live">${head}${status}${table}${anyWord ? `<p class="muted-text small">${d.wordNote}</p>` : ''}${hiddenCount ? `<p class="muted-text small">${d.hiddenScen(hiddenCount)}</p>` : ''}<p class="muted-text small">${ctx.esc(d.resolutions(day(acc.resolutions_checked, ctx.lang)))}</p>
    <h3>${d.seriesTitle}</h3>${seriesChart(ctx, acc, scen)}</section>`;
}

export function accuracyPage(ctx: ViewContext, acc: AccuracyFile | undefined, bt: BacktestFile | undefined, real: RealBacktestFile | undefined, btCase: string, trainedHtml = '', tm?: TimeMachineFile, scenarios?: ScenarioFile) {
  const d = at(ctx.lang);
  const scen = new Map((scenarios?.scenarios ?? []).map((x) => [x.key, x] as const));
  // The conclusion counts the verdicts shown right below it, the lost ones included.
  const rows = tm ? skillRows(ctx, tm) : [];
  const answer = rows.length ? `<p class="page-answer">${d.answer(rows.filter((r) => r.v === 'better').length, rows.filter((r) => r.v === 'worse').length, rows.length)}</p>` : '';
  return `<section class="page-head"><h1>${d.title}</h1>${answer}<p>${d.lead}</p></section>
    <div class="report"><nav class="section-nav" aria-label="${ctx.lang === 'ru' ? 'На этой странице' : 'On this page'}"></nav><div class="report-body">
    ${shortSection(ctx, tm, real, acc)}${skillChart(ctx, tm)}${reliabilitySection(ctx, tm)}
    ${promiseCard(ctx, tm)}${signsCard(ctx, real)}
    <section class="section" id="acc-status"><div class="section-head"><h2>${d.statusTitle}</h2></div><ul class="plain">${d.status.map((s) => `<li>${ctx.esc(s)}</li>`).join('')}</ul></section>
    ${trainedHtml}${casesTable(ctx, real)}${realBacktestSection(ctx, real, btCase)}${liveSection(ctx, acc, scen)}${backtestSection(ctx, bt)}</div></div>`;
}

// ------------------------------------------------------------------ plain-language overview
const day = (iso: string, lang: string) => { const d = new Date(iso + 'T00:00:00Z'); return isNaN(d.getTime()) ? iso : new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d); };
const pc = (v: number, lang: string, digits = 0) => (v * 100).toFixed(digits).replace('.', lang === 'ru' ? ',' : '.') + '%';
const signed = (v: number, lang: string) => (v > 0.005 ? '+' : v < -0.005 ? '−' : '') + pc(Math.abs(v), lang);
type Verdict = 'better' | 'unclear' | 'no' | 'worse';
const verdictOf = (b: Skill): Verdict | null => (!b ? null : b[1] > 0 ? 'better' : b[2] < 0 ? 'worse' : b[0] >= 0.05 ? 'unclear' : 'no');

function skillRows(ctx: ViewContext, tm: TimeMachineFile) {
  const ru = ctx.lang === 'ru';
  return Object.entries(tm.types).flatMap(([key, t]) => Object.entries(t.periods.validation ?? {}).map(([state, s]) => {
    const b = s.bss_vs_base ?? s.bss_vs_world;
    const name = (NAMES[key] ?? [key, key])[ru ? 0 : 1];
    const st = (STATES[state] ?? ['', ''])[ru ? 0 : 1];
    return { name: st ? `${name}: ${st}` : name, n: `${s.events} / ${s.n}`, b, v: verdictOf(b) };
  })).filter((r): r is { name: string; n: string; b: [number, number, number]; v: Verdict } => !!r.b && !!r.v)
    .sort((a, b) => b.b[0] - a.b[0]);
}

function shortSection(ctx: ViewContext, tm: TimeMachineFile | undefined, real: RealBacktestFile | undefined, acc: AccuracyFile | undefined) {
  const d = at(ctx.lang);
  const rows = tm ? skillRows(ctx, tm) : [];
  const card = (v: Verdict, title: string, so: string) => {
    const items = rows.filter((r) => r.v === v);
    return `<article class="verdict-card v-${v}"><h3>${title}</h3><p>${items.length ? items.map((r) => `${ctx.esc(r.name)} (${signed(r.b[0], ctx.lang)})`).join(', ') : d.vNone}</p><p class="muted-text small">${so}</p></article>`;
  };
  const cards = tm ? `<div class="verdict-cards">${card('better', d.vBetter, d.vBetterSo)}${card('unclear', d.vUnclear, d.vUnclearSo)}${card('no', d.vNo, d.vNoSo)}${card('worse', d.vWorse, d.vWorseSo)}</div>` : `<p class="muted-text">${d.noData}</p>`;
  const facts: string[] = [];
  const danger = tm?.danger.validation;
  if (danger?.levels['4'] && danger.levels['3']) {
    facts.push(`<div class="fact"><b>${danger.order_ok ? d.levelsOk : d.levelsNotOk}</b><span>${ctx.esc(d.levelsText(pc(danger.levels['4'].rate, ctx.lang, 1), pc(danger.levels['3'].rate, ctx.lang, 1)))}</span></div>`);
  }
  if (real?.cases.length) {
    const hit = real.cases.filter((c) => c.lead_days > 0);
    const best = [...hit].sort((a, b) => b.lead_days - a.lead_days)[0];
    facts.push(`<div class="fact"><b>${d.signsTitle(hit.length, real.cases.length)}</b><span>${best ? ctx.esc(d.signsText(ctx.lang === 'ru' ? best.title_ru : best.title_en, best.lead_days, real.cases.length - hit.length)) : ''}</span></div>`);
  }
  if (acc?.first_day) {
    facts.push(`<div class="fact"><b>${ctx.esc(d.liveFrom(day(acc.first_day, ctx.lang)))}</b><span>${acc.status === 'scoring' && acc.overall ? ctx.esc(d.scoring(acc.overall.n, acc.overall.events, num(acc.overall.brier, ctx.lang))) : acc.status === 'waiting_check' ? ctx.esc(d.waiting) : ctx.esc(d.liveText(acc.first_score_on ? day(acc.first_score_on, ctx.lang) : '—'))}</span></div>`);
  }
  return `<section class="acc-short" id="acc-short" aria-labelledby="acc-short-h"><h2 id="acc-short-h">${d.short}</h2>${cards}${facts.length ? `<div class="facts">${facts.join('')}</div>` : ''}</section>`;
}

function skillChart(ctx: ViewContext, tm: TimeMachineFile | undefined) {
  if (!tm) return '';
  const d = at(ctx.lang);
  const [lo, hi] = tm.periods.validation ?? [0, 0];
  const pos = (x: number) => ((Math.max(-0.7, Math.min(0.7, x)) + 0.7) / 1.4) * 100;
  const rows = skillRows(ctx, tm).map((r) => {
    const [p, a, b] = r.b;
    const clip = a < -0.7 ? `<span class="sk-clip">◂ ${d.clipped(signed(a, ctx.lang))}</span>` : '';
    return `<div class="sk-row"><span class="sk-name"><b>${ctx.esc(r.name)}</b><small>${r.n}</small></span>
      <span class="sk-track" role="img" aria-label="${ctx.esc(`${r.name}: ${signed(p, ctx.lang)} (${signed(a, ctx.lang)} … ${signed(b, ctx.lang)})`)}">
        <i class="sk-zero"></i><i class="sk-band v-${r.v}" style="left:${pos(a)}%;width:${Math.max(pos(b) - pos(a), 0.8)}%"></i>${clip}<i class="sk-dot v-${r.v}" style="left:${pos(p)}%"></i></span>
      <span class="sk-val">${signed(p, ctx.lang)}</span></div>`;
  }).join('');
  return `<section class="acc-skill" id="acc-skill" aria-labelledby="skill-h"><div class="acc-skill-head"><div><h2 id="skill-h">${d.skillTitle}</h2><p class="muted-text">${d.skillLead(lo, hi)}</p></div>
      <div class="sk-keys"><span><i class="sk-dot v-better"></i>${d.kBetter}</span><span><i class="sk-dot v-unclear"></i>${d.kUnclear}</span><span><i class="sk-dot v-worse"></i>${d.kWorse}</span></div></div>
    <div class="sk-row sk-axis" aria-hidden="true"><span>${d.colEvent}</span><span class="sk-axis-labels"><span>${d.worseRule}</span><span>0</span><span>${d.betterRule}</span></span><span class="sk-val">${d.gain}</span></div>
    ${rows}<p class="muted-text small">${d.skillNote}</p></section>`;
}

/** "10%" should come true one time in ten: forecasts of past years against what happened. */
function reliabilitySection(ctx: ViewContext, tm: TimeMachineFile | undefined) {
  const ru = ctx.lang === 'ru', [lo, hi] = tm?.periods.validation ?? [0, 0];
  const panels = Object.entries(tm?.types ?? {}).flatMap(([key, t]) => Object.entries(t.periods.validation ?? {}).map(([state, s]) => {
    const name = (NAMES[key] ?? [key, key])[ru ? 0 : 1], st = (STATES[state] ?? ['', ''])[ru ? 0 : 1];
    return { title: st ? `${name}: ${st}` : name, groups: s.calibration ?? [], n: s.n };
  })).filter((p) => p.groups.length > 2 && p.n >= 100);
  if (!panels.length) return '';
  const pct = (p: number) => pc(p, ctx.lang, p > 0 && p < 0.095 ? 1 : 0);
  const words = {
    across: ru ? 'что обещал прогноз' : 'what was forecast', up: ru ? 'как часто случалось' : 'how often it happened',
    more: ru ? 'случалось чаще' : 'happened more often', less: ru ? 'случалось реже' : 'happened less often', perfect: '',
    point: (g: { forecast: number; observed: number; n: number }, low: string, high: string) => (ru ? `Обещано в среднем ${pct(g.forecast)}|Случилось ${pct(g.observed)}|Случайный разброс ${low} – ${high}, прогнозов: ${g.n}` : `Forecast on average ${pct(g.forecast)}|Happened ${pct(g.observed)}|Range by chance ${low} – ${high}, forecasts: ${g.n}`),
    mean: (f: string, o: string, n: number) => (ru ? `в среднем обещано ${f}, случилось ${o}; прогнозов: ${n}` : `on average ${f} forecast, ${o} happened; ${n} forecasts`),
    table: ru ? 'Числа таблицей' : 'Figures as a table', columns: (ru ? ['Обещано', 'Случилось', 'Разброс 95%', 'Прогнозов'] : ['Forecast', 'Happened', '95% range', 'Forecasts']) as [string, string, string, string], pct,
  };
  return `<section class="card acc-reliability" aria-labelledby="rel-h"><h2 id="rel-h">${ru ? 'Сбывается ли «10%» в одном случае из десяти' : 'Does "10%" come true one time in ten'}</h2>
    <p class="muted-text">${ru ? `Прогнозы на ${lo}–${hi} годы собраны в группы от самых низких к самым высоким. Точка на пунктире — прогноз сдержал слово; выше — событие случалось чаще, чем обещано, ниже — реже. Черта у точки — разброс, который даёт случай (95%), стрелка — он уходит за край шкалы. Шкалы у графиков разные: они подогнаны под частоту события.` : `Forecasts for ${lo}–${hi} are sorted into groups from the lowest to the highest. A point on the dashed line kept its word; above it the event happened more often than forecast, below it less often. The bar shows the spread that chance alone gives (95%), an arrow that it goes on beyond the scale. The scales differ: each fits how common the event is.`}</p>
    <div class="gi-panels">${panels.map((p) => reliabilityPanel(p, words)).join('')}</div>
    <p class="muted-text small">${ru ? 'Это проверка на прошлом. Живые прогнозы сайта накопят столько случаев только через годы.' : 'This is a check on the past. The live forecasts of the site will take years to collect as many cases.'}</p></section>`;
}

function promiseCard(ctx: ViewContext, tm: TimeMachineFile | undefined) {
  const danger = tm?.danger.validation;
  if (!tm || !danger) return '';
  const d = at(ctx.lang);
  const [lo, hi] = tm.periods.validation ?? [0, 0];
  const rows = Object.entries(danger.levels).map(([l, v]) => {
    const promise = danger.bands?.[l]?.promised;
    return `<div class="pr-row"><span class="danger-tile danger-${l}" aria-hidden="true">${l}</span>
      <span class="pr-track" role="img" aria-label="${ctx.esc(`${l}: ${pc(v.rate, ctx.lang, 1)}${promise ? ', ' + d.promised(pc(promise[0], ctx.lang), pc(promise[1], ctx.lang)) : ''}`)}">
        ${promise ? `<i class="pr-promise" style="left:${promise[0] * 100}%;width:${Math.max((promise[1] - promise[0]) * 100, 1.2)}%"></i>` : ''}<i class="pr-bar danger-${l}" style="width:${Math.max(v.rate * 100, 0.6)}%"></i></span>
      <span class="pr-val"><b>${pc(v.rate, ctx.lang, 1)}</b> <small>${ctx.lang === 'ru' ? `(наблюдений: ${v.n})` : `(${v.n} observations)`}</small>${promise ? `<br><small>${d.promised(pc(promise[0], ctx.lang), pc(promise[1], ctx.lang))}</small>` : ''}</span></div>`;
  }).join('');
  return `<section class="acc-promise" id="acc-promise" aria-labelledby="pr-h"><h2 id="pr-h">${d.promiseTitle}</h2><p class="muted-text">${d.promiseLead(lo, hi)}</p>${rows}
    <p class="muted-text small">${danger.order_ok ? d.orderGood : d.orderBad}</p></section>`;
}

function signsCard(ctx: ViewContext, real: RealBacktestFile | undefined) {
  if (!real?.cases.length) return '';
  const d = at(ctx.lang);
  const rows = real.cases.map((c) => `<tr><td>${ctx.esc(ctx.lang === 'ru' ? c.title_ru : c.title_en)}</td><td class="${c.lead_days > 0 ? 'lead-yes' : 'lead-no'}">${c.lead_days > 0 ? d.days(c.lead_days) : d.no}</td></tr>`).join('');
  return `<section class="acc-signs" id="acc-signs" aria-labelledby="sg-h"><h2 id="sg-h">${d.casesShort}</h2><p class="muted-text">${d.casesLead}</p>
    <div class="table-wrap"><table class="table lead-table"><thead><tr><th scope="col">${d.colCase}</th><th scope="col">${d.ahead}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}
