// Turns the legend a page already has into a filter: press a step and only its countries keep their
// colour. The legend's own markup, words and numbers stay as they are.
const FROM_SWATCH: Record<string, string> = {
  'sw-d1': 'd-1', 'sw-d2': 'd-2', 'sw-d3': 'd-3', 'sw-d4': 'd-4', 'sw-d5': 'has-5', 'sw-none': 'nodata', 'swatch-none': 'nodata', 'swatch-active': 'active',
  'sw-minimal': 'minimal', 'sw-low': 'v-low', 'sw-elevated': 'v-elevated', 'sw-high': 'v-high', 'sw-critical': 'v-critical',
  'role-party': 'role-party', 'role-frontline': 'role-frontline', 'role-ally': 'role-ally', 'role-economic': 'role-economic',
};
const RAMP = ['minimal', 'low', 'elevated', 'high', 'critical'];

/** Which class of countries a legend entry stands for. */
function meaning(item: Element): string | undefined {
  const own = RAMP.find((c) => item.classList.contains(c));
  if (own) return own;
  return [...(item.querySelector('i')?.classList ?? [])].map((c) => FROM_SWATCH[c]).find(Boolean);
}

export interface LegendWords { only: string; all: string }
/** Wires every legend next to the map; `present` hides the button role of steps with no countries. */
export function wireLegend(stage: HTMLElement, words: LegendWords, present: (token: string) => number, change: (tokens: Set<string>) => void, preview: (token?: string) => void, initial: Set<string>) {
  const home = stage.closest('.map-card, .affected-layout') ?? stage.parentElement;
  const chosen = new Set(initial);
  const buttons: HTMLButtonElement[] = [];
  let reset: HTMLButtonElement | undefined;
  const mark = () => {
    for (const b of buttons) b.setAttribute('aria-pressed', String(chosen.has(b.dataset.mapStep!)));
    home?.querySelectorAll('.gi-legend').forEach((l) => l.classList.toggle('is-filtered', chosen.size > 0));
    if (reset) reset.hidden = !chosen.size;
  };
  const set = (tokens: Iterable<string>) => { chosen.clear(); for (const x of tokens) chosen.add(x); mark(); change(new Set(chosen)); };
  home?.querySelectorAll<HTMLElement>('.danger-legend, .legend').forEach((legend) => {
    const items = legend.querySelectorAll<HTMLElement>('li, .legend-key, .ramp > span:not(.ramp-end)');
    legend.classList.add('gi-legend');
    items.forEach((item) => {
      const token = meaning(item);
      if (!token || !present(token) || item.querySelector('button')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'gi-step';
      button.dataset.mapStep = token;
      button.title = words.only;
      button.append(...item.childNodes);
      item.append(button);
      buttons.push(button);
      button.addEventListener('click', () => { const next = new Set(chosen); if (!next.delete(token)) next.add(token); set(next); });
      button.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') preview(token); });
      button.addEventListener('pointerleave', () => preview());
    });
    if (buttons.length && !reset) {
      reset = document.createElement('button');
      reset.type = 'button';
      reset.className = 'gi-legend-all';
      reset.textContent = words.all;
      reset.addEventListener('click', () => { set([]); buttons[0]?.focus(); });
      legend.after(reset);
    }
  });
  mark();
}
