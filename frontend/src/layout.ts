// Small helpers run after a page is drawn: they change how it is laid out, not what it says.
import type { Lang } from './data';

/** Long reference sections: folded on phones until asked for (the Ukraine page was 36 phone
 * screens long). The strongest signs and the main scenarios of a country stand in "What could
 * change the rating" above, so their full lists fold too. On wider screens everything is open. */
export const FOLDED = ['country-signals', 'country-scenarios', 'country-links', 'hazards', 'country-migration', 'context', 'all-risks',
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

/** "On this page": pages without a list of their own get one from the headings of their sections. */
export function buildNav(root: HTMLElement, title: string) {
  const nav = root.querySelector<HTMLElement>('.report > .section-nav');
  if (!nav || nav.childElementCount) return;
  const items = [...root.querySelectorAll<HTMLElement>('.report-body > [id]')].flatMap((section) => {
    const heading = section.querySelector<HTMLElement>('h2, h3');
    return heading ? [{ id: section.id, text: heading.dataset.short ?? heading.textContent ?? '' }] : [];
  });
  if (items.length < 2) { nav.remove(); return; }
  const caption = document.createElement('p');
  caption.textContent = title;
  nav.append(caption, ...items.map(({ id, text }) => {
    const a = document.createElement('a');
    a.href = `#${id}`;
    a.dataset.jump = id;
    a.textContent = text;
    return a;
  }));
}

let spy: IntersectionObserver | undefined;
/** Marks the section being read in "On this page". */
export function spySections(root: HTMLElement) {
  spy?.disconnect();
  const links = new Map([...root.querySelectorAll<HTMLElement>('.section-nav [data-jump]')].map((a) => [a.dataset.jump!, a]));
  const sections = [...links.keys()].map((id) => root.querySelector<HTMLElement>(`#${id}`)).filter((x): x is HTMLElement => !!x);
  if (!sections.length || !('IntersectionObserver' in window)) return;
  const visible = new Set<string>();
  spy = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) visible.add(e.target.id); else visible.delete(e.target.id); });
    const current = sections.find((s) => visible.has(s.id))?.id;
    if (!current) return;
    links.forEach((a, id) => {
      if (id !== current) { a.removeAttribute('aria-current'); return; }
      if (a.hasAttribute('aria-current')) return;
      a.setAttribute('aria-current', 'true');
      // On phones the list is one scrolling row: keep the current name in it.
      const row = a.parentElement!;
      if (row.scrollWidth > row.clientWidth) row.scrollLeft = a.offsetLeft - 20;
    });
  }, { rootMargin: '-15% 0px -70% 0px' });
  sections.forEach((s) => spy!.observe(s));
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

/** The head of a column of figures stands over the figures: both are set to the right. */
export function alignFigures(root: HTMLElement) {
  root.querySelectorAll<HTMLTableElement>('table.table').forEach((table) => {
    const row = [...(table.tBodies[0]?.rows ?? [])].find((r) => r.cells.length > 2);
    const head = table.tHead?.rows[0];
    if (row && head) [...row.cells].forEach((cell, i) => { if (cell.classList.contains('numcell')) head.cells[i]?.classList.add('numcell'); });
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
