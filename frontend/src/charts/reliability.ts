// Reliability: does "10%" come true one time in ten? Forecasts of past years are sorted into groups;
// each group is a point: what was forecast on average (across) and how often it happened (up). On the
// dashed line the forecast keeps its word. The bar shows how far chance alone could move the point.
import { scaleMax } from './probability';

export interface Group { forecast: number; observed: number; n: number }
export interface ReliabilityPanel { title: string; groups: Group[] }
export interface ReliabilityWords {
  across: string; up: string; more: string; less: string; perfect: string;
  point: (g: Group, low: string, high: string) => string; mean: (forecast: string, observed: string, n: number) => string;
  table: string; columns: [string, string, string, string]; pct: (p: number) => string;
}
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** 95% range of a share seen in n cases (Wilson), as in the check of the danger levels. */
export function wilson(share: number, n: number): [number, number] {
  if (!n) return [0, 1];
  const z = 1.96, d = 1 + (z * z) / n;
  const mid = (share + (z * z) / (2 * n)) / d, half = (z / d) * Math.sqrt((share * (1 - share)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

export function reliabilityPanel(p: ReliabilityPanel, w: ReliabilityWords): string {
  const S = 236, L = 34, B = 34, T = 24, R = 12;
  const max = scaleMax(p.groups.flatMap((g) => [g.forecast, g.observed]));
  const x = (v: number) => L + (Math.min(v, max) / max) * (S - L - R), y = (v: number) => S - B - (Math.min(v, max) / max) * (S - B - T);
  const f = (v: number) => v.toFixed(1);
  const ticks = [0, 1, 2, 3, 4, 5].map((i) => (i / 5) * max);
  const label = (v: number) => `${Math.round(v * 100)}${v === max ? '%' : ''}`;
  const grid = ticks.map((t) => `<path class="gi-grid" d="M${L} ${f(y(t))}H${S - R}"/><text class="gi-fig" x="${L - 5}" y="${f(y(t) + 3.5)}" text-anchor="end">${label(t)}</text><text class="gi-fig" x="${f(x(t))}" y="${S - B + 14}" text-anchor="${t === max ? 'end' : t === 0 ? 'start' : 'middle'}">${label(t)}</text>`).join('');
  const total = p.groups.reduce((s, g) => s + g.n, 0) || 1;
  const mean = (k: 'forecast' | 'observed') => p.groups.reduce((s, g) => s + g[k] * g.n, 0) / total;
  const points = p.groups.map((g, i) => {
    const [low, high] = wilson(g.observed, g.n);
    return `<g class="gi-point" tabindex="${i ? -1 : 0}" role="img" aria-label="${esc(w.point(g, w.pct(low), w.pct(high)))}" data-gi-tip="${esc(w.point(g, w.pct(low), w.pct(high)))}"><path class="gi-spread" d="M${f(x(g.forecast))} ${f(y(high))}V${f(y(low))}${high > max ? `M${f(x(g.forecast) - 3)} ${T + 4}l3 -4l3 4` : ''}"/><circle cx="${f(x(g.forecast))}" cy="${f(y(g.observed))}" r="4.5"/><circle class="gi-hit" cx="${f(x(g.forecast))}" cy="${f(y(g.observed))}" r="12"/></g>`;
  }).join('');
  // The two remarks stand where no point or spread crosses them.
  const bars = p.groups.map((g) => { const [low, high] = wilson(g.observed, g.n); return [x(g.forecast), Math.min(y(high), y(g.observed) - 7), Math.max(y(low), y(g.observed) + 7)]; });
  const clear = (from: number, step: number, base: number, wide: number) => {
    for (let i = 0; i < 16; i++) {
      const left = from + i * step;
      if (left < L + 4 || left + wide > S - R - 2) break;
      if (!bars.some(([bx, top, bottom]) => bx > left - 7 && bx < left + wide + 7 && top < base + 3 && bottom > base - 9)) return left;
    }
    return from;
  };
  const long = (text: string) => text.length * 5;
  const moreAt = clear(L + 6, 8, T + 12, long(w.more)), lessAt = clear(S - R - 4 - long(w.less), -8, S - B - 7, long(w.less));
  return `<figure class="gi-reliability"><figcaption><b>${esc(p.title)}</b><span>${esc(w.mean(w.pct(mean('forecast')), w.pct(mean('observed')), total))}</span></figcaption>
    <svg viewBox="0 0 ${S} ${S}" role="group" aria-label="${esc(p.title)}">${grid}<path class="gi-perfect" d="M${x(0)} ${y(0)}L${x(max)} ${y(max)}"/>
      <text class="gi-axis" x="2" y="10">${esc(w.up)}</text><text class="gi-zone" x="${f(moreAt)}" y="${T + 12}">${esc(w.more)}</text><text class="gi-zone" x="${f(lessAt)}" y="${S - B - 7}">${esc(w.less)}</text>
      ${points}<text class="gi-axis" x="${(L + S - R) / 2}" y="${S - 4}" text-anchor="middle">${esc(w.across)}</text></svg>
    <details><summary>${esc(w.table)}</summary><table class="gi-figures"><thead><tr>${w.columns.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead><tbody>${p.groups.map((g) => { const [low, high] = wilson(g.observed, g.n); return `<tr><td>${w.pct(g.forecast)}</td><td>${w.pct(g.observed)}</td><td>${w.pct(low)} – ${w.pct(high)}</td><td>${g.n}</td></tr>`; }).join('')}</tbody></table></details></figure>`;
}
