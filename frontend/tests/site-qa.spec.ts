// Findings of the site walk-through of 24 December 2026 (docs/audit/site-2026-12-24.md).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchCountries } from '../src/ui';
import { ALIASES } from '../src/aliases';
import { percent } from '../src/data';
import { dayText, hazardName, lowerFirst, plural, severityText, signValue, sourceText, sourceVersion } from '../src/plain';

const FILES = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');

test.beforeEach(async ({ page }) => {
  for (const name of FILES) {
    const body = read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

test('search answers to everyday names, the other language and codes', async ({ page }) => {
  const item = (iso3: string, name: string, extra: string[] = []) => ({ iso3, name, alt: [...extra, ...(ALIASES[iso3] ?? [])] });
  const items = [item('USA', 'США', ['Соединенные Штаты', 'United States', 'US']), item('GBR', 'Великобритания', ['United Kingdom', 'GB']),
    item('COD', 'Конго\u00a0– Киншаса', ['Congo - Kinshasa', 'CD']), item('NLD', 'Нидерланды', ['Netherlands', 'NL']),
    item('ZAF', 'ЮАР', ['South Africa', 'ZA']), item('MEX', 'Мексика', ['Mexico', 'MX']), item('KOR', 'Южная Корея', ['South Korea', 'KR']),
    item('PRK', 'КНДР', ['North Korea', 'KP']), item('CIV', 'Кот-д’Ивуар', ['Côte d’Ivoire', 'CI'])];
  const first = (q: string) => searchCountries(items, q)[0]?.iso3;
  for (const [q, iso] of [['сша', 'USA'], ['Соединённые', 'USA'], ['америка', 'USA'], ['англия', 'GBR'], ['UK', 'GBR'], ['дрк', 'COD'], ['голландия', 'NLD'],
    ['юар', 'ZAF'], ['mexico', 'MEX'], ['северная корея', 'PRK'], ['кот д', 'CIV'], ['us', 'USA']]) expect(first(q), q).toBe(iso);
  expect(searchCountries(items, 'корея').map((i) => i.iso3).sort()).toEqual(['KOR', 'PRK']);
  expect(searchCountries(items, 'zzz')).toEqual([]);
  await page.goto('/');
  await expect(page.locator('#map path.country').first()).toBeVisible();
  await page.locator('.topbar [data-search]').click();
  await page.locator('#country-search').fill('америка');
  await expect(page.locator('[role=option]').first()).toContainText('США');
});

test('a country and a scenario have their own address; Back returns to the previous one', async ({ page }) => {
  await page.goto('/#country/USA');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('США');
  await page.locator('[data-field="country"]').selectOption('JPN');
  await expect(page).toHaveURL(/#country\/JPN$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Япония');
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('США');
  await page.goto('/#country'); // old links still open the last country and get the full address
  await expect(page).toHaveURL(/#country\/USA$/);
  await page.goto('about:blank');
  await page.goto('/#country/XXX');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Украина');
  await page.goto('/#scenarios');
  await page.locator('[data-scenario="china_taiwan"]').click();
  await expect(page).toHaveURL(/#scenarios\/china_taiwan$/);
  await expect(page.locator('#scenario-detail h2')).toContainText('Тайван');
});

test('data strings are put into plain words, numbers unchanged', () => {
  const nb = (x: string) => x.replace(/[\u00a0\u202f]/g, ' ');
  expect(nb(dayText('2026-12-24', 'ru'))).toBe('24 декабря 2026 г.');
  expect(dayText('2026-06', 'en')).toBe('June 2026');
  expect(dayText('ongoing', 'ru')).toBe('ongoing');
  expect(lowerFirst('Сильное землетрясение (M6,5+)')).toBe('сильное землетрясение (M6,5+)');
  expect([1, 2, 5, 11, 21, 22, 112].map((n) => plural(n, 'событие', 'события', 'событий')))
    .toEqual(['событие', 'события', 'событий', 'событий', 'событие', 'события', 'событий']);
  expect(sourceText('news: glavcom.ua, svd.se', 'ru')).toBe('СМИ: glavcom.ua, svd.se');
  // cut at 80 characters by the pipeline: the broken last name is not shown
  expect(sourceText('news: elimparcial.com, euronews.com, france24.com, kyivindependent.com, orientaldaily.', 'ru'))
    .toBe('СМИ: elimparcial.com, euronews.com, france24.com и другие');
  expect(sourceText('GDELT', 'ru')).toBe('GDELT');
  expect(signValue('z = +3.4 (7 дней к базе)', 'ru')).toContain('заметно больше обычного (отклонение +3,4');
  expect(signValue('z = -0,5 (7 дней к базе)', 'ru')).toContain('как обычно (отклонение −0,5');
  expect(nb(signValue('0.4% → 2027-01-01; -1.4 pp / 30d. Will Russia invade a NATO country by December 31, 2026?', 'ru')))
    .toBe('рынок даёт 0,4% до 1 января 2027 г.; −1,4 п. п. за 30 дней. Вопрос рынка: «Will Russia invade a NATO country by December 31, 2026?»');
  expect(signValue('4.5% ВВП, +2.2 за 5 лет', 'ru')).toBe('4,5% ВВП, +2,2 за 5 лет');
  expect(signValue('Встреча 24.02.2022', 'ru')).toBe('Встреча 24.02.2022');
  expect(severityText('Magnitude 6.00', 'ru')).toBe('');
  expect(severityText('Tropical Depression (maximum wind speed of 269 km/h)', 'ru')).toBe('ветер до 269 км/ч');
  expect(nb(severityText('0.34 m, 6434 deaths', 'ru'))).toBe('волна 0,34 м, погибших вместе с землетрясением: 6 434');
  expect(hazardName('Flood in Costa Rica, Guatemala', 'ru')).toBe('Наводнение');
  expect(hazardName('77 km WSW of Adak, Alaska', 'ru')).toBe('77 км к западо-юго-западу от Adak, Alaska');
  expect(sourceVersion('71 points (skipped martial_law: HTTP 429)', 'ru')).toBe('');
  expect(sourceVersion('Cline Center v2.2.2', 'ru')).toBe('версия 2.2.2');
  expect(nb(sourceVersion('1 new days; latest 2026-12-23', 'ru'))).toBe('данные по 23 декабря 2026 г.');
  expect([0.00994, 0.0096, 0.0094, 0.012, 0].map((p) => percent(p, 'ru'))).toEqual(['1%', '1%', '0,9%', '1%', '0%']);
});

test('texts do not contradict the data', async ({ page }) => {
  const signals = JSON.parse(read('signals'));
  signals.countries.UKR.danger = { level: 3, model_level: 3, ministries: [], ministry_median: null, raised_by_ministries: false, divergence: null, foreigners: [],
    trend: { direction: 'flat', ratio: 1, risk: null }, drivers: [{ risk: 'humanitarian_crisis', class: 'B', level: 3, active: true, severity: { score: 9.1 } },
      { risk: 'major_earthquake', class: 'A', level: 1, regional: true }] };
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: JSON.stringify(signals), contentType: 'application/json' }));
  const risk = JSON.parse(read('risk'));
  Object.assign(risk.countries.find((c: { iso3: string }) => c.iso3 === 'UKR').risks.interstate_conflict, { question: 'onset_within', active: false, display: { mode: 'status' } });
  await page.route('**/data/risk.json', (route) => route.fulfill({ body: JSON.stringify(risk), contentType: 'application/json' }));
  const scenarios = JSON.parse(read('scenarios'));
  for (const s of scenarios.scenarios) s.resolution = { source_ru: 'ООН', source_en: 'UN', window: { '1y': { from: '2026-12-24', to: '2027-12-24' } } };
  await page.route('**/data/scenarios.json', (route) => route.fulfill({ body: JSON.stringify(scenarios), contentType: 'application/json' }));
  await page.goto('/#country/UKR');
  const why = page.locator('.why-list');
  // A humanitarian crisis was described as "an armed conflict is under way".
  await expect(why).toContainText('Гуманитарный кризис: идёт сейчас (тяжесть 9,1 из 10');
  await expect(why).not.toContainText('вооружённый конфликт');
  await expect(why).toContainText('(M6,5+)');
  // Panama, 24 December: level 2 only from its regions, and the card said "no serious threats".
  signals.countries.UKR.danger = { ...signals.countries.UKR.danger, level: 2, model_level: 1, drivers: [], regional: { median: 2, max: 2, max_regions: [], max_population_share: null } };
  await page.reload();
  await expect(why).toContainText('Большинство населения живёт в регионах с таким уровнем');
  await expect(why).not.toContainText('угроз по имеющимся данным не видно');
  // A type without a percentage says so once, not once per horizon.
  const war = page.locator('.risk-block', { hasText: 'Межгосударственный вооружённый конфликт' });
  await expect(war.locator('.value')).toHaveCount(1);
  await page.goto('/#scenarios');
  await expect(page.locator('.scenario-head')).toContainText('1 год — до 24 декабря 2027');
  await expect(page.locator('.scenario-head')).not.toContainText('1y —');
});

test('phones: tables become cards, long sections fold, the map is not covered, nothing scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#scenarios');
  const table = page.locator('table.comp');
  await expect(table.locator('td[data-label]').first()).toBeVisible();
  expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth + 1)).toBe(true);
  await page.goto('/#country/UKR');
  const risks = page.locator('#all-risks');
  await expect(risks.locator('.risk-block').first()).toBeHidden();
  await risks.locator('[data-fold]').click();
  await expect(risks.locator('.risk-block').first()).toBeVisible();
  await expect(risks.locator('[data-fold]')).toHaveAttribute('aria-expanded', 'true');
  // A link in "On this page" opens the folded section it leads to.
  await page.locator('.section-nav [data-jump="country-migration"]').click();
  await expect(page.locator('#country-migration [data-fold]')).toHaveAttribute('aria-expanded', 'true');
  await page.goto('/#overview');
  await expect(page.locator('#map path.country').first()).toBeVisible();
  const map = (await page.locator('#map > svg').boundingBox())!;
  const controls = (await page.locator('.ws-tools .map-controls').boundingBox())!;
  expect(controls.y).toBeGreaterThanOrEqual(map.y + map.height - 1);
  await page.locator('[data-picker-toggle]').click();
  const panel = (await page.locator('.picker-panel').boundingBox())!;
  expect(panel.x + panel.width).toBeLessThanOrEqual(390);
});

