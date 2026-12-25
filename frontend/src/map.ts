// The world map: an equal-area projection drawn to the size of its box, with names, zoom by wheel,
// pinch and keys, and a dot for every small state the 1:110m atlas leaves out.
import { geoEqualEarth, geoMercator, geoPath } from 'd3-geo';
import { feature, neighbors } from 'topojson-client';
import type { Feature, FeatureCollection, Geometry, Position } from 'geojson';
import type { GeometryCollection, Topology } from 'topojson-specification';
import atlas from 'world-atlas/countries-110m.json';
import { SMALL_STATES } from './places';

interface Place { name: string }
type Shape = Feature<Geometry, Place>;

const NS = 'http://www.w3.org/2000/svg';
const topology = atlas as unknown as Topology<{ countries: GeometryCollection<Place> }>;
const geography: FeatureCollection<Geometry, Place> = feature(topology, topology.objects.countries);
const land = geography.features.filter((country) => country.properties.name !== 'Antarctica');
// The outline the world is fitted to: Alaska, Samoa, the Arctic islands of Russia, Cape Horn. Hawaii may
// fall outside: that makes the whole map larger.
const EDGES = { type: 'MultiPoint', coordinates: [[-168.1, 65.6], [-164.5, 54.6], [-171, -14], [96, 81.2], [-68, -55.6], [178, -38]] } as const;
// Map shape key: ISO numeric id, or the shape name when the atlas has no id (e.g. Kosovo).
const shapeKey = (country: { id?: string | number; properties: Place }) =>
  country.id != null ? String(country.id) : 'name:' + country.properties.name;

export interface Insets { top: number; right: number; bottom: number; left: number }
export interface MapOptions {
  selected?: string;
  classOf: (key: string) => string;
  /** Tooltip content, already escaped HTML. */
  tipOf: (key: string, name: string) => string;
  /** Name written on the map and its priority (higher first); no name when empty. */
  nameOf?: (key: string, name: string) => string;
  rankOf?: (key: string) => number;
  /** Small figure after the name, e.g. the danger level: colour is never the only sign. */
  figureOf?: (key: string) => string;
  select: (key: string) => void;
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
  key: string; name: string; node: SVGElement; dot: boolean; area: number;
  /** Middle and size of the main part, for flights. */
  cx: number; cy: number; w: number; h: number; left: number; top: number;
  /** Where the name goes and how long the line inside the borders is there. */
  ax: number; ay: number; span: number;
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
  const lands = make('g', 'lands', root);
  const dots = make('g', 'dots', root);
  const labels = make('g', 'labels', root);
  labels.setAttribute('aria-hidden', 'true');

  // The seam runs through the Bering Strait, so Chukotka stays with the rest of Russia.
  const projection = geoEqualEarth().rotate([-11, 0]);
  const path = geoPath(projection);
  let width = 0, height = 0;
  let view: View = { k: 1, x: 0, y: 0 };
  let box: [number, number, number, number] = [0, 0, 1, 1];
  let inset: Insets = options.insets ?? { top: 0, right: 0, bottom: 0, left: 0 };
  let selected = options.selected ?? '';
  let shown: Set<string> | null = null;
  let frame = 0;
  let labelNodes: { node: SVGTextElement; item: Item; dx: number }[] = [];

  const items = new Map<string, Item>();
  const blank = (key: string, name: string, node: SVGElement, dot: boolean): Item => ({ key, name, node, dot, area: 0, cx: 0, cy: 0, w: 0, h: 0, left: 0, top: 0, ax: 0, ay: 0, span: 0 });
  for (const country of land) {
    const key = shapeKey(country);
    const node = make('path', 'country', lands);
    node.dataset.country = key;
    items.set(key, blank(key, country.properties.name, node, false));
  }
  for (const [key, name] of SMALL_STATES) {
    if (items.has(key)) continue;
    const node = make('g', 'country-dot', dots);
    node.dataset.country = key;
    make('circle', 'hit', node).setAttribute('r', '9');
    make('circle', 'mark', node).setAttribute('r', '3.4');
    items.set(key, blank(key, name, node, true));
  }

