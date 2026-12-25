// Printing a page (or saving it as a PDF): the reasons for the advice and the list of sources are
// opened for the paper and folded back afterwards; other folded lists stay folded, their names say
// what else the site has. The paper layout itself is in styles/print.css.
const openedForPrint = new Set<HTMLDetailsElement>();

function openAll() {
  document.querySelectorAll<HTMLDetailsElement>('.advice details:not([open], .source-line *, .aud-more details), #sources details:not([open])').forEach((d) => {
    d.open = true;
    openedForPrint.add(d);
  });
}
function restore() {
  openedForPrint.forEach((d) => { d.open = false; });
  openedForPrint.clear();
}

export function wirePrint(root: HTMLElement) {
  window.addEventListener('beforeprint', openAll);
  window.addEventListener('afterprint', restore);
  root.addEventListener('click', (event) => {
    if ((event.target as HTMLElement).closest('[data-print]')) window.print();
  });
}
