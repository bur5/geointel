// The same map as a table: for screen readers, for the keyboard and for anyone who prefers a list.
// Every row says exactly what the map's tooltip says about the country.
export interface TableRow { key: string; name: string; /** what the map says, already escaped HTML */ says: string }
export interface TableWords { title: (n: number) => string; country: string; value: string }

/** Closed by default; the rows are made when it is opened, so it costs nothing until then. */
export function mapTable(box: HTMLElement, words: TableWords, rows: () => TableRow[], select: (key: string) => void) {
  const details = document.createElement('details');
  details.className = 'map-table';
  const summary = document.createElement('summary');
  details.append(summary);
  box.replaceChildren(details);
  const head = (text: string) => { const c = document.createElement('th'); c.scope = 'col'; c.textContent = text; return c; };
  const draw = () => {
    const list = rows();
    summary.textContent = words.title(list.length);
    details.querySelector('table')?.remove();
    if (!details.open) return;
    const table = document.createElement('table');
    table.createTHead().insertRow().append(head(words.country), head(words.value));
    const body = table.createTBody();
    for (const { key, name, says } of list) {
      const row = body.insertRow();
      const cell = document.createElement('th');
      cell.scope = 'row';
      const open = document.createElement('button');
      open.type = 'button'; open.className = 'link'; open.textContent = name;
      open.addEventListener('click', () => select(key));
      cell.append(open);
      row.append(cell);
      row.insertCell().innerHTML = says;
    }
    details.append(table);
  };
  details.addEventListener('toggle', draw);
  draw();
  return draw;
}
