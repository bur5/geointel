// The home page as a workspace (docs/design/command-2026-12-24.md): the map stays, everything else opens over it.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const FILES = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const LEVELS: Record<string, number> = { UKR: 4, SDN: 4, MLI: 4, RUS: 3, USA: 2, DEU: 1, JPN: 1 }; // Kosovo has none
const danger = (level: number) => ({
  level, model_level: level, drivers: [{ risk: 'internal_armed_conflict', class: 'A', level, active: level > 2, intensity: 1 }],
  ministries: [], ministry_median: null, raised_by_ministries: false, divergence: null, foreigners: [],
  trend: { direction: level === 3 ? 'up' : 'flat', ratio: level === 3 ? 1.7 : 1, risk: level === 3 ? 'internal_armed_conflict' : null },
  travel: { level, ministries: 2, updated: '2026-12-01', status: 'ok' }, map_level: level, map_by: 'model',
});

async function serve(page: Page, change?: (risk: Json) => void) {
  const risk = JSON.parse(read('risk')) as Json;
  change?.(risk);
  const signals = JSON.parse(read('signals')) as Json;
  for (const [iso, level] of Object.entries(LEVELS)) signals.countries[iso].danger = danger(level);
  for (const name of FILES) {
    const body = name === 'risk' ? JSON.stringify(risk) : name === 'signals' ? JSON.stringify(signals) : read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
}
const panel = (page: Page) => page.locator('#country-panel');
const row = (page: Page, iso: string) => page.locator(`.ws-side .rows [data-iso="${iso}"]`);

test('a country opens over the map: address, Back, Escape, focus', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(row(page, 'SDN')).toBeVisible();
  await expect(panel(page)).toHaveAttribute('data-open', '');
  // The same map all the way through: its view must not be lost when a country opens.
  await page.locator('#map > svg').evaluate((svg) => svg.setAttribute('data-kept', 'yes'));
  await row(page, 'SDN').click();
  await expect(page).toHaveURL(/#overview\/SDN$/);
  await expect(panel(page).locator('h2')).toHaveText('Судан');
  await expect(panel(page).locator('h2')).toBeFocused();
  await expect(panel(page)).toContainText('Почему уровень 4');
  await expect(page.locator('#map .country.selected')).toHaveAttribute('data-country', '729');
  await expect(row(page, 'SDN')).toHaveAttribute('aria-current', 'true');
  await page.locator('#map [data-country="840"]').dispatchEvent('click');
  await expect(page).toHaveURL(/#overview\/USA$/);
  await expect(panel(page).locator('h2')).toHaveText('США');
  await page.goBack();
  await expect(panel(page).locator('h2')).toHaveText('Судан');
  await page.goBack();
  await expect(panel(page)).toHaveAttribute('data-open', '');
  await page.goForward();
  await expect(panel(page).locator('h2')).toHaveText('Судан');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveAttribute('data-open', '');
  await expect(row(page, 'SDN')).toBeFocused();
  await expect(page.locator('#map > svg')).toHaveAttribute('data-kept', 'yes');
  // A link to an open country works on its own, and the full page is one press away.
  await page.goto('about:blank');
  await page.goto('/#overview/UKR');
  await expect(panel(page).locator('h2')).toHaveText('Украина');
  await panel(page).getByRole('link', { name: 'Открыть страну полностью' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Украина');
  expect(errors).toEqual([]);
});

test('quick search: Ctrl+K and "/", countries, sections, Escape', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(row(page, 'JPN')).toBeVisible();
  const box = page.locator('dialog.palette');
  await page.keyboard.press('Control+k');
  await expect(page.locator('#country-search')).toBeFocused();
  await page.keyboard.type('яп');
  await expect(box.locator('[role=option][aria-selected=true]')).toContainText('Япония');
  await page.keyboard.press('Enter');
  await expect(box).toBeHidden();
  await expect(page).toHaveURL(/#overview\/JPN$/);
  await page.keyboard.press('Control+k');
  await page.keyboard.type('точн');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#accuracy$/);
  await page.keyboard.press('/');
  await expect(box).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(box).toBeHidden();
});

test('the map holds every country; a missing level is hatched and said in words; colour is not the only sign', async ({ page }) => {
  await serve(page, (risk) => {
    const base = risk.countries.find((c: Json) => c.iso3 === 'DEU');
    risk.countries.push({ ...base, iso3: 'MLT', iso2: 'MT', numeric: '470', name: 'Malta' }, { ...base, iso3: 'TUV', iso2: 'TV', numeric: '798', name: 'Tuvalu' });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(row(page, 'UKR')).toBeVisible();
  // The atlas has no shape for the smallest states: they are dots.
  for (const id of ['470', '798']) await expect(page.locator(`#map .country-dot[data-country="${id}"]`)).toBeVisible();
  const isos = await page.evaluate(() => [...document.querySelectorAll('#map [data-country]')].filter((n) => /\b(d-\d|nodata)\b/.test(n.getAttribute('class') ?? '')).length);
  expect(isos).toBe(10);
  await expect(page.locator('#map .country[data-country="name:Kosovo"]')).toHaveClass(/nodata/);
  await expect(page.locator('#map .labels')).toContainText('Россия3');
  await page.goto('/#overview/XKX');
  await expect(panel(page)).toContainText('Уровень опасности для этой страны пока не рассчитан');
  await expect(panel(page)).not.toContainText('Почему уровень');
  await expect(page.locator('.ws-dock')).toContainText('не ноль, а пробел');
});

test('names on the map: with the level, and still there when most of the country is out of sight', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#overview/UKR');
  await expect(panel(page).locator('h2')).toHaveText('Украина');
  // Close to Ukraine the middle of Russia is far beyond the edge; its name moves into the part in view.
  for (const name of ['Украина4', 'Россия3', 'Германия1']) await expect(page.locator('#map .labels')).toContainText(name);
  await expect(page.locator('.ws-dock')).toContainText('Цифра после названия страны — её уровень');
  // A scenario map always names the parties.
  await page.goto('/#scenarios/russia_nato');
  await expect(page.locator('#scenario-map .labels')).toContainText('Россия');
});

test('Crimea: its own shape in the colours of both sides, dashed borders, no estimate, and a note', async ({ page }) => {
  await serve(page); // Ukraine 4, Russia 3
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/#overview/UKR');
  await expect(panel(page).locator('h2')).toHaveText('Украина');
  const crimea = page.locator('#map [data-country="name:Crimea"]');
  await expect(crimea).toHaveCount(1);
  expect(await crimea.evaluate((el) => getComputedStyle(el).fill)).toContain('#shared-Crimea');
  await expect(page.locator('#shared-Crimea rect').nth(0)).toHaveClass(/\bd-4\b/);
  await expect(page.locator('#shared-Crimea rect').nth(1)).toHaveClass(/\bd-3\b/);
  expect((await page.locator('#map .disputed').getAttribute('d'))!.length).toBeGreaterThan(100);
  await expect(page.locator('.ws-dock')).toContainText('это не позиция GeoIntel');
  // A tap explains it and does not leave the country that is open.
  const at = (await crimea.boundingBox())!;
  await crimea.dispatchEvent('click', { clientX: at.x + at.width / 2, clientY: at.y + at.height / 2 });
  await expect(page.locator('#map .tooltip')).toContainText('Крым');
  await expect(page.locator('#map .tooltip')).toContainText('Статус оспаривается, отдельной оценки нет');
  await expect(page).toHaveURL(/#overview\/UKR$/);
  // The same on a scenario map, in the colours of the roles.
  await page.goto('/#scenarios/russia_nato');
  await expect(page.locator('#shared-Crimea rect').nth(1)).toHaveClass(/role-party/);
  await expect(page.locator('.scenario-figure .borders-note')).toContainText('это не позиция GeoIntel');
});

test('the map as a table says the same as the tooltips, for every country', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(row(page, 'UKR')).toBeVisible();
  const table = page.locator('#home-table');
  await expect(table.locator('tbody tr')).toHaveCount(0); // costs nothing until it is opened
  await table.locator('summary').click();
  await expect(table.locator('tbody tr')).toHaveCount(8);
  await expect(table.locator('tbody tr', { hasText: 'Судан' })).toContainText('4 — Очень высокий');
  await expect(table.locator('tbody tr', { hasText: 'Косово' })).toContainText('Нет данных');
  await page.locator('[data-picker-toggle]').click();
  await page.locator('[data-pick="internal_armed_conflict"]').click();
  await expect(table.locator('tbody tr', { hasText: 'Япония' })).toContainText(/\d+(,\d+)?% \(.+ – .+%\)/);
  await table.getByRole('button', { name: 'Япония' }).click();
  await expect(page).toHaveURL(/#overview\/JPN$/);
});

test('zoom buttons work after the tools have been redrawn', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.ws-side .rows .row')).toHaveCount(7);
  const scale = () => page.locator('#map .lands').evaluate((g) => Number(/scale\(([\d.]+)/.exec(g.getAttribute('transform') ?? '')?.[1]));
  const start = await scale();
  await page.locator('.ws-dock [data-level="4"]').click(); // redraws the tools
  await page.getByRole('button', { name: 'Приблизить' }).click();
  await expect.poll(scale).toBeGreaterThan(start * 1.5);
  await page.getByRole('button', { name: 'Отдалить' }).click();
  await expect.poll(scale).toBeLessThan(start * 1.05);
  await page.getByRole('button', { name: 'Приблизить' }).click();
  await expect.poll(scale).toBeGreaterThan(start * 1.5);
  await page.getByRole('button', { name: 'Показать весь мир' }).click();
  await expect.poll(scale).toBeLessThan(start * 1.05);
});

test('the scale filters the list and the map together', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  await expect(page.locator('.ws-side .rows .row')).toHaveCount(7);
  const four = page.locator('.ws-dock [data-level="4"]');
  await four.click();
  await expect(four).toHaveAttribute('aria-pressed', 'true');
  await expect(four).toBeFocused();
  await expect(page.locator('.ws-side .rows .row')).toHaveCount(3);
  await expect(page.locator('#map [data-country="276"]')).toHaveClass(/\boff\b/);
  await expect(page.locator('#map [data-country="804"]')).not.toHaveClass(/\boff\b/);
  await four.click();
  await expect(page.locator('.ws-side .rows .row')).toHaveCount(7);
  await page.locator('[data-filter="worse"]').click();
  await expect(page.locator('.ws-side .rows .row')).toHaveCount(1);
  await expect(page.locator('.ws-side .rows .row')).toContainText('×1,7');
});

test('changes: the same move in many countries is one line, and no country is lost', async ({ page }) => {
  await serve(page, (risk) => {
    const move = (iso3: string, from: number, to: number) => ({ iso3, event_type: 'drought', kind: 'probability_change', horizon: '1y', from, to, delta: to - from });
    risk.changes = [...risk.countries.map((c: Json) => move(c.iso3, 0.02, 0.05)), move('SDN', 0.1, 0.3)];
  });
  await page.goto('/#changes');
  const lines = page.locator('.changes li');
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText('+3,0 п.п.');
  for (const iso of [...Object.keys(LEVELS), 'XKX']) await expect(lines.first().locator(`[data-select="${iso}"]`)).toHaveCount(1);
  await expect(lines.nth(1).locator('[data-select]')).toHaveCount(1);
});

test('phones: the sheet, the bar under the thumb, a country and back', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(row(page, 'UKR')).toBeVisible();
  const bar = (await page.locator('.tabbar').boundingBox())!;
  expect(Math.round(bar.y + bar.height)).toBe(844);
  for (const item of await page.locator('.tabbar > *').all()) expect((await item.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // The handle makes the map taller and brings the sheet back.
  const tall = () => page.locator('.ws-map').evaluate((el) => (el as HTMLElement).offsetHeight);
  const rest = await tall();
  await page.locator('.sheet-grab').click();
  await expect.poll(tall).toBeGreaterThan(rest + 100);
  await page.locator('.sheet-grab').click();
  await expect.poll(tall).toBe(rest);
  // Dragging does the same: down for a larger map, up to slide the sheet over it.
  const drag = async (dy: number) => {
    const grab = (await page.locator('.sheet-grab').boundingBox())!;
    const [x, y] = [grab.x + grab.width / 2, grab.y + grab.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy / 2, { steps: 4 });
    await page.mouse.move(x, y + dy, { steps: 4 });
    await page.mouse.up();
  };
  await drag(180);
  await expect.poll(tall).toBeGreaterThan(rest + 100);
  await drag(-190);
  await expect.poll(tall).toBe(rest);
  // Calm countries are folded, not left out.
  await expect(row(page, 'DEU')).toBeHidden();
  await page.locator('[data-level-fold="1"] > summary').click();
  await expect(row(page, 'DEU')).toBeVisible();
  await row(page, 'UKR').click();
  await expect(page).toHaveURL(/#overview\/UKR$/);
  await expect(panel(page).locator('h2')).toBeInViewport();
  await expect(page.locator('.ws-side')).toBeHidden();
  await page.getByRole('button', { name: 'К списку' }).click();
  await expect(row(page, 'UKR')).toBeVisible();
  await page.locator('.tabbar [data-menu]').click();
  await expect(page.locator('dialog.menu-sheet nav a')).toHaveCount(9);
  await page.locator('dialog.menu-sheet a[href="#accuracy"]').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Насколько нам можно верить');
  await expect(page.locator('dialog.menu-sheet')).toBeHidden();
});

test('dark is the main theme whatever the system says; a chosen theme is kept', async ({ page }) => {
  await serve(page);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.locator('.view-menu summary').click();
  await page.locator('[data-theme-set="light"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a page opens from its top even while the last one is still scrolling', async ({ page }) => {
  await serve(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#country/UKR');
  for (const wait of [0, 120, 250]) {
    await page.locator('.section-nav [data-jump="country-migration"]').click();
    await page.waitForTimeout(wait);
    await page.evaluate(() => { location.hash = '#overview'; });
    await expect(page.locator('main.ws')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => Math.round(window.scrollY)), `left after ${wait} ms`).toBe(0);
    await page.goBack();
    await expect(page.locator('.section-nav')).toBeVisible();
  }
});
