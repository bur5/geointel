// The interactive map: shapes, borders, dots for small countries, names, tooltip, legend filter,
// keyboard, table. A page gives it a colour class, a text and a short name for every country; the
// colours themselves come from the theme's CSS variables.
import { coarseLayer, detailLayer, GRID, placeOf, places, territoryName, type Layer } from './geo';
import { inkOn } from './ink';
import { scopeOf, wireLegend } from './legend';
import { dotPlaces, Names } from './names';
import { HEIGHT, project, WIDTH } from './project';
import { mapTable } from './table';
import { factsText, Tip, type MapTip } from './tip';
import { Navigator, type View } from './view';

export type { MapTip } from './tip';
export interface WorldMapOptions {
  selected?: string;
  /** Colour class: d-1…d-4, minimal…critical, active, v-…, role-…; '' for a shape without a value. */
  classOf: (key: string) => string;
  /** One line of text about a shape; used when `tip` has nothing better. */
  labelOf: (key: string, name: string) => string;
  select: (key: string) => void;
  /** First view: longitude, latitude, zoom. */
  focus?: [number, number, number];
  tip?: (key: string) => MapTip | undefined;
  /** Short name to write on the map; without it the name is taken from `labelOf`. */
  nameOf?: (key: string) => string | undefined;
  /** What a shape without a value means: a gap in the data (hatched) or simply not involved. */
  empty?: 'nodata' | 'plain';
  /** Pressing a country leads to another page: on phones the first press only shows the card. */
  leaves?: boolean;
  /** Order of the table rows, larger first. */
  orderOf?: (key: string) => number;
}

const NS = 'http://www.w3.org/2000/svg';
const svgEl = <K extends keyof SVGElementTagNameMap>(tag: K, cls = '') => { const e = document.createElementNS(NS, tag); if (cls) e.setAttribute('class', cls); return e; };

const WORDS = {
  ru: {
    kind: 'карта', hint: 'Стрелки — соседняя страна, Enter — выбрать, плюс и минус — масштаб, Shift со стрелками — сдвиг, 0 — весь мир. То же самое — в таблице под картой.',
    only: 'Показать на карте только эти страны', all: 'Показать все страны', open: 'Открыть страну', close: 'Закрыть подсказку',
    noData: 'нет данных', disputed: 'Статус территории оспаривается, отдельной оценки нет.',
    crimea: 'Статус оспаривается. Полосы — цвета Украины и России, отдельной оценки нет.',
    borders: 'Пунктир — спорные границы и линии контроля. Границы: Natural Earth; это не позиция GeoIntel о статусе территорий.',
    table: (n: number) => `Та же карта таблицей: ${n} стран`, country: 'Страна', value: 'Оценка', why: 'Подробности',
  },
  en: {
    kind: 'map', hint: 'Arrow keys: next country. Enter: select. Plus and minus: zoom. Shift with arrows: move the map. 0: whole world. The table below the map says the same.',
    only: 'Show only these countries on the map', all: 'Show all countries', open: 'Open the country', close: 'Close',
    noData: 'no data', disputed: 'The status of the territory is disputed; there is no separate estimate.',
    crimea: 'Status disputed. The stripes are the colours of Ukraine and Russia; there is no separate estimate.',
    borders: 'Dashed lines are disputed borders and lines of control. Borders: Natural Earth; they are not a GeoIntel position on the status of territories.',
    table: (n: number) => `The same map as a table: ${n} countries`, country: 'Country', value: 'Estimate', why: 'Details',
  },
};
/** Scale (pixels per world unit) from which the detailed borders are worth their weight. */
const FINE = 2.1;
/** Territories whose colour the map must not take from one side only. */
const SHARED: Record<string, [string, string]> = { 'name:Crimea': ['804', '643'] };
const DISPUTED = new Set(['732', 'name:Somaliland', 'name:N. Cyprus', 'name:Siachen Glacier']);

// The page is rebuilt when data arrive or a filter changes: the view and the legend choice stay.
const memory = new Map<string, { zoom: number; at: [number, number]; only: Set<string> }>();
const alive = new Set<{ stage: HTMLElement; end: () => void; theme: () => void; fonts: () => void }>();
let watching = false;
function watchTheme() {
  if (watching) return;
  watching = true;
  new MutationObserver(() => alive.forEach((m) => m.theme())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
  window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => alive.forEach((m) => m.theme()));
  document.fonts?.addEventListener?.('loadingdone', () => alive.forEach((m) => m.fonts()));
}

