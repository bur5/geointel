// Reveal once: big figures rise into place, bars grow to their value and the map takes its colours
// the first time they come into view. Each happens once per visit to the page, never again on a
// re-render, never in print, and not at all with "reduce motion" or the switch in the header.
import { motionOn } from './motion';

const shown = new Set<string>();
let observer: IntersectionObserver | undefined;

const can = () => motionOn() && 'IntersectionObserver' in window;

function show(el: Element) {
  shown.add((el as HTMLElement).dataset.revealKey ?? '');
  el.classList.add('is-in');
  observer?.unobserve(el);
}

/** Marks what is still to be revealed on this page; `page` keeps the countries and pages apart. */
export function reveal(root: HTMLElement, page: string) {
  observer?.disconnect();
  observer = undefined;
  const items = [...root.querySelectorAll<HTMLElement>('[data-reveal]')];
  items.forEach((el, i) => { el.dataset.revealKey = `${page}|${el.dataset.reveal}|${i}`; });
  if (!can()) { items.forEach((el) => el.classList.add('is-in')); return; }
  observer = new IntersectionObserver((entries) => {
    // Neighbours that come into view together follow each other by 45 ms.
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      (e.target as HTMLElement).style.transitionDelay = `${Math.min(i, 8) * 45}ms`;
      show(e.target);
    });
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const el of items) {
    if (shown.has(el.dataset.revealKey!)) el.classList.add('is-in'); else observer.observe(el);
  }
}

/** The map: countries start in the colour of land and take their level colours, calm ones first. */
export function holdMap(stage: HTMLElement | null, ready: boolean) {
  if (!stage || !can() || shown.has('map')) return;
  stage.classList.add('is-veiled');
  if (!ready) return;
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    shown.add('map');
    // Two frames: the veiled colours are painted first, so the change to the real ones is a transition.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      stage.classList.add('is-revealing');
      stage.classList.remove('is-veiled');
      window.setTimeout(() => stage.classList.remove('is-revealing'), 1400);
    }));
  }, { threshold: 0.15 });
  seen.observe(stage);
}
