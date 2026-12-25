import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const fixture = readFileSync(new URL('./fixture-risk.json', import.meta.url), 'utf8');
const hazards = readFileSync(new URL('./fixture-hazards.json', import.meta.url), 'utf8');
const scenarios = readFileSync(new URL('./fixture-scenarios.json', import.meta.url), 'utf8');
const links = readFileSync(new URL('./fixture-links.json', import.meta.url), 'utf8');
const signals = readFileSync(new URL('./fixture-signals.json', import.meta.url), 'utf8');
const backtest = readFileSync(new URL('./fixture-backtest.json', import.meta.url), 'utf8');
const accuracy = readFileSync(new URL('./fixture-accuracy.json', import.meta.url), 'utf8');
const shots = process.env.GEOINTEL_SCREENSHOTS;
const shoot = async (page: import('@playwright/test').Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

test.beforeEach(async ({ page }) => {
  await page.route('**/data/risk.json', (route) => route.fulfill({ body: fixture, contentType: 'application/json' }));
  await page.route('**/data/hazards.json', (route) => route.fulfill({ body: hazards, contentType: 'application/json' }));
  await page.route('**/data/scenarios.json', (route) => route.fulfill({ body: scenarios, contentType: 'application/json' }));
  await page.route('**/data/links.json', (route) => route.fulfill({ body: links, contentType: 'application/json' }));
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: signals, contentType: 'application/json' }));
  await page.route('**/data/backtest.json', (route) => route.fulfill({ body: backtest, contentType: 'application/json' }));
  await page.route('**/data/accuracy.json', (route) => route.fulfill({ body: accuracy, contentType: 'application/json' }));
});

async function pickType(page: import('@playwright/test').Page, key: string) {
  await page.locator('[data-picker-toggle]').click();
  await page.locator(`[data-pick="${key}"]`).click();
}

test('overview renders live snapshot with map and ranking', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Где в мире опасно сейчас');
  await pickType(page, 'internal_armed_conflict');
  await expect(page.locator('#map path.country.active').first()).toBeVisible();
  await expect(page.locator('.ranking button')).not.toHaveCount(0);
  await shoot(page, 'overview-desktop');
  await page.getByRole('button', { name: '10 лет' }).click();
  await expect(page.getByRole('button', { name: '10 лет' })).toHaveAttribute('aria-pressed', 'true');
  await pickType(page, 'major_earthquake');
  await expect(page.locator('#map')).toBeVisible();
  await pickType(page, 'view_travel');
  await expect(page.locator('#map path.country.v-critical').first()).toBeVisible();
  await shoot(page, 'overview-travel');
  await pickType(page, 'internal_armed_conflict');
  await page.getByRole('button', { name: 'Блокам' }).click();
  await expect(page.locator('.group-card').first()).toBeVisible();
  await shoot(page, 'overview-blocs');
  await page.setViewportSize({ width: 390, height: 844 });
  await shoot(page, 'overview-mobile');
  expect(errors).toEqual([]);
});

test('country, changes, assistant and method pages; language switch', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#country');
  await page.locator('[data-field="country"]').selectOption('SDN');
  await expect(page.locator('.risk-block').first()).toBeVisible();
  await expect(page.locator('#hazards')).toContainText('Серьёзных стихийных бедствий');
  await shoot(page, 'country');
  await page.locator('[data-field="country"]').selectOption('JPN');
  await expect(page.locator('.hazard-card').first()).toBeVisible();
  await expect(page.locator('.country-map circle').first()).toBeVisible();
  await expect(page.locator('.verdict')).toHaveCount(4);
  await expect(page.locator('.ctx')).not.toHaveCount(0);
  await shoot(page, 'country-japan');
  await page.locator('[data-field="country"]').selectOption('USA');
  await expect(page.locator('.verdict').first()).not.toContainText('Не ехать');
  await page.goto('/#changes');
  await expect(page.locator('.changes li')).toHaveCount(1);
  await shoot(page, 'changes');
  // The old assistant page opens the floating chat.
  await page.goto('/#assistant');
  await expect(page.locator('#ai-panel textarea')).toBeVisible();
  await page.goto('/#method');
  await expect(page.getByRole('heading', { name: 'Источники данных' })).toBeVisible();
  await shoot(page, 'method');
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Data sources' })).toBeVisible();
});

