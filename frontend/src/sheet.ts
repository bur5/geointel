// Phones: the handle on top of the sheet makes the map taller or shorter. Drag it, tap it, or use
// the arrow keys; the sheet itself scrolls with the page, so nothing fights the finger.
let height: number | undefined; // px; undefined — the height from the stylesheet

export function mountSheet(root: HTMLElement) {
  const map = () => root.querySelector<HTMLElement>('.ws-map');
  const limits = () => ({ low: Math.round(window.innerHeight * 0.4), high: Math.round(window.innerHeight - 250) });
  const set = (value: number | undefined, smooth = false) => {
    height = value;
    root.classList.toggle('sheet-moves', smooth);
    if (value === undefined) root.style.removeProperty('--sheet-h'); else root.style.setProperty('--sheet-h', `${Math.round(value)}px`);
  };
  const big = () => { const { high } = limits(); return (height ?? 0) > high - 40; };
  const toggle = () => { window.scrollTo(0, 0); set(big() ? undefined : limits().high, true); };

  let drag: { y: number; h: number; scroll: number; moved: boolean } | undefined;
  root.addEventListener('pointerdown', (event) => {
    const grab = (event.target as HTMLElement).closest<HTMLElement>('.sheet-grab');
    const box = map();
    if (!grab || !box) return;
    grab.setPointerCapture(event.pointerId);
    drag = { y: event.clientY, h: box.offsetHeight, scroll: window.scrollY, moved: false };
  });
  root.addEventListener('pointermove', (event) => {
    if (!drag) return;
    const dy = event.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) < 5) return;
    drag.moved = true;
    const { low, high } = limits();
    const wanted = drag.h - drag.scroll + dy;
    // Down makes the map taller; up past the resting height slides the list over the map.
    if (wanted >= low) { set(Math.min(high, Math.max(low, wanted))); window.scrollTo(0, 0); } else { set(low); window.scrollTo(0, low - wanted); }
  });
  const end = () => {
    if (!drag) return;
    const { moved, h } = drag;
    drag = undefined;
    if (!moved || window.scrollY > 0) return;
    const { low, high } = limits();
    const now = height ?? h;
    if (now > low + (high - low) * 0.55) set(high, true); else set(undefined, true);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  let suppress = false;
  root.addEventListener('pointerup', () => { suppress = !!drag?.moved; }, true);
  root.addEventListener('click', (event) => {
    if (!(event.target as HTMLElement).closest('.sheet-grab')) return;
    if (suppress) { suppress = false; return; }
    toggle();
  });
}
/** A new country or page starts with the sheet at rest. */
export function restSheet(root: HTMLElement) { height = undefined; root.style.removeProperty('--sheet-h'); }
