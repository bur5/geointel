// Advice invariants (Fable round 7, 3.4): the advice levels the site computes must agree with
// the map colour, must not use hidden numbers and must not condemn a country for a regional
// hazard. Runs in CI on the fixtures and, in the daily site build, on the live data
// (GEOINTEL_LIVE_DATA=1: the data under public/data is used as it is).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

const live = process.env.GEOINTEL_LIVE_DATA === '1';
const files = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'];

interface Advice {
  iso3: string; level: number | null; map_level: number | null;
  travel: number; business: number; relocation: number[];
  relocation_reasons: string[]; travel_reasons: string[]; business_reasons: string[];
}

test.beforeEach(async ({ page }) => {
  if (live) return;
  for (const name of files) {
    const body = readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
});

async function advice(page: import('@playwright/test').Page): Promise<Advice[]> {
  await page.goto('/');
  await page.waitForFunction(() => {
    const f = (window as unknown as { __geointelAdvice?: () => unknown[] }).__geointelAdvice;
    return !!f && f().length > 0;
  });
  return page.evaluate(() => (window as unknown as { __geointelAdvice: () => Advice[] }).__geointelAdvice());
}

test('advice agrees with the map colour', async ({ page }) => {
  const rows = await advice(page);
  const bad = rows.filter((r) => r.map_level !== null && (
    (r.map_level <= 1 && (r.travel > 2 || r.relocation[1] > 2))
    || (r.map_level >= 4 && (r.travel < 3 || r.relocation[1] < 3))));
  expect(bad.map((r) => `${r.iso3}: map ${r.map_level}, travel ${r.travel}, relocation ${r.relocation[1]}`)).toEqual([]);
});

test('advice texts carry no hidden percentages and no country-wide hazards', async ({ page }) => {
  const rows = await advice(page);
  const hidden = /(переворот|экономическ|межгосударственн|coup|economic crisis|interstate)[^.]*\d+([.,]\d+)?\s?%/i;
  const hazard = /(землетрясени|цунами|циклон|наводнени|засух|пожар|earthquake|tsunami|cyclone|flood|drought|wildfire)/i;
  const leaks = rows.flatMap((r) => [...r.relocation_reasons, ...r.travel_reasons, ...r.business_reasons]
    .filter((t) => hidden.test(t)).map((t) => `${r.iso3}: ${t}`));
  expect(leaks).toEqual([]);
  // Relocation reasons set the level; hazards are listed separately, by region.
  const hazards = rows.flatMap((r) => r.relocation_reasons.filter((t) => hazard.test(t)).map((t) => `${r.iso3}: ${t}`));
  expect(hazards).toEqual([]);
});

test('reference countries stay in their expected ranges', async ({ page }) => {
  test.skip(!live, 'live data only: the fixtures hold a few countries');
  const rows = new Map((await advice(page)).map((r) => [r.iso3, r]));
  // Guards against the errors already found, not proof of accuracy; never tune rules to them.
  const expectations: [string, (r: Advice) => boolean, string][] = [
    ['NLD', (r) => r.travel <= 2 && r.relocation[1] <= 2, 'Netherlands calm'],
    ['USA', (r) => r.relocation[1] <= 2, 'USA not condemned for regional hazards'],
    ['JPN', (r) => r.relocation[1] <= 2, 'Japan not condemned for earthquakes'],
    ['CAN', (r) => r.relocation[1] <= 2, 'Canada calm'],
    ['UKR', (r) => r.relocation[1] >= 4 && r.travel >= 4, 'Ukraine at war'],
    ['SDN', (r) => r.relocation[1] >= 4, 'Sudan at war'],
  ];
  const broken = expectations.filter(([iso, ok]) => rows.has(iso) && !ok(rows.get(iso)!)).map(([iso, , why]) => `${iso}: ${why}`);
  expect(broken).toEqual([]);
});