test('scenarios, links graph and migration', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#scenarios');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Сценарии');
  await expect(page.locator('.scenario-tabs button')).toHaveCount(7);
  await page.locator('[data-scenario="russia_nato"]').first().click();
  await expect(page.locator('#scenario-detail h2')).toHaveText('Военное нападение России на страну НАТО');
  await expect(page.locator('.table.comp tbody tr')).not.toHaveCount(0);
  await expect(page.locator('.indicators li')).not.toHaveCount(0);
  await expect(page.locator('#scenario-map path.country.role-party').first()).toBeVisible();
  await expect(page.locator('.role-group')).toHaveCount(4);
  await expect(page.locator('#scenario-tree tbody tr')).not.toHaveCount(0);
  await expect(page.locator('#alert-card')).toBeVisible();
  await expect(page.locator('#scenario-profile tbody tr')).toHaveCount(12);
  await expect(page.locator('#scenario-network tbody tr')).not.toHaveCount(0);
  await shoot(page, 'scenarios');
  await page.locator('[data-scenario="china_taiwan"]').first().click();
  await expect(page.locator('.table.comp')).toContainText('Polymarket');
  await shoot(page, 'scenarios-taiwan');

  await page.goto('/#country');
  await page.locator('[data-field="country"]').selectOption('DEU');
  await expect(page.locator('#country-scenarios .sc-card').first()).toBeVisible();
  await expect(page.locator('.link-graph .node').first()).toBeVisible();
  await page.locator('[data-chain="migration"]').click();
  await expect(page.locator('[data-chain="migration"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#country-migration .ctx').first()).toBeVisible();
  await shoot(page, 'country-germany-links');
  await page.locator('[data-field="country"]').selectOption('UKR');
  await expect(page.locator('.link-list li').first()).toBeVisible();
  await shoot(page, 'country-ukraine-links');

  await page.goto('/#migration');
  await expect(page.locator('#migration-map path.country.critical, #migration-map path.country.high, #migration-map path.country.elevated').first()).toBeVisible();
  await expect(page.locator('.routes li')).not.toHaveCount(0);
  await page.locator('[data-migmode="abroad"]').click();
  await expect(page.locator('[data-migmode="abroad"]')).toHaveAttribute('aria-pressed', 'true');
  await shoot(page, 'migration');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#scenarios');
  await shoot(page, 'scenarios-mobile');
  expect(errors).toEqual([]);
});

test('warning signs: signals page, country section and backtest', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/#signals');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Сигналы');
  await expect(page.locator('#signals-map path.country.elevated').first()).toBeVisible();
  await expect(page.locator('.table tbody tr')).not.toHaveCount(0);
  await shoot(page, 'signals');
  await page.goto('/#country');
  await page.locator('[data-field="country"]').selectOption('UKR');
  await expect(page.locator('#country-signals .sig').first()).toBeVisible();
  await expect(page.locator('#country-signals .adjusted li').first()).toBeVisible();
  await expect(page.locator('.verdict.relocation .reloc-part')).toHaveCount(3);
  await expect(page.locator('#alert-card')).toBeVisible();
  await shoot(page, 'country-ukraine-signals');
  await page.goto('/#accuracy');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Насколько нам можно верить');
  await expect(page.locator('.bt-chart path.bt-month')).toBeVisible();
  await expect(page.locator('svg.spark').first()).toBeVisible();
  await shoot(page, 'accuracy');
  await page.goto('/#lenses');
  await expect(page.locator('.lens')).not.toHaveCount(0);
  await page.locator('[data-survey="russia_nato"] input[name=p1y]').fill('2');
  await page.locator('[data-survey="russia_nato"] input[name=why]').fill('test');
  await page.getByRole('button', { name: 'Подготовить ответ' }).click();
  await expect(page.locator('#expert-output')).toHaveValue(/geointel-expert-answer-v1/);
  await shoot(page, 'lenses');
  expect(errors).toEqual([]);
});

