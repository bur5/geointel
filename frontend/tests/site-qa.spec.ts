// Findings of the site walk-through of 24 December 2026 (docs/audit/site-2026-12-24.md).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { searchCountries } from '../src/ui';
import { ALIASES } from '../src/aliases';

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
  await page.locator('#country-search').fill('америка');
  await expect(page.locator('[role=option]').first()).toContainText('США');
});
