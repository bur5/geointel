// The design of 24 December 2026 (docs/design/direction-2026-12-24.md): the parts that carry meaning.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FILES = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');

/** The fixture's countries with a danger level each: three at level 1, two at 2, one at 4. */
const LEVELS = [1, 1, 1, 2, 2, 4];
const withLevels = () => {
  const signals = JSON.parse(read('signals'));
  Object.keys(signals.countries).slice(0, LEVELS.length).forEach((iso, i) => {
    signals.countries[iso].danger = { level: LEVELS[i], model_level: LEVELS[i], drivers: [], ministries: [], ministry_median: null, raised_by_ministries: false,
      divergence: null, foreigners: [], trend: { direction: 'flat', ratio: 1, risk: null } };
  });
  return JSON.stringify(signals);
};

test.beforeEach(async ({ page }) => {
  for (const name of FILES) {
    const body = name === 'signals' ? withLevels() : read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

test('world scale: true counts, widths by share, a level filters the map', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const level = (l: number) => page.locator(`[data-level-only="${l}"]`);
  await expect(level(1).locator('.lg-num')).toHaveText('3 страны');
  await expect(level(2).locator('.lg-num')).toHaveText('2 страны');
  await expect(level(4).locator('.lg-num')).toHaveText('1 страна');
  // Missing data are named as a gap, not counted as zero.
  await expect(page.locator('.legend-more')).toContainText('не ноль, а пробел');
  const width = async (l: number) => (await level(l).boundingBox())!.width;
  expect(await width(1) / await width(4)).toBeGreaterThan(2.5);
  // The filter: a real button, on and off, only one level at a time.
  await level(4).click();
  await expect(level(4)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#map')).toHaveAttribute('data-only', '4');
  await level(2).focus();
  await page.keyboard.press('Enter');
  await expect(level(4)).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('#map')).toHaveAttribute('data-only', '2');
  await level(2).click();
  await expect(page.locator('#map')).not.toHaveAttribute('data-only', /./);
  // From another map the scale leads back to the danger levels.
  await page.locator('[data-picker-toggle]').click();
  await page.locator('[data-pick="major_earthquake"]').click();
  await expect(page.locator('#map')).not.toHaveAttribute('data-only', /./);
  await level(4).click();
  await expect(page.locator('#map path.country.d-4')).toHaveCount(1);
  await expect(page.locator('#map')).toHaveAttribute('data-only', '4');
});

test('first visit: the home page shows what the last data update changed', async ({ page }) => {
  await page.goto('/');
  const aside = page.locator('.changes-aside');
  await expect(aside.getByRole('heading')).toHaveText('Что изменилось');
  await expect(aside).toContainText('с прошлого обновления данных');
  const change = JSON.parse(read('risk')).changes[0];
  await expect(aside.locator('.data-changes li')).toHaveCount(1);
  await aside.locator('.data-changes a').click();
  await expect(page).toHaveURL(new RegExp(`#country/${change.iso3}$`));
});

test('phones: one menu button holds every page, themes and language; Escape closes it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const toggle = page.locator('[data-nav-toggle]');
  await expect(page.locator('.main-nav')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  for (const page_ of ['overview', 'country', 'accuracy', 'method', 'changes', 'scenarios', 'signals', 'migration', 'lenses', 'assistant']) {
    await expect(page.locator(`.main-nav a[href="#${page_}"]`)).toBeVisible();
  }
  await page.locator('[data-theme-set="dark"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('.main-nav')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.main-nav')).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.locator('.main-nav a[href="#changes"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Что изменилось');
  await expect(page.locator('.main-nav')).toBeHidden();
  // iPhones zoom the whole page in when a field's text is smaller than 16 px.
  await page.goto('/#country/USA');
  for (const field of ['#country-search', '[data-field="country"]']) await expect(page.locator(field), field).toHaveCSS('font-size', '16px');
});

test('country page: the second menu line stays in view and marks the section being read', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#country/USA');
  await expect(page.locator('#hazards .loading-inline')).toHaveCount(0);
  const nav = page.locator('.section-nav');
  await page.locator('#all-risks').evaluate((e) => window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - 110, behavior: 'instant' }));
  await expect(nav.locator('[data-jump="all-risks"]')).toHaveAttribute('aria-current', 'location');
  await expect(nav.locator('[aria-current]')).toHaveCount(1);
  expect(Math.round((await nav.boundingBox())!.y)).toBe(56);
});

test('scenarios: the list keeps focus; on a phone the chosen one comes into view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#scenarios');
  await page.locator('[data-scenario="china_taiwan"]').click();
  await expect(page.locator('#scenario-detail h2')).toBeInViewport();
  await expect(page.locator('[data-scenario="china_taiwan"]')).toBeFocused();
});

test('a finger on the whole-world map scrolls the page, on a zoomed map it moves the map', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(page.locator('#map path.country').first()).toBeVisible();
  const map = page.locator('#map > svg');
  await expect(map).toHaveCSS('touch-action', 'pan-y');
  await page.locator('[data-map="in"]').click();
  await expect(map).toHaveCSS('touch-action', 'none');
  await page.locator('[data-map="reset"]').click();
  await expect(map).toHaveCSS('touch-action', 'pan-y');
});
