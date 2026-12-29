// The risk colours, whatever design sets them: neighbouring steps must stay apart for people with any
// kind of colour blindness, in every theme and on a black-and-white printer. Reads the colours the page
// really uses, so a new design is checked by running this file: npx playwright test tests/colors.spec.ts
import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { contrast, distance, grey, luminance, over, parse, SIGHT } from './colour-math';

const LEVELS = ['--d1', '--d2', '--d3', '--d4', '--d5'];
const RAMP = ['--r-minimal', '--r-low', '--r-elevated', '--r-high', '--r-critical'];
const NEXT = [[0, 1], [1, 2], [2, 3], [3, 4]];

/** Colours as the browser resolves them inside the map card. */
const colours = (page: Page, names: string[]) => page.evaluate((list) => {
  const card = document.createElement('div');
  card.className = 'map-card';
  const probe = document.createElement('i');
  card.append(probe);
  document.body.append(card);
  const res = list.map((n) => { probe.style.color = ''; probe.style.color = `var(${n})`; return getComputedStyle(probe).color; });
  card.remove();
  return res;
}, names).then((list) => list.map(parse));

for (const theme of ['light', 'dark', 'newyear']) {
  test(`${theme}: risk colours stay apart for every kind of sight`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem('geointel.theme', t), theme);
    await page.goto('/');
    for (const [name, scale] of [['levels', LEVELS], ['probability', RAMP]] as const) {
      const steps = await colours(page, [...scale]);
      for (const [sight, matrix] of Object.entries(SIGHT)) for (const [i, j] of NEXT) {
        expect(distance(steps[i], steps[j], matrix), `${name} ${i + 1}–${j + 1}, ${sight}`).toBeGreaterThanOrEqual(8);
      }
      // The order can be read from lightness alone.
      const light = steps.map(luminance), rising = light[4] > light[0];
      for (const [i, j] of NEXT) expect(rising ? light[j] > light[i] : light[j] < light[i], `${name}: ${i + 1} before ${j + 1}`).toBe(true);
    }
    const [border, water, ...levels] = await colours(page, ['--map-border', '--map-water', ...LEVELS]);
    // Countries reach level 4; 5 is only for regions.
    levels.slice(0, 4).forEach((c, i) => expect(contrast(over(border, c), c), `border on level ${i + 1}`).toBeGreaterThanOrEqual(2));
    levels.forEach((c, i) => expect(contrast(c, water), `level ${i + 1} against the sea`).toBeGreaterThanOrEqual(1.15));
    const inks = await colours(page, LEVELS.map((n) => `${n}-ink`));
    levels.forEach((c, i) => expect(contrast(c, inks[i]), `figure on tile ${i + 1}`).toBeGreaterThanOrEqual(4.5));
  });
}

test('print: levels differ on a black-and-white printer, from any theme', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('geointel.theme', 'dark'));
  await page.goto('/');
  await page.emulateMedia({ media: 'print' });
  const steps = (await colours(page, LEVELS)).map(grey);
  for (const [i, j] of NEXT) expect(distance(steps[i], steps[j]), `${i + 1}–${j + 1}`).toBeGreaterThanOrEqual(12);
  const [water] = await colours(page, ['--map-water']);
  expect(luminance(water)).toBeGreaterThan(0.95);
});
