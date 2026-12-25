// Run: node --test worker/morning.test.mjs
// CI runs only this file (.github/workflows/ci.yml); the assistant's tests come with it.
import './assistant.test.mjs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DISPATCH_CRON, LAST_SENT_KEY, morningDigest, planMorning, telegramPayload } from './morning.mjs';

const NOW = new Date('2026-12-10T17:00:00Z');
const digest = (date, extra = {}) => ({ date, text: `<b>GeoIntel, ${date}</b>\n\nпункты`, items: [{ number: 1 }], ...extra });

test("today's digest is sent as is, with the button", () => {
  const plan = planMorning({ digest: digest('2026-12-10'), now: NOW, lastSent: '2026-12-09' });
  assert.equal(plan.kind, 'digest');
  assert.equal(plan.date, '2026-12-10');
  assert.equal(plan.more, '2026-12-10');
  assert.ok(plan.text.startsWith('<b>GeoIntel, 2026-12-10'));
  const payload = telegramPayload('42', plan);
  assert.equal(payload.reply_markup.inline_keyboard[0][0].callback_data, 'more:2026-12-10');
});

test("yesterday's digest that arrived after yesterday's send is sent once, with a note", () => {
  const plan = planMorning({
    digest: digest('2026-12-09', { generated_at: '2026-12-09T17:30:00+00:00' }),
    now: NOW,
    lastSent: '2026-12-08',
  });
  assert.equal(plan.kind, 'digest');
  assert.match(plan.text, /Сегодняшний расчёт ещё не готов/);
});

test('a digest already sent is not sent again', () => {
  const plan = planMorning({ digest: digest('2026-12-10'), now: NOW, lastSent: '2026-12-10' });
  assert.equal(plan.kind, 'note');
  assert.match(plan.text, /Данные не обновились/);
  assert.equal(plan.more, null);
});

test('a digest older than 36 hours gives a short note', () => {
  const plan = planMorning({
    digest: digest('2026-12-08', { generated_at: '2026-12-08T13:40:00Z' }),
    now: NOW,
    lastSent: '2026-12-07',
  });
  assert.equal(plan.kind, 'note');
  assert.match(plan.text, /больше 36 часов/);
  // Without generated_at the end of the digest's day counts: two days old is stale too.
  assert.equal(planMorning({ digest: digest('2026-12-08'), now: NOW, lastSent: null }).kind, 'note');
  assert.equal(planMorning({ digest: digest('2026-12-09'), now: NOW, lastSent: null }).kind, 'digest');
});

test('no digest at all gives a note', () => {
  assert.equal(planMorning({ digest: null, now: NOW, lastSent: null }).kind, 'note');
  assert.equal(planMorning({ digest: { date: 'x', text: 'y' }, now: NOW, lastSent: null }).kind, 'note');
});

function kv() {
  const store = new Map();
  return { store, get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); } };
}

function fakeFetch(answers) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url: String(url), body: init && init.body ? JSON.parse(init.body) : null });
    if (String(url).includes('raw.githubusercontent.com')) {
      return { ok: true, json: async () => digest('2026-12-10', { generated_at: '2026-12-10T10:00:00Z' }) };
    }
    const status = answers.shift() ?? 200;
    return { ok: status === 200, status };
  };
  return { calls, impl };
}

const env = () => ({ TELEGRAM_BOT_TOKEN: 'token', TELEGRAM_CHAT_ID: '42', LIMITS: kv() });

test('the send cron sends once a day and records the digest date', async () => {
  const e = env();
  const f = fakeFetch([200]);
  await morningDigest(e, '0 17 * * *', { now: NOW, fetchImpl: f.impl });
  const sends = f.calls.filter((c) => c.url.includes('sendMessage'));
  assert.equal(sends.length, 1);
  assert.equal(sends[0].body.chat_id, '42');
  assert.equal(e.LIMITS.store.get(LAST_SENT_KEY), '2026-12-10');
  // A second firing the same day sends nothing.
  await morningDigest(e, '0 17 * * *', { now: NOW, fetchImpl: f.impl });
  assert.equal(f.calls.filter((c) => c.url.includes('sendMessage')).length, 1);
});

test('a formatting error is retried once as plain text', async () => {
  const e = env();
  const f = fakeFetch([400, 200]);
  await morningDigest(e, '0 17 * * *', { now: NOW, fetchImpl: f.impl, pause: async () => {} });
  const sends = f.calls.filter((c) => c.url.includes('sendMessage'));
  assert.equal(sends.length, 2);
  assert.equal(sends[1].body.parse_mode, undefined);
  assert.ok(!sends[1].body.text.includes('<b>'));
});

test('the dispatch cron does not send to Telegram', async () => {
  const f = fakeFetch([]);
  await morningDigest(env(), DISPATCH_CRON, { now: NOW, fetchImpl: f.impl });
  assert.equal(f.calls.length, 0); // no GH_DISPATCH_TOKEN: nothing to do
});
