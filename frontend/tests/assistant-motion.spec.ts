import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const read = (name: string) => readFileSync(new URL(`./fixture-${name}.json`, import.meta.url), 'utf8');
const files = ['risk', 'hazards', 'scenarios', 'links', 'signals', 'backtest', 'accuracy'] as const;
const shots = process.env.GEOINTEL_SCREENSHOTS;
const shoot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png` });
};
const sent: { question: string; context: Record<string, unknown> }[] = [];

test.beforeEach(async ({ page }) => {
  for (const name of files) {
    const body = read(name);
    await page.route(`**/data/${name}.json`, (route) => route.fulfill({ body, contentType: 'application/json' }));
  }
  sent.length = 0;
  // The assistant server is never called from tests: a fixed answer stands in for it.
  await page.route('**/geointel-assistant.futureshsoutreach.workers.dev/**', (route) => {
    if (route.request().method() === 'POST') sent.push(JSON.parse(route.request().postData() ?? '{}'));
    return route.fulfill({ body: JSON.stringify({ answer: 'Тестовый ответ.' }), contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' } });
  });
});

const launcher = (page: Page) => page.getByRole('button', { name: 'Спросить ИИ', exact: true });
const panel = (page: Page) => page.locator('#ai-panel');
// Running CSS animations (keyframes), not one-off colour transitions.
const running = (page: Page, inside = '') => page.evaluate((sel) => document.getAnimations()
  .filter((a) => a instanceof CSSAnimation && (!sel || !!((a.effect as KeyframeEffect | null)?.target as Element | null)?.closest(sel))).length, inside);
const noSideScroll = async (page: Page, label: string) => {
  const [scroll, client] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scroll, label).toBeLessThanOrEqual(client + 1);
};

test('AI chat: launcher on every page, keyboard, context, old route', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(launcher(page)).toBeVisible();
  await expect(panel(page)).toBeHidden();

  // Keyboard: Enter opens, focus moves into the panel, Esc closes and returns focus.
  await launcher(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeVisible();
  await expect(launcher(page)).toHaveAttribute('aria-expanded', 'true');
  expect(await page.evaluate(() => !!document.activeElement?.closest('#ai-panel'))).toBe(true);
  await expect(panel(page).locator('.ai-context')).toContainText('Общие вопросы');
  await page.keyboard.type('Где опаснее всего?');
  await page.keyboard.press('Enter');
  await expect(panel(page).locator('.chat-msg.assistant')).toHaveText(/Тестовый ответ/);
  // Outside a country page only the general summary is sent (no per-country probabilities).
  expect(sent[0].question).toBe('Где опаснее всего?');
  expect(sent[0].context.scope).toMatch(/general/);
  expect(sent[0].context.probabilities).toBeUndefined();
  await shoot(page, 'assistant-home-open');
  await page.keyboard.press('Escape');
  await expect(panel(page)).toBeHidden();
  await expect(launcher(page)).toBeFocused();

  // Country page: the launcher is there too; the header names the country; the conversation is kept.
  await page.goto('/#country');
  await page.locator('[data-field="country"]').selectOption('SDN');
  await expect(launcher(page)).toBeVisible();
  await page.getByRole('button', { name: 'Спросить ИИ об этой стране' }).click();
  await expect(panel(page)).toBeVisible();
  const name = (await page.locator('.country-title h1').textContent())!.trim();
  await expect(panel(page).locator('.ai-context')).toHaveText(`О стране: ${name}`);
  await expect(panel(page).locator('.chat-msg.user')).toHaveText(/Где опаснее всего\?/);
  await panel(page).locator('textarea').fill('Что значит уровень?');
  await panel(page).getByRole('button', { name: 'Спросить', exact: true }).click();
  await expect(panel(page).locator('.chat-msg.assistant')).toHaveCount(2);
  expect(sent[1].context.country).toBe(name);
  expect(sent[1].context.probabilities).toBeDefined();
  await shoot(page, 'assistant-country-open');
  await panel(page).getByRole('button', { name: 'Закрыть чат' }).click();
  await expect(panel(page)).toBeHidden();

  // English labels; the old page address opens the chat.
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('button', { name: 'Ask AI', exact: true })).toBeVisible();
  await page.goto('/#assistant');
  await expect(panel(page).locator('textarea')).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test('AI chat on a phone: full screen, closes, no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  for (const hash of ['#overview', '#country']) {
    await page.goto('/' + hash);
    await expect(launcher(page)).toBeVisible();
    await noSideScroll(page, hash + ' closed');
    await launcher(page).click();
    await expect(panel(page)).toBeVisible();
    await expect.poll(async () => (await panel(page).boundingBox())!.width).toBeGreaterThanOrEqual(359);
    await noSideScroll(page, hash + ' open');
    await shoot(page, `assistant-phone-${hash.slice(1)}`);
    await panel(page).getByRole('button', { name: 'Закрыть чат' }).click();
    await expect(panel(page)).toBeHidden();
    await expect(launcher(page)).toBeFocused();
  }
});

test('animations: switch, New Year decorations, reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const view = page.locator('.view-menu summary');
  await view.click();
  await page.locator('[data-theme-set="newyear"]').click();
  await expect(page.locator('html')).toHaveAttribute('data-anim', 'on');
  await expect(page.locator('.garland')).toBeVisible();
  expect(await running(page)).toBeGreaterThan(0);
  // The map itself never animates.
  expect(await running(page, '#map')).toBe(0);
  // The switch turns everything off and is remembered.
  await page.getByRole('button', { name: 'Анимации: вкл' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-anim', 'off');
  await expect(page.getByRole('button', { name: 'Анимации: выкл' })).toHaveAttribute('aria-pressed', 'false');
  expect(await running(page)).toBe(0);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-anim', 'off');
  await view.click();
  await page.getByRole('button', { name: 'Анимации: выкл' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-anim', 'on');

  // System "reduce motion": nothing moves in any theme, the switch says so.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const theme of ['newyear', 'dark', 'light']) {
    await page.evaluate((t) => localStorage.setItem('geointel.theme', t), theme);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-anim', 'off');
    await expect(page.locator('[data-anim-toggle]')).toBeDisabled();
    await launcher(page).click();
    await expect(panel(page)).toBeVisible();
    expect(await running(page), theme).toBe(0);
    expect(await page.evaluate(() => document.getAnimations().length), theme).toBe(0);
    await page.keyboard.press('Escape');
  }
});
