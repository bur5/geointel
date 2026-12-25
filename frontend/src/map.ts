// The world map: an equal-area projection drawn to the size of its box, with names, zoom by wheel,
// pinch and keys, and a dot for every small state. The outlines (Natural Earth 1:50m, prepared once by
// scripts/build-map.mjs) come from map/geo.ts; the detailed ones are downloaded when someone zooms in.
import { coarseLayer, detailLayer, GRID, places, territoryName, type Layer } from './map/geo';
import { project, unproject } from './map/project';
import { SMALL_STATES } from './places';

export { drawCountryMap } from './map/country';
export { neighboursOf } from './map/geo';
export { mapTable } from './map/table';

const NS = 'http://www.w3.org/2000/svg';
/** Pixels per unit of the world frame from which the detailed borders are worth their weight. */
const FINE = 2.1;
/** A territory whose colour the map must not take from one side only: stripes of both. */
const SHARED: Record<string, [string, string]> = { 'name:Crimea': ['804', '643'] };
// The outline the world is fitted to: Alaska, Samoa, the Arctic islands of Russia, Cape Horn. Hawaii may
// fall outside: that makes the whole map larger.
const EDGES = [[-168.1, 65.6], [-164.5, 54.6], [-171, -14], [96, 81.2], [-68, -55.6], [178, -38]];

export interface Insets { top: number; right: number; bottom: number; left: number }
export interface MapOptions {
  selected?: string;
  lang: string;
  classOf: (key: string) => string;
  /** Tooltip content, already escaped HTML. */
  tipOf: (key: string, name: string) => string;
  /** Name written on the map and its priority (higher first, 5: the map is about this country); no name when empty. */
  nameOf?: (key: string, name: string) => string;
  rankOf?: (key: string) => number;
  /** Few countries have names here (a scenario): they are written as early as there is room. */
  sparse?: boolean;
  /** Small figure after the name, e.g. the danger level: colour is never the only sign. */
  figureOf?: (key: string) => string;
  /** Opens a country; false when there is nothing to open (a territory without its own estimate). */
  select: (key: string) => boolean | void;
  /** Starting view: longitude, latitude, zoom; zoom 0 fills the height of the box. */
  focus?: [number, number, number];
  /** Parts of the box covered by panels: the map keeps clear of them. */
  insets?: Insets;
  /** Wheel zooms at once (full-screen map) or only with Ctrl (a map inside a scrolling page). */
  wheel?: 'free' | 'ctrl';
  /** The view is kept under this name when the page is rebuilt. */
  memory?: string;
  /** Element that holds the zoom buttons; the map box itself by default. */
  controls?: ParentNode;
  /** Controls and titles standing over the map: no name is written under them. */
  avoid?: () => Element[];
}
export interface WorldMap {
  /** Re-reads colours, names and the selection without redrawing the shapes. */
  refresh: (options?: Partial<MapOptions>) => void;
  /** Marks a country and, with `fly`, moves to it; '' clears the mark. */
  select: (key: string, fly?: boolean) => void;
  insets: (value: Insets, move?: boolean) => void;
  /** Dims everything except these countries; null shows all. */
  only: (keys: Set<string> | null) => void;
  /** Moves so that all these countries are in view. */
  frame: (keys: string[]) => void;
  hover: (key: string | null) => void;
  world: () => void;
  /** Back to the starting view (`focus`), or to the whole world without one. */
  home: () => void;
  destroy: () => void;
}
interface View { k: number; x: number; y: number }
interface Item {
  key: string; index: number; name: string; node: SVGElement; dot: boolean; area: number;
  /** Middle and size of the main part, for flights. */
  cx: number; cy: number; w: number; h: number; left: number; top: number;
  /** Where the name goes and how long the line inside the borders is there. */
  ax: number; ay: number; span: number;
  ring?: Ring;
}

const views = new Map<string, { k: number; lon: number; lat: number }>();
const MAX_ZOOM = 14;
const calm = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.anim === 'off';
const ink = document.createElement('canvas').getContext('2d');
const widths = new Map<string, number>();
function textWidth(text: string, font: string) {
  const id = font + text;
  let w = widths.get(id);
  if (w === undefined) { if (ink) ink.font = font; w = ink ? ink.measureText(text).width : text.length * 6; widths.set(id, w); }
  return w;
}
/** Two lines for a long name, split at the space nearest the middle. */
function lines(name: string): string[] {
  const text = name.replace(/\u00a0/g, ' ');
  if (text.length < 13 || !text.includes(' ')) return [text];
  const mid = text.length / 2;
  let at = -1;
  for (let i = 0; i < text.length; i += 1) if (text[i] === ' ' && (at < 0 || Math.abs(i - mid) < Math.abs(at - mid))) at = i;
  return [text.slice(0, at), text.slice(at + 1)];
}

