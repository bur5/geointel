// Ways an escalation can go: the stages before an attack as steps, and the branches of a scenario as
// lines that split. Branch widths have three steps, the same as the words beside them, so the drawing
// never tells more than the text may.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Stages from calm to imminent as rising steps, in the colours of the risk scale. */
export function stageSteps(stages: string[], current: number, words: { now: string }): string {
  return `<ol class="ladder gi-stages" style="--n:${stages.length}">${stages.map((label, i) =>
    `<li class="${i === current ? 'current' : i < current ? 'passed' : ''}" style="--i:${i};--c:var(--d${Math.min(4, i + 1)});--on:var(--d${Math.min(4, i + 1)}-ink)"${i === current ? ' aria-current="step"' : ''}><span>${esc(label)}</span>${i === current ? `<b>${esc(words.now)}</b>` : ''}</li>`).join('')}</ol>`;
}

export interface Branch { /** labels from the first split to the last */ path: string[]; /** share of the first, then of the whole */ weight: number; /** words at the end of the line */ ends: string[] }
/** 1–3: the same limits as the scenario words (unlikely, possible, likely). */
const width = (w: number) => (w < 0.15 ? 1 : w < 0.5 ? 2 : 3);

export function branchTree(branches: Branch[], words: { root: string; label: string; ends: string[]; weight: (w: number) => string }): string {
  const firsts = [...new Set(branches.map((b) => b.path[0]))].map((name) => { const list = branches.filter((b) => b.path[0] === name); return { name, list, weight: list.reduce((s, b) => s + b.weight, 0) }; })
    .sort((a, b) => b.weight - a.weight);
  const rows = firsts.map((g) => `<li class="w-${width(g.weight)}"><div class="gi-fork"><b>${esc(g.name)}</b><span>${esc(words.weight(g.weight))}</span></div>
      <ul>${[...g.list].sort((a, b) => b.weight - a.weight).map((b) => `<li class="w-${width(b.weight / (g.weight || 1))}"><div class="gi-leaf"><b>${esc(b.path[1] ?? '')}</b><dl>${b.ends.map((e, i) => `<div><dt>${esc(words.ends[i])}</dt><dd>${esc(e)}</dd></div>`).join('')}</dl></div></li>`).join('')}</ul></li>`).join('');
  return `<div class="gi-tree" role="group" aria-label="${esc(words.label)}"><div class="gi-root">${esc(words.root)}</div><ul>${rows}</ul></div>`;
}
