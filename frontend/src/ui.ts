// Interface building blocks: themes, country search, the event picker and pinned countries.
import type { Lang } from './data';

export type Theme = 'light' | 'dark' | 'newyear';
const THEMES: Theme[] = ['light', 'dark', 'newyear'];
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export const themeSaved = () => { const t = safeGet('geointel.theme') as Theme | null; return !!t && THEMES.includes(t); };

export function currentTheme(): Theme {
  const saved = safeGet('geointel.theme') as Theme | null;
  if (saved && THEMES.includes(saved)) return saved;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#ffffff' : theme === 'dark' ? '#0c151a' : '#0b1730';
}

/** Remembers an explicit choice; without one the theme follows the system setting. */
export function setTheme(theme: Theme): Theme {
  safeSet('geointel.theme', theme);
  return theme;
}

const THEME_LABEL = {
  ru: { light: 'Светлая', dark: 'Тёмная', newyear: 'Новогодняя', group: 'Тема оформления' },
  en: { light: 'Light', dark: 'Dark', newyear: 'New Year', group: 'Colour theme' },
};
const ICON: Record<Theme, string> = {
  light: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>',
  dark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>',
  newyear: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9.5 3.8 12 6l2.5-2.2M9.5 20.2 12 18l2.5 2.2"/></svg>',
};

/** Three-way theme switch: light, dark, New Year. Labels hide on narrow screens, icons stay. */
export function themeSwitch(theme: Theme, lang: Lang) {
  const l = THEME_LABEL[lang];
  return `<div class="theme-switch" role="group" aria-label="${l.group}">${THEMES.map((k) =>
    `<button type="button" data-theme-set="${k}" aria-pressed="${k === theme}" title="${l[k]}">${ICON[k]}<span class="theme-label">${l[k]}</span></button>`).join('')}</div>`;
}

/** Zoom buttons of every map, with names a screen reader can say. */
export function mapControls(lang: Lang) {
  const [zoomIn, zoomOut, reset] = lang === 'ru' ? ['Приблизить', 'Отдалить', 'Показать весь мир'] : ['Zoom in', 'Zoom out', 'Show the whole world'];
  return `<div class="map-controls"><button type="button" data-map="in" aria-label="${zoomIn}">+</button><button type="button" data-map="out" aria-label="${zoomOut}">−</button><button type="button" data-map="reset" aria-label="${reset}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7.5V3.5h4M16 7.5V3.5h-4M4 12.5v4h4M16 12.5v4h-4"/></svg></button></div>`;
}

