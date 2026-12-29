// Builds the world map geometry used by src/map: Natural Earth 1:50m (package world-atlas, public
// domain) → Equal Earth projection → simplification → two compact files, one for the world view and
// one that is downloaded only when the visitor zooms in.
//
//   node scripts/build-map.mjs          writes src/map/world-low.json and src/map/world-high.json
//   node scripts/build-map.mjs --check  only prints the sizes
//
// Run it again only when world-atlas is updated. Everything the browser would otherwise do on every
// visit (projecting 80,000 points, cutting at the antimeridian, finding places for labels) happens
// here once.
import { gzipSync } from 'node:zlib';
import { readFileSync, writeFileSync } from 'node:fs';
import { neighbors } from 'topojson-client';

const atlas = (name) => JSON.parse(readFileSync(new URL(`../node_modules/world-atlas/countries-${name}.json`, import.meta.url), 'utf8'));
const out = (name) => new URL(`../src/map/${name}.json`, import.meta.url);

// ------------------------------------------------------------------ projection
// Equal Earth (Šavrič, Patterson, Jenny, 2018): equal areas, familiar shapes. Centred on 11° E, so
// the map is cut in the Bering Strait and neither Chukotka nor Alaska is split in two.
const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
const CENTRE = 11;
const RAD = Math.PI / 180;
function project(lon, lat) {
  const l = Math.asin(M * Math.sin(lat * RAD));
  const l2 = l * l, l6 = l2 * l2 * l2;
  return [((lon - CENTRE) * RAD * Math.cos(l)) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2))),
    -l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2))];
}
// Which side of the cut a country belongs to: whole countries only, so shared borders stay shared.
const CUT = CENTRE - 180; // 169° W
const WEST_OF_CUT = new Set(['840']); // the western Aleutians continue to the left of Alaska
const unwrap = (lon, id) => (WEST_OF_CUT.has(id) ? (lon > 100 ? lon - 360 : lon) : lon < CUT ? lon + 360 : lon);

