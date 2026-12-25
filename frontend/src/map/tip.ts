// What the map says about one country: beside the pointer with a mouse, as a card at the bottom of
// the map after a tap or a move with the arrow keys.
import { probabilityScale, scaleMax } from '../charts/probability';

/** Everything the map can show about a country; a plain text line stands in when a map has no more. */
export interface MapTip {
  name: string;
  /** Danger level as a coloured tile with its name. */
  level?: { n: number; name: string; note?: string };
  /** A probability is always shown with its range. */
  chance?: { p: number; low: number; high: number; text: string; range: string; tone?: string; average?: { p: number; text: string } };
  /** Short facts: what holds the level, what has changed. */
  facts: { label?: string; text: string; mark?: 'up' | 'down' }[];
}
export interface TipWords { open: string; close: string }
/** The facts as sentences, for the table and for screen readers. */
export const factsText = (facts: MapTip['facts']) => facts.map((f) => (f.label ? `${f.label}: ${f.text}` : f.text.charAt(0).toUpperCase() + f.text.slice(1)).replace(/[.\s]+$/, '')).join('. ');

const node = (tag: string, cls: string, text = '') => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

function content(tip: MapTip): HTMLElement[] {
  const parts: HTMLElement[] = [];
  const head = node('div', 'gi-tip-head');
  if (tip.level) {
    const tile = node('span', `danger-tile danger-${tip.level.n}`, String(tip.level.n));
    tile.setAttribute('aria-hidden', 'true');
    head.append(tile);
  }
  const title = node('div', 'gi-tip-title');
  title.append(node('strong', '', tip.name));
  if (tip.level) title.append(node('span', '', tip.level.name + (tip.level.note ? `, ${tip.level.note}` : '')));
  head.append(title);
  parts.push(head);
  if (tip.chance) {
    const box = node('div', 'gi-tip-chance');
    const value = node('div', 'gi-tip-value');
    value.append(node('b', '', tip.chance.text), node('span', '', tip.chance.range));
    const scale = node('div', '');
    const { average } = tip.chance;
    scale.innerHTML = probabilityScale(tip.chance, { ticks: true, max: scaleMax([tip.chance.high, average?.p ?? 0]), tone: tip.chance.tone, average: average?.p });
    box.append(value, scale);
    if (average) box.append(node('span', 'gi-tip-key', average.text));
    parts.push(box);
  }
  if (tip.facts.length) {
    const list = node('dl', 'gi-tip-facts');
    for (const f of tip.facts) {
      if (f.label) list.append(node('dt', '', f.label));
      list.append(node('dd', f.mark ? `is-${f.mark}` : '', f.text));
    }
    parts.push(list);
  }
  return parts;
}

export class Tip {
  private shown = '';
  constructor(private box: HTMLElement, private stage: HTMLElement, private words: TipWords, private open: (key: string) => void) {
    box.className = 'tooltip gi-tip';
    box.hidden = true;
    box.addEventListener('click', (event) => {
      const act = (event.target as HTMLElement).closest<HTMLElement>('[data-tip]')?.dataset.tip;
      if (act === 'close') this.hide();
      if (act === 'open') this.open(this.shown);
    });
  }
  get key() { return this.shown; }
  private fill(key: string, tip: MapTip, docked: boolean, canOpen: boolean) {
    if (key === this.shown && !this.box.hidden && this.box.classList.contains('is-docked') === docked) return;
    this.shown = key;
    this.box.classList.toggle('is-docked', docked);
    this.box.replaceChildren(...content(tip));
    if (docked) {
      const close = node('button', 'gi-tip-close') as HTMLButtonElement;
      close.type = 'button'; close.dataset.tip = 'close';
      close.setAttribute('aria-label', this.words.close);
      close.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
      this.box.append(close);
      if (canOpen) { const go = node('button', 'gi-tip-open', this.words.open) as HTMLButtonElement; go.type = 'button'; go.dataset.tip = 'open'; this.box.append(go); }
    }
    this.box.hidden = false;
  }
  /** Beside the pointer; keeps clear of the edges and of the pointer itself. */
  at(key: string, tip: MapTip, x: number, y: number) {
    this.fill(key, tip, false, false);
    const w = this.box.offsetWidth, h = this.box.offsetHeight;
    const W = this.stage.clientWidth, H = this.stage.clientHeight;
    const left = x + 16 + w > W - 4 ? x - 16 - w : x + 16;
    const top = y + 18 + h > H - 4 ? y - 14 - h : y + 18;
    this.box.style.transform = `translate(${Math.round(Math.max(4, Math.min(left, W - w - 4)))}px, ${Math.round(Math.max(4, Math.min(top, Math.max(4, H - h - 4))))}px)`;
  }
  dock(key: string, tip: MapTip, canOpen: boolean) { this.fill(key, tip, true, canOpen); this.box.style.transform = ''; }
  get docked() { return !this.box.hidden && this.box.classList.contains('is-docked'); }
  hide() { this.box.hidden = true; this.shown = ''; }
}
