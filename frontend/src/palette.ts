// Quick search (Ctrl+K, "/" or the search button): countries, scenarios, sections and map layers in one
// list. Lives outside #app, so a page rebuild does not close it.
import type { Lang } from './data';
import { searchCountries } from './ui';
import type { SearchItem } from './ui';

export interface Command { id: string; label: string; /** other words that find it */ alt?: string[]; note?: string; run: () => void }
export interface PaletteHost {
  lang: () => Lang;
  countries: () => SearchItem[];
  /** Shown before anything is typed. */
  pinned: () => SearchItem[];
  scenarios: () => Command[];
  pages: () => Command[];
  layers: () => Command[];
  pick: (iso3: string) => void;
}

const T = {
  ru: { title: 'Быстрый поиск', ph: 'Страна, сценарий, раздел или слой карты', short: 'Страна, сценарий или раздел', none: 'Ничего не найдено. Попробуйте название страны, например «Судан».', countries: 'Страны', mine: 'Мои страны',
    scenarios: 'Сценарии', pages: 'Разделы', layers: 'Показать на карте', close: 'Закрыть поиск', level: 'уровень', keys: ['выбрать', 'открыть', 'закрыть'] },
  en: { title: 'Quick search', ph: 'Country, scenario, section or map layer', short: 'Country, scenario or section', none: 'Nothing found. Try a country name, for example "Sudan".', countries: 'Countries', mine: 'My countries',
    scenarios: 'Scenarios', pages: 'Sections', layers: 'Show on the map', close: 'Close search', level: 'level', keys: ['choose', 'open', 'close'] },
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').trim();
const matches = (c: Command, q: string) => [c.label, ...(c.alt ?? [])].some((x) => norm(x).split(/[\s—–-]+/).some((w) => w.startsWith(q)) || (q.length > 2 && norm(x).includes(q)));

let host: PaletteHost;
let dialog: HTMLDialogElement;
let actions: (() => void)[] = [];
let active = 0;

export const SHORTCUT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ K' : 'Ctrl K';

function draw() {
  const t = T[host.lang()];
  const input = dialog.querySelector<HTMLInputElement>('#country-search')!;
  const list = dialog.querySelector<HTMLElement>('#search-list')!;
  const q = norm(input.value);
  actions = [];
  const row = (label: string, run: () => void, extra = '', data = '') => {
    actions.push(run);
    const n = actions.length - 1;
    return `<li role="option" id="opt-${n}" data-n="${n}"${data} aria-selected="${n === active}"><span>${esc(label)}</span>${extra}</li>`;
  };
  const country = (i: SearchItem) => row(i.name, () => host.pick(i.iso3),
    i.level ? `<i class="danger-tile danger-${i.level}" role="img" aria-label="${t.level} ${i.level}">${i.level}</i>` : '', ` data-pick-country="${i.iso3}"`);
  const command = (c: Command) => row(c.label, c.run, c.note ? `<small>${esc(c.note)}</small>` : '');
  const group = (name: string, rows: string[]) => rows.length ? `<li role="presentation" class="pal-group">${name}</li>${rows.join('')}` : '';
  const found = q
    ? group(t.countries, searchCountries(host.countries(), input.value).map(country)) + group(t.scenarios, host.scenarios().filter((c) => matches(c, q)).slice(0, 5).map(command))
      + group(t.pages, host.pages().filter((c) => matches(c, q)).slice(0, 5).map(command)) + group(t.layers, host.layers().filter((c) => matches(c, q)).slice(0, 5).map(command))
    : group(t.mine, host.pinned().map(country)) + group(t.pages, host.pages().map(command)) + group(t.layers, host.layers().map(command));
  list.innerHTML = found || `<li class="empty" role="presentation">${t.none}</li>`;
  mark();
}
function mark() {
  const input = dialog.querySelector<HTMLInputElement>('#country-search')!;
  active = Math.max(0, Math.min(active, actions.length - 1));
  dialog.querySelectorAll('[role=option]').forEach((el, n) => { el.setAttribute('aria-selected', String(n === active)); if (n === active) el.scrollIntoView({ block: 'nearest' }); });
  if (actions.length) input.setAttribute('aria-activedescendant', `opt-${active}`); else input.removeAttribute('aria-activedescendant');
}
function run(n: number) { const act = actions[n]; if (!act) return; dialog.close(); act(); }

export function mountPalette(h: PaletteHost) {
  host = h;
  dialog = document.createElement('dialog');
  dialog.className = 'palette';
  document.body.append(dialog);
  dialog.addEventListener('input', () => { active = 0; draw(); });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { active += 1; mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active -= 1; mark(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); run(active); }
  });
  dialog.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target === dialog || target.closest('[data-close]')) { dialog.close(); return; } // the backdrop is the dialog itself
    const n = target.closest<HTMLElement>('[data-n]')?.dataset.n;
    if (n !== undefined) run(Number(n));
  });
  document.addEventListener('keydown', (e) => {
    const typing = (e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]');
    if (((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyK') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey)) { e.preventDefault(); openPalette(); }
  });
}

export function openPalette() {
  if (!dialog || dialog.open) return;
  const t = T[host.lang()];
  active = 0;
  dialog.setAttribute('aria-label', t.title);
  dialog.innerHTML = `<div class="pal-box"><div class="pal-top"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
      <input id="country-search" type="search" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go" placeholder="${window.innerWidth < 600 ? t.short : t.ph}" aria-label="${t.ph}" role="combobox" aria-expanded="true" aria-controls="search-list" aria-autocomplete="list">
      <button type="button" class="icon-button" data-close aria-label="${t.close}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
    <ul id="search-list" class="pal-list" role="listbox" aria-label="${t.title}"></ul>
    <p class="pal-keys" aria-hidden="true"><kbd>↑</kbd><kbd>↓</kbd> ${t.keys[0]} <kbd>Enter</kbd> ${t.keys[1]} <kbd>Esc</kbd> ${t.keys[2]}</p></div>`;
  dialog.showModal();
  draw();
  dialog.querySelector<HTMLInputElement>('#country-search')!.focus();
}