// ------------------------------------------------------------------ source
const source = atlas('50m');
const SKIP = new Set(['010', '334', '260', '239']); // Antarctica and uninhabited subantarctic islands
const keyOf = (g) => (g.id != null ? String(g.id) : 'name:' + g.properties.name);
const shapes = [];
for (const g of source.objects.countries.geometries) {
  if (SKIP.has(keyOf(g))) continue;
  const polygons = g.type === 'Polygon' ? [g.arcs] : g.arcs;
  const same = shapes.find((s) => s.key === keyOf(g)); // two entries with one code: Australia and its reef islands
  if (!same) shapes.push({ key: keyOf(g), name: g.properties.name, polygons });
  else { if (polygons.length > same.polygons.length) same.name = g.properties.name; same.polygons.push(...polygons); }
}
const { scale, translate } = source.transform;
const lonlat = source.arcs.map((arc) => {
  let x = 0, y = 0;
  return arc.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]]);
});
const ownersOf = () => { const o = lonlat.map(() => new Set()); for (const s of shapes) for (const p of s.polygons) for (const r of p) for (const a of r) o[a < 0 ? ~a : a].add(s.key); return o; };
const inRing = (pts, [x, y]) => { let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if (pts[i][1] > y !== pts[j][1] > y && x < ((pts[j][0] - pts[i][0]) * (y - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c; return c; };

// ------------------------------------------------------------------ disputed territories
// Natural Earth draws who controls a territory, not who it belongs to. These parts of its borders
// are disputed or not recognised by every state, so the map draws them dashed: [country, country, box].
const DISPUTED = [
  ['643', '804', [32, 45, 36, 46.5]],                       // Crimea
  ['688', 'name:Kosovo'], ['706', 'name:Somaliland'], ['196', 'name:N. Cyprus'], ['504', '732'],
  ['376', '275'], ['376', '760'],                           // the Green Line and the Golan Heights
  ['356', '586', [73.5, 32.4, 78, 36]],                     // the line of control in Kashmir
  ['356', '156', [77, 30, 82, 36]], ['356', '156', [91, 27, 98, 30]],
  ['356', 'name:Siachen Glacier'], ['586', 'name:Siachen Glacier'], ['156', 'name:Siachen Glacier'],
  ['408', '410'],                                           // the 1953 armistice line
  ['729', '728', [27.5, 9, 29.2, 10.5]], ['818', '729', [33.9, 21.8, 37.5, 22.5]], // Abyei, Halaib
];
/** Lines Natural Earth 1:50m does not have: the northern edge of Western Sahara (27\u00b040' N). */
const EXTRA_LINES = [[[-13.17, 27.667], [-8.667, 27.667]]];
const inBox = ([lon, lat], b) => !b || (lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]);
const rulesFor = (o) => DISPUTED.filter(([p, q]) => o.has(p) && o.has(q));
{ // a long shared border can be disputed only in part: cut it where it enters or leaves the box
  const o = ownersOf();
  for (let k = 0, n = lonlat.length; k < n; k++) {
    const rules = rulesFor(o[k]).filter((r) => r[2]);
    if (!rules.length) continue;
    const inside = lonlat[k].map((pt) => rules.some((r) => inBox(pt, r[2])));
    const parts = [];
    for (let i = 1, from = 0; i < inside.length; i++) if (i === inside.length - 1 || inside[i] !== inside[i + 1]) { parts.push(lonlat[k].slice(from, i + 1)); from = i; }
    if (parts.length < 2) continue;
    lonlat[k] = parts[0];
    const ids = [k, ...parts.slice(1).map((part) => lonlat.push(part) - 1)];
    for (const s of shapes) s.polygons = s.polygons.map((p) => p.map((r) => r.flatMap((a) => (a === k ? ids : a === ~k ? [...ids].reverse().map((i) => ~i) : [a]))));
  }
}
{ // Crimea is its own shape: the map shows it in the colours of both sides, not of one
  const russia = shapes.find((s) => s.key === '643');
  const ring = (p) => p[0].flatMap((a) => (a < 0 ? [...lonlat[~a]].reverse() : lonlat[a]));
  const at = russia.polygons.findIndex((p) => inRing(ring(p), [34.1, 45.1]));
  shapes.push({ key: 'name:Crimea', name: 'Crimea', polygons: russia.polygons.splice(at, 1) });
}
const extraArcs = EXTRA_LINES.map((line) => lonlat.push(line) - 1);
const owners = ownersOf();
const isDisputed = (k) => rulesFor(new Set([...owners[k]].map((x) => (x === 'name:Crimea' ? '643' : x)))).some((r) => lonlat[k].every((pt) => inBox(pt, r[2])));

// Points every degree at most: straight lines on the globe (49° N, 141° W) bend with the projection.
function dense(arc, key) {
  const pts = arc.map(([lon, lat]) => [unwrap(lon, key), lat]);
  const res = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [a, b] = [pts[i - 1], pts[i]];
    const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])));
    for (let j = 1; j < n; j++) res.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
    res.push(b);
  }
  return res;
}
const planar = lonlat.map((arc, i) => (owners[i].size || extraArcs.includes(i) ? dense(arc, [...owners[i]][0]).map(([x, y]) => project(x, y)) : []));

// ------------------------------------------------------------------ frame
let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
for (const arc of planar) for (const [x, y] of arc) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
/** The frame both files share: 1000 units wide, so one unit is about a pixel at the world view. */
const WIDTH = 1000;
const S = WIDTH / (x1 - x0);
const HEIGHT = Math.ceil((y1 - y0) * S);
const framed = planar.map((arc) => arc.map(([x, y]) => [(x - x0) * S, (y - y0) * S]));
const place = (lon, lat) => { const [x, y] = project(lon, lat); return [(x - x0) * S, (y - y0) * S]; };

