// Zoomed map of one country with the places of past events (the "Natural hazards" section).
import { coarseLayer, detailLayer, GRID, places, type Layer } from './geo';
import { project, unproject } from './project';

export interface MapPoint { lat: number; lon: number; cls: string; title: string }
const NS = 'http://www.w3.org/2000/svg';
const W = 600, H = 340, PAD = 18;
const RAD = Math.PI / 180;
/** Web Mercator: right angles stay right, which suits a single country. */
const mercator = (lon: number, lat: number): [number, number] => [lon * RAD, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * RAD) / 2))];
type Box = [number, number, number, number];
const grow = (b: Box, [x, y]: [number, number]) => { b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); };

function draw(svg: SVGSVGElement, layer: Layer, index: number, points: MapPoint[]) {
  const cache = new Map<number, [number, number][]>();
  const arc = (k: number) => {
    if (!cache.has(k)) { const v = layer.arcs[k]; cache.set(k, Array.from({ length: v.length / 2 }, (_, i) => mercator(...unproject(v[2 * i] / GRID, v[2 * i + 1] / GRID)))); }
    return cache.get(k)!;
  };
  const ring = (r: number[]) => r.flatMap((a) => (a < 0 ? [...arc(~a)].reverse() : arc(a)));
  // The same side of the date line for the points as for the country's own shape.
  const home = places[index];
  const east = unproject(home.x, home.y)[0];
  const spot = (p: MapPoint) => mercator(p.lon < east - 180 ? p.lon + 360 : p.lon > east + 180 ? p.lon - 360 : p.lon, p.lat);
  const box: Box = [Infinity, Infinity, -Infinity, -Infinity];
  for (const poly of layer.rings[index] ?? []) for (const q of ring(poly[0])) grow(box, q);
  if (!layer.shapes[index]) grow(box, mercator(...unproject(home.x, home.y)));
  for (const p of points) grow(box, spot(p));
  const size = Math.max(box[2] - box[0], 0.004), tall = Math.max(box[3] - box[1], 0.004);
  const k = Math.min((W - 2 * PAD) / size, (H - 2 * PAD) / tall);
  const tx = W / 2 - ((box[0] + box[2]) / 2) * k, ty = H / 2 - ((box[1] + box[3]) / 2) * k;
  const put = ([x, y]: [number, number]): [number, number] => [x * k + tx, y * k + ty];
  // Only what can be seen: the world frame of the window, a little wider.
  const near = (i: number) => {
    const a = project(((-tx) / k) / RAD, 0)[0], b = project(((W - tx) / k) / RAD, 0)[0];
    return i === index || places[i].x > Math.min(a, b) - 160 && places[i].x < Math.max(a, b) + 160;
  };
  svg.replaceChildren();
  const add = (cls: string, d: string) => { const e = document.createElementNS(NS, 'path'); e.setAttribute('class', cls); e.setAttribute('d', d); svg.append(e); };
  const path = (i: number) => layer.rings[i].map((poly) => poly.map((r) => 'M' + ring(r).map((q) => { const [x, y] = put(q); return `${x.toFixed(1)},${y.toFixed(1)}`; }).join('L') + 'Z').join('')).join('');
  places.forEach((_, i) => { if (i !== index && layer.rings[i] && near(i)) add('cm-land', path(i)); });
  if (layer.rings[index]) add('cm-target', path(index));
  else { const [x, y] = put(mercator(...unproject(home.x, home.y))); add('cm-target', `M${x - 5} ${y}a5 5 0 1 0 10 0a5 5 0 1 0 -10 0z`); }
  for (const p of points) {
    const [x, y] = put(spot(p));
    const dot = document.createElementNS(NS, 'circle');
    dot.setAttribute('cx', x.toFixed(1)); dot.setAttribute('cy', y.toFixed(1));
    dot.setAttribute('r', p.cls.includes('red') ? '6' : '4.5');
    dot.setAttribute('class', 'cm-point ' + p.cls);
    const title = document.createElementNS(NS, 'title');
    title.textContent = p.title;
    dot.append(title);
    svg.append(dot);
  }
}

/** Draws at once with the light borders and again with the detailed ones when the map comes into view.
 * Returns false when the map has no such shape. */
export function drawCountryMap(svg: SVGSVGElement, key: string, points: MapPoint[]): boolean {
  const index = places.findIndex((p) => p.key === key);
  if (index < 0) return false;
  draw(svg, coarseLayer(), index, points);
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting)) return;
    seen.disconnect();
    void detailLayer().then((layer) => { if (layer && svg.isConnected) draw(svg, layer, index, points); });
  }, { rootMargin: '200px' });
  seen.observe(svg);
  return true;
}
