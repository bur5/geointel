import assert from 'node:assert/strict';
import test from 'node:test';
import { LIMITS, MAX_BODY, SITE_ORIGIN, assistant, limitsOf, visitorOf } from './assistant.mjs';

const NOW = new Date('2026-12-24T10:00:00Z');
const later = (seconds) => new Date(NOW.getTime() + seconds * 1000);

function kv(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { data, get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); } };
}

function setup(env = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ content: [{ type: 'text', text: 'ответ' }], stop_reason: 'end_turn', usage: {} }));
  };
  const full = { LIMITS: kv(), ANTHROPIC_API_KEY: 'test-key', ...env };
  const memory = new Map();
  const ask = ({ origin = SITE_ORIGIN, ip = '203.0.113.7', body = { question: 'Что в Мексике?' }, now = NOW, method = 'POST', raw } = {}) => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
    if (origin) headers.Origin = origin;
    return assistant(new Request('https://worker.example/', { method, headers, body: method === 'POST' ? raw ?? JSON.stringify(body) : undefined }),
      full, { now, fetchImpl, memory });
  };
  return { ask, calls, env: full, memory };
}

test('a question from the site is answered and counted', async () => {
  const { ask, calls, env } = setup();
  const res = await ask();
  assert.equal(res.status, 200);
  assert.equal((await res.json()).answer, 'ответ');
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), SITE_ORIGIN);
  assert.equal(calls.length, 1);
  assert.equal(env.LIMITS.data.get('all:2026-12-24'), '1');
  assert.ok(![...env.LIMITS.data.keys()].some((k) => k.includes('203.0.113')), 'the address itself is not stored');
});

test('requests that do not come from the site cost nothing', async () => {
  const { ask, calls, env } = setup();
  for (const origin of ['', 'null', 'https://evil.example', 'https://bur5.github.io.evil.example', 'http://bur5.github.io', 'http://localhost:5173']) {
    const res = await ask({ origin });
    assert.equal(res.status, 403, origin || 'no Origin');
    assert.match((await res.json()).answer, /только на сайте/);
  }
  assert.equal(calls.length, 0);
  assert.equal(env.LIMITS.data.size, 0);
  const dev = setup({ ALLOW_LOCALHOST: '1' });
  assert.equal((await dev.ask({ origin: 'http://localhost:5173' })).status, 200);
});

test('one visitor: five questions a minute, then the daily limit, with a clear message', async () => {
  const { ask, calls } = setup();
  for (let i = 0; i < LIMITS.visitorPerMinute; i += 1) assert.equal((await ask()).status, 200);
  const fast = await ask();
  assert.equal(fast.status, 429);
  assert.match((await fast.json()).answer, /Подождите минуту/);
  for (let i = LIMITS.visitorPerMinute; i < LIMITS.visitorPerDay; i += 1) assert.equal((await ask({ now: later(i * 60) })).status, 200, `question ${i + 1}`);
  const full = await ask({ now: later(3600) });
  assert.equal(full.status, 429);
  const payload = await full.json();
  assert.equal(payload.limit, 'visitor');
  assert.match(payload.answer, new RegExp(`${LIMITS.visitorPerDay} вопросов`));
  assert.equal(calls.length, LIMITS.visitorPerDay);
  assert.equal((await ask({ ip: '198.51.100.1', now: later(3600) })).status, 200, 'another visitor is not affected');
  assert.equal((await ask({ now: later(24 * 3600) })).status, 200, 'a new day');
});

test('one daily limit for everybody together', async () => {
  const { ask, calls, env } = setup({ LIMITS: kv({ 'all:2026-12-24': String(LIMITS.allPerDay - 1) }) });
  assert.equal((await ask({ ip: '198.51.100.1' })).status, 200);
  const res = await ask({ ip: '198.51.100.2', body: { question: 'Why?', lang: 'en' } });
  assert.equal(res.status, 429);
  const payload = await res.json();
  assert.equal(payload.limit, 'all');
  assert.match(payload.answer, /daily limit of questions for all visitors/);
  assert.equal(calls.length, 1);
  assert.equal(env.LIMITS.data.get('all:2026-12-24'), String(LIMITS.allPerDay), 'refusals are not counted');
});