// ------------------------------------------------------------------ phone menu
/** On phones the sections, the search and the settings live in one full-screen sheet. */
export const menuOpen = () => document.documentElement.classList.contains('menu-open');
export function setMenu(root: HTMLElement, open: boolean, focusSearch = false) {
  const button = root.querySelector<HTMLElement>('[data-menu-toggle]');
  if (!button) return;
  const was = menuOpen();
  document.documentElement.classList.toggle('menu-open', open);
  button.setAttribute('aria-expanded', String(open));
  // The second group of sections needs no extra tap inside the sheet.
  root.querySelector<HTMLDetailsElement>('.nav-more')?.toggleAttribute('open', open);
  if (open) (focusSearch ? root.querySelector<HTMLElement>('#country-search') : root.querySelector<HTMLElement>('.main-nav > a'))?.focus();
  else if (was) button.focus();
}
/** Keeps Tab inside the open sheet. */
export function menuTab(root: HTMLElement, event: KeyboardEvent) {
  const items = [root.querySelector<HTMLElement>('[data-menu-toggle]')!, ...root.querySelectorAll<HTMLElement>('.site-menu a[href], .site-menu button, .site-menu input')].filter((el) => el.offsetParent !== null);
  const first = items[0], last = items[items.length - 1];
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

// ------------------------------------------------------------------ country search
export interface SearchItem { iso3: string; name: string; level?: number; /** other names: the other language, everyday names, ISO codes */ alt?: string[] }

const norm = (s: string) => s.toLowerCase().replace(/ё/g, 'е').replace(/[’'.]/g, '').replace(/[-–—\u00a0\s]+/g, ' ').trim();
/** 0–4: how well a country answers the query (lower is better), or -1. Other names count only
 * from the start of a word, codes only as a whole, so short queries do not bring odd matches. */
function matchRank(item: SearchItem, q: string): number {
  const name = norm(item.name);
  const alt = (item.alt ?? []).map(norm);
  if (name === q || alt.includes(q) || item.iso3.toLowerCase() === q) return 0;
  if (name.startsWith(q)) return 1;
  if (name.includes(' ' + q)) return 2;
  if (q.length > 2 && alt.some((a) => a.startsWith(q) || a.includes(' ' + q))) return 3;
  return q.length > 2 && name.includes(q) ? 4 : -1;
}
export const searchCountries = (items: SearchItem[], query: string): SearchItem[] => {
  const q = norm(query);
  return q ? items.map((i) => ({ i, r: matchRank(i, q) })).filter((x) => x.r >= 0).sort((a, b) => a.r - b.r).slice(0, 8).map((x) => x.i) : [];
};

export function searchBox(lang: Lang) {
  const ph = lang === 'ru' ? 'Найти страну' : 'Find a country';
  return `<div class="search">
    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>
    <input id="country-search" type="search" autocomplete="off" spellcheck="false" placeholder="${ph}" aria-label="${ph}"
      role="combobox" aria-expanded="false" aria-controls="search-list" aria-autocomplete="list">
    <ul id="search-list" class="search-list" role="listbox" hidden></ul></div>`;
}

export function wireSearch(root: HTMLElement, items: () => SearchItem[], pick: (iso3: string) => void, lang: Lang) {
  const input = root.querySelector<HTMLInputElement>('#country-search');
  const list = root.querySelector<HTMLUListElement>('#search-list');
  if (!input || !list) return;
  let active = 0;
  let found: SearchItem[] = [];
  const show = () => {
    const q = input.value.trim();
    found = searchCountries(items(), q);
    active = 0;
    list.innerHTML = found.length ? found.map((i, n) => `<li role="option" id="opt-${i.iso3}" data-pick-country="${i.iso3}" aria-selected="${n === active}">
      <span>${i.name.replace(/[&<>"]/g, '')}</span>${i.level ? `<b class="danger-tile danger-${i.level}" aria-hidden="true">${i.level}</b>` : ''}</li>`).join('')
      : q ? `<li class="empty">${lang === 'ru' ? 'Ничего не найдено' : 'Nothing found'}</li>` : '';
    list.hidden = !q;
    input.setAttribute('aria-expanded', String(!list.hidden));
  };
  const mark = () => list.querySelectorAll('[role=option]').forEach((el, n) => el.setAttribute('aria-selected', String(n === active)));
  input.addEventListener('input', show);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { active = Math.min(active + 1, found.length - 1); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = Math.max(active - 1, 0); mark(); e.preventDefault(); }
    else if (e.key === 'Enter' && found[active]) { e.preventDefault(); pick(found[active].iso3); }
    else if (e.key === 'Escape') { input.value = ''; show(); }
  });
  list.addEventListener('mousedown', (e) => {
    const iso = (e.target as HTMLElement).closest<HTMLElement>('[data-pick-country]')?.dataset.pickCountry;
    if (iso) { e.preventDefault(); pick(iso); }
  });
  input.addEventListener('blur', () => setTimeout(() => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }, 120));
}

// ------------------------------------------------------------------ event picker
export interface PickItem { key: string; label: string; disabled?: boolean; note?: string }
export interface PickGroup { label: string; items: PickItem[] }

export function picker(caption: string, current: string, groups: PickGroup[]) {
  const all = groups.flatMap((g) => g.items);
  const selected = all.find((i) => i.key === current);
  return `<div class="picker">
    <span class="picker-caption">${caption}</span>
    <button type="button" class="picker-button" data-picker-toggle aria-haspopup="true" aria-expanded="false">
      <span class="picker-value">${selected?.label ?? ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="picker-panel" hidden>${groups.map((g) => `<div class="picker-group"><p>${g.label}</p><div class="picker-items">${g.items.map((i) =>
      `<button type="button" data-pick="${i.key}"${i.key === current ? ' aria-current="true"' : ''}${i.disabled ? ' disabled' : ''}>${i.label}${i.note ? `<small>${i.note}</small>` : ''}</button>`).join('')}</div></div>`).join('')}</div>
  </div>`;
}

export function togglePicker(root: HTMLElement, open?: boolean) {
  const panel = root.querySelector<HTMLElement>('.picker-panel');
  const button = root.querySelector<HTMLElement>('[data-picker-toggle]');
  if (!panel || !button) return;
  const show = open ?? panel.hidden;
  panel.hidden = !show;
  button.setAttribute('aria-expanded', String(show));
  if (show) panel.querySelector<HTMLElement>('[aria-current="true"], button:not([disabled])')?.focus();
}

// ------------------------------------------------------------------ pinned countries
export function pins(): string[] {
  try { return JSON.parse(safeGet('geointel.pins') ?? '[]') as string[]; } catch { return []; }
}
export function togglePin(iso3: string): boolean {
  const list = pins();
  const on = !list.includes(iso3);
  safeSet('geointel.pins', JSON.stringify(on ? [...list, iso3].slice(-12) : list.filter((x) => x !== iso3)));
  return on;
}
