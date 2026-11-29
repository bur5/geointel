// Site assistant: a floating chat (bottom-right corner) that answers questions about the figures
// on the site. The page sends a compact summary of what it shows: the selected country on a
// country page, a general summary elsewhere. The server (Cloudflare Worker) holds the key.
// The widget lives outside #app, so page re-renders keep the conversation, the typed text and focus.
import type { Lang } from './data';

export const ASSISTANT_URL = 'https://geointel-assistant.futureshsoutreach.workers.dev';

interface Turn { role: 'user' | 'assistant'; text: string }
const history: Turn[] = [];
let busy = false;

const T = {
  ru: {
    launcher: 'Спросить ИИ',
    title: 'Спросить ИИ-помощника',
    close: 'Закрыть чат',
    lead: 'Помощник объясняет цифры сайта простыми словами. Он видит только данные сайта: если данных нет, он так и скажет.',
    placeholder: 'Например: что значит 12% за год? Безопасно ли ехать в мае?',
    placeholderGeneral: 'Например: где в мире опаснее всего сейчас?',
    send: 'Спросить', thinking: 'Думаю…', clear: 'Новый разговор',
    aboutCountry: (c: string) => `О стране: ${c}`,
    aboutGeneral: 'Общие вопросы: карта мира и уровни опасности',
    hintGeneral: 'Чтобы спросить о конкретной стране, откройте её страницу.',
    suggestions: ['Что значит уровень опасности этой страны?', 'Где в стране опаснее всего?', 'Что будет через 5 лет?', 'Можно ли сюда переехать на год?'],
    suggestionsGeneral: ['Где в мире опаснее всего сейчас?', 'Где ситуация ухудшается?', 'Что значат уровни опасности 1–5?', 'Почему некоторые проценты не показаны?'],
    note: 'Ответы — не юридический и не медицинский совет. Перед поездкой сверяйтесь с рекомендациями МИД.',
    fail: 'Не удалось получить ответ. Попробуйте ещё раз позже.',
    you: 'Вы', ai: 'ИИ',
  },
  en: {
    launcher: 'Ask AI',
    title: 'Ask the AI assistant',
    close: 'Close chat',
    lead: 'The assistant explains the figures in plain words. It sees only the site data and says so when data is missing.',
    placeholder: 'For example: what does 12% a year mean? Is it safe to travel in May?',
    placeholderGeneral: 'For example: where in the world is it most dangerous now?',
    send: 'Ask', thinking: 'Thinking…', clear: 'New conversation',
    aboutCountry: (c: string) => `About: ${c}`,
    aboutGeneral: 'General questions: the world map and danger levels',
    hintGeneral: 'To ask about a particular country, open its page.',
    suggestions: ['What does this danger level mean?', 'Where in the country is it most dangerous?', 'What about 5 years from now?', 'Could I move here for a year?'],
    suggestionsGeneral: ['Where is it most dangerous right now?', 'Where is the situation getting worse?', 'What do danger levels 1–5 mean?', 'Why are some percentages not shown?'],
    note: 'Answers are not legal or medical advice. Check foreign-ministry advice before travelling.',
    fail: 'Could not get an answer. Please try again later.',
    you: 'You', ai: 'AI',
  },
};

export interface AssistantHost {
  lang: () => Lang;
  /** Country the chat is about (its display name), or null for the general context. */
  country: () => string | null;
  /** The data sent with a question: only figures the site shows. */
  context: () => unknown;
}

let host: AssistantHost | undefined;
let wrap: HTMLElement | undefined;
let opener: HTMLElement | null = null;
const esc = (value: string) => value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const q = <E extends Element = HTMLElement>(sel: string) => wrap!.querySelector<E>(sel)!;
const fullScreen = () => window.matchMedia?.('(max-width: 480px)').matches ?? false;

const ICON_CHAT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-4.2 3.6c-.5.4-1.3.1-1.3-.6V16A2.5 2.5 0 0 1 4 13.5z"/><path class="spark" d="M12 6.4l.9 2.2 2.2.9-2.2.9-.9 2.2-.9-2.2-2.2-.9 2.2-.9z"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

/** Creates the launcher and the panel once; call refreshAssistant() after each page render. */
export function mountAssistant(h: AssistantHost) {
  host = h;
  wrap = document.createElement('div');
  wrap.className = 'ai-chat';
  wrap.innerHTML = `<button type="button" class="ai-launcher" aria-haspopup="dialog" aria-expanded="false" aria-controls="ai-panel">${ICON_CHAT}<span class="ai-launcher-text"></span></button>
    <section class="ai-panel" id="ai-panel" role="dialog" aria-modal="false" aria-labelledby="ai-title" tabindex="-1" hidden>
      <header class="ai-head"><div class="ai-head-text"><h2 id="ai-title"></h2><p class="ai-context"></p></div>
        <button type="button" class="ai-close" data-ai-close>${ICON_CLOSE}</button></header>
      <div class="ai-scroll"><p class="ai-lead muted-text small"></p><div class="chat-log" aria-live="polite"></div><div class="chat-suggest"></div></div>
      <form class="chat-form" data-chat><textarea name="q" rows="2" maxlength="800" required></textarea>
        <div class="chat-actions"><button type="submit" class="button ai-send"></button><button type="button" class="link-button" data-chat-clear hidden></button></div>
        <p class="ai-note muted-text small"></p></form>
    </section>`;
  document.body.append(wrap);

  q('.ai-launcher').addEventListener('click', () => (isOpen() ? closeAssistant() : openAssistant()));
  wrap.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.closest('[data-ai-close]')) { closeAssistant(); return; }
    const suggestion = target.closest<HTMLElement>('[data-ask]')?.dataset.ask;
    if (suggestion) { (fullScreen() ? q('.ai-panel') : q<HTMLTextAreaElement>('textarea')).focus(); void send(suggestion); return; }
    if (target.closest('[data-chat-clear]')) { history.length = 0; drawLog(); q<HTMLTextAreaElement>('textarea').focus(); }
  });
  wrap.addEventListener('submit', (event) => {
    event.preventDefault();
    const area = q<HTMLTextAreaElement>('textarea');
    const text = area.value;
    if (!text.trim() || busy) return;
    area.value = '';
    void send(text);
  });
  wrap.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && isOpen()) { event.preventDefault(); closeAssistant(); return; }
    // Enter sends, Shift+Enter starts a new line (as in messengers).
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && (event.target as HTMLElement).matches('textarea')) {
      event.preventDefault();
      q<HTMLFormElement>('form').requestSubmit();
    }
    // Full-screen on phones: keep Tab inside the panel.
    if (event.key === 'Tab' && isOpen() && fullScreen()) {
      const items = [...q('.ai-panel').querySelectorAll<HTMLElement>('button:not([hidden]), textarea, a[href]')].filter((el) => el.offsetParent !== null);
      const first = items[0], last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  });
  refreshAssistant();
}

