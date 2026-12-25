// The interactive map: small countries, zoom, names, tooltip, legend filter, keyboard, table, phone.
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { flatShapes } from '../src/map/flat';

const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
// More countries than the shared fixture has: neighbours for the keyboard and three very small states.
const MORE: [iso3: string, iso2: string, numeric: string, level: number][] = [['POL', 'PL', '616', 2], ['FRA', 'FR', '250', 1], ['ESP', 'ES', '724', 1], ['ITA', 'IT', '380', 1], ['ROU', 'RO', '642', 2],
  ['CHN', 'CN', '156', 2], ['IND', 'IN', '356', 3], ['BRA', 'BR', '076', 3], ['AUS', 'AU', '036', 1], ['CAN', 'CA', '124', 1], ['KAZ', 'KZ', '398', 1], ['EGY', 'EG', '818', 3], ['DZA', 'DZ', '012', 3],
  ['SGP', 'SG', '702', 1], ['MLT', 'MT', '470', 1], ['TUV', 'TV', '798', 1]];
const LEVEL: Record<string, number> = { UKR: 4, RUS: 4, SDN: 4, MLI: 4, DEU: 2, JPN: 1, USA: 2, XKX: 2 };

async function open(page: Page, hash = '#overview') {
  const risk = JSON.parse(read('risk')), signals = JSON.parse(read('signals'));
  const model = risk.countries.find((c: { iso3: string }) => c.iso3 === 'DEU'), signs = signals.countries.DEU;
  for (const [iso3, iso2, numeric] of MORE) { risk.countries.push({ ...model, iso3, iso2, numeric, name: iso3 }); signals.countries[iso3] = structuredClone(signs); }
  const levels = { ...LEVEL, ...Object.fromEntries(MORE.map(([iso3, , , level]) => [iso3, level])) } as Record<string, number>;
  for (const [iso3, level] of Object.entries(levels)) {
    signals.countries[iso3].danger = { level, model_level: level, ministries: [], ministry_median: null, raised_by_ministries: false, divergence: null, foreigners: [],
      drivers: level > 1 ? [{ risk: 'internal_armed_conflict', class: 'A', level, active: level === 4, intensity: 2, p12: 0.04 }] : [],
      trend: { direction: iso3 === 'UKR' ? 'up' : 'flat', ratio: 1 }, travel: { level, ministries: 3, updated: '2026-12-01', status: 'ok' }, map_level: level, map_by: 'model',
      regional: iso3 === 'SDN' ? { median: 3, max: 5, max_regions: [{ code: 'SDN-1', en: 'Darfur', ru: 'Дарфур' }], max_population_share: 0.2 } : undefined };
  }
  const bodies: Record<string, string> = { risk: JSON.stringify(risk), signals: JSON.stringify(signals) };
  for (const name of ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy']) {
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body: bodies[name] ?? read(name), contentType: 'application/json' }));
  }
  await page.goto('/' + hash);
  await expect(page.locator('.map-stage path.country').first()).toBeAttached();
}
const map = (page: Page) => page.locator('#map > svg');
/** How far the map is zoomed in: the scale of the world group against the first one. */
const scale = (page: Page) => page.locator('#map .gi-world').evaluate((g) => Number(/scale\(([\d.]+)\)/.exec(g.getAttribute('transform')!)![1]));
const over = async (page: Page, key: string) => {
  const box = await page.locator(`#map [data-country="${key}"]`).last().evaluate((el) => { const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
  await page.mouse.move(box.x - 3, box.y); await page.mouse.move(box.x, box.y);
  return box;
};
const settled = (page: Page) => page.waitForTimeout(700);

test('regions of a country across the date line stay in one piece', () => {
  const box = (west: number, east: number, low = 60, high = 70) => [[[[west, low], [west, high], [east, high], [east, low], [west, low]]]];
  const spread = (d: string) => { const x = d.match(/[-\d.]+(?=,)/g)!.map(Number); return [Math.min(...x), Math.max(...x)]; };
  // Like Russia: a wide region, and one that the line cuts in two.
  const [wide, both] = flatShapes([box(30, 170), [...box(170, 180), ...box(-180, -170)]], 600, 380, 8);
  expect(spread(wide.d)[0]).toBeCloseTo(8, 0);
  expect(spread(both.d)[1]).toBeCloseTo(592, 0); // the far east is on the right, not on the left edge
  expect(spread(both.d)[0]).toBeGreaterThan(450);
  expect(wide.edge).toBeUndefined();
  expect(both.edge!.match(/M/g)!.length).toBeGreaterThan(2); // the border is not drawn along the cut
  // Like Ukraine: nothing to shift.
  expect(spread(flatShapes([box(22, 44, 46, 52)], 600, 380, 8)[0].d)).toEqual([8, 592]);
});

test('small countries are dots that can be pressed; territories without data are hatched', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  for (const key of ['702', '470', '798']) await expect(page.locator(`#map circle.country[data-country="${key}"]`)).toBeVisible();
  await map(page).scrollIntoViewIfNeeded();
  const singapore = await over(page, '702');
  await expect(page.locator('#map .gi-tip strong')).toHaveText('Сингапур');
  await page.mouse.click(singapore.x, singapore.y);
  await expect(page.locator('#brief-heading')).toHaveText('Сингапур');
  // Greenland has no estimate: a pattern, never a level colour, and the tooltip says so.
  const greenland = page.locator('#map path[data-country="304"]');
  await expect(greenland).toHaveClass(/nodata/);
  expect(await greenland.evaluate((e) => getComputedStyle(e).fill)).toContain('url(');
  await over(page, '304');
  await expect(page.locator('#map .gi-tip')).toContainText('Гренландия');
  await expect(page.locator('#map .gi-tip')).toContainText(/нет данных/i);
  // Crimea takes no side: stripes of both colours and a neutral note.
  await expect(page.locator('#map .gi-shared')).toHaveCount(1);
  expect(await page.locator('#map .gi-disputed').getAttribute('d')).toMatch(/^M.*M/);
});

test('tooltip: level, what sets it, what has changed', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await page.evaluate(() => { const m = JSON.parse(localStorage.getItem('geointel.dangerVisit.v1')!); m.at = '2026-11-01T00:00:00Z'; m.map.UKR = 3; m.levels.UKR = 3; localStorage.setItem('geointel.dangerVisit.v1', JSON.stringify(m)); });
  await page.reload();
  await expect(page.locator('#map path.country.changed')).toHaveCount(1);
  await map(page).scrollIntoViewIfNeeded();
  await over(page, '804');
  const tip = page.locator('#map .gi-tip');
  await expect(tip.locator('.danger-tile')).toHaveText('4');
  await expect(tip).toContainText('Очень высокий');
  await expect(tip).toContainText('идёт война');
  await expect(tip).toContainText('3 → 4');
  await over(page, '729');
  await expect(tip).toContainText('в отдельных регионах до 5');
  // A map of one kind of event: the probability with its range.
  await page.locator('[data-picker-toggle]').click();
  await page.locator('[data-pick="major_earthquake"]').click();
  await map(page).scrollIntoViewIfNeeded(); // the list of events is long and moved the page
  await over(page, '356');
  await expect(tip.locator('.gi-band')).toHaveCount(1);
  await expect(tip.locator('.gi-tip-value')).toContainText('–');
  await expect(tip).toContainText('Надёжность');
});

