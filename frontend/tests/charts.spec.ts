// The charts: the range is always there, zero is not "no data", and a number the site withholds does
// not leak through the drawing.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { changeScale } from '../src/charts/compare';
import { factorHistory, levelHistory } from '../src/charts/levels';
import { confidence, probabilityScale, scaleMax, scaleTicks } from '../src/charts/probability';
import { wilson } from '../src/charts/reliability';

const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
const words = { label: 'История', day: (d: string) => d, level: (n: number) => `уровень ${n}`, none: 'нет данных', version: (v: string) => `версия ${v}` };

test.beforeEach(async ({ page }) => {
  for (const name of ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy']) {
    const body = read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

test('probability scale: range always drawn, zero and no data look different', () => {
  const some = probabilityScale({ p: 0.13, low: 0.05, high: 0.3 }, { tone: 'elevated' });
  expect(some).toContain('left:5%;width:max(3px, 25%)');
  expect(some).toContain('class="gi-mark" style="left:13%"');
  const zero = probabilityScale({ p: 0, low: 0, high: 0.02 });
  expect(zero).toContain('is-zero');
  expect(zero).toContain('gi-mark');
  expect(zero).toContain('gi-band');
  const none = probabilityScale(undefined);
  expect(none).toContain('is-none');
  expect(none).not.toContain('gi-mark');
  expect(none).not.toContain('gi-band');
  // A word instead of a number: no mark, and the band has no densest place that would give it away.
  const word = probabilityScale({ low: 0.04, high: 0.6 });
  expect(word).not.toContain('gi-mark');
  expect(word).toContain('is-even');
  expect(word).not.toContain('--peak');
  expect([[0.02], [0.06], [0.2], [0.3], [0.7]].map(scaleMax)).toEqual([0.05, 0.1, 0.25, 0.5, 1]);
  for (const max of [0.05, 0.1, 0.25, 0.5, 1]) expect(scaleTicks(max).match(/>\d+%?</g)!.at(-1)).toBe(`>${max * 100}%<`);
  expect(confidence('low', 'Надёжность: низкая').match(/class="on"/g)).toHaveLength(1);
});

test('history: a gap stays a gap, a new method is marked', () => {
  const svg = levelHistory({ from: '2026-12-01', levels: '22-33', versions: [[3, '1.22.1']] }, words);
  expect(svg.match(/class="gi-run/g)).toHaveLength(2);
  expect(svg.match(/class="gi-gap"/g)).toHaveLength(1);
  expect(svg).not.toContain('gi-riser'); // no line is drawn across the gap
  expect(svg).toContain('2026-12-04|версия 1.22.1');
  expect(svg).toContain('2026-12-03|нет данных');
  expect(levelHistory({ from: '2026-12-01', levels: '2' }, words)).toBe('');
  const factor = { label: 'Сила', usual: 'обычно', day: (d: string) => d, value: (v: number) => `×${v}` };
  expect(factorHistory([['a', 1], ['b', 2]], factor)).toBe('');
  expect(factorHistory([['a', 1], ['b', 3], ['c', 1.73]], factor)).toContain('×1.73');
});

test('before and after: direction, range, spread by chance', () => {
  expect(changeScale(0.18, 0.14, { low: 0.1, high: 0.2, max: 0.25 })).toMatch(/is-better.*gi-reach.*is-back/s);
  expect(changeScale(0.1, 0.2)).toContain('is-worse');
  expect(changeScale(0.1, 0.2, { good: true })).toContain('is-better');
  const [low, high] = wilson(0, 97);
  expect(low).toBe(0);
  expect(high).toBeCloseTo(0.038, 3); // never "0% for sure" because nothing happened in 97 cases
});

test('scenarios on one scale: withheld numbers do not appear in words or in the drawing', async ({ page }) => {
  const file = JSON.parse(read('scenarios'));
  for (const s of file.scenarios) {
    s.display = { shown: true, number: s.key === 'china_taiwan', note_ru: '', note_en: '',
      horizons: Object.fromEntries(Object.entries(s.horizons as Record<string, { low: number; high: number }>).map(([h, v]) => [h, { word_ru: 'возможно', word_en: 'possible', low: v.low, high: v.high }])) };
  }
  await page.route('**/data/scenarios.json', (route) => route.fulfill({ body: JSON.stringify(file), contentType: 'application/json' }));
  await page.goto('/#scenarios/china_taiwan');
  const rows = page.locator('.gi-compare tbody tr');
  await expect(rows).toHaveCount(7);
  await expect(page.locator('.gi-compare .gi-mark')).toHaveCount(2); // one scenario, two horizons
  await expect(page.locator('.gi-compare .gi-band')).toHaveCount(14);
  await expect(page.locator('.gi-compare tr.is-current')).toContainText('Тайван');
  const hidden = rows.filter({ hasNot: page.locator('.gi-mark') }).first();
  await expect(hidden.locator('td').first()).toHaveText(/^\s*возможно, [\d<]+–\d+%\s*$/);
  // A row leads to its scenario.
  await page.locator('.gi-compare a', { hasText: 'Прекращение огня' }).click();
  await expect(page).toHaveURL(/#scenarios\/ukraine_ceasefire$/);
  await page.goto('/#scenarios/russia_nato');
  await expect(page.locator('.gi-stages li.current')).toHaveCount(1);
  await expect(page.locator('.gi-stages [aria-current="step"]')).toContainText('сейчас');
  await expect(page.locator('.gi-tree .gi-leaf').first()).toBeVisible();
  await expect(page.locator('.gi-tree')).not.toContainText('%');
});

test('accuracy: reliability by event type, with the spread and the figures as a table', async ({ page }) => {
  const groups = [{ forecast: 0.016, observed: 0, n: 82 }, { forecast: 0.067, observed: 0.061, n: 82 }, { forecast: 0.187, observed: 0.295, n: 78 }];
  const row = (n: number) => ({ n, events: 20, brier: 0.03, bss_vs_base: [0.2, 0.1, 0.3], bss_vs_world: [0.3, 0.2, 0.4], bss_vs_last_year: null, calibration: groups });
  const file = { generated_at: '2026-12-24', model_version: 'test', holdout_opened: false, periods: { validation: [2016, 2020] },
    types: { internal_armed_conflict: { lag_years: 1, periods: { validation: { onset: row(242), continuation: row(14) } } } }, danger: {} };
  await page.route('**/data/backtest_base.json', (route) => route.fulfill({ body: JSON.stringify(file), contentType: 'application/json' }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#accuracy');
  const panel = page.locator('.gi-reliability');
  await expect(panel).toHaveCount(1); // 14 forecasts are too few for a picture
  await expect(panel.locator('.gi-spread')).toHaveCount(3);
  await panel.locator('summary').click();
  await expect(panel.locator('tbody tr')).toHaveCount(3);
  await expect(panel.locator('tbody tr').first()).toContainText('82');
  await panel.locator('.gi-point').last().hover();
  await expect(page.locator('.gi-chart-tip')).toContainText('Случилось 30%');
  // One tab stop per chart, arrows walk through the points.
  await expect(panel.locator('.gi-point[tabindex="0"]')).toHaveCount(1);
  await panel.locator('.gi-point').first().focus();
  await page.keyboard.press('ArrowRight');
  await expect(panel.locator('.gi-point').nth(1)).toBeFocused();
  await expect(page.locator('.gi-chart-tip')).toContainText('Случилось 6,1%');
});

test('country page: every probability carries a range and how sure it is; the level line appears with its data', async ({ page }) => {
  const risk = JSON.parse(read('risk'));
  const usa = risk.countries.find((c: { iso3: string }) => c.iso3 === 'USA');
  usa.risks.major_earthquake.hidden_horizons = ['10y'];
  await page.route('**/data/risk.json', (route) => route.fulfill({ body: JSON.stringify(risk), contentType: 'application/json' }));
  const signals = JSON.parse(read('signals'));
  signals.countries.USA.danger = { level: 2, model_level: 2, drivers: [], ministries: [], ministry_median: null, raised_by_ministries: false, divergence: null, foreigners: [],
    trend: { direction: 'flat', ratio: 1 }, history: { from: '2026-12-01', levels: '1122', versions: [[2, '1.21.0']] } };
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: JSON.stringify(signals), contentType: 'application/json' }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#country/USA');
  await expect(page.locator('.gi-history-card .gi-run')).toHaveCount(2);
  const block = page.locator('.risk-block', { hasText: 'землетрясение' });
  await expect(block.locator('.gi-scale:not(.is-none) .gi-band')).toHaveCount(3);
  await expect(block.locator('.gi-scale.is-none')).toHaveCount(1);
  await expect(block.locator('.gi-sure')).toHaveCount(3);
  await page.goto('/#country/DEU');
  await expect(page.locator('main h1')).toHaveText('Германия');
  await expect(page.locator('.gi-history-card')).toHaveCount(0);
});