  /** Main island or mainland of a country: names and flights ignore far-off territories. */
  function mainPart(shape: Shape): Geometry {
    if (shape.geometry.type !== 'MultiPolygon') return shape.geometry;
    let best = shape.geometry.coordinates[0], size = -1;
    for (const part of shape.geometry.coordinates as Position[][][]) {
      const a = path.area({ type: 'Polygon', coordinates: part });
      if (a > size) { size = a; best = part; }
    }
    return { type: 'Polygon', coordinates: best };
  }
  /** Room for a name: the longest horizontal strip inside the outline, as near the middle as possible. */
  function nameLine(shape: Geometry, cy: number, h: number) {
    const ring = (shape as { coordinates: Position[][] }).coordinates[0].map((c) => projection([c[0], c[1]])).filter((c): c is [number, number] => !!c);
    const cuts = (y: number) => {
      const xs: number[] = [];
      for (let i = 1; i < ring.length; i += 1) {
        const [x1, y1] = ring[i - 1], [x2, y2] = ring[i];
        if ((y1 > y) !== (y2 > y)) xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
      xs.sort((a, b) => a - b);
      return xs.flatMap((x, i) => (i % 2 ? [] : [[x, xs[i + 1] ?? x] as [number, number]]));
    };
    let best = { ax: 0, ay: cy, span: 0 }, score = -1;
    const half = Math.min(5, h * 0.2); // half of the text height
    for (let step = -4; step <= 4; step += 1) {
      const y = cy + (step / 4) * h * 0.3;
      const above = cuts(y - half), below = cuts(y + half);
      for (const [a, b] of cuts(y)) {
        // Only the part that is inside at the top and at the bottom of the letters counts.
        const clip = (row: [number, number][], [p, q]: [number, number]) => row.map(([c, d]) => [Math.max(p, c), Math.min(q, d)] as [number, number]).sort((m, n) => (n[1] - n[0]) - (m[1] - m[0]))[0] ?? [p, p];
        const [p, q] = clip(below, clip(above, [a, b]));
        const span = q - p, value = Math.min(span, 105) * (1 - 0.1 * Math.abs(step));
        if (value > score) { score = value; best = { ax: (p + q) / 2, ay: y, span }; }
      }
    }
    return best;
  }
  const free = () => ({ x0: inset.left, y0: inset.top, x1: Math.max(inset.left + 60, width - inset.right), y1: Math.max(inset.top + 60, height - inset.bottom) });
  let zoomed: { k: number; lon: number; lat: number } | undefined;

  function fit() {
    const f = free();
    projection.fitExtent([[f.x0, f.y0], [f.x1, f.y1]], EDGES as never);
    const [[x0, y0], [x1, y1]] = path.bounds(EDGES as never);
    box = [x0, y0, x1, y1];
    for (const country of land) {
      const item = items.get(shapeKey(country))!;
      item.node.setAttribute('d', path(country) ?? '');
      const main = mainPart(country);
      const [cx, cy] = path.centroid(main as never);
      const [[a, b], [c, d]] = path.bounds(main as never);
      Object.assign(item, { cx, cy, left: a, top: b, w: c - a, h: d - b, area: path.area(main as never), ...nameLine(main, cy, d - b) });
    }
    for (const [key, , lon, lat] of SMALL_STATES) {
      const item = items.get(key);
      const at = projection([lon, lat]);
      if (item?.dot && at) Object.assign(item, { cx: at[0], cy: at[1], left: at[0], top: at[1], ax: at[0], ay: at[1] });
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
    lands.setAttribute('transform', `translate(${view.x.toFixed(2)} ${view.y.toFixed(2)}) scale(${view.k.toFixed(4)})`);
    // Dots grow with the map, so they do not crowd Europe on a phone.
    const size = Math.min(1.15, Math.max(0.52, (view.k * width) / 1500));
    for (const item of items.values()) if (item.dot) item.node.setAttribute('transform', `translate(${(item.cx * view.k + view.x).toFixed(1)} ${(item.cy * view.k + view.y).toFixed(1)}) scale(${size.toFixed(2)})`);
    for (const l of labelNodes) l.node.setAttribute('transform', `translate(${(l.item.ax * view.k + view.x + l.dx).toFixed(1)} ${(l.item.ay * view.k + view.y).toFixed(1)})`);
  }
  function remember() {
    const f = free();
    const at = projection.invert?.([((f.x0 + f.x1) / 2 - view.x) / view.k, ((f.y0 + f.y1) / 2 - view.y) / view.k]);
    if (!at) return;
    zoomed = { k: view.k, lon: at[0], lat: at[1] };
    if (options.memory) views.set(options.memory, zoomed);
  }
  const centred = (k: number, px: number, py: number): View => {
    const f = free();
    return limit({ k, x: (f.x0 + f.x1) / 2 - px * k, y: (f.y0 + f.y1) / 2 - py * k });
  };
  function place(lon: number, lat: number, k: number): View {
    const p = projection([lon, lat]);
    if (!k) { const f = free(); k = Math.max(1, Math.min(2.4, (1.13 * (f.y1 - f.y0)) / (box[3] - box[1]))); }
    return p ? centred(k, p[0], p[1]) : limit({ k: 1, x: 0, y: 0 });
  }
  function settle() { remember(); nameCountries(); }

  function move(to: View, animate = true) {
    cancelAnimationFrame(frame);
    const target = limit(to);
    if (!animate || calm() || !width) { view = target; paint(); settle(); return; }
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
      else { view = target; paint(); settle(); }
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
    const taken: [number, number, number, number][] = [];
    for (const item of items.values()) if (item.dot) { const x = item.cx * view.k + view.x, y = item.cy * view.k + view.y; taken.push([x - 4, y - 4, x + 4, y + 4]); }
    const own = svg.getBoundingClientRect();
    for (const el of options.avoid?.() ?? container.querySelectorAll('.map-controls')) { const r = el.getBoundingClientRect(); if (r.width) taken.push([r.left - own.left, r.top - own.top, r.right - own.left, r.bottom - own.top]); }
    const order = [...items.values()].map((item) => ({ item, rank: options.rankOf?.(item.key) ?? 0 }))
      .sort((a, b) => Number(b.item.key === selected) - Number(a.item.key === selected) || (b.rank * 260 + b.item.area) - (a.rank * 260 + a.item.area));
    for (const { item, rank } of order) {
      const isSelected = item.key === selected;
      if (shown && !shown.has(item.key) && !isSelected) continue;
      const name = options.nameOf(item.key, item.name);
      if (!name) continue;
      let x = item.ax * view.k + view.x;
      const y = item.ay * view.k + view.y;
      if (y < 0 || y > height - inset.bottom + 6) continue;
      const w = item.w * view.k, h = item.h * view.k;
      const size = isSelected ? 15 : w > 210 ? 15 : w > 110 ? 13.5 : 12.5;
      const figure = options.figureOf?.(item.key) ?? '';
      const text = lines(name);
      const font = `600 ${size}px ${family}`;
      const longest = Math.max(...text.map((l, i) => textWidth(l + (figure && i === text.length - 1 ? ' ' + figure : ''), font)));
      const tall = text.length * size * 1.08;
      const inside = !item.dot && longest * 0.95 < item.span * view.k * (text.length > 1 ? 0.92 : 1) && tall < h * 0.72;
      // Outside its borders a name is written only for the most dangerous; for the others when close enough.
      const world = view.k * width;
      const few = !!shown && shown.size <= 60; // a filtered map: every country left on it is named
      const always = (rank >= 4 || few) && world > 900 && (width > 600 || few || (!item.dot && longest < w * 0.95));
      if (!inside && !isSelected && !always && !(item.dot ? world > 5200 : w * 2.2 > longest && world > (rank >= 3 ? 1800 : 3600))) continue;
      if (inside) {
        const room = Math.max(0, (item.span * view.k - longest) / 2 - 6);
        x = Math.min(x + room, Math.max(x - room, Math.max(f.x0 - 8 + longest / 2, Math.min(f.x1 + 8 - longest / 2, x))));
      }
      const dx = (item.dot ? longest / 2 + 8 : 0) + x - (item.ax * view.k + view.x);
      x = item.ax * view.k + view.x;
      const rect: [number, number, number, number] = [x + dx - longest / 2 - 3, y - tall / 2 - 1, x + dx + longest / 2 + 3, y + tall / 2 + 1];
      if (!isSelected && taken.some((t) => rect[0] < t[2] && rect[2] > t[0] && rect[1] < t[3] && rect[3] > t[1])) continue;
      if (rect[1] < 2 || rect[0] < Math.min(f.x0, 6) - 4 || rect[2] > Math.max(f.x1, width - inset.right) + 4 || rect[3] > height - inset.bottom + 10) continue; // cut by the edge, under the panel or the scale
      taken.push(rect);
      const node = make('text', `label ${inside ? 'in' : 'out'} ${item.node.getAttribute('class')?.replace(/\b(country|country-dot|selected|changed|hover)\b/g, '').trim() ?? ''}`, labels);
      node.style.fontSize = `${size}px`;
      text.forEach((line, i) => {
        const span = make('tspan', '', node);
        span.setAttribute('x', '0');
        span.setAttribute('y', String(((i - (text.length - 1) / 2) * size * 1.08 + size * 0.34).toFixed(1)));
        span.textContent = line;
        if (figure && i === text.length - 1) { const n = make('tspan', 'fig', node); n.setAttribute('dx', '3'); n.textContent = figure; }
      });
      labelNodes.push({ node, item, dx });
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
    if (animate) move(next); else { cancelAnimationFrame(frame); view = limit(next); paint(); }
  };
  let nameTimer = 0;
  const nameSoon = () => { window.clearTimeout(nameTimer); nameTimer = window.setTimeout(settle, 120); };
  const keyAt = (target: EventTarget | null) => (target as Element | null)?.closest?.<SVGElement>('[data-country]')?.dataset.country;
  const hideTip = () => { if (tooltip) tooltip.hidden = true; };

  const abort = new AbortController();
  const on = <K extends keyof SVGElementEventMap>(type: K, fn: (e: SVGElementEventMap[K]) => void, extra: AddEventListenerOptions = {}) =>
    svg.addEventListener(type, fn as EventListener, { ...extra, signal: abort.signal });
  on('click', (event) => {
    if (swallow) { swallow = false; return; }
    const key = keyAt(event.target);
    if (key) { hideTip(); options.select(key); }
  });
  on('dblclick', (event) => { const [x, y] = local(event); zoomAt(x, y, 1.8, true); });
  on('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    cancelAnimationFrame(frame);
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) { moved = false; swallow = false; }
    if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); moved = true; }
  });
  on('pointermove', (event) => {
    const last = pointers.get(event.pointerId);
    if (!last) {
      if (event.pointerType === 'touch' || !tooltip) return;
      const key = keyAt(event.target);
      const item = key ? items.get(key) : undefined;
      if (!item) { hideTip(); return; }
      const html = options.tipOf(item.key, item.name);
      if (tooltip.dataset.html !== html) { tooltip.innerHTML = html; tooltip.dataset.html = html; }
      tooltip.hidden = false;
      const [x, y] = local(event);
      const left = x + 16 + tooltip.offsetWidth > width - inset.right ? x - tooltip.offsetWidth - 12 : x + 16;
      tooltip.style.transform = `translate(${Math.max(4, left)}px, ${Math.max(4, Math.min(height - tooltip.offsetHeight - 4, y + 14))}px)`;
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
  const button = (name: string, act: () => void) => (options.controls ?? container).querySelector(`[data-map="${name}"]`)?.addEventListener('click', act, { signal: abort.signal });
  const middle = (factor: number) => { const f = free(); zoomAt((f.x0 + f.x1) / 2, (f.y0 + f.y1) / 2, factor, true); };
  button('in', () => middle(1.6));
  button('out', () => middle(1 / 1.6));
  button('reset', world);

  // ---------------------------------------------------------------- size
  function resize() {
    const w = svg.clientWidth, h = svg.clientHeight;
    if (!w || !h || (w === width && h === height)) return;
    const had = !!width;
    width = w; height = h;
    if (tooltip) hideTip();
    cancelAnimationFrame(frame);
    fit();
    const start = had ? zoomed : options.memory ? views.get(options.memory) : undefined;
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
      const wide = view.k <= 1.001;
      inset = value;
      if (!width) return;
      const keep = zoomed;
      fit();
      if (moveNow) move(wide || !keep ? { k: 1, x: 0, y: 0 } : place(keep.lon, keep.lat, keep.k), false);
    },
    only(keys) { shown = keys; colour(); nameCountries(); },
    frame: frameOn,
    hover(key) { svg.querySelectorAll('.hover').forEach((n) => n.classList.remove('hover')); if (key) items.get(key)?.node.classList.add('hover'); },
    world,
    home() { if (options.focus) move(place(...options.focus)); else world(); },
    destroy() { cancelAnimationFrame(frame); window.clearTimeout(nameTimer); observer.disconnect(); abort.abort(); },
  };
}

export interface MapPoint { lat: number; lon: number; cls: string; title: string }

/** Zoomed map of one country with event locations; returns false if the shape is unknown. */
export function drawCountryMap(svg: SVGSVGElement, key: string, points: MapPoint[]): boolean {
  const target = geography.features.find((country) => shapeKey(country) === key);
  if (!target) return false;
  const extent = {
    type: 'FeatureCollection',
    features: [target, ...(points.length ? [{
      type: 'Feature', properties: {}, geometry: { type: 'MultiPoint', coordinates: points.map((p) => [p.lon, p.lat]) },
    }] : [])],
  };
  type Extent = Parameters<ReturnType<typeof geoMercator>['fitExtent']>[1];
  const projection = geoMercator().fitExtent([[16, 16], [584, 324]], extent as unknown as Extent);
  const draw = geoPath(projection);
  svg.replaceChildren();
  for (const country of geography.features) {
    const shape = document.createElementNS(NS, 'path');
    shape.setAttribute('d', draw(country) ?? '');
    shape.setAttribute('class', shapeKey(country) === key ? 'cm-target' : 'cm-land');
    svg.append(shape);
  }
  for (const point of points) {
    const xy = projection([point.lon, point.lat]);
    if (!xy) continue;
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', String(xy[0]));
    dot.setAttribute('cy', String(xy[1]));
    dot.setAttribute('r', point.cls.includes('red') ? '6' : '4.5');
    dot.setAttribute('class', 'cm-point ' + point.cls);
    const title = document.createElementNS(NS, 'title');
    title.textContent = point.title;
    dot.append(title);
    svg.append(dot);
  }
  return true;
}

let neighborIndex: Map<string, string[]> | undefined;
/** Land neighbours of a map shape (shared borders in the 1:110m atlas). */
export function neighboursOf(key: string): string[] {
  if (!neighborIndex) {
    const geometries = topology.objects.countries.geometries;
    const keys = geography.features.map((country) => shapeKey(country));
    const lists = neighbors(geometries as never) as number[][];
    neighborIndex = new Map(keys.map((k, i) => [k, (lists[i] ?? []).map((j) => keys[j])]));
  }
  return neighborIndex.get(key) ?? [];
}