/** Smooth zoom-and-pan path between two views (van Wijk and Nuij, 2003). */
function flight(a: [number, number, number], b: [number, number, number]) {
  const [x0, y0, w0] = a, [x1, y1, w1] = b;
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
  if (d < 1e-3) return (t: number): [number, number, number] => [x1, y1, w0 * (w1 / w0) ** t];
  const b0 = (w1 * w1 - w0 * w0 + 4 * d * d) / (4 * w0 * d), b1 = (w1 * w1 - w0 * w0 - 4 * d * d) / (4 * w1 * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
  return (t: number): [number, number, number] => {
    const s = r0 + t * (r1 - r0);
    const u = (w0 / (2 * d)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0));
    return [x0 + u * dx, y0 + u * dy, (w0 * Math.cosh(r0)) / Math.cosh(s)];
  };
}

// Every map shows the same shapes in one frame of 1000 units; panels, windows and zoom only scale and move
// them. The seam runs through the Bering Strait, so Chukotka stays with the rest of Russia.
type Ring = [number, number][];
interface Measure { cx: number; cy: number; left: number; top: number; w: number; h: number; area: number; ax: number; ay: number; span: number }
interface Drawn { key: string; /** place in the shared list */ index: number; d: string; at: Measure; /** outline of the main part */ ring?: Ring }
let world1000: { edges: [number, number, number, number]; layer: Layer; shapes: Drawn[]; dots: Drawn[] } | undefined;

/** Twice the area of a ring and its centre. */
function centre(ring: Ring) {
  let twice = 0, x = 0, y = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const cross = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
    twice += cross; x += (ring[j][0] + ring[i][0]) * cross; y += (ring[j][1] + ring[i][1]) * cross;
  }
  return { area: Math.abs(twice) / 2, x: x / (3 * twice || 1), y: y / (3 * twice || 1) };
}
/** Horizontal strips inside an outline where a name can stand between the heights `from` and `to`; the best
 * first: long enough and near the middle. */
function strips(ring: Ring, from: number, to: number, half: number, enough: number, lo = -Infinity, hi = Infinity) {
  type Cut = [number, number];
  const cuts = (y: number) => {
    const xs: number[] = [];
    for (let i = 1; i < ring.length; i += 1) {
      const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
      if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
    }
    xs.sort((a, b) => a - b);
    return xs.flatMap((x, i): Cut[] => (i % 2 ? [] : [[x, xs[i + 1] ?? x]]));
  };
  // Only the part that is inside at the top and at the bottom of the letters counts.
  const clip = (row: Cut[], [p, q]: Cut) => row.map(([c, d]): Cut => [Math.max(p, c), Math.min(q, d)]).sort((m, n) => (n[1] - n[0]) - (m[1] - m[0]))[0] ?? [p, p];
  const found: { ax: number; ay: number; span: number; score: number }[] = [];
  for (let step = -4; step <= 4; step += 1) {
    const y = (from + to) / 2 + (step / 8) * (to - from);
    const above = cuts(y - half), below = cuts(y + half);
    for (const [a, b] of cuts(y)) {
      const [p, q] = clip(below, clip(above, [Math.max(a, lo), Math.min(b, hi)]));
      if (q > p) found.push({ ax: (p + q) / 2, ay: y, span: q - p, score: Math.min(q - p, enough) * (1 - 0.1 * Math.abs(step)) });
    }
  }
  return found.sort((a, b) => b.score - a.score);
}
/** Middle, size and place for the name, by the main island or mainland: far-off territories are ignored. */
function measure(layer: Layer, index: number): { at: Measure; ring: Ring } {
  let ring: Ring = [], main = { area: -1, x: 0, y: 0 };
  for (const polygon of layer.rings[index]) {
    const points: Ring = [];
    for (const a of polygon[0]) {
      const v = layer.arcs[a < 0 ? ~a : a], n = v.length / 2;
      for (let i = points.length ? 1 : 0; i < n; i += 1) { const k = a < 0 ? n - 1 - i : i; points.push([v[2 * k] / GRID, v[2 * k + 1] / GRID]); }
    }
    const c = centre(points);
    if (c.area > main.area) { main = c; ring = points; }
  }
  const xs = ring.map((c) => c[0]), ys = ring.map((c) => c[1]);
  const left = Math.min(...xs), top = Math.min(...ys), h = Math.max(...ys) - top;
  const { ax, ay, span } = strips(ring, main.y - h * 0.3, main.y + h * 0.3, Math.min(5, h * 0.2), 105)[0] ?? { ax: main.x, ay: main.y, span: 0 };
  return { ring, at: { cx: main.x, cy: main.y, left, top, w: Math.max(...xs) - left, h, area: main.area, ax, ay, span } };
}
function theWorld() {
  if (world1000) return world1000;
  const layer = coarseLayer();
  const ends = EDGES.map(([lon, lat]) => project(lon, lat));
  const edges = [Math.min(...ends.map((e) => e[0])), Math.min(...ends.map((e) => e[1])), Math.max(...ends.map((e) => e[0])), Math.max(...ends.map((e) => e[1]))] as [number, number, number, number];
  const small = new Set(SMALL_STATES.map(([key]) => key));
  const shapes = places.flatMap((place, index): Drawn[] => (small.has(place.key) || !layer.shapes[index] ? [] : [{ key: place.key, index, d: layer.shapes[index], ...measure(layer, index) }]));
  const dots = SMALL_STATES.map(([key, , lon, lat]): Drawn => {
    const [x, y] = project(lon, lat);
    return { key, index: places.findIndex((place) => place.key === key), d: '', at: { cx: x, cy: y, left: x, top: y, w: 0, h: 0, area: 0, ax: x, ay: y, span: 0 } };
  });
  return (world1000 = { edges, layer, shapes, dots });
}

