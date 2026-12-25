// The "business report" look: the conclusions on top are counted from the data, the pages read as
// reports, the phone has a menu of its own and paper gets a report too.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FILES = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
const plain = (s: string | null) => (s ?? '').replace(/[\u00a0\u202f]/g, ' ');

test.beforeEach(async ({ page }) => {
  for (const name of FILES) {
    const body = read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

type Danger = Record<string, unknown> & { map_level: number; map_by: string };
/** The fixture with danger levels: two countries at level 4 (one by the ministries), one at 3, the rest at 1. */
async function withLevels(page: Page, change?: (countries: Record<string, { danger?: Danger }>) => void) {
  const signals = JSON.parse(read('signals'));
  const four: Record<string, string> = { UKR: 'model', SDN: 'ministries' };
  for (const [iso, c] of Object.entries(signals.countries as Record<string, { danger?: Danger }>)) {
    const by = four[iso] ?? 'model', level = four[iso] ? 4 : iso === 'USA' ? 3 : 1;
    c.danger = {
      level: by === 'ministries' ? 3 : level, model_level: level, drivers: [], ministries: [], ministry_median: null, raised_by_ministries: false, divergence: null, foreigners: [],
      trend: iso === 'UKR' ? { direction: 'up', ratio: 2.1, risk: 'internal_armed_conflict' } : { direction: 'flat', ratio: 1, risk: null }, map_level: level, map_by: by,
    };
  }
  change?.(signals.countries);
  await page.route('**/data/signals.json', (route) => route.fulfill({ body: JSON.stringify(signals), contentType: 'application/json' }));
  return Object.values(signals.countries as Record<string, { danger?: Danger }>).filter((c) => c.danger);
}

test('the front page: the conclusion and the table of levels are counted from the data', async ({ page }) => {
  const countries = await withLevels(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('#verdict')).toBeVisible();
  const n = await page.evaluate(() => (window as unknown as { __geointelAdvice: () => { map_level: number | null }[] }).__geointelAdvice().filter((r) => r.map_level === 4).length);
  expect(n).toBeGreaterThan(0);
  expect(plain(await page.locator('#verdict').textContent())).toMatch(new RegExp(`^В ${n} стран`));
  // The rows of the table add up to its total.
  const cells = (await page.locator('.levels tbody td').allTextContents()).map((x) => Number(x.replace(/\D/g, '')));
  const total = Number((await page.locator('.levels tfoot td').textContent())!.replace(/\D/g, ''));
  expect(cells.reduce((a, b) => a + b, 0)).toBe(total);
  expect(total).toBeLessThanOrEqual(countries.length);
  expect(cells[0]).toBe(n);
  // The big figure repeats the conclusion and names the same number of countries, by who set the colour.
  await expect(page.locator('.statement .figure').first()).toHaveText(String(n));
  await expect(page.locator('.register .country-run a')).toHaveCount(n);
});

test('no danger data: the conclusion does not pretend to be a zero', async ({ page }) => {
  await page.route('**/data/signals.json', (route) => route.fulfill({ status: 500, body: '' }));
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Где в мире опасно сейчас');
  await expect(page.locator('#map path.country').first()).toBeVisible();
  await expect(page.locator('#verdict')).toHaveCount(0);
  await expect(page.locator('main')).not.toContainText(/В 0 стран/);
});

test('a country page is a report: the level, what holds it, what can change it, sources', async ({ page }) => {
  await withLevels(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#country/UKR');
  const plate = page.locator('.cover-plate');
  await expect(plate.locator('.plate-figure')).toHaveText('4');
  await expect(plate).toContainText('Очень высокий');
  // The scale names the level for a screen reader too, not by colour alone.
  await expect(plate.locator('.danger-scale .on')).toHaveText('4');
  for (const id of ['change', 'advice', 'all-risks', 'sources']) await expect(page.locator(`#${id}`)).toBeVisible();
  // Every line of the contents leads to a section that exists (names of absent sections are hidden).
  const links = page.locator('.section-nav [data-jump]:not([hidden])');
  expect(await links.count()).toBeGreaterThan(6);
  for (const id of await links.evaluateAll((all) => all.map((a) => a.getAttribute('data-jump')))) await expect(page.locator(`[id="${id}"]`), id!).toHaveCount(1);
});

test('printing opens the reasons and the sources, then folds them back', async ({ page }) => {
  await withLevels(page);
  await page.goto('/#country/UKR');
  await page.evaluate(() => { window.print = () => { (window as unknown as { printed: number }).printed = 1; }; });
  await page.locator('[data-print]').click();
  expect(await page.evaluate(() => (window as unknown as { printed?: number }).printed)).toBe(1);
  const open = () => page.locator('.advice details[open], #sources details[open]').count();
  expect(await open()).toBe(0);
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  expect(await open()).toBeGreaterThan(0);
  await page.emulateMedia({ media: 'print' });
  for (const hidden of ['.topbar', '.footer', '.section-nav', '.cover-actions']) await expect(page.locator(hidden).first()).toBeHidden();
  await expect(page.locator('.cover-plate')).toBeVisible();
  await page.emulateMedia({ media: null });
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  expect(await open()).toBe(0);
});

test('phone menu: opens as a sheet, keeps the focus, closes by Esc and by choosing a page', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const toggle = page.locator('[data-menu-toggle]');
  await expect(page.locator('.main-nav')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.main-nav > a').first()).toBeVisible();
  await expect(page.locator('.nav-more-panel a[href="#scenarios"]')).toBeVisible();
  await expect(page.locator('[data-theme-set="dark"]')).toBeVisible();
  for (let i = 0; i < 30; i++) await page.keyboard.press('Tab');
  expect(await page.evaluate(() => !!document.activeElement?.closest('.topbar'))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await toggle.click();
  await page.locator('.main-nav > a[href="#method"]').click();
  await expect(page).toHaveURL(/#method$/);
  await expect(page.locator('.main-nav')).toBeHidden();
});

test('what changed: equal changes are grouped and nothing is lost', async ({ page }) => {
  const risk = JSON.parse(read('risk'));
  const values: Record<string, number> = {};
  let moved = 0;
  for (const c of risk.countries) for (const [type, r] of Object.entries(c.risks as Record<string, { horizons: Record<string, { p: number }> }>)) for (const [h, x] of Object.entries(r.horizons)) {
    values[`${c.iso3}|${type}|${h}`] = x.p;
    if (type === 'major_earthquake' && h === '10y' && x.p > 0.06) { values[`${c.iso3}|${type}|${h}`] = x.p - 0.05; moved++; }
  }
  expect(moved).toBeGreaterThan(1);
  await page.goto('/');
  await page.evaluate((v) => localStorage.setItem('geointel.lastVisit.v1', JSON.stringify({ generated_at: '2026-11-01T00:00:00Z', values: v })), values);
  await page.goto('/#changes');
  await page.reload();
  const group = page.locator('.change-group', { hasText: 'Сильное землетрясение' }).first();
  await expect(group.locator('h3')).toContainText('10 лет');
  await expect(group.locator('.changes li')).toHaveCount(moved);
});

test('figures and the map appear once: visible without motion and after scrolling with it', async ({ page }) => {
  await withLevels(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-anim', 'on');
  await expect(page.locator('.map-stage.is-veiled')).toHaveCount(0);
  const figure = page.locator('.statement .figure').first();
  await figure.scrollIntoViewIfNeeded();
  await expect(figure).toHaveClass(/is-in/);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await expect(page.locator('#verdict')).toBeVisible();
  expect(await figure.locator('span').first().evaluate((s) => getComputedStyle(s).transform)).toBe('none');
  await expect(page.locator('.map-stage.is-veiled')).toHaveCount(0);
});

test('a chosen scenario comes into view and takes the focus; there is a way back to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#scenarios');
  await page.locator('[data-scenario="china_taiwan"]').click();
  const title = page.locator('#scenario-detail h2');
  await expect(title).toContainText('Тайван');
  await expect(title).toBeInViewport();
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('scenario-detail');
  await page.locator('#scenario-detail [data-jump="scenario-list"]').click();
  await expect(page.locator('.scenario-tabs button').first()).toBeInViewport();
});
