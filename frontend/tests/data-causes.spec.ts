// Data fixes of 24 December 2026: storms by their whole path, tsunami deaths, silent sources.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { severityText } from '../src/plain';

const FILES = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
const nb = (x: string) => x.replace(/[\u00a0\u202f]/g, ' ');

test.beforeEach(async ({ page }) => {
  for (const name of FILES) {
    const body = read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

test('deaths from the wave and from the earthquake are told apart', () => {
  expect(nb(severityText('0.34 m, tsunami deaths unknown, 6434 deaths in total', 'ru')))
    .toBe('волна 0,34 м, число погибших от волны неизвестно, вместе с землетрясением: 6 434');
  expect(nb(severityText('8.8 m, 26 tsunami deaths, 103 deaths in total', 'ru')))
    .toBe('волна 8,8 м, погибших от волны: 26, вместе с землетрясением: 103');
  expect(nb(severityText('15.03 m, 1636 tsunami deaths', 'en'))).toBe('wave 15.03 m, killed by the wave: 1,636');
  expect(severityText('0.2 m', 'ru')).toBe('волна 0,2 м');
  expect(nb(severityText('0.34 m, 6434 deaths', 'ru'))).toBe('волна 0,34 м, погибших вместе с землетрясением: 6 434'); // older data
});

test('cyclones are listed by region once the paths of the storms are known', async ({ page }) => {
  const region = (code: string, ru: string) => ({ code, en: ru, ru, population: 1, level: 1, reasons: [], volcanoes: [], tsunami_max: null });
  const rows = [{ code: 'A', years: 7, p_year: 0.31, band: 3, own_estimate: true }];
  let hazard: object = { window: [2008, 2025], country_years: 13, paths: { known: 24, total: 24 }, regions: rows };
  await page.route('**/data/regional/USA.json', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({
    generated_at: '2026-12-24', countries: { USA: { level_median: 1, level_max: 1, max_regions: [], max_population_share: null, population_known: true,
      regions: [region('A', 'Флорида'), region('B', 'Мэн')], hazards: { tropical_cyclone: hazard } } } }) }));
  await page.goto('/#country/USA');
  const block = page.locator('.regional-hazards > div').filter({ hasText: 'Тропические циклоны' });
  await expect(block).toContainText('Флорида');
  await expect(block).not.toContainText('Мэн');
  hazard = { window: [2008, 2025], country_years: 13, paths: { known: 9, total: 24 }, regions: [] };
  await page.reload();
  await expect(block).toContainText('пути известны у 9 из 24 штормов');
});

test('a change that comes from a silent source says so', async ({ page }) => {
  const risk = JSON.parse(read('risk'));
  risk.previous_generated_at = '2026-12-23T09:00:00Z';
  risk.source_gaps = [
    { key: 'regimes', state: 'failed', name_ru: 'политические режимы (V-Dem)', name_en: 'political regimes (V-Dem)', last_ok: null, event_types: ['coup_attempt'], signs: [] },
    { key: 'gdacs', state: 'copy', name_ru: 'GDACS (стихийные бедствия)', name_en: 'GDACS (natural disasters)', last_ok: null, event_types: ['flood'], signs: [] },
  ];
  const change = { iso3: 'UKR', kind: 'probability_change', horizon: '1y', from: 0.1, to: 0.2, delta: 0.1 };
  risk.changes = [{ ...change, event_type: 'internal_armed_conflict' }, { ...change, event_type: 'mass_protest', cause: 'source', sources: ['regimes'] },
    { ...change, event_type: 'economic_crisis', cause: 'model' }];
  await page.route('**/data/risk.json', (route) => route.fulfill({ body: JSON.stringify(risk), contentType: 'application/json' }));
  await page.goto('/#changes');
  await expect(page.locator('.source-gaps')).toContainText('Сегодня не ответили: политические режимы (V-Dem). По ним показываем «нет данных», а не ноль.');
  await expect(page.locator('.source-gaps')).toContainText('Взяты последние полученные данные: GDACS');
  const items = page.locator('ul.changes > li');
  await expect(items).toHaveCount(3);
  await expect(items.nth(0)).not.toContainText('источник');
  await expect(items.nth(1)).toContainText('источник не ответил: политические режимы (V-Dem)');
  await expect(items.nth(2)).toContainText('новая версия модели');
});

test('no banner when every source answered', async ({ page }) => {
  await page.goto('/#changes');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.source-gaps')).toHaveCount(0);
});

test('a ministry whose advice was not read is "no data", not level 1', async ({ page }) => {
  const signals = JSON.parse(read('signals'));
  const danger = { level: 1, model_level: 1, drivers: [], ministry_median: 3, raised_by_ministries: false, divergence: 2, foreigners: [],
    ministries: [{ key: 'us', level: 3, url: null }, { key: 'uk', level: 1, url: null }, { key: 'ca', level: 3, url: null }], ministries_missing: ['de'],
    trend: { direction: 'flat', ratio: 1 }, travel: { level: 3, ministries: 3, updated: '2026-12-24', status: 'ok' }, map_level: 3, map_by: 'ministries' };
  signals.countries.UKR = { ...signals.countries.UKR, danger };
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: JSON.stringify(signals), contentType: 'application/json' }));
  await page.goto('/#country/UKR');
  const card = page.locator('.mfa-card');
  await expect(card.locator('.mfa')).toHaveCount(4);
  await expect(card.locator('.mfa-none')).toHaveText('МИД Германиинет данных');
  await expect(card).toContainText('«Нет данных» не значит «безопасно»');
});