export function drawMap(container: HTMLElement, first: MapOptions): WorldMap {
  let options = first;
  const svg = container.querySelector<SVGSVGElement>('svg')!;
  const tooltip = container.querySelector<HTMLElement>('.tooltip');
  const make = <K extends keyof SVGElementTagNameMap>(name: K, cls: string, parent: Element) => {
    const node = document.createElementNS(NS, name);
    if (cls) node.setAttribute('class', cls);
    parent.append(node);
    return node;
  };
  svg.removeAttribute('viewBox');
  svg.querySelector('g.map-layer')?.remove();
  const root = make('g', 'map-layer', svg);
  const defs = svg.querySelector('defs') ?? make('defs', '', svg);
  // Hatching keeps its size at any zoom: paint() undoes the scale of the map.
  const line = (name: string, width: number) => `<pattern id="${name}" patternUnits="userSpaceOnUse" width="6" height="6"><rect class="${name}-bg" width="6" height="6"/><line class="${name}-line" x1="0" y1="0" x2="0" y2="6" stroke-width="${width}"/></pattern>`;
  defs.innerHTML = line('hatch', 4.4) + line('nodata', 2.4) + Object.keys(SHARED).map((key) => `<pattern id="shared-${key.slice(5)}" patternUnits="userSpaceOnUse" width="8" height="8"><rect width="4" height="8"/><rect x="4" width="4" height="8"/><path class="shared-line" d="M0 0V8M4 0V8M8 0V8"/></pattern>`).join('');
  const patterns = [...defs.children];
  const lands = make('g', 'lands', root);
  const disputes = make('g', 'disputes', root);
  disputes.setAttribute('aria-hidden', 'true');
  const dots = make('g', 'dots', root);
  const labels = make('g', 'labels', root);
  labels.setAttribute('aria-hidden', 'true');

  const all = theWorld();
  let base = { s: 1, x: 0, y: 0 }; // from the reference box to this one, at zoom 1
  let width = 0, height = 0;
  let view: View = { k: 1, x: 0, y: 0 };
  let box: [number, number, number, number] = [0, 0, 1, 1];
  let inset: Insets = options.insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
  let selected = options.selected ?? '';
  let shown: Set<string> | null = null;
  let frame = 0;
  let labelNodes: { node: SVGTextElement; item: Item; dx: number; dy: number }[] = [];

  const items = new Map<string, Item>();
  const add = ({ key, index, at, ring }: Drawn, node: SVGElement, dot: boolean) => { node.dataset.country = key; items.set(key, { key, index, name: places[index] ? territoryName(places[index], options.lang) : '', node, dot, ring, ...at }); };
  for (const shape of all.shapes) {
    const node = make('path', 'country', lands);
    node.setAttribute('d', shape.d);
    if (SHARED[shape.key]) node.style.fill = `url(#shared-${shape.key.slice(5)})`;
    add(shape, node, false);
  }
  const [casing, dashes] = ['disputed-case', 'disputed'].map((cls) => make('path', cls, disputes));
  const setDisputes = (layer: Layer) => { casing.setAttribute('d', layer.disputed); dashes.setAttribute('d', layer.disputed); };
  setDisputes(all.layer);
  for (const state of all.dots) {
    const node = make('g', 'country-dot', dots);
    make('circle', 'hit', node).setAttribute('r', '9');
    make('circle', 'mark', node).setAttribute('r', '3.4');
    add(state, node, true);
  }

  // ---------------------------------------------------------------- detailed borders, for the countries in sight
  let fine: Layer | undefined;
  const sharp = new Set<string>();
  function detail() {
    const scale = view.k * base.s;
    if (scale < FINE) {
      if (sharp.size) { for (const key of sharp) { const item = items.get(key)!; item.node.setAttribute('d', all.layer.shapes[item.index]); } sharp.clear(); setDisputes(all.layer); }
      return;
    }
    if (!fine) { void detailLayer().then((layer) => { if (layer && svg.isConnected && !fine) { fine = layer; detail(); } }); return; }
    if (!sharp.size) setDisputes(fine);
    for (const item of items.values()) {
      if (item.dot || sharp.has(item.key) || !fine.shapes[item.index]) continue;
      const [x0, y0, x1, y1] = all.layer.boxes[item.index].map((v, i) => v * scale + (i % 2 ? base.y * view.k + view.y : base.x * view.k + view.x));
      // A little beyond the window, so that neighbours at its edge still share one border.
      if (x1 < -width * 0.3 || x0 > width * 1.3 || y1 < -height * 0.3 || y0 > height * 1.3) continue;
      item.node.setAttribute('d', fine.shapes[item.index]);
      sharp.add(item.key);
    }
  }

  const free = () => ({ x0: inset.left, y0: inset.top, x1: Math.max(inset.left + 60, width - inset.right), y1: Math.max(inset.top + 60, height - inset.bottom) });
  /** Where the running flight ends: panels and data that arrive on the way must not send the map back. */
  let goal: View | undefined;

  /** Fits the world into the free part of the box: arithmetic only, the outlines stay as they are. */
  function fit() {
    const f = free();
    const [x0, y0, x1, y1] = all.edges;
    const s = Math.min((f.x1 - f.x0) / (x1 - x0), (f.y1 - f.y0) / (y1 - y0));
    base = { s, x: (f.x0 + f.x1 - (x0 + x1) * s) / 2, y: (f.y0 + f.y1 - (y0 + y1) * s) / 2 };
    const X = (v: number) => v * s + base.x, Y = (v: number) => v * s + base.y;
    box = [X(x0), Y(y0), X(x1), Y(y1)];
    for (const { key, at } of [...all.shapes, ...all.dots]) {
      Object.assign(items.get(key)!, { cx: X(at.cx), cy: Y(at.cy), left: X(at.left), top: Y(at.top), w: at.w * s, h: at.h * s, area: at.area * s * s, ax: X(at.ax), ay: Y(at.ay), span: at.span * s });
    }
  }

  function limit(v: View): View {
    const f = free();
    const k = Math.max(1, Math.min(MAX_ZOOM, v.k));
    const axis = (pos: number, lo: number, hi: number, a: number, b: number) => {
      const size = (hi - lo) * k, room = b - a;
      if (size <= room + 1) return (a + b) / 2 - ((lo + hi) / 2) * k;
      const slack = room * 0.42; // edge countries can be pulled well into the free area
      return Math.max(b - slack - hi * k, Math.min(a + slack - lo * k, pos));
    };
    return { k, x: axis(v.x, box[0], box[2], f.x0, f.x1), y: axis(v.y, box[1], box[3], f.y0, f.y1) };
  }
  function paint() {
    const scale = (view.k * base.s) / GRID;
    for (const g of [lands, disputes]) g.setAttribute('transform', `translate(${(view.x + base.x * view.k).toFixed(2)} ${(view.y + base.y * view.k).toFixed(2)}) scale(${scale.toFixed(6)})`);
    for (const pattern of patterns) pattern.setAttribute('patternTransform', `rotate(45) scale(${(1 / scale).toFixed(3)})`);
    // Dots grow with the map, so they do not crowd Europe on a phone.
    const size = Math.min(1.15, Math.max(0.52, (view.k * width) / 1500));
    for (const item of items.values()) if (item.dot) item.node.setAttribute('transform', `translate(${(item.cx * view.k + view.x).toFixed(1)} ${(item.cy * view.k + view.y).toFixed(1)}) scale(${size.toFixed(2)})`);
    for (const l of labelNodes) l.node.setAttribute('transform', `translate(${(l.item.ax * view.k + view.x + l.dx).toFixed(1)} ${(l.item.ay * view.k + view.y + l.dy).toFixed(1)})`);
  }
  /** Middle of the free part of the box in degrees: a view that survives new panels and window sizes. */
  function where(v: View) {
    const f = free();
    const at = unproject((((f.x0 + f.x1) / 2 - v.x) / v.k - base.x) / base.s, (((f.y0 + f.y1) / 2 - v.y) / v.k - base.y) / base.s);
    return Number.isFinite(at[0] + at[1]) ? { k: v.k, lon: at[0], lat: at[1] } : undefined;
  }
  function remember() { const at = where(view); if (at && options.memory) views.set(options.memory, at); }
  const centred = (k: number, px: number, py: number): View => {
    const f = free();
    return limit({ k, x: (f.x0 + f.x1) / 2 - px * k, y: (f.y0 + f.y1) / 2 - py * k });
  };
  function place(lon: number, lat: number, k: number): View {
    const p = project(lon, lat);
    if (!k) { const f = free(); k = Math.max(1, Math.min(2.4, (1.13 * (f.y1 - f.y0)) / (box[3] - box[1]))); }
    return centred(k, p[0] * base.s + base.x, p[1] * base.s + base.y);
  }
  function settle() { remember(); nameCountries(); detail(); }

  function stop() { cancelAnimationFrame(frame); goal = undefined; }
  function move(to: View, animate = true) {
    stop();
    const target = limit(to);
    if (!animate || calm() || !width) { view = target; paint(); settle(); return; }
    goal = target;
    const f = free();
    const mx = (f.x0 + f.x1) / 2, my = (f.y0 + f.y1) / 2;
    const at = (v: View): [number, number, number] => [(mx - v.x) / v.k, (my - v.y) / v.k, width / v.k];
    const route = flight(at(view), at(target));
    const start = performance.now(), length = 520;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / length);
      const [px, py, w] = route(t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
      const k = width / w;
      view = { k, x: mx - px * k, y: my - py * k };
      paint();
      if (t < 1) frame = requestAnimationFrame(step);
      else { goal = undefined; view = target; paint(); settle(); }
    };
    labels.replaceChildren(); labelNodes = [];
    frame = requestAnimationFrame(step);
  }

  /** Names: the most dangerous and the largest first, each only where it does not touch another. */
  function nameCountries() {
    labels.replaceChildren();
    labelNodes = [];
    if (!options.nameOf || !width) return;
    const f = free();
    const family = getComputedStyle(svg).fontFamily;
    type Box = [number, number, number, number];
    const taken: Box[] = [];
    for (const item of items.values()) if (item.dot) { const x = item.cx * view.k + view.x, y = item.cy * view.k + view.y; taken.push([x - 4, y - 4, x + 4, y + 4]); }
    const own = svg.getBoundingClientRect();
    for (const el of options.avoid?.() ?? container.querySelectorAll('.map-controls')) { const r = el.getBoundingClientRect(); if (r.width) taken.push([r.left - own.left, r.top - own.top, r.right - own.left, r.bottom - own.top]); }
    // The countries the map is about go first, the smallest of them before the others: Armenia has one place for
    // its name, Azerbaijan can move onto the Caspian.
    const weight = (rank: number, area: number) => (rank >= 5 ? 1e9 - area : rank * 260 + area);
    const order = [...items.values()].map((item) => ({ item, rank: options.rankOf?.(item.key) ?? 0 }))
      .sort((a, b) => Number(b.item.key === selected) - Number(a.item.key === selected) || weight(b.rank, b.item.area) - weight(a.rank, a.item.area));
    for (const { item, rank } of order) {
      const isSelected = item.key === selected;
      if (shown && !shown.has(item.key) && !isSelected) continue;
      const name = options.nameOf(item.key, item.name);
      if (!name) continue;
      const w = item.w * view.k, h = item.h * view.k;
      const size = isSelected || w > 210 ? 16 : w > 110 ? 14.5 : 14;
      const figure = options.figureOf?.(item.key) ?? '';
      const text = lines(name);
      const font = `600 ${size}px ${family}`;
      const longest = Math.max(...text.map((l, i) => textWidth(l + (figure && i === text.length - 1 ? ' ' + figure : ''), font)));
      const tall = text.length * size * 1.08;
      const ax = item.ax * view.k + view.x, ay = item.ay * view.k + view.y;
      let spot: { x: number; y: number; box: Box; inside: boolean } | undefined;
      const place = (x: number, y: number, within: boolean) => {
        if (spot) return;
        const box: Box = [x - longest / 2 - 3, y - tall / 2 - 1, x + longest / 2 + 3, y + tall / 2 + 1];
        // Cut by the edge, under the panel or under the scale.
        if (box[1] < 2 || box[0] < Math.min(f.x0, 6) - 4 || box[2] > Math.max(f.x1, width - inset.right) + 4 || box[3] > height - inset.bottom + 10) return;
        if (!isSelected && taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) return;
        spot = { x, y, box, inside: within };
      };
      // 1. The usual place. Outside its borders a name is written only for the most dangerous; for the others when close enough.
      const inside = !item.dot && longest * 0.95 < item.span * view.k * (text.length > 1 ? 0.92 : 1) && tall < h * 0.72;
      const world = view.k * width;
      const few = shown ? shown.size <= 60 : !!options.sparse && rank >= 2; // every country left on a filtered map is named
      const always = isSelected || rank >= 5 || ((rank >= 4 || few) && world > 900 && (width > 600 || few || (!item.dot && longest < w * 0.95)));
      if (inside) {
        const room = Math.max(0, (item.span * view.k - longest) / 2 - 6);
        place(Math.min(ax + room, Math.max(ax - room, Math.max(f.x0 - 8 + longest / 2, Math.min(f.x1 + 8 - longest / 2, ax)))), ay, true);
      } else if (always || (item.dot ? world > 5200 : w * 2.2 > longest && world > (rank >= 3 ? 1800 : 3600))) place(ax + (item.dot ? longest / 2 + 8 : 0), ay, false);
      // 2. That place is taken or out of sight (Russia on a map of Europe): another one inside the part in view.
      if (!spot && item.ring && w > longest && h > tall * 1.4) {
        const scale = base.s * view.k, left = base.x * view.k + view.x, top = base.y * view.k + view.y;
        const from = Math.max(item.top * view.k + view.y, f.y0 - 6, 2) + tall / 2, to = Math.min((item.top + item.h) * view.k + view.y, f.y1 + 6, height) - tall / 2;
        if (to > from) {
          for (const row of strips(item.ring, (from - top) / scale, (to - top) / scale, tall / 2 / scale, (longest + 30) / scale, (Math.max(f.x0 - 10, 6) - left) / scale, (Math.min(f.x1 + 10, width - inset.right - 6) - left) / scale)) {
            if (row.span * scale > longest + 6) place(row.ax * scale + left, row.ay * scale + top, true);
          }
        }
      }
      // 3. A small country the map is about (Israel, Armenia, Taiwan): its name stands beside it.
      if (!spot && rank >= 5) {
        const cx = item.cx * view.k + view.x, cy = item.cy * view.k + view.y;
        for (const [side, up] of [[1, 0], [-1, 0], [0, -1], [0, 1]]) place(cx + side * (w / 2 + longest / 2 + 6), cy + up * (h / 2 + tall / 2 + 4), false);
      }
      if (!spot) continue;
      taken.push(spot.box);
      const node = make('text', `label ${spot.inside ? 'in' : 'out'} ${item.node.getAttribute('class')?.replace(/\b(country|country-dot|selected|changed|hover)\b/g, '').trim() ?? ''}`, labels);
      node.style.fontSize = `${size}px`;
      text.forEach((line, i) => {
        const span = make('tspan', '', node);
        span.setAttribute('x', '0');
        span.setAttribute('y', String(((i - (text.length - 1) / 2) * size * 1.08 + size * 0.34).toFixed(1)));
        span.textContent = line;
        if (figure && i === text.length - 1) { const n = make('tspan', 'fig', node); n.setAttribute('dx', '3'); n.textContent = figure; }
      });
      labelNodes.push({ node, item, dx: spot.x - ax, dy: spot.y - ay });
    }
    paint();
  }

  function colour() {
    for (const item of items.values()) {
      const cls = options.classOf(item.key);
      const base = item.dot ? 'country-dot' : 'country';
      item.node.setAttribute('class', `${base} ${cls}${item.key === selected ? ' selected' : ''}${shown && !shown.has(item.key) ? ' off' : ''}`);
      if (item.dot) (item.node as SVGGElement).style.display = cls ? '' : 'none';
    }
    // Both sides of a shared territory in the colours they have right now.
    for (const [key, sides] of Object.entries(SHARED)) defs.querySelectorAll(`#shared-${key.slice(5)} rect`).forEach((rect, n) => rect.setAttribute('class', `country ${options.classOf(sides[n])}${shown && !shown.has(sides[n]) ? ' off' : ''}`));
    const top = items.get(selected);
    if (top) top.node.parentNode?.append(top.node); // its outline is drawn above the neighbours
    root.classList.toggle('is-filtered', !!shown);
  }

  function flyTo(key: string) {
    const item = items.get(key);
    if (!item) return;
    const f = free();
    const near = item.dot ? 6 : Math.min((f.x1 - f.x0) * 0.42 / Math.max(item.w, 4), (f.y1 - f.y0) * 0.42 / Math.max(item.h, 4));
    move(centred(Math.max(1.35, Math.min(6, near)), item.cx, item.cy));
  }

  function frameOn(keys: string[]) {
    const boxes = keys.map((key) => items.get(key)).filter((i): i is Item => !!i);
    if (!boxes.length) return;
    const x0 = Math.min(...boxes.map((i) => i.left)), x1 = Math.max(...boxes.map((i) => i.left + i.w));
    const y0 = Math.min(...boxes.map((i) => i.top)), y1 = Math.max(...boxes.map((i) => i.top + i.h));
    const f = free();
    move(centred(Math.max(1, Math.min(6, 0.94 * Math.min((f.x1 - f.x0) / Math.max(x1 - x0, 1), (f.y1 - f.y0) / Math.max(y1 - y0, 1)))), (x0 + x1) / 2, (y0 + y1) / 2));
  }

  // ---------------------------------------------------------------- pointer, wheel, keys
  const pointers = new Map<number, { x: number; y: number }>();
  let moved = false, swallow = false, pinch = 0;
  const local = (e: { clientX: number; clientY: number }) => { const r = svg.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top] as const; };
  const zoomAt = (px: number, py: number, factor: number, animate = false) => {
    const k = Math.max(1, Math.min(MAX_ZOOM, view.k * factor));
    const next = { k, x: px - ((px - view.x) / view.k) * k, y: py - ((py - view.y) / view.k) * k };
    if (animate) move(next); else { stop(); view = limit(next); paint(); }
  };
  let nameTimer = 0;
  const nameSoon = () => { window.clearTimeout(nameTimer); nameTimer = window.setTimeout(settle, 120); };
  const keyAt = (target: EventTarget | null) => (target as Element | null)?.closest?.<SVGElement>('[data-country]')?.dataset.country;
  const hideTip = () => { if (tooltip) tooltip.hidden = true; };
  function showTip(key: string, x: number, y: number) {
    const item = items.get(key);
    if (!tooltip || !item) { hideTip(); return; }
    const html = options.tipOf(item.key, item.name);
    if (tooltip.dataset.html !== html) { tooltip.innerHTML = html; tooltip.dataset.html = html; }
    tooltip.hidden = false;
    const left = x + 16 + tooltip.offsetWidth > width - inset.right ? x - tooltip.offsetWidth - 12 : x + 16;
    tooltip.style.transform = `translate(${Math.max(4, left)}px, ${Math.max(4, Math.min(height - tooltip.offsetHeight - 4, y + 14))}px)`;
  }

  const abort = new AbortController();
  const on = <K extends keyof SVGElementEventMap>(type: K, fn: (e: SVGElementEventMap[K]) => void, extra: AddEventListenerOptions = {}) =>
    svg.addEventListener(type, fn as EventListener, { ...extra, signal: abort.signal });
  on('click', (event) => {
    if (swallow) { swallow = false; return; }
    const key = keyAt(event.target);
    if (key && options.select(key) === false) { const [x, y] = local(event); showTip(key, x, y); } // no page to open: say why
    else if (key) hideTip();
  });
  on('dblclick', (event) => { const [x, y] = local(event); zoomAt(x, y, 1.8, true); });
  on('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (goal) { stop(); settle(); }
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) { moved = false; swallow = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); moved = true; }
  });
  on('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) {
      if (event.pointerType === 'touch' || !tooltip) return;
      const key = keyAt(event.target);
      const [x, y] = local(event);
      if (key) showTip(key, x, y); else hideTip();
      return;
    }
    const dx = event.clientX - last.x, dy = event.clientY - last.y;
    if (!moved && Math.hypot(dx, dy) < (event.pointerType === 'touch' ? 8 : 4)) return;
    if (!moved) { moved = true; svg.classList.add('is-dragging'); }
    if (!svg.hasPointerCapture(event.pointerId)) svg.setPointerCapture(event.pointerId);
    last.x = event.clientX; last.y = event.clientY;
    hideTip();
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const [mx, my] = local({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      if (pinch > 0) zoomAt(mx, my, d / pinch);
      pinch = d;
      view = limit({ ...view, x: view.x + dx / 2, y: view.y + dy / 2 });
    } else view = limit({ ...view, x: view.x + dx, y: view.y + dy });
    paint();
  });
  const release = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) return;
    svg.classList.remove('is-dragging');
    if (moved) { swallow = event.type === 'pointerup'; settle(); }
  };
  on('pointerup', release);
  on('pointercancel', release);
  on('pointerleave', (event) => { hideTip(); if (!moved) release(event); });
  on('wheel', (event) => {
    if (options.wheel === 'ctrl' && !event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    hideTip();
    const [x, y] = local(event);
    zoomAt(x, y, Math.exp(-event.deltaY * (event.deltaMode === 1 ? 0.05 : event.ctrlKey ? 0.01 : 0.0018)));
    nameSoon();
  }, { passive: false });
  on('keydown', (event) => {
    const step: Record<string, [number, number]> = { ArrowUp: [0, 60], ArrowDown: [0, -60], ArrowLeft: [60, 0], ArrowRight: [-60, 0] };
    const f = free();
    if (step[event.key]) { view = limit({ ...view, x: view.x + step[event.key][0], y: view.y + step[event.key][1] }); paint(); nameSoon(); }
    else if (event.key === '+' || event.key === '=') zoomAt((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, 1.5, true);
    else if (event.key === '-') zoomAt((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, 1 / 1.5, true);
    else if (event.key === '0') world();
    else return;
    event.preventDefault();
  });
  const world = () => move({ k: 1, x: 0, y: 0 });
  const middle = (factor: number) => { const f = free(); zoomAt((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, factor, true); };
  // One listener on the frame, not on the buttons: the tools are redrawn when new data arrive.
  (options.controls ?? container).addEventListener('click', (event) => {
    const act = (event.target as Element).closest<HTMLElement>('[data-map]')?.dataset.map;
    if (act === 'in') middle(1.6); else if (act === 'out') middle(1 / 1.6); else if (act === 'reset') world();
  }, { signal: abort.signal });

  // ---------------------------------------------------------------- size
  function resize() {
    const w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    const had = !!width, from = goal ?? view;
    const start = had ? where(from) : options.memory ? views.get(options.memory) : undefined;
    stop();
    width = w; height = h;
    if (tooltip) hideTip();
    fit();
    view = start && start.k > 1.001 ? place(start.lon, start.lat, start.k) : options.focus && !had ? place(...options.focus) : limit({ k: 1, x: 0, y: 0 });
    paint();
    settle();
  }
  const observer = new ResizeObserver(resize);
  colour();
  resize();
  observer.observe(svg);
  // The first names are measured before the web font arrives: measure again once it has.
  void document.fonts?.ready.then(() => { widths.clear(); if (svg.isConnected) nameCountries(); });

  return {
    refresh(next) { if (next) options = { ...options, ...next }; if (next?.selected !== undefined) selected = next.selected; colour(); nameCountries(); },
    select(key, fly = false) { selected = key; colour(); if (fly && key) flyTo(key); else nameCountries(); },
    insets(value, moveNow = true) {
      const same = (Object.keys(value) as (keyof Insets)[]).every((k) => value[k] === inset[k]);
      if (same) return;
      if (!width) { inset = value; return; }
      const from = goal ?? view;
      const keep = from.k > 1.001 ? where(from) : undefined;
      const now = { s: view.k * base.s, x: view.x + base.x * view.k, y: view.y + base.y * view.k };
      inset = value;
      fit();
      if (moveNow) { move(keep ? place(keep.lon, keep.lat, keep.k) : { k: 1, x: 0, y: 0 }, false); return; }
      // The next flight starts from what is on the screen now.
      const k = now.s / base.s;
      view = { k, x: now.x - base.x * k, y: now.y - base.y * k };
    },
    only(keys) { shown = keys; colour(); nameCountries(); },
    frame: frameOn,
    hover(key) { svg.querySelectorAll('.hover').forEach((n) => n.classList.remove('hover')); if (key) items.get(key)?.node.classList.add('hover'); },
    world,
    home() { if (options.focus) move(place(...options.focus)); else world(); },
    destroy() { stop(); window.clearTimeout(nameTimer); observer.disconnect(); abort.abort(); },
  };
}