// ------------------------------------------------------------------ simplification (Visvalingam)
const triangle = (a, b, c) => Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
/** Area each point adds; flat points count less, so coasts keep their character. */
function weigh(points) {
  const n = points.length;
  const w = new Float64Array(n).fill(Infinity);
  if (n < 3) return w;
  const prev = Int32Array.from({ length: n }, (_, i) => i - 1), next = Int32Array.from({ length: n }, (_, i) => i + 1);
  const cost = (i) => {
    const a = points[prev[i]], b = points[i], c = points[next[i]];
    const ab = Math.hypot(a[0] - b[0], a[1] - b[1]), bc = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const dot = ab && bc ? ((a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1])) / (ab * bc) : -1;
    return triangle(a, b, c) * (1 + 0.7 * dot); // -1: a straight line, 1: a spike
  };
  const heap = [];
  const at = new Int32Array(n).fill(-1);
  const c = new Float64Array(n);
  const swap = (i, j) => { [heap[i], heap[j]] = [heap[j], heap[i]]; at[heap[i]] = i; at[heap[j]] = j; };
  const up = (i) => { while (i && c[heap[i]] < c[heap[(i - 1) >> 1]]) { swap(i, (i - 1) >> 1); i = (i - 1) >> 1; } };
  const down = (i) => { for (;;) { let m = i; for (const k of [2 * i + 1, 2 * i + 2]) if (k < heap.length && c[heap[k]] < c[heap[m]]) m = k; if (m === i) return; swap(i, m); i = m; } };
  for (let i = 1; i < n - 1; i++) { c[i] = cost(i); at[i] = heap.length; heap.push(i); up(heap.length - 1); }
  let floor = 0;
  while (heap.length) {
    const i = heap[0];
    const last = heap.pop();
    if (heap.length) { heap[0] = last; at[last] = 0; down(0); }
    at[i] = -1;
    floor = Math.max(floor, c[i]);
    w[i] = floor;
    next[prev[i]] = next[i]; prev[next[i]] = prev[i];
    for (const k of [prev[i], next[i]]) if (k > 0 && k < n - 1 && at[k] >= 0) { c[k] = cost(k); up(at[k]); down(at[k]); }
  }
  return w;
}
const weights = framed.map(weigh);
const ringPoints = (ring, arcs) => {
  const res = [];
  for (const a of ring) { const pts = a < 0 ? [...arcs[~a]].reverse() : arcs[a]; for (let i = res.length ? 1 : 0; i < pts.length; i++) res.push(pts[i]); }
  return res;
};
const ringArea = (pts) => { let s = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1]; return s / 2; };
for (const s of shapes) {
  s.areas = s.polygons.map((p) => Math.abs(ringArea(ringPoints(p[0], framed))));
  s.main = s.areas.indexOf(Math.max(...s.areas));
}

// ------------------------------------------------------------------ one file
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
/** Signed numbers as base64 digits, five bits each and a "more follows" bit (as in polylines). */
const pack = (numbers) => numbers.map((v) => {
  let u = v < 0 ? ~(v << 1) : v << 1, s = '';
  while (u >= 32) { s += B64[(u & 31) | 32]; u >>>= 5; }
  return s + B64[u];
}).join('');

function build({ grid, area, island }) {
  // Which polygons stay: small islands only add noise at the world view.
  const kept = shapes.map((s) => s.polygons.filter((_, i) => i === s.main || s.areas[i] >= island));
  const order = [], index = new Map();
  const simple = new Map();
  const closed = (pts) => Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 1e-9;
  const arcOf = (k) => {
    if (!simple.has(k)) {
      const pts = framed[k], w = weights[k];
      let limit = area;
      // An island that is one closed line keeps at least five points, or it would vanish.
      if (closed(pts)) limit = Math.min(limit, [...w].filter(Number.isFinite).sort((a, b) => b - a)[Math.min(4, pts.length - 3)] ?? 0);
      const res = [];
      pts.forEach((p, i) => { if (w[i] >= limit) { const q = [Math.round(p[0] * grid), Math.round(p[1] * grid)]; const l = res.at(-1); if (!l || l[0] !== q[0] || l[1] !== q[1]) res.push(q); } });
      if (res.length === 1) res.push(res[0]);
      simple.set(k, res);
    }
    return simple.get(k);
  };
  const ref = (a) => {
    const k = a < 0 ? ~a : a;
    if (!index.has(k)) { index.set(k, order.length); order.push(k); arcOf(k); }
    return a < 0 ? ~index.get(k) : index.get(k);
  };
  const geo = kept.map((polygons) => polygons.map((p) => p.map((r) => pack(r.map(ref))).join(',')).join(';'));
  const mesh = { coast: [], border: [], disputed: [] };
  order.forEach((k, i) => {
    mesh[owners[k].size < 2 ? 'coast' : isDisputed(k) ? 'disputed' : 'border'].push(i);
  });
  for (const k of extraArcs) mesh.disputed.push(ref(k));
  const arcs = order.map((k) => { const pts = simple.get(k); let x = 0, y = 0; return pack(pts.flatMap(([a, b]) => { const d = [a - x, b - y]; x = a; y = b; return d; })); });
  const points = order.reduce((n, k) => n + simple.get(k).length, 0);
  return { file: { grid, arcs: arcs.join(' '), geo, coast: pack(deltas(mesh.coast)), border: pack(deltas(mesh.border)), disputed: pack(deltas(mesh.disputed)) }, points, arcsN: order.length, mesh };
}
const deltas = (list) => list.map((v, i) => v - (i ? list[i - 1] : 0));

