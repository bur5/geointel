// A probability on its scale: the range as a band that is densest around the estimate, clear ends,
// a mark for the estimate and, where known, a tick for the world average. Never a bare bar: the
// range is part of the drawing, zero is a mark at zero, and "no data" is hatching with no mark.
export interface Range { p?: number; low: number; high: number }
export interface ScaleOptions {
  /** Colour class of the band: minimal, low, elevated, high, critical, active or good. */
  tone?: string;
  /** End of the scale, 0–1. Bars that are compared with each other must share it. */
  max?: number;
  /** World average, as a tick under the scale. */
  average?: number;
  /** Draw the figures under the scale. */
  ticks?: boolean;
  /** Says the same in words; without it the drawing is hidden from screen readers (text stands beside). */
  label?: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const at = (v: number) => `${Math.max(0, Math.min(100, v * 100)).toFixed(2).replace(/\.?0+$/, '')}%`;

/** The nearest round end of a scale for these values: 5, 10, 25, 50 or 100%. */
export function scaleMax(values: number[]): number {
  const top = Math.max(0, ...values);
  return [0.05, 0.1, 0.25, 0.5].find((m) => top <= m) ?? 1;
}
const STEPS: Record<number, number> = { 1: 0.25, 0.5: 0.1, 0.25: 0.05, 0.1: 0.02, 0.05: 0.01 };
/** Distance between the figures of a scale that ends at `max`. */
const stepOf = (max: number) => STEPS[max] ?? max / 4;
/** Figures under a scale, always whole per cents. */
export function scaleTicks(max = 1) {
  const n = Math.round(max / stepOf(max));
  const side = (i: number) => i > 0 && i < n && i * 2 !== n; // steps aside when there is little room
  return `<span class="gi-ticks" aria-hidden="true">${Array.from({ length: n + 1 }, (_, i) => `<i${side(i) ? ' class="gi-side"' : ''} style="left:${at(i / n)}">${Math.round((i / n) * max * 100)}${i === n ? '%' : ''}</i>`).join('')}</span>`;
}

export function probabilityScale(v: Range | undefined, o: ScaleOptions = {}): string {
  const max = o.max ?? 1;
  const said = o.label ? ` role="img" aria-label="${esc(o.label)}"` : ' aria-hidden="true"';
  const grid = ` style="--step:${at(stepOf(max) / max)}"`;
  if (!v) return `<span class="gi-scale is-none"${said}><span class="gi-track"></span></span>`;
  const low = Math.min(v.low, v.high) / max, high = Math.max(v.low, v.high) / max;
  const p = v.p === undefined ? undefined : v.p / max;
  // Where the band is densest, in per cent of its own width. Without an estimate it is even all along:
  // the drawing must not hint at a number the text does not give.
  const peak = p === undefined ? undefined : high > low ? Math.round(Math.max(0, Math.min(1, (p - low) / (high - low))) * 100) : 50;
  const average = o.average !== undefined && o.average <= max ? `<i class="gi-average" style="left:${at(o.average / max)}"></i>` : '';
  return `<span class="gi-scale${o.tone ? ` tone-${o.tone}` : ''}${v.p === 0 ? ' is-zero' : ''}"${said}><span class="gi-track"${grid}>
    <i class="gi-band${peak === undefined ? ' is-even' : ''}" style="left:${at(low)};width:max(3px, ${at(Math.min(1, high) - Math.min(1, low))})${peak === undefined ? '' : `;--peak:${peak}%`}"></i>${average}${p === undefined ? '' : `<i class="gi-mark" style="left:${at(p)}"></i>`}</span>${o.ticks ? scaleTicks(max) : ''}</span>`;
}

/** How sure the estimate is: one, two or three filled steps and the word itself. */
export function confidence(level: 'low' | 'medium' | 'high', words: string): string {
  const n = { low: 1, medium: 2, high: 3 }[level];
  return `<span class="gi-sure" title="${esc(words)}"><span aria-hidden="true">${[1, 2, 3].map((i) => `<i${i <= n ? ' class="on"' : ''}></i>`).join('')}</span><span class="sr-only">${esc(words)}</span></span>`;
}