test('wide screens keep everything open', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#country/UKR');
  await expect(page.locator('#all-risks .risk-block').first()).toBeVisible();
  await expect(page.locator('#all-risks [data-fold]')).toBeHidden();
  await expect(page.locator('#country-links .link-graph')).toBeVisible();
});

test('the trained-model note agrees with the table above it', async ({ page }) => {
  const row = (decision: string) => ({ test_events: 99, bss_vs_base: { value: 0.028, ci95: [0.002, 0.055] }, decision });
  const trained = { generated_at: '2026-12-04T00:00:00Z', types: { coup_attempt: row('switch on'), internal_armed_conflict: row('keep base rate') } };
  await page.route('**/data/trained.json', (route) => route.fulfill({ body: JSON.stringify(trained), contentType: 'application/json' }));
  await page.goto('/#accuracy');
  await expect(page.locator('#acc-trained')).toContainText('Прошла проверку: попытка переворота.');
  await expect(page.locator('#acc-trained')).not.toContainText('ни одна не прошла');
});

test('tropical cyclones are not ranked by region: the source gives one point per storm', async ({ page }) => {
  const region = (code: string, ru: string) => ({ code, en: ru, ru, population: 1, level: 1, reasons: [], volcanoes: [], tsunami_max: null });
  const hazard = { window: [2008, 2025], country_years: 18, regions: [{ code: 'A', years: 2, p_year: 0.04, band: 2, own_estimate: false }] };
  const file = { generated_at: '2026-12-24', countries: { USA: { level_median: 2, level_max: 2, max_regions: [], max_population_share: null, population_known: true,
    regions: [{ ...region('A', 'Мэн'), level: 2 }, region('B', 'Флорида')], hazards: { tropical_cyclone: hazard, flood: hazard } } } };
  await page.route('**/data/regional/USA.json', (route) => route.fulfill({ body: JSON.stringify(file), contentType: 'application/json' }));
  await page.goto('/#country/USA');
  // Regions of two levels were described as "the same level everywhere".
  await expect(page.locator('.regional-summary')).toContainText('Регионов с более высоким уровнем сейчас нет');
  const blocks = page.locator('.regional-hazards > div');
  await expect(blocks.filter({ hasText: 'Крупные наводнения' })).toContainText('Мэн');
  await expect(blocks.filter({ hasText: 'Тропические циклоны' })).toContainText('только последнюю точку пути');
  await expect(blocks.filter({ hasText: 'Тропические циклоны' })).not.toContainText('Мэн');
});
