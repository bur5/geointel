// History of a country's level as a small step line: height and colour say the same thing, a day
// without data is a gap, and a day when the method changed is marked, because a jump on that day may
// come from the method and not from events.
export interface LevelHistory {
  /** First day, YYYY-MM-DD. */
  from: string;
  /** One digit per day, 1–5; "-" when nothing was published. */
  levels: string;
  /** Days (from 0) on which a new version of the model came out. */
  versions?: [day: number, version: string][];
}
export interface HistoryWords { label: string; day: (iso: string) => string; level: (n: number) => string; none: string; version: (v: string) => string }

const DAY = 864e5;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export function levelHistory(h: LevelHistory, words: HistoryWords): string {
  const n = h.levels.length;
  if (n < 2) return '';
  const start = Date.parse(h.from + 'T00:00:00Z');
  const iso = (i: number) => new Date(start + i * DAY).toISOString().slice(0, 10);
  const W = 280, H = 66, L = 16, R = 12, T = 7, B = 15;
  const step = (W - L - R) / n;
  const top = Math.max(4, ...[...h.levels].map((c) => Number(c) || 0));
  const x = (i: number) => L + i * step;
  const y = (level: number) => T + ((top - level) / (top - 1)) * (H - T - B);
  // Runs of equal days: one coloured bar each, joined by thin risers.
  const runs: { from: number; to: number; level: number }[] = [];
  [...h.levels].forEach((c, i) => {
    const level = Number(c) || 0, last = runs.at(-1);
    if (last && last.level === level) last.to = i + 1; else runs.push({ from: i, to: i + 1, level });
  });
  const f = (v: number) => v.toFixed(1);
  const bars = runs.map((r, i) => {
    const said = `${words.day(iso(r.from))}${r.to - r.from > 1 ? ` – ${words.day(iso(r.to - 1))}` : ''}|${r.level ? words.level(r.level) : words.none}`;
    const next = runs[i + 1];
    const riser = next && r.level && next.level ? `<path class="gi-riser" d="M${f(x(r.to))} ${f(y(r.level))}V${f(y(next.level))}"/>` : '';
    return (r.level ? `<path class="gi-run lv-${r.level}" d="M${f(x(r.from))} ${f(y(r.level))}H${f(x(r.to))}"/>` : `<rect class="gi-gap" x="${f(x(r.from))}" y="${T}" width="${f(step * (r.to - r.from))}" height="${H - T - B}"/>`)
      + riser + `<rect class="gi-hit" data-gi-tip="${esc(said)}" x="${f(x(r.from))}" y="0" width="${f(step * (r.to - r.from))}" height="${H - B}"/>`;
  }).join('');
  const grid = Array.from({ length: top }, (_, i) => i + 1).map((l) => `<path class="gi-grid" d="M${L} ${f(y(l))}H${W - R}"/><text class="gi-fig" x="${L - 6}" y="${f(y(l) + 3.5)}" text-anchor="end">${l}</text>`).join('');
  const versions = (h.versions ?? []).filter(([i]) => i > 0 && i < n).map(([i, v]) => `<path class="gi-version" data-gi-tip="${esc(`${words.day(iso(i))}|${words.version(v)}`)}" d="M${f(x(i))} ${T - 5}V${H - B + 2}"/>`).join('');
  const last = Number(h.levels[n - 1]) || 0;
  const said = `${words.label}. ${runs.map((r) => `${words.day(iso(r.from))}: ${r.level ? words.level(r.level) : words.none}`).join('; ')}`;
  return `<svg class="gi-history" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(said)}">${grid}${versions}${bars}
    ${last ? `<circle class="gi-now lv-${last}" cx="${f(x(n))}" cy="${f(y(last))}" r="4.5"/>` : ''}
    <text class="gi-fig" x="${L}" y="${H - 2}">${esc(words.day(iso(0)))}</text><text class="gi-fig" x="${W - R}" y="${H - 2}" text-anchor="end">${esc(words.day(iso(n - 1)))}</text></svg>`;
}

/** How a factor (×1 = as usual) moved over the last weeks: line, the usual level, the last value. */
export function factorHistory(series: [string, number][], words: { label: string; usual: string; day: (iso: string) => string; value: (v: number) => string }): string {
  if (series.length < 3) return '';
  const W = 280, H = 66, L = 2, R = 44, T = 8, B = 15;
  // Equal steps for "twice as much" and "half as much".
  const logs = series.map(([, v]) => Math.log(Math.max(v, 0.05)));
  const hi = Math.max(Math.log(1.5), ...logs), lo = Math.min(Math.log(1 / 1.2), ...logs);
  const x = (i: number) => L + (i / (series.length - 1)) * (W - L - R);
  const y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const f = (v: number) => v.toFixed(1);
  const line = logs.map((v, i) => `${i ? 'L' : 'M'}${f(x(i))} ${f(y(v))}`).join('');
  const last = series.length - 1, wide = (W - L - R) / series.length;
  const hits = series.map(([d, v], i) => `<rect class="gi-hit" data-gi-tip="${esc(`${words.day(d)}|${words.value(v)}`)}" x="${f(x(i) - wide / 2)}" y="0" width="${f(wide)}" height="${H - B}"/>`).join('');
  return `<svg class="gi-history" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(`${words.label}: ${words.day(series[0][0])} ${words.value(series[0][1])}, ${words.day(series[last][0])} ${words.value(series[last][1])}`)}">
    <path class="gi-usual" d="M${L} ${f(y(0))}H${W - R}"/><text class="gi-fig" x="${W - R + 5}" y="${f(Math.abs(y(0) - y(logs[last])) < 11 ? y(0) + (logs[last] > 0 ? 12 : -5) : y(0) + 3.5)}">${esc(words.usual)}</text>
    <path class="gi-line" d="${line}"/><circle class="gi-now" cx="${f(x(last))}" cy="${f(y(logs[last]))}" r="4"/>
    <text class="gi-end" x="${W - R + 8}" y="${f(y(logs[last]) + 4)}">${esc(words.value(series[last][1]))}</text>${hits}
    <text class="gi-fig" x="${L}" y="${H - 2}">${esc(words.day(series[0][0]))}</text><text class="gi-fig" x="${W - R}" y="${H - 2}" text-anchor="end">${esc(words.day(series[last][0]))}</text></svg>`;
}