test('zoom: wheel, buttons, double click; names appear and never overlap; details load only then', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('world-high')) asked.push(r.url()); });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await settled(page);
  expect(asked).toHaveLength(0);
  await expect(page.locator('#map .gi-name.is-shown')).toHaveCount(0);
  await expect(page.locator('#map [data-map="reset"]')).toBeDisabled();
  await map(page).scrollIntoViewIfNeeded();
  const home = await scale(page);
  const box = (await map(page).boundingBox())!;
  const ukraine = await over(page, '804');
  const before = await page.evaluate(() => window.scrollY);
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(20); }
  await settled(page);
  expect(await scale(page)).toBeGreaterThan(home * 3);
  expect(await page.evaluate(() => window.scrollY)).toBe(before); // the map zoomed, the page stood still
  expect(asked.length).toBeGreaterThan(0);
  // What was under the pointer is still there.
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('data-country'), ukraine)).toBe('804');
  const names = page.locator('#map .gi-name.is-shown');
  await expect(names.filter({ hasText: 'Украина' })).toHaveCount(1);
  await expect(names.filter({ hasText: 'Румыния' })).toHaveCount(1);
  const overlaps = await names.evaluateAll((list) => {
    const b = list.map((e) => e.getBoundingClientRect());
    return b.flatMap((p, i) => b.slice(i + 1).filter((q) => p.left < q.right - 1 && p.right > q.left + 1 && p.top < q.bottom - 1 && p.bottom > q.top + 1)).length;
  });
  expect(overlaps).toBe(0);
  // Buttons, double click and the way back to the whole world.
  const zoomed = await scale(page);
  await page.locator('#map [data-map="out"]').click();
  await settled(page);
  expect(await scale(page)).toBeLessThan(zoomed);
  await page.mouse.dblclick(box.x + box.width * 0.45, box.y + box.height * 0.5);
  await settled(page);
  expect(await scale(page)).toBeGreaterThan(zoomed * 0.9);
  await page.locator('#map [data-map="reset"]').click();
  await settled(page);
  expect(await scale(page)).toBeCloseTo(home, 3);
  await expect(page.locator('#map .gi-name.is-shown')).toHaveCount(0);
  // At the world view a turn of the wheel down scrolls the page on.
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(before);
  expect(errors).toEqual([]);
});