test('redesign: menu, themes, two assessments, scenario words, phones', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  // Model 1.20.0 fields added to the fixture: a danger level with the ministries' median that
  // sets the map colour, and a scenario display rule (word and range, no exact number).
  const sig = JSON.parse(signals);
  const iso = Object.keys(sig.countries)[0];
  sig.countries[iso].danger = {
    level: 3, model_level: 3, drivers: [{ risk: 'internal_armed_conflict', class: 'A', level: 3, active: true, intensity: 1 }],
    ministries: [{ key: 'us', level: 4, url: null }, { key: 'uk', level: 4, url: null }], ministry_median: 4,
    raised_by_ministries: false, divergence: null, foreigners: [], trend: { direction: 'up', ratio: 2.1, risk: 'internal_armed_conflict' },
    travel: { level: 4, ministries: 2, updated: '2026-11-27', status: 'ok' }, map_level: 4, map_by: 'ministries',
    regional: { median: 2, max: 3, max_regions: [], max_population_share: null, unplaced_share: 0.91 },
  };
  const sc = JSON.parse(scenarios);
  sc.scenarios.forEach((s: { key: string; horizons: Record<string, { low: number; high: number }>; display?: unknown }, i: number) => {
    s.display = {
      shown: i < 3, number: false, note_ru: 'экспертная оценка, не проверена на истории', note_en: 'expert judgement, not checked against history',
      horizons: Object.fromEntries(Object.entries(s.horizons).map(([h, v]) => [h, { word_ru: 'возможно', word_en: 'possible', low: v.low, high: v.high }])),
    };
  });
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: JSON.stringify(sig), contentType: 'application/json' }));
  await page.route('**/data/scenarios.json', (route) => route.fulfill({ body: JSON.stringify(sc), contentType: 'application/json' }));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  // A visit remembered by an older version (GeoIntel level only) must not break "what changed";
  // the colour moved by the ministries is labelled as such.
  await page.evaluate((code) => localStorage.setItem('geointel.dangerVisit.v1', JSON.stringify({ at: '2026-11-01T00:00:00Z', levels: { [code]: 3 }, up: [] })), iso);
  await page.reload();
  await expect(page.locator('.level-changes li')).toHaveCount(1);
  await expect(page.locator('.level-changes li')).toContainText('МИДы');
  // Six sections in the menu; the rest stays reachable under "More".
  await expect(page.locator('.main-nav > a')).toHaveCount(6);
  await expect(page.locator('.main-nav > a[href="#scenarios"]')).toBeVisible();
  await page.locator('.main-nav .nav-more summary').click();
  for (const key of ['method', 'migration', 'lenses']) await expect(page.locator(`.main-nav .nav-more-panel a[href="#${key}"]`)).toBeVisible();
  // Theme switch: remembered, applied to the page.
  await page.locator('.view-menu summary').click();
  await page.locator('[data-theme-set="newyear"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'newyear');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'newyear');
  await expect(page.locator('[data-theme-set="newyear"]')).toHaveAttribute('aria-pressed', 'true');
  // Map colour follows the higher of the two assessments.
  await expect(page.locator('#map path.country.d-4.by-mfa')).toHaveCount(1);
  await shoot(page, 'redesign-home-newyear');
  await page.locator('.view-menu summary').click();
  await page.locator('[data-theme-set="dark"]').click();
  await page.goto(`/#country/${iso}`);
  await page.reload();
  await expect(page.locator('.lh-travel')).toContainText('4 из 4');
  await expect(page.locator('.level-hero')).toContainText('по оценке МИДов');
  await expect(page.locator('.verdict')).toHaveCount(4);
  await expect(page.locator('.level-hero')).not.toContainText('поднят');
  await shoot(page, 'redesign-country-dark');
  await page.goto('/#scenarios');
  await expect(page.locator('.scenario-tabs button')).toHaveCount(3);
  await expect(page.locator('.scenario-tabs button').first()).toContainText('возможно');
  await expect(page.locator('#scenario-detail')).toContainText('Экспертная оценка, не проверена на истории');
  // Phones: nothing wider than the screen.
  await page.setViewportSize({ width: 360, height: 780 });
  for (const hash of ['#overview', '#country', '#accuracy', '#method', '#signals', '#scenarios']) {
    await page.goto('/' + hash);
    await page.waitForTimeout(300);
    const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
    expect(scroll, hash).toBeLessThanOrEqual(client + 1);
  }
  await page.goto('/#country');
  await shoot(page, 'redesign-country-mobile');
  expect(errors).toEqual([]);
});