export const isOpen = () => !!wrap && !q('.ai-panel').hidden;

export function openAssistant(from?: HTMLElement | null) {
  if (!wrap) return;
  opener = from ?? null;
  refreshAssistant();
  q('.ai-panel').hidden = false;
  q('.ai-launcher').setAttribute('aria-expanded', 'true');
  wrap.classList.add('open');
  document.documentElement.classList.add('ai-open');
  scrollLog();
  // Phones: focus the panel itself so the keyboard does not cover the conversation at once.
  (fullScreen() ? q('.ai-panel') : q<HTMLTextAreaElement>('textarea')).focus({ preventScroll: true });
}

export function closeAssistant() {
  if (!wrap || !isOpen()) return;
  q('.ai-panel').hidden = true;
  q('.ai-launcher').setAttribute('aria-expanded', 'false');
  wrap.classList.remove('open');
  document.documentElement.classList.remove('ai-open');
  const back = opener?.isConnected ? opener : q('.ai-launcher');
  opener = null;
  back.focus({ preventScroll: true });
}

/** Updates language, the country in the header and the suggestions; keeps the typed text. */
export function refreshAssistant() {
  if (!wrap || !host) return;
  const t = T[host.lang()];
  const country = host.country();
  const launcher = q('.ai-launcher');
  launcher.setAttribute('aria-label', t.launcher);
  launcher.title = t.launcher;
  q('.ai-launcher-text').textContent = t.launcher;
  q('#ai-title').textContent = t.title;
  q('.ai-context').textContent = country ? t.aboutCountry(country) : t.aboutGeneral;
  q('.ai-context').classList.toggle('is-country', !!country);
  q('.ai-close').setAttribute('aria-label', t.close);
  q('.ai-close').title = t.close;
  q('.ai-lead').textContent = country ? t.lead : `${t.lead} ${t.hintGeneral}`;
  q<HTMLTextAreaElement>('textarea').placeholder = country ? t.placeholder : t.placeholderGeneral;
  q<HTMLTextAreaElement>('textarea').setAttribute('aria-label', t.title);
  q('.ai-send').textContent = t.send;
  q('[data-chat-clear]').textContent = t.clear;
  q('.ai-note').textContent = t.note;
  drawLog(false);
}

/** Redraws the conversation; elements whose content did not change are kept (focus stays). */
function drawLog(scroll = true) {
  if (!wrap || !host) return;
  const t = T[host.lang()];
  const country = host.country();
  const set = (el: HTMLElement, markup: string) => { if (el.dataset.markup !== markup) { el.innerHTML = markup; el.dataset.markup = markup; } };
  set(q('.chat-log'), history.map((h) => `<div class="chat-msg ${h.role}"><span class="sr-only">${h.role === 'user' ? t.you : t.ai}: </span>${h.role === 'assistant' ? formatAnswer(h.text) : esc(h.text)}</div>`).join(''));
  const suggest = q('.chat-suggest');
  suggest.hidden = history.length > 0;
  set(suggest, (country ? t.suggestions : t.suggestionsGeneral).map((s) => `<button type="button" data-ask="${esc(s)}">${esc(s)}</button>`).join(''));
  q('[data-chat-clear]').hidden = !history.length || busy;
  if (scroll) scrollLog();
}

function scrollLog() {
  const box = wrap?.querySelector<HTMLElement>('.ai-scroll');
  if (box) box.scrollTop = box.scrollHeight;
}

function formatAnswer(text: string) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
}

async function send(question: string) {
  if (!host) return;
  await ask(question, host.lang(), host.context(), drawLog);
}

export async function ask(question: string, lang: Lang, context: unknown, rerender: () => void) {
  if (busy || !question.trim()) return;
  busy = true;
  history.push({ role: 'user', text: question.trim() });
  history.push({ role: 'assistant', text: T[lang].thinking });
  rerender();
  try {
    const response = await fetch(ASSISTANT_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, lang, context, history: history.slice(0, -2).slice(-6) }),
    });
    const data = await response.json() as { answer?: string };
    history[history.length - 1] = { role: 'assistant', text: data.answer || T[lang].fail };
  } catch {
    history[history.length - 1] = { role: 'assistant', text: T[lang].fail };
  } finally {
    busy = false;
    rerender();
  }
}