test('dragging moves a zoomed map and does not select; the view stays when the page is redrawn', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' }); // every move is finished at once
  await open(page);
  await map(page).scrollIntoViewIfNeeded();
  const chosen = await page.locator('#brief-heading').textContent();
  for (let i = 0; i < 3; i++) await page.locator('#map [data-map="in"]').click();
  const box = (await map(page).boundingBox())!;
  const where = () => page.locator('#map .gi-world').getAttribute('transform');
  await page.waitForTimeout(250);
  const start = await where();
  await page.mouse.move(box.x + 400, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 160, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(250);
  const moved = await where();
  expect(moved).not.toBe(start);
  await expect(page.locator('#brief-heading')).toHaveText(chosen!);
  // Another map in the same place: the picture is rebuilt, the view is not lost.
  await page.locator('[data-picker-toggle]').click();
  await page.locator('[data-pick="view_travel"]').click();
  await expect(page.locator('#map path.country.v-critical').first()).toBeAttached();
  await expect.poll(where).toBe(moved);
});

test('the level switch above the map and the legend steps filter the map and the table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  // The danger map: the scale of the page is its legend and marks the map with data-only.
  const step = page.locator('[data-level-only="4"]');
  await expect(page.locator('.gi-table summary')).toContainText('24');
  await step.click();
  await expect(step).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#map path[data-country="804"]')).not.toHaveClass(/is-off/);
  await expect(page.locator('#map path[data-country="276"]')).toHaveClass(/is-off/);
  await expect(page.locator('#map circle[data-country="702"]')).toHaveClass(/is-off/);
  await page.locator('.gi-table summary').click();
  await expect(page.locator('.gi-table tbody tr')).toHaveCount(4);
  await expect(page.locator('.gi-table tbody tr').first()).toContainText('Очень высокий');
  await step.click();
  await expect(page.locator('#map .is-off')).toHaveCount(0);
  await page.locator('.gi-table tbody button', { hasText: 'Индия' }).click();
  await expect(page.locator('#brief-heading')).toHaveText('Индия');
  // A map of one kind of event: the steps of its own legend.
  await page.locator('[data-picker-toggle]').click();
  await page.locator('[data-pick="major_earthquake"]').click();
  await page.locator('.legend [data-map-step="critical"]').click();
  await expect(page.locator('#map path.country.critical').first()).not.toHaveClass(/is-off/);
  await expect(page.locator('#map path.country.minimal').first()).toHaveClass(/is-off/);
  await page.locator('.gi-legend-all').click();
  await expect(page.locator('#map .is-off')).toHaveCount(0);
  await expect(page.locator('.gi-legend-all')).toBeHidden();
});

