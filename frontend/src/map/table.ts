// The same map as a table: for screen readers, for the keyboard and for anyone who prefers a list.
import type { MapTip } from './tip';

export interface TableRow { key: string; tip: MapTip; order: number }
export interface TableWords { title: (n: number) => string; country: string; value: string; why: string }

/** Closed by default; the rows are made when it is opened, so it costs nothing until then. */
export function mapTable(after: HTMLElement, words: TableWords, rows: () => TableRow[], select: (key: string) => void) {
  const box = document.createElement('details');
  box.className = 'gi-table';
  const summary = document.createElement('summary');
  box.append(summary);
  after.after(box);
  const cell = (tag: 'td' | 'th', text = '') => { const c = document.createElement(tag); c.textContent = text; return c; };
  const draw = () => {
    const list = rows();
    summary.textContent = words.title(list.length);
    if (!box.open) return;
    const table = document.createElement('table');
    const head = table.createTHead().insertRow();
    for (const title of [words.country, words.value, words.why]) { const th = cell('th', title); (th as HTMLTableCellElement).scope = 'col'; head.append(th); }
    const body = table.createTBody();
    for (const { key, tip } of list) {
      const row = body.insertRow();
      const name = cell('th') as HTMLTableCellElement;
      name.scope = 'row';
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'link'; open.textContent = tip.name;
      open.addEventListener('click', () => select(key));
      name.append(open);
      const value = cell('td');
      if (tip.level) {
        const tile = document.createElement('span');
        tile.className = `danger-tile danger-${tip.level.n}`; tile.textContent = String(tip.level.n);
        value.append(tile, ` ${tip.level.name}${tip.level.note ? `, ${tip.level.note}` : ''}`);
      } else value.textContent = tip.chance ? `${tip.chance.text} (${tip.chance.range})` : tip.facts[0]?.text ?? '';
      const rest = tip.level || tip.chance ? tip.facts : tip.facts.slice(1);
      row.append(name, value, cell('td', rest.map((f) => (f.label ? `${f.label}: ${f.text}` : f.text)).join('. ')));
    }
    box.querySelector('.gi-table-wrap')?.remove();
    const wrap = document.createElement('div');
    wrap.className = 'gi-table-wrap'; wrap.tabIndex = 0; wrap.setAttribute('role', 'region'); wrap.setAttribute('aria-label', summary.textContent ?? '');
    wrap.append(table);
    box.append(wrap);
  };
  box.addEventListener('toggle', draw);
  draw();
  return draw;
}
