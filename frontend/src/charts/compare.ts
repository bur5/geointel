// Several estimates on one scale: scenarios side by side, and one value before and after a change.
import { probabilityScale, scaleTicks } from './probability';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export interface CompareCell { low: number; high: number; /** only when the exact number may be shown */ p?: number; tone: string; text: string }
export interface CompareRow { title: string; href: string; current?: boolean; note?: string; cells: CompareCell[] }

/** A table whose cells are drawn: every row keeps its words and figures next to the drawing. */
export function compareTable(rows: CompareRow[], head: { first: string; columns: string[]; label: string }): string {
  return `<table class="gi-compare" aria-label="${esc(head.label)}"><thead><tr><th scope="col">${esc(head.first)}</th>${head.columns.map((c) => `<th scope="col"><span>${esc(c)}</span>${scaleTicks()}</th>`).join('')}</tr></thead><tbody>
    ${rows.map((r) => `<tr${r.current ? ' class="is-current"' : ''}><th scope="row"><a href="${esc(r.href)}"${r.current ? ' aria-current="true"' : ''}>${esc(r.title)}</a>${r.note ? `<small>${esc(r.note)}</small>` : ''}</th>
      ${r.cells.map((c, i) => `<td data-col="${esc(head.columns[i])}">${probabilityScale(c, { tone: c.tone })}<span>${esc(c.text)}</span></td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

export interface ChangeOptions { /** range of the value now */ low?: number; high?: number; max?: number; /** more of it is good news */ good?: boolean }
/** Before → after on a probability scale: hollow mark, arrow, filled mark, and the range of the new value. */
export function changeScale(from: number, to: number, o: ChangeOptions = {}): string {
  const max = o.max ?? 1;
  const at = (v: number) => Math.max(0, Math.min(100, (v / max) * 100));
  const [a, b] = [at(from), at(to)];
  const worse = to > from !== !!o.good;
  const band = o.low !== undefined && o.high !== undefined ? `<i class="gi-reach" style="left:${at(o.low).toFixed(2)}%;width:${Math.max(0.6, at(o.high) - at(o.low)).toFixed(2)}%"></i>` : '';
  return `<span class="gi-change ${from === to ? 'is-same' : worse ? 'is-worse' : 'is-better'}" aria-hidden="true">${band}<i class="gi-way${b < a ? ' is-back' : ''}" style="left:${Math.min(a, b).toFixed(2)}%;width:${Math.abs(b - a).toFixed(2)}%"></i><i class="gi-was" style="left:${a.toFixed(2)}%"></i><i class="gi-is" style="left:${b.toFixed(2)}%"></i></span>`;
}
