// One small tooltip for every chart: anything with data-gi-tip="first line|second line" shows it on
// hover, on keyboard focus and on tap. The same facts are always in the text or the table nearby.
let box: HTMLElement | undefined;
function show(target: Element, x: number, y: number) {
  const lines = (target.getAttribute('data-gi-tip') ?? '').split('|');
  if (!box) { box = document.createElement('div'); box.className = 'gi-chart-tip'; box.setAttribute('aria-hidden', 'true'); document.body.append(box); }
  box.replaceChildren(...lines.map((text, i) => { const e = document.createElement(i === lines.length - 1 && i ? 'b' : 'span'); e.textContent = text; return e; }));
  box.hidden = false;
  const w = box.offsetWidth, h = box.offsetHeight;
  box.style.transform = `translate(${Math.round(Math.max(6, Math.min(x - w / 2, window.innerWidth - w - 6)))}px, ${Math.round(y - h - 12 < 6 ? y + 16 : y - h - 12)}px)`;
}
const hide = () => { if (box) box.hidden = true; };
const at = (e: Event) => (e.target as Element | null)?.closest?.('[data-gi-tip]') ?? null;

/** Call once for the element the charts live in. */
export function wireChartTips(root: HTMLElement) {
  root.addEventListener('pointermove', (e) => { const t = at(e); if (t) show(t, e.clientX, e.clientY); else hide(); });
  root.addEventListener('pointerleave', hide);
  root.addEventListener('focusin', (e) => { const t = at(e); if (t && (t as HTMLElement).matches(':focus-visible')) { const r = t.getBoundingClientRect(); show(t, r.left + r.width / 2, r.top); } });
  root.addEventListener('focusout', hide);
  // One tab stop per chart: the arrow keys walk through its points.
  root.addEventListener('keydown', (e) => {
    const step = ({ ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 } as Record<string, number>)[e.key], now = at(e);
    if (!step || !now?.hasAttribute('tabindex')) return;
    const list = [...(now.closest('svg')?.querySelectorAll<SVGElement>('[data-gi-tip][tabindex]') ?? [])];
    const next = list[list.indexOf(now as SVGElement) + step];
    e.preventDefault();
    if (!next) return;
    now.setAttribute('tabindex', '-1'); next.setAttribute('tabindex', '0'); next.focus();
  });
  window.addEventListener('scroll', hide, { passive: true });
}
