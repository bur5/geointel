// The motion switch and the New Year decorations (drawn in CSS and inline SVG, only transforms and
// opacity). Everything stops with "reduce motion" in the system settings, with the on/off switch in
// the header (remembered in this browser) and while the tab is hidden. The light and dark themes
// have no decorations: their only motion is the one-time reveal of figures and the map (reveal.ts).
import type { Lang } from './data';

const KEY = 'geointel.anim';
const html = document.documentElement;
const safeGet = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const safeSet = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
const reducedQuery = () => window.matchMedia?.('(prefers-reduced-motion: reduce)');
const reduced = () => !!reducedQuery()?.matches;
const wanted = () => safeGet(KEY) !== 'off';
/** Seconds since the page opened: header decorations keep their place when the page is rebuilt. */
const started = performance.now();
const phase = () => `-${((performance.now() - started) / 1000).toFixed(2)}s`;

export const motionOn = () => wanted() && !reduced();

/** Sets data-anim on <html>; CSS runs the decorations only with data-anim="on". */
export function markMotion() {
  html.dataset.anim = motionOn() ? 'on' : 'off';
  document.querySelectorAll<HTMLButtonElement>('[data-anim-toggle]').forEach((b) => {
    const lang = (b.dataset.lang ?? 'ru') as Lang;
    b.outerHTML = animationToggle(lang);
  });
}

export function toggleMotion() {
  safeSet(KEY, wanted() ? 'off' : 'on');
  markMotion();
  document.querySelector<HTMLElement>('[data-anim-toggle]')?.focus();
}

export function initMotion() {
  markMotion();
  const pause = () => html.toggleAttribute('data-paused', document.hidden);
  document.addEventListener('visibilitychange', pause);
  pause();
  reducedQuery()?.addEventListener?.('change', markMotion);
}

const L = {
  ru: { on: 'Анимации: вкл', off: 'Анимации: выкл', title: 'Включить или выключить анимации оформления', system: 'Анимации выключены: в системе включено «уменьшить движение»' },
  en: { on: 'Animations: on', off: 'Animations: off', title: 'Turn decorative animations on or off', system: 'Animations are off: "reduce motion" is on in your system settings' },
};
const ICON_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="15" cy="12" r="5.5"/><path d="M2 8h5M3.5 12H7M2 16h5"/></svg>';
const ICON_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="15" cy="12" r="5.5"/><path d="M2 8h5M3.5 12H7M2 16h5M4 3l17 18"/></svg>';

/** Small switch next to the theme switch. Under "reduce motion" it shows "off" and is disabled. */
export function animationToggle(lang: Lang) {
  const l = L[lang];
  const sys = reduced();
  const on = motionOn();
  return `<button type="button" class="anim-toggle" data-anim-toggle data-lang="${lang}" aria-pressed="${on}"${sys ? ' disabled' : ''} title="${sys ? l.system : l.title}">${on ? ICON_ON : ICON_OFF}<span class="anim-label">${on ? l.on : l.off}</span></button>`;
}

const FLAKES = [[3, 0, 7], [10, 3.1, 9], [17, 1.2, 8], [24, 5.3, 10], [31, 2.4, 7.5], [38, 6.6, 9.5], [45, 0.8, 8.5], [52, 4.2, 7],
  [59, 2.9, 10], [66, 6.1, 8], [73, 1.7, 9], [80, 5.8, 7.5], [87, 3.6, 9.5], [94, 0.4, 8]];

// Sleigh with reindeer: simple silhouettes drawn here (no characters or images from elsewhere).
const DEER = (x: number) => `<g transform="translate(${x} 0)"><path d="M2 15c2-4 10-4 14-2l3-4 2 1-2 4c1 1 1 3 0 4H4c-1 0-3-1-2-3z"/>
  <path d="M4 18l-1 6M7 18l1 6M13 18l-1 6M16 18l2 5" class="leg"/><path d="M19 9l1-4M19 6l-2-2M20 6l2-3M21 9l3-3" class="antler"/></g>`;
const SLEIGH = `<svg class="sleigh" viewBox="0 0 132 30" aria-hidden="true"><g class="deer">${DEER(52)}${DEER(80)}${DEER(106)}</g>
  <path class="rein" d="M40 14 C60 8 90 10 122 12"/>
  <g class="santa"><circle cx="27" cy="6" r="3.4"/><path d="M22 9h10l2 8H20z" class="coat"/><path d="M24.5 4.2c1-3 5-3 6 0z" class="coat"/><circle cx="31.5" cy="3.2" r="1.2" class="pom"/></g>
  <path class="sled" d="M10 12h28c2 0 3 2 2 4l-3 5H12c-3 0-4-2-3-4z"/><path class="runner" d="M8 25h30c3 0 5-2 6-4"/></svg>`;

/** New Year decorations for the header band: falling snow and a sleigh. CSS shows them in that theme only. */
export function skyLayer() {
  const flakes = FLAKES.map(([x, d, dur]) => `<i style="left:${x}%;animation-duration:${dur}s;animation-delay:calc(var(--phase) - ${d}s)"></i>`).join('');
  return `<div class="sky" aria-hidden="true" style="--phase:${phase()}">
    <div class="sky-ny"><div class="flakes">${flakes}</div><div class="sleigh-path">${SLEIGH}</div></div>
  </div>`;
}

/** Garland under the header (New Year): four colours of bulbs that twinkle in turn. */
export const garland = () => '<div class="garland" aria-hidden="true"><i></i><i></i><i></i><i></i></div>';

/** Small Santa hat on the logo (New Year only, shown by CSS). */
export const brandHat = () => '<svg class="brand-hat" viewBox="0 0 24 18" aria-hidden="true"><path class="hat" d="M3 14C6 6 11 2 17 3c2 .4 3 2 3.5 4.5L19 8c-1-2-2.5-2.5-4-2C11 7 9 11 8 14z"/><rect class="brim" x="1" y="12.5" width="9.5" height="4" rx="2" transform="rotate(-8 6 14)"/><circle class="pom" cx="20.2" cy="8.6" r="2.3"/></svg>';

let introStart: number | undefined;
/** Raises the conclusion (or the main heading) into place on the first load only; a few early
 * re-renders continue the same movement instead of starting it again. */
export function introHeading(root: HTMLElement) {
  const line = root.querySelector<HTMLElement>('main .verdict-line, main .page-answer') ?? root.querySelector<HTMLElement>('main h1');
  if (!line || line.classList.contains('is-pending')) return;
  const now = performance.now();
  introStart ??= now;
  if (now - introStart > 700) return;
  line.classList.add('intro');
  line.style.animationDelay = `-${Math.round(now - introStart)}ms`;
}

/** Soft cross-fade of colours when the theme changes (only while animations are on). */
export function themeFade() {
  if (!motionOn()) return;
  html.classList.add('theme-fade');
  window.setTimeout(() => html.classList.remove('theme-fade'), 450);
}