let lastScroll = 0;
window.addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true, capture: true });

export function mountWorldMap(stage: HTMLElement, o: WorldMapOptions): (key: string) => void {
  for (const m of alive) if (!m.stage.isConnected || m.stage === stage) { m.end(); alive.delete(m); }
  watchTheme();
  const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
  const words = WORDS[lang];
  const layer = coarseLayer();
  const id = stage.id + (o.focus ? ':' + o.focus.join() : '');
  const kept = memory.get(id);
  /** A page may keep its own level switch and only mark the map: data-only="4" means d-4. */
  const marked = () => (stage.dataset.only ?? '').split(' ').filter(Boolean).map((x) => (/^\d$/.test(x) ? `d-${x}` : x));
  let only = new Set(stage.dataset.only ? marked() : kept?.only);
  let peek: string | undefined;
  let selected = o.selected ?? '';
  let hovered = '', cursor = '';

  // ---------------------------------------------------------------- what each shape is
  const raw = new Map(places.map((p) => [p.key, SHARED[p.key] ? '' : o.classOf(p.key)]));
  const loading = o.empty !== 'plain' && ![...raw.values()].some(Boolean);
  const classOf = (key: string) => raw.get(key) || (o.empty === 'plain' || loading ? '' : 'nodata');
  const known = (key: string) => !!raw.get(key);
  const count = (token: string) => places.filter((p) => classOf(p.key).split(' ').includes(token)).length;
  // A choice made on a map of another kind means nothing here.
  if (!loading) for (const token of only) if (!count(token)) only.delete(token);
  const textOf = (key: string) => o.labelOf(key, territoryName(placeOf.get(key)!, lang));
  const nameOf = (key: string) => o.nameOf?.(key) ?? textOf(key).split(/: |\. /)[0];
  const tipOf = (key: string): MapTip => {
    const place = placeOf.get(key)!;
    if (SHARED[key]) return { name: territoryName(place, lang), facts: [{ text: words.crimea }] };
    const own = o.tip?.(key);
    if (own) return own;
    const text = textOf(key), name = nameOf(key);
    if (DISPUTED.has(key) && !known(key)) return { name, facts: [{ text: words.disputed }] };
    const rest = text.startsWith(name) ? text.slice(name.length).replace(/^[:.\s]+/, '') : text;
    return { name, facts: rest ? [{ text: rest.charAt(0).toUpperCase() + rest.slice(1) }] : known(key) || o.empty === 'plain' ? [] : [{ text: words.noData }] };
  };

  // ---------------------------------------------------------------- drawing
  const svg = stage.querySelector<SVGSVGElement>('svg')!;
  const title = svg.getAttribute('aria-label') ?? '';
  svg.replaceChildren();
  svg.classList.add('gi-map');
  svg.removeAttribute('viewBox');
  svg.setAttribute('role', 'application');
  svg.setAttribute('aria-roledescription', words.kind);
  svg.setAttribute('aria-label', title);
  const note = document.createElement('div');
  note.className = 'sr-only';
  note.id = `${stage.id}-hint`;
  note.textContent = words.hint;
  const live = document.createElement('div');
  live.className = 'sr-only';
  live.setAttribute('role', 'status');
  stage.querySelectorAll(':scope > .sr-only').forEach((n) => n.remove());
  stage.append(note, live);
  svg.setAttribute('aria-describedby', note.id);

  const defs = svgEl('defs');
  const pattern = (name: string, cls: string, width: number) => `<pattern id="${name}" patternUnits="userSpaceOnUse" width="6" height="6"><rect class="${cls}-bg" width="6" height="6"/><path class="${cls}-line" d="M0 0V6" stroke-width="${width}"/></pattern>`;
  defs.innerHTML = pattern('hatch', 'hatch', 4.4) + pattern('nodata', 'nodata', 2.2)
    + Object.entries(SHARED).map(([key, pair]) => `<pattern id="${stage.id}-${key.slice(5)}" patternUnits="userSpaceOnUse" width="8" height="8">${pair.map((k, i) => `<rect class="country ${classOf(k)}" x="${i * 4}" width="4.1" height="8"/>`).join('')}</pattern>`).join('');
  const patterns = [...defs.children];
  const world = svgEl('g', 'gi-world');
  world.setAttribute('aria-hidden', 'true');
  const land = svgEl('g', 'gi-land');
  const top = svgEl('g', 'gi-top'); // lines and dots: their sizes in map.css are in em of its font size
  const paths = new Map<string, SVGPathElement>();
  const [coast, border] = ['gi-coast', 'gi-border'].map((c) => svgEl('g', c));
  const [casing, disputed] = ['gi-disputed-case', 'gi-disputed'].map((c) => svgEl('path', c));
  const marks = svgEl('g', 'gi-changed');
  const dots = svgEl('g', 'gi-dots');
  const [hoverCase, hoverLine, pickCase, pickLine] = ['gi-case', 'gi-hover', 'gi-case', 'gi-picked'].map((c) => svgEl('path', c));
  const names = svgEl('g', 'gi-names');
  names.setAttribute('aria-hidden', 'true');
  places.forEach((p, i) => {
    if (!layer.shapes[i]) return; // Tuvalu: too small for a shape, always a dot
    const path = svgEl('path', `country ${classOf(p.key)}`);
    path.dataset.country = p.key;
    if (SHARED[p.key]) { path.setAttribute('class', 'gi-shared'); path.style.fill = `url(#${stage.id}-${p.key.slice(5)})`; }
    paths.set(p.key, path);
    land.append(path);
  });
  const dotEls = new Map<string, SVGCircleElement>();
  top.append(coast, border, casing, disputed, marks, dots, hoverCase, hoverLine, pickCase, pickLine);
  world.append(land, top);
  svg.append(defs, world, names);

  let detail: Layer = layer;
  const fine = new Set<string>(); // countries now drawn with detailed borders
  const changed = places.filter((p) => / changed\b/.test(` ${raw.get(p.key)}`)).map((p) => ({ key: p.key, el: marks.appendChild(svgEl('path')) }));
  const indexOf = new Map(places.map((p, i) => [p.key, i]));
  const shapeOf = (key: string) => (fine.has(key) ? detail : layer).shapes[indexOf.get(key) ?? -1] ?? '';
  const redraw = (key: string) => {
    paths.get(key)?.setAttribute('d', shapeOf(key));
    changed.find((c) => c.key === key)?.el.setAttribute('d', shapeOf(key));
  };
  function lines(next: Layer) {
    detail = next;
    for (const [g, blocks] of [[coast, next.coast], [border, next.border]] as const) g.replaceChildren(...blocks.map((d) => { const e = svgEl('path'); e.setAttribute('d', d); return e; }));
    casing.setAttribute('d', next.disputed); disputed.setAttribute('d', next.disputed);
  }
  /** Detailed borders for the countries in sight; the others wait until they are. */
  function sharpen() {
    if (detail === layer) return;
    const v = nav.view, seen = [-width * 0.25, -height * 0.25, width * 1.25, height * 1.25];
    places.forEach((p, i) => {
      const b = layer.boxes[i];
      if (!b || fine.has(p.key) || b[2] * v.s + v.x < seen[0] || b[0] * v.s + v.x > seen[2] || b[3] * v.s + v.y < seen[1] || b[1] * v.s + v.y > seen[3]) return;
      fine.add(p.key);
      redraw(p.key);
    });
    outline(hoverCase, hoverLine, hovered); outline(pickCase, pickLine, selected);
  }
  function soften() {
    lines(layer);
    const keys = [...fine];
    fine.clear();
    keys.forEach(redraw);
    outline(hoverCase, hoverLine, hovered); outline(pickCase, pickLine, selected);
  }
  /** A line round one country, on top of its neighbours; a ring when the country is a dot. */
  function outline(back: SVGPathElement, line: SVGPathElement, key: string) {
    const dot = key ? dotAt.get(key) : undefined;
    let d = key ? shapeOf(key) : '';
    if (dot) {
      const g = GRID, r = ((dot.r + 2) / nav.view.s) * g;
      d = `M${dot.x * g - r} ${dot.y * g}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
    }
    back.setAttribute('d', d); line.setAttribute('d', d);
  }

  // ---------------------------------------------------------------- frames
  let width = 0, height = 0, frame = 0;
  let dotAt = new Map<string, { x: number; y: number; r: number }>();
  const labels = new Names(names, getComputedStyle(stage).fontFamily, lang, (p) => (known(p.key) || p.size > 9 || SHARED[p.key] || DISPUTED.has(p.key) ? nameOf(p.key) : undefined));
  const controls = stage.querySelector<HTMLElement>('.map-controls');
  const reset = controls?.querySelector<HTMLButtonElement>('[data-map="reset"]');
  const less = controls?.querySelector<HTMLButtonElement>('[data-map="out"]');
  const nav = new Navigator(draw, settled);
  /** Is a point of the screen inside this country? Lets the name of a large one follow the window. */
  const inside = (key: string, x: number, y: number) => {
    const path = paths.get(key);
    return !!path?.isPointInFill?.(new DOMPoint(((x - nav.view.x) / nav.view.s) * GRID, ((y - nav.view.y) / nav.view.s) * GRID));
  };
  const arrange = (still = false) => labels.layout(nav.view, nav.zoom, width, height, covers, dotAt, selected, still ? inside : undefined);
  /** What lies over the map (its buttons, anything a page marks with data-map-cover): no names under it. */
  let covers: { x0: number; y0: number; x1: number; y1: number }[] = [];
  function look() {
    const m = svg.getBoundingClientRect();
    covers = [controls, ...scopeOf(stage).querySelectorAll<HTMLElement>('[data-map-cover]')].flatMap((el) => {
      const b = el?.getBoundingClientRect();
      if (!b?.width || b.right <= m.left || b.left >= m.right || b.bottom <= m.top || b.top >= m.bottom) return [];
      return [{ x0: b.left - m.left - 4, y0: b.top - m.top - 4, x1: b.right - m.left + 4, y1: b.bottom - m.top + 4 }];
    });
  }
  let lastScale = 0;
  function draw() {
    const v = nav.view;
    world.setAttribute('transform', `translate(${v.x.toFixed(2)} ${v.y.toFixed(2)}) scale(${(v.s / GRID).toFixed(6)})`);
    if (v.s !== lastScale) scaled(v);
    lastScale = v.s;
    if (frame++ % 6 === 0) arrange(); else labels.move(v);
  }
  /** Everything that keeps its size on screen while the world grows. */
  function scaled(v: View) {
    const px = GRID / v.s;
    top.style.fontSize = `${px}px`;
    patterns.forEach((p) => p.setAttribute('patternTransform', `scale(${px}) rotate(45)`));
    dotAt = dotPlaces(v, width, (key) => known(key));
    for (const [key, el] of dotEls) if (!dotAt.has(key)) { el.remove(); dotEls.delete(key); }
    for (const [key, d] of dotAt) {
      let el = dotEls.get(key);
      if (!el) { el = svgEl('circle', `country gi-dot ${classOf(key)}`); el.dataset.country = key; dotEls.set(key, el); dots.append(el); applyFilterTo(key, el); }
      el.setAttribute('cx', (d.x * GRID).toFixed(1)); el.setAttribute('cy', (d.y * GRID).toFixed(1)); el.setAttribute('r', (d.r * px).toFixed(2));
    }
    if (hovered && dotAt.has(hovered)) outline(hoverCase, hoverLine, hovered);
    if (selected) outline(pickCase, pickLine, selected);
  }
  function settled() {
    if (!stage.isConnected) return;
    look();
    // The map moved under a resting pointer: point again at what is there now.
    if (last && !fingers.size && performance.now() - engaged < 1500) {
      const { clientX, clientY } = last, target = document.elementFromPoint(clientX, clientY);
      if (target && svg.contains(target)) pointAt({ clientX, clientY, target });
    }
    const home = nav.atHome;
    svg.style.touchAction = home ? 'pan-y' : 'none';
    svg.classList.toggle('is-zoomed', !home);
    stage.classList.toggle('is-zoomed', !home); // for a page that lays something over the map
    if (reset) reset.disabled = home;
    if (less) less.disabled = home;
    const v = nav.view;
    memory.set(id, { zoom: nav.zoom, at: nav.toWorld(width / 2, height / 2), only });
    // Detailed borders once the coarse ones would show; back to the light ones at the world view.
    if (v.s > FINE) {
      if (detail !== layer) sharpen();
      else void detailLayer().then((d) => { if (d && stage.isConnected && nav.view.s > FINE && detail === layer) { lines(d); sharpen(); } });
    } else if (detail !== layer) soften();
    arrange(true);
  }
  function resize() {
    const box = svg.getBoundingClientRect();
    if (!box.width || !box.height || (Math.abs(box.width - width) < 0.5 && Math.abs(box.height - height) < 0.5)) return;
    const first = !width;
    width = box.width; height = box.height;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    look();
    nav.resize({ width, height, worldWidth: WIDTH, worldHeight: HEIGHT }, width < 560 ? 4 : 14);
    if (first) {
      const start = kept && kept.zoom > 1.01 ? nav.centred(kept.at, kept.zoom) : o.focus && !kept ? nav.centred(project(o.focus[0], o.focus[1]), o.focus[2]) : undefined;
      if (start) nav.jump(start);
    }
  }

  // ---------------------------------------------------------------- colours, filter
  // Colours are read from a hidden shape beside the map, so a page may fade or veil the map itself.
  const probe = svgEl('svg'), sample = svgEl('path');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.display = 'none';
  probe.append(sample);
  function theme() {
    if (!stage.isConnected) return;
    if (!probe.isConnected) scopeOf(stage).append(probe);
    const seen = new Map<string, { ink: string; halo: string } | undefined>();
    labels.paint((key) => {
      const cls = classOf(key);
      if (!seen.has(cls)) { sample.setAttribute('class', `country ${cls}`); seen.set(cls, cls ? inkOn(getComputedStyle(sample).fill) : undefined); }
      return seen.get(cls);
    });
    arrange(true);
  }
  const tokensOf = (key: string) => (SHARED[key] ? SHARED[key].flatMap((k) => classOf(k).split(' ')) : classOf(key).split(' '));
  const isOff = (key: string) => { const want = peek ? new Set([peek]) : only; return want.size > 0 && !tokensOf(key).some((t) => want.has(t)); };
  function applyFilterTo(key: string, el: Element) { el.classList.toggle('is-off', isOff(key)); }
  function filter() {
    for (const [key, el] of paths) applyFilterTo(key, el);
    for (const [key, el] of dotEls) applyFilterTo(key, el);
    labels.dim(isOff);
    redrawTable();
  }

  // ---------------------------------------------------------------- pointing at a country
  const tipBox = stage.querySelector<HTMLElement>('.tooltip') ?? stage.appendChild(document.createElement('div'));
  const tip = new Tip(tipBox, stage, words, (key) => { if (known(key)) o.select(key); });
  const point = (e: { clientX: number; clientY: number }): [number, number] => { const b = svg.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; };
  /** The country under the pointer: the nearest dot within reach, else the shape, else (touch) a shape close by. */
  function hit(e: { clientX: number; clientY: number; target: EventTarget | null }, reach: number, search = 0): string {
    const [x, y] = point(e);
    let best = '', near = reach;
    for (const [key, d] of dotAt) { const far = Math.hypot(d.x * nav.view.s + nav.view.x - x, d.y * nav.view.s + nav.view.y - y); if (far < near) { near = far; best = key; } }
    if (best) return best;
    const own = (e.target as Element | null)?.closest?.<SVGElement>('[data-country]')?.dataset.country;
    if (own) return own;
    for (let r = 4; r <= search; r += 4) for (let a = 0; a < 8; a++) {
      const t = document.elementFromPoint(e.clientX + r * Math.cos((a * Math.PI) / 4), e.clientY + r * Math.sin((a * Math.PI) / 4))?.closest<SVGElement>('[data-country]');
      if (t && svg.contains(t)) return t.dataset.country!;
    }
    return '';
  }
  function hover(key: string) {
    if (key === hovered) return;
    hovered = key;
    outline(hoverCase, hoverLine, key);
    svg.classList.toggle('is-over', !!key && known(key));
  }
  function pick(key: string) { selected = key; outline(pickCase, pickLine, key); }
  const narrow = () => width < 560;

  // ---------------------------------------------------------------- pointers
  const fingers = new Map<number, { x: number; y: number }>();
  let moved = false, pressed = '', pinch: { view: View; span: number; fx: number; fy: number } | undefined;
  let trail: { t: number; x: number; y: number }[] = [];
  let engaged = 0, pending = 0, last: PointerEvent | undefined;
  function pointAt(e: { clientX: number; clientY: number; target: EventTarget | null }) {
    const key = hit(e, 9);
    hover(key);
    if (key) { const [x, y] = point(e); tip.at(key, tipOf(key), x, y); } else if (!tip.docked) tip.hide();
  }
  svg.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    engaged = performance.now();
    pressed = e.pointerType;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 1) { moved = false; trail = [{ t: e.timeStamp, x: e.clientX, y: e.clientY }]; nav.stop(); }
    if (fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const [fx, fy] = point({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      pinch = { view: { ...nav.view }, span: Math.hypot(a.x - b.x, a.y - b.y) || 1, fx, fy };
      moved = true;
      tip.hide();
    }
  });
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) engaged = performance.now();
    const finger = fingers.get(e.pointerId);
    if (!finger) {
      if (e.pointerType === 'touch') return;
      last = e;
      pending ||= requestAnimationFrame(() => { pending = 0; if (last && !fingers.size) pointAt(last); });
      return;
    }
    const dx = e.clientX - finger.x, dy = e.clientY - finger.y;
    if (!moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 8 : 4)) return;
    if (!moved) { moved = true; hover(''); tip.hide(); }
    if (!svg.hasPointerCapture(e.pointerId)) svg.setPointerCapture(e.pointerId);
    svg.classList.add('is-dragging');
    finger.x = e.clientX; finger.y = e.clientY;
    if (pinch && fingers.size === 2) {
      const [a, b] = [...fingers.values()];
      const [px, py] = point({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      nav.pinch(pinch.view, Math.hypot(a.x - b.x, a.y - b.y) / pinch.span, pinch.fx, pinch.fy, px, py);
    } else if (!pinch) {
      nav.panBy(dx, dy);
      trail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY });
      if (trail.length > 6) trail.shift();
    }
  });
  const lift = (e: PointerEvent) => {
    if (!fingers.delete(e.pointerId)) return;
    svg.classList.remove('is-dragging');
    if (pinch) { if (!fingers.size) pinch = undefined; return; }
    const from = trail[0];
    if (moved && e.type === 'pointerup' && from && e.timeStamp - trail[trail.length - 1].t < 60) {
      const dt = Math.max(1, e.timeStamp - from.t);
      nav.throwBy((e.clientX - from.x) / dt, (e.clientY - from.y) / dt);
    }
  };
  svg.addEventListener('pointerup', lift);
  svg.addEventListener('pointercancel', lift);
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType !== 'touch' && !fingers.size) { last = undefined; hover(''); if (!tip.docked) tip.hide(); } });
  svg.addEventListener('click', (e) => {
    if (moved) { moved = false; return; }
    const touch = pressed === 'touch';
    const key = hit(e, touch ? 20 : 11, touch ? 16 : 0);
    cursor = key;
    if (!key) { tip.hide(); hover(''); return; }
    if (touch) { hover(key); tip.dock(key, tipOf(key), known(key) && !!o.leaves); if (o.leaves || !known(key)) return; }
    if (known(key)) { pick(key); o.select(key); }
  });
  svg.addEventListener('dblclick', (e) => { e.preventDefault(); const [x, y] = point(e); nav.zoomBy(2, x, y); });
  svg.addEventListener('wheel', (e) => {
    // Scrolling the page past the map must not zoom it: the pointer has to have moved over the map
    // since the last scroll. At the world view a turn down always scrolls the page on.
    const pinched = e.ctrlKey || e.metaKey;
    if (!pinched && (engaged <= lastScroll || (nav.atHome && e.deltaY > 0))) return;
    e.preventDefault();
    const [x, y] = point(e);
    engaged = performance.now();
    const delta = Math.max(-160, Math.min(160, e.deltaY * (e.deltaMode === 1 ? 24 : e.deltaMode === 2 ? 240 : 1)));
    if (!tip.docked) tip.hide();
    nav.wheelBy(delta * (pinched ? 0.011 : 0.0024), x, y);
  }, { passive: false });
  const onButton = (name: string, act: () => void) => controls?.querySelector(`[data-map="${name}"]`)?.addEventListener('click', act);
  onButton('in', () => nav.zoomBy(1.8));
  onButton('out', () => nav.zoomBy(1 / 1.8));
  onButton('reset', () => { nav.fly(nav.world(), 420); svg.focus({ preventScroll: true }); });

  // ---------------------------------------------------------------- keyboard
  const onScreen = (key: string, edge = 24) => { const p = placeOf.get(key)!; const x = p.x * nav.view.s + nav.view.x, y = p.y * nav.view.s + nav.view.y; return x > edge && y > edge && x < width - edge && y < height - edge; };
  function reveal(key: string) {
    const p = placeOf.get(key);
    if (p && !nav.atHome && !onScreen(key)) nav.fly(nav.centred([p.x, p.y], nav.zoom), 420);
  }
  function moveCursor(dx: number, dy: number) {
    const start = cursor || (selected && known(selected) && !isOff(selected) ? selected : '');
    if (!start) {
      const [cx, cy] = nav.toWorld(width / 2, height / 2);
      cursor = places.filter((p) => known(p.key) && !isOff(p.key)).sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))[0]?.key ?? '';
    } else if (!cursor) cursor = start;
    else {
      const from = placeOf.get(cursor)!;
      let best = '', score = Infinity;
      for (const p of places) {
        if (p.key === cursor || !known(p.key) || isOff(p.key)) continue;
        const ax = p.x - from.x, ay = p.y - from.y;
        const along = ax * dx + ay * dy, aside = Math.abs(ax * dy) + Math.abs(ay * dx);
        if (along <= 0 || aside > along * 1.6) continue;
        const s = along + aside * 2;
        if (s < score) { score = s; best = p.key; }
      }
      if (best) cursor = best;
    }
    if (!cursor) return;
    hover(cursor);
    reveal(cursor);
    const about = tipOf(cursor);
    if (narrow()) tip.dock(cursor, about, false);
    else { const p = placeOf.get(cursor)!; tip.at(cursor, about, p.x * nav.view.s + nav.view.x, p.y * nav.view.s + nav.view.y); }
    live.textContent = [about.name, about.level && `${about.level.n} — ${about.level.name}`, about.chance && `${about.chance.text} (${about.chance.range})`, factsText(about.facts)].filter(Boolean).join('. ');
  }
  const ARROWS: Record<string, [number, number]> = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
  svg.addEventListener('keydown', (e) => {
    const arrow = ARROWS[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (arrow && e.shiftKey) nav.panBy(-arrow[0] * 90, -arrow[1] * 90);
    else if (arrow) moveCursor(...arrow);
    else if (e.key === '+' || e.key === '=') nav.zoomBy(1.8);
    else if (e.key === '-' || e.key === '_') nav.zoomBy(1 / 1.8);
    else if (e.key === '0' || e.key === 'Home') nav.fly(nav.world(), 420);
    else if ((e.key === 'Enter' || e.key === ' ') && cursor && known(cursor)) { pick(cursor); o.select(cursor); }
    else if (e.key === 'Escape' && (tip.key || cursor)) { cursor = ''; hover(''); tip.hide(); }
    else return;
    e.preventDefault();
  });
  svg.addEventListener('blur', () => { if (!tip.docked) tip.hide(); hover(''); cursor = ''; });

  // ---------------------------------------------------------------- legend and table
  wireLegend(stage, words, count, (next) => { only = next; const m = memory.get(id); if (m) m.only = next; filter(); }, (token) => { peek = token; filter(); }, only);
  const card = scopeOf(stage);
  card.querySelectorAll('.gi-table, .gi-borders').forEach((n) => n.remove());
  const under = document.createElement('p');
  under.className = 'gi-borders';
  under.textContent = words.borders;
  card.append(under);
  const rows = () => places.filter((p) => known(p.key) && !isOff(p.key))
    .map((p) => ({ key: p.key, tip: tipOf(p.key), order: o.orderOf?.(p.key) ?? 0 }))
    .sort((a, b) => b.order - a.order || a.tip.name.localeCompare(b.tip.name, lang));
  const redrawTable = mapTable(under, { ...words, title: words.table }, rows, (key) => { pick(key); o.select(key); });
  const outside = new MutationObserver(() => { only = new Set(marked()); filter(); });
  outside.observe(stage, { attributes: true, attributeFilter: ['data-only'] });

  // ---------------------------------------------------------------- start
  lines(layer);
  for (const key of paths.keys()) redraw(key);
  outline(pickCase, pickLine, selected);
  resize();
  draw();
  theme();
  if (only.size) filter();
  const sizes = new ResizeObserver(resize);
  sizes.observe(svg);
  alive.add({ stage, theme, fonts: () => { labels.measureAgain(); arrange(true); }, end: () => { sizes.disconnect(); outside.disconnect(); nav.stop(); probe.remove(); } });
  return (key: string) => { pick(key); reveal(key); };
}
