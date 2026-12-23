// Morning Telegram digest: what to send at the fixed time (pure logic, tested in morning.test.mjs).
//
// One message a day, at the time of the send cron in wrangler.toml (2026-12-10). The daily data
// run publishes latest/digest.json to the risk-data branch whenever GitHub starts it; the Worker
// sends whatever is there at the fixed time:
//  * a digest that was not sent before (today's, or yesterday's if it arrived after yesterday's
//    send, with a note) — so every digest reaches the Owner exactly once;
//  * a short "данные не обновились" note when the digest was already sent or is older than
//    STALE_HOURS — never the same digest twice, never an old digest as if it were new.

export const DIGEST_URL = 'https://raw.githubusercontent.com/bur5/geointel/risk-data/latest/digest.json';
export const SITE_URL = 'https://bur5.github.io/geointel/';
export const DISPATCH_CRON = '0 9 * * *'; // starts the data run (optional GH_DISPATCH_TOKEN)
export const STALE_HOURS = 36;
export const LAST_SENT_KEY = 'digest:last-sent';

function ru(day) {
  const [y, m, d] = String(day).split('-');
  return `${d}.${m}.${y}`;
}

// When the digest was built: its own timestamp, or (older files without one) the end of its day,
// so that a digest is never called stale too early.
export function builtAt(digest) {
  const stamp = Date.parse(digest.generated_at || '');
  if (!Number.isNaN(stamp)) return stamp;
  return Date.parse(`${digest.date}T23:59:59Z`);
}

// digest: parsed latest/digest.json or null; now: Date; lastSent: date (YYYY-MM-DD) of the last
// digest sent, or null. Returns { kind: 'digest' | 'note', text, more, date }.
export function planMorning({ digest, now, lastSent }) {
  const footer = `Сайт: ${SITE_URL}`;
  if (!digest || !digest.text || !/^\d{4}-\d{2}-\d{2}$/.test(String(digest.date || ''))) {
    return {
      kind: 'note',
      text: `<b>GeoIntel</b>\n\nСводка не готова: данные ещё не опубликованы.\n${footer}`,
      more: null,
      date: null,
    };
  }
  const ageHours = (now.getTime() - builtAt(digest)) / 3.6e6;
  if (Number.isNaN(ageHours) || ageHours > STALE_HOURS) {
    return {
      kind: 'note',
      text:
        `<b>GeoIntel</b>\n\nДанные не обновились: последняя сводка — за ${ru(digest.date)}, ` +
        `ей больше ${STALE_HOURS} часов. Ежедневный расчёт, видимо, не запустился или упал ` +
        `(GitHub → Actions → Risk snapshot).\n${footer}`,
      more: null,
      date: null,
    };
  }
  if (lastSent === digest.date) {
    return {
      kind: 'note',
      text:
        `<b>GeoIntel</b>\n\nДанные не обновились: новой сводки пока нет, ` +
        `последняя (за ${ru(digest.date)}) уже была отправлена.\n${footer}`,
      more: null,
      date: null,
    };
  }
  const today = now.toISOString().slice(0, 10);
  const late = digest.date === today
    ? ''
    : `<i>Сегодняшний расчёт ещё не готов; ниже сводка за ${ru(digest.date)} — она пришла позже вчерашней рассылки.</i>\n\n`;
  return {
    kind: 'digest',
    text: (late + digest.text).slice(0, 4090),
    more: (digest.items || []).length ? digest.date : null,
    date: digest.date,
  };
}

export function telegramPayload(chatId, plan) {
  const payload = { chat_id: chatId, text: plan.text, parse_mode: 'HTML', disable_web_page_preview: true };
  if (plan.more) {
    payload.reply_markup = { inline_keyboard: [[{ text: 'Хочу доп. информацию', callback_data: `more:${plan.more}` }]] };
  }
  return payload;
}

// ---- Scheduled handler ------------------------------------------------------------------------
// 09:00 UTC (DISPATCH_CRON): if the Owner set GH_DISPATCH_TOKEN, start the data run, so today's
// digest is usually ready long before the send. Any other cron in wrangler.toml is the send.
async function startDailyRun(env, fetchImpl) {
  if (!env.GH_DISPATCH_TOKEN) return;
  await fetchImpl('https://api.github.com/repos/bur5/geointel/actions/workflows/risk-pipeline.yml/dispatches', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'User-Agent': 'geointel-worker',
    },
    body: JSON.stringify({ ref: 'main' }),
  });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function morningDigest(env, cron, { now = new Date(), pause = wait, fetchImpl = fetch } = {}) {
  if (cron === DISPATCH_CRON) return startDailyRun(env, fetchImpl);
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return;
  const flag = `sent:${now.toISOString().slice(0, 10)}`;
  if (env.LIMITS && (await env.LIMITS.get(flag))) return; // one message a day
  const res = await fetchImpl(`${DIGEST_URL}?t=${now.getTime()}`, { cf: { cacheTtl: 0 } }).catch(() => null);
  const digest = res && res.ok ? await res.json().catch(() => null) : null;
  const lastSent = env.LIMITS ? await env.LIMITS.get(LAST_SENT_KEY) : null;
  const plan = planMorning({ digest, now, lastSent });
  const payload = telegramPayload(env.TELEGRAM_CHAT_ID, plan);
  const send = () => fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload),
  }).catch(() => ({ ok: false, status: 0 }));
  let sent = await send();
  if (!sent.ok) {
    // One more try; after a formatting error (400) as plain text, so the Owner still gets it.
    await pause(15000);
    if (sent.status === 400) {
      delete payload.parse_mode;
      payload.text = payload.text.replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
    }
    sent = await send();
  }
  if (!sent.ok || !env.LIMITS) return;
  await env.LIMITS.put(flag, '1', { expirationTtl: 60 * 60 * 30 });
  if (plan.kind === 'digest') await env.LIMITS.put(LAST_SENT_KEY, plan.date, { expirationTtl: 60 * 60 * 24 * 30 });
}
