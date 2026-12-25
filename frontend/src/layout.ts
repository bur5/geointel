// Small helpers run after a page is drawn: they change how it is laid out, not what it says.
import type { Lang } from './data';

/** Long reference sections: folded on phones until asked for (the Ukraine page was 36 phone
 * screens long). On wider screens the button is hidden and everything is open. */
export const FOLDED = ['country-links', 'hazards', 'country-migration', 'context', 'all-risks',
  'scenario-tree', 'scenario-profile', 'scenario-network', 'sign-catalogue',
  'acc-time', 'acc-oddities', 'acc-trained', 'acc-cases', 'acc-real', 'acc-2022'];
const opened = new Set<string>();

function markFold(button: HTMLElement, section: HTMLElement, lang: Lang) {
  const open = opened.has(section.id);
  section.classList.toggle('is-folded', !open);
  button.setAttribute('aria-expanded', String(open));
  button.firstElementChild!.textContent = open ? (lang === 'ru' ? 'Свернуть' : 'Hide') : (lang === 'ru' ? 'Показать' : 'Show');
}

export function applyFolds(root: HTMLElement, lang: Lang) {
  for (const id of FOLDED) {
    const section = root.querySelector<HTMLElement>(`#${id}`);
    const head = section?.querySelector<HTMLElement>('.section-head');
    const heading = section?.querySelector<HTMLElement>('h2, h3');
    if (!section || !heading) continue;
    let button = section.querySelector<HTMLButtonElement>('[data-fold]');
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'fold-button';
      button.dataset.fold = id;
      const title = document.createElement('span');
      title.className = 'sr-only';
      title.textContent = `: ${heading.textContent ?? ''}`;
      button.append(document.createElement('span'), title);
      if (head) head.append(button); else { heading.classList.add('fold-title'); heading.after(button); }
    }
    markFold(button, section, lang);
  }
}

/** Opens (or, without `open`, switches) one folded section. */
export function toggleFold(root: HTMLElement, id: string, lang: Lang, open = !opened.has(id)) {
  if (open) opened.add(id); else opened.delete(id);
  applyFolds(root, lang);
}

/** Column names for tables that become a list of cards on phones (see .stack in style.css). */
export function labelTables(root: HTMLElement) {
  root.querySelectorAll<HTMLTableElement>('table.stack').forEach((table) => {
    const names = [...(table.tHead?.rows[0]?.cells ?? [])].map((c) => c.textContent?.trim() ?? '');
    for (const row of table.tBodies[0]?.rows ?? []) {
      [...row.cells].forEach((cell, i) => { if (cell.tagName === 'TD' && cell.colSpan === 1 && names[i] && cell.textContent?.trim()) cell.dataset.label = names[i]; });
    }
  });
}

/** Tables and charts that scroll sideways can be reached and scrolled from the keyboard. */
export function scrollRegions(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>('.table-wrap, .bt-scroll').forEach((box) => {
    const scrolls = box.scrollWidth > box.clientWidth + 1;
    box.classList.toggle('scrolls', scrolls);
    if (!scrolls) { box.removeAttribute('tabindex'); box.removeAttribute('role'); box.removeAttribute('aria-label'); return; }
    box.tabIndex = 0;
    box.setAttribute('role', 'region');
    const name = box.closest('.sub-section, .section')?.querySelector('h2, h3')?.textContent;
    if (name) box.setAttribute('aria-label', name);
  });
}

let spy: IntersectionObserver | undefined;
/** Marks the section being read in the country page's second menu line, and keeps its link in view. */
export function spySections(root: HTMLElement) {
  spy?.disconnect();
  const nav = root.querySelector<HTMLElement>('.section-nav');
  if (!nav || !('IntersectionObserver' in window)) return;
  const links = new Map([...nav.querySelectorAll<HTMLElement>('[data-jump]')].map((a) => [a.dataset.jump!, a]));
  spy = new IntersectionObserver((entries) => {
    for (const e of entries) {
      const link = links.get(e.target.id);
      if (!link) continue;
      if (!e.isIntersecting) { link.removeAttribute('aria-current'); continue; }
      links.forEach((a) => a.removeAttribute('aria-current'));
      link.setAttribute('aria-current', 'location');
      if (nav.scrollWidth > nav.clientWidth) nav.scrollTo({ left: link.offsetLeft - nav.clientWidth / 3 });
    }
  }, { rootMargin: '-130px 0px -70% 0px' });
  links.forEach((_, id) => { const section = root.querySelector(`#${id}`); if (section) spy!.observe(section); });
}