test('keyboard: move between countries, hear them, select, zoom', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await open(page);
  await map(page).focus();
  const said = page.locator('#map [role="status"]');
  await page.keyboard.press('ArrowLeft'); // starts at the selected country
  await expect(said).toContainText('Украина. 4 — Очень высокий');
  await page.keyboard.press('ArrowLeft');
  await expect(said).toContainText(/Румыния|Польша/);
  const second = await said.textContent();
  await page.keyboard.press('ArrowLeft');
  await expect(said).not.toHaveText(second!);
  await expect(page.locator('#map .gi-tip')).toBeVisible();
  const name = (await said.textContent())!.split('.')[0];
  await page.keyboard.press('Enter');
  await expect(page.locator('#brief-heading')).toHaveText(name);
  const home = await scale(page);
  await page.keyboard.press('+');
  await settled(page);
  expect(await scale(page)).toBeGreaterThan(home * 1.5);
  const place = () => page.locator('#map .gi-world').getAttribute('transform');
  const before = await place();
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(place).not.toBe(before);
  await page.keyboard.press('0');
  await settled(page);
  expect(await scale(page)).toBeCloseTo(home, 3);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Escape');
  await expect(page.locator('#map .gi-tip')).toBeHidden();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a tap shows the card under the map, two fingers zoom, one finger scrolls the page', async ({ page }) => {
    await open(page);
    await map(page).scrollIntoViewIfNeeded();
    const touch = () => map(page).evaluate((e) => getComputedStyle(e).touchAction);
    expect(await touch()).toBe('pan-y');
    const box = (await map(page).boundingBox())!;
    const india = await page.locator('#map path[data-country="356"]').boundingBox();
    await page.touchscreen.tap(india!.x + india!.width * 0.45, india!.y + india!.height * 0.4);
    const card = page.locator('#map .gi-tip.is-docked');
    await expect(card).toContainText('Индия');
    expect((await card.boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height - 1); // the map stays in sight
    await expect(page.locator('#brief-heading')).toHaveText('Индия');
    // The sea near a small state still finds it.
    const malta = (await page.locator('#map circle[data-country="470"]').boundingBox())!;
    await page.touchscreen.tap(malta.x + malta.width / 2 + 7, malta.y + malta.height / 2 + 7);
    await expect(card).toContainText('Мальта');
    await card.locator('[data-tip="close"]').tap();
    await expect(card).toBeHidden();
    // Pinch.
    const home = await scale(page);
    const cdp = await page.context().newCDPSession(page);
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
    const fingers = (d: number) => [{ x: cx - d, y: cy, id: 0 }, { x: cx + d, y: cy, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(25) });
    for (const d of [40, 60, 80, 100]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await settled(page);
    expect(await scale(page)).toBeGreaterThan(home * 2.5);
    expect(await touch()).toBe('none');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  });

  test('a map that leads to another page first shows the card', async ({ page }) => {
    await open(page, '#signals');
    const stage = page.locator('#signals-map');
    await stage.scrollIntoViewIfNeeded();
    const russia = (await stage.locator('path[data-country="643"]').boundingBox())!;
    await page.touchscreen.tap(russia.x + russia.width / 2, russia.y + russia.height / 2);
    await expect(stage.locator('.gi-tip')).toContainText('Россия');
    await expect(page).toHaveURL(/#signals$/);
    await stage.locator('[data-tip="open"]').tap();
    await expect(page).toHaveURL(/#country\/RUS$/);
  });
});