test('a store that lags does not let the same instance spend twice', async () => {
  const stale = { get: async () => null, put: async () => {} };
  const { ask, calls } = setup({ LIMITS: stale, LIMIT_ALL_DAY: '3' });
  const codes = [];
  for (let i = 0; i < 5; i += 1) codes.push((await ask({ ip: `198.51.100.${i}` })).status);
  assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  assert.equal(calls.length, 3);
});

test('no counter store, no spending', async () => {
  const broken = { get: async () => { throw new Error('KV'); }, put: async () => {} };
  for (const store of [undefined, broken]) {
    const { ask, calls } = setup({ LIMITS: store });
    const res = await ask();
    assert.equal(res.status, 503);
    assert.match((await res.json()).answer, /временно недоступен/);
    assert.equal(calls.length, 0);
  }
});

test('large and malformed requests are refused before the counters', async () => {
  const { ask, calls, env } = setup();
  assert.equal((await ask({ raw: JSON.stringify({ question: 'x', context: 'я'.repeat(MAX_BODY) }) })).status, 413);
  for (const raw of ['{', 'null', '[]', '"text"']) assert.equal((await ask({ raw })).status, 400, raw);
  assert.equal((await ask({ body: { question: '   ' } })).status, 400);
  assert.equal((await ask({ method: 'PUT', raw: '{}' })).status, 405);
  assert.equal(calls.length, 0);
  assert.equal(env.LIMITS.data.size, 0);
});

test('what is sent to the model is bounded', async () => {
  const { ask, calls } = setup();
  const history = Array.from({ length: 10 }, () => ({ role: 'user', text: 'ы'.repeat(2000) }));
  await ask({ body: { question: 'q'.repeat(3000), context: { a: 'b'.repeat(30000) }, history: [...history, { role: 'system', text: 'x' }] } });
  const { messages } = calls[0].body;
  assert.ok(messages.length <= 7 && messages.every((m) => ['user', 'assistant'].includes(m.role)));
  assert.ok(messages.slice(0, -1).every((m) => m.content.length <= 1500));
  assert.ok(messages.at(-1).content.length < 15000);
});

test('a failed answer is a plain message', async () => {
  const { env } = setup();
  const request = () => new Request('https://w.example/', { method: 'POST', headers: { Origin: SITE_ORIGIN }, body: '{"question":"?"}' });
  for (const fetchImpl of [async () => new Response('{}', { status: 529 }), async () => { throw new Error('network'); }]) {
    const res = await assistant(request(), env, { now: NOW, fetchImpl, memory: new Map() });
    assert.equal(res.status, 502);
    assert.match((await res.json()).answer, /сейчас недоступен/);
  }
});

test('an IPv6 home network is one visitor', () => {
  assert.equal(visitorOf('2001:db8:1:2:aaaa::1'), visitorOf('2001:0db8:0001:0002:ffff:1:2:3'));
  assert.notEqual(visitorOf('2001:db8:1:2::1'), visitorOf('2001:db8:1:3::1'));
  assert.equal(visitorOf('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(visitorOf('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(visitorOf(null), 'unknown');
});

test('the Owner can change the limits with Worker variables', () => {
  assert.deepEqual(limitsOf({}), LIMITS);
  assert.equal(limitsOf({ LIMIT_ALL_DAY: '300' }).allPerDay, 300);
  for (const bad of ['0', '-5', 'много', '1.5', '']) assert.equal(limitsOf({ LIMIT_ALL_DAY: bad }).allPerDay, LIMITS.allPerDay, bad);
});