// Site audit 10 Dec, В4: each page downloads only the data it shows; the country page takes its
// own regional/<ISO3>.json, never the whole regional.json.
test('pages load only their own data; regional data per country', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const asked: string[] = [];
  page.on('request', (request) => { const m = /\/data\/(.+)$/.exec(new URL(request.url()).pathname); if (m) asked.push(m[1]); });
  const square = (code: string, x0: number, y0: number) => ({
    type: 'Feature', properties: { code, name: code },
    geometry: { type: 'MultiPolygon', coordinates: [[[[x0, y0], [x0 + 2, y0], [x0 + 2, y0 + 2], [x0, y0 + 2], [x0, y0]]]] },
  });
  const row = (code: string, ru: string, level: number) => ({
    code, en: ru, ru, population: 1000, level, reasons: [], volcanoes: [], tsunami_max: null,
  });
  const regional = {
    generated_at: '2026-12-10T00:00:00+00:00', model_version: 'test',
    countries: { JPN: {
      level_median: 1, level_max: 2, max_regions: [{ code: 'JPN-2', en: 'Okinawa', ru: 'Окинава' }], max_population_share: 0.1,
      population_known: true, regions: [row('JPN-1', 'Токио', 1), row('JPN-2', 'Окинава', 2)], hazards: {},
    } },
  };
  await page.route('**/data/regional/JPN.json', (route) => route.fulfill({ body: JSON.stringify(regional), contentType: 'application/json' }));
  await page.route('**/data/regions/JPN.json', (route) => route.fulfill({
    body: JSON.stringify({ type: 'FeatureCollection', features: [square('JPN-1', 139, 35), square('JPN-2', 127, 26)] }), contentType: 'application/json',
  }));
  await page.route('**/data/regional.json', (route) => route.fulfill({ status: 500, body: '' }));

  await page.setViewportSize({ width: 1440, height: 1000 });
  // The map with a country open in the panel over it.
  await page.goto('/#overview/JPN');
  await expect(page.locator('#map path.country').first()).toBeVisible();
  await expect(page.locator('.brief-verdicts')).toBeVisible();
  await page.waitForTimeout(300);
  // The home page: no accuracy files, no migration/trade links, no regional data.
  for (const name of ['links.json', 'backtest.json', 'accuracy.json', 'backtest-real.json', 'backtest_base.json', 'backtest_holdout.json', 'trained.json']) {
    expect(asked, name).not.toContain(name);
  }
  expect(asked.some((x) => x.startsWith('regional'))).toBe(false);

  await page.goto('/#country/JPN');
  await page.reload();
  await expect(page.locator('#regional .regional-summary')).toContainText('Окинава');
  await expect(page.locator('#regional svg path.region.d-2')).toHaveCount(1);
  expect(asked).toContain('regional/JPN.json');
  expect(asked).not.toContain('regional.json');
  expect(asked).toContain('links.json');

  // A text page does not need the world map code: it renders without it.
  await page.goto('/#method');
  await expect(page.locator('main h1')).toBeVisible();
  expect(errors).toEqual([]);
});