// ------------------------------------------------------------------ places for names and dots
/** The best centre for a name: the middle of the widest flat ellipse that fits inside (polylabel). */
function labelPoint(polygon) {
  const FLAT = 2.4; // names are wide and low
  const rings = polygon.map((r) => ringPoints(r, framed).map(([x, y]) => [x / FLAT, y]));
  const outer = rings[0];
  const xs = outer.map((p) => p[0]), ys = outer.map((p) => p[1]);
  const [ax, bx, ay, by] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const distance = (x, y) => {
    let best = Infinity, inside = false;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [a, b] = [r[i], r[j]];
      if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
      const dx = b[0] - a[0], dy = b[1] - a[1];
      const t = dx || dy ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
      best = Math.min(best, Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy));
    }
    return inside ? best : -best;
  };
  const size = Math.min(bx - ax, by - ay) || 1e-3;
  const cell = (x, y, h) => { const d = distance(x, y); return { x, y, h, d, max: d + h * Math.SQRT2 }; };
  let queue = [];
  for (let x = ax; x < bx; x += size) for (let y = ay; y < by; y += size) queue.push(cell(x + size / 2, y + size / 2, size / 2));
  let best = cell((ax + bx) / 2, (ay + by) / 2, 0);
  for (let guard = 0; queue.length && guard < 4000; guard++) {
    queue.sort((a, b) => a.max - b.max);
    const c = queue.pop();
    if (c.d > best.d) best = c;
    if (c.max - best.d <= size / 200) break;
    const h = c.h / 2;
    queue.push(cell(c.x - h, c.y - h, h), cell(c.x + h, c.y - h, h), cell(c.x - h, c.y + h, h), cell(c.x + h, c.y + h, h));
  }
  const y = best.y;
  let [left, right] = [-Infinity, Infinity];
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if (r[i][1] > y !== r[j][1] > y) {
    const x = ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0];
    if (x < best.x) left = Math.max(left, x); else right = Math.min(right, x);
  }
  return { x: best.x * FLAT, y, width: 2 * Math.min(best.x - left, right - best.x) * FLAT };
}
/** Scattered island states: the dot goes to the capital, not to the largest and often distant atoll. */
const CAPITALS = {
  296: [173, 1.4], 583: [158.2, 6.9], 584: [171.4, 7.1], 585: [134.5, 7.5], 690: [55.5, -4.65], 462: [73.5, 4.2], 798: [179.2, -8.5],
  776: [-175.2, -21.1], 132: [-23.6, 15.1], 174: [43.3, -11.7], 258: [-149.5, -17.6], 184: [-159.8, -21.2], 670: [-61.2, 13.2], 659: [-62.7, 17.3],
};
const round = (v, d = 1) => Number(v.toFixed(d));
const places = [...shapes.map((s) => {
  const c = CAPITALS[Number(s.key)];
  const l = labelPoint(s.polygons[s.main]);
  const [x, y] = c ? place(unwrap(c[0], s.key), c[1]) : [l.x, l.y];
  return [s.key, s.name, round(x), round(y), round(l.width), round(Math.sqrt(s.areas[s.main]), 2)];
}), ['798', 'Tuvalu', ...place(179.2, -8.5).map((v) => round(v)), 0, 0]];

/** Land neighbours as the site has always listed them: shared borders in the coarse 1:110m atlas. */
const coarse = atlas('110m').objects.countries.geometries;
const near = neighbors(coarse).map((list, i) => `${keyOf(coarse[i])}:${list.map((j) => keyOf(coarse[j])).join(',')}`).filter((x) => !x.endsWith(':')).join(';');

const LOW = { grid: 5, area: 0.2, island: 0.4 };
const HIGH = { grid: 40, area: 0.004, island: 0 };
const report = (name, data, points) => {
  const text = JSON.stringify(data);
  if (!process.argv.includes('--check')) writeFileSync(out(name), text + '\n');
  console.log(`${name}: ${points ? points + ' points, ' : ''}${(text.length / 1000).toFixed(0)} KB, ${(gzipSync(text, { level: 9 }).length / 1000).toFixed(1)} KB compressed`);
};
const low = build(LOW), high = build(HIGH);
report('world-low', low.file, low.points);
report('world-high', high.file, high.points);
report('world-places', { width: WIDTH, height: HEIGHT, frame: [x0, y0, S].map((v) => round(v, 6)), places, near });
