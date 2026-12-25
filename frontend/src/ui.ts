// Interface building blocks: themes, country search, the event picker and pinned countries.
import type { Lang } from './data';

export type Theme = 'light' | 'dark' | 'newyear';
const THEMES: Theme[] = ['light', 'dark', 'newyear'];
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

/** Dark is the main theme of the workspace; light and New Year are one click away and remembered. */
export function currentTheme(): Theme {
  const saved = safeGet('geointel.theme') as Theme | null;
  return saved && THEMES.includes(saved) ? saved : 'dark';
}

export function applyTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (meta) meta.content = theme === 'light' ? '#fafaf8' : theme === 'dark' ? '#232727' : '#12223f';
}

/** Remembers an explicit choice. */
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

/** Three-way theme switch: light, dark, New Year. */
export function themeSwitch(theme: Theme, lang: Lang) {
  const l = THEME_LABEL[lang];
  return `<div class="theme-switch" role="group" aria-label="${l.group}">${THEMES.map((k) =>
    `<button type="button" data-theme-set="${k}" aria-pressed="${k === theme}" title="${l[k]}">${ICON[k]}<span class="theme-label">${l[k]}</span></button>`).join('')}</div>`;
}

/** Zoom buttons of every map, with names a screen reader can say. */
export function mapControls(lang: Lang) {
  const [zoomIn, zoomOut, reset] = lang === 'ru' ? ['Приблизить', 'Отдалить', 'Показать весь мир'] : ['Zoom in', 'Zoom out', 'Show the whole world'];
  const button = (key: string, label: string, path: string) => `<button type="button" data-map="${key}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg></button>`;
  return `<div class="map-controls">${button('in', zoomIn, 'M12 5v14M5 12h14')}${button('out', zoomOut, 'M5 12h14')}${button('reset', reset, 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5')}</div>`;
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

// ------------------------------------------------------------------ event picker
export interface PickItem { key: string; label: string; disabled?: boolean; note?: string }
export interface PickGroup { label: string; items: PickItem[] }

export function picker(caption: string, current: string, groups: PickGroup[]) {
  const all = groups.flatMap((g) => g.items);
  const selected = all.find((i) => i.key === current);
  return `<div class="picker">
    <span class="picker-caption">${caption}</span>
    <button type="button" class="picker-button" data-picker-toggle aria-haspopup="true" aria-expanded="false">
      <span>${selected?.label ?? ''}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg></button>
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
