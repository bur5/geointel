// The world's shapes: unpacks what scripts/build-map.mjs has prepared. The coarse layer comes with
// the map code; the detailed one (about 100 KB) is downloaded the first time someone zooms in.
import low from './world-low.json';
import data from './world-places.json';

interface Packed { grid: number; arcs: string; geo: string[]; coast: string; border: string; disputed: string }
type Box = [x0: number, y0: number, x1: number, y1: number];
/** One level of detail. Both levels use the same units, 1/GRID of the world frame, so a single country
 * can switch between them while the others stay as they are. */
export interface Layer { shapes: string[]; boxes: Box[]; coast: string[]; border: string[]; disputed: string; arcs: Int32Array[]; rings: number[][][][] }
export const GRID = 40;
export interface Place { key: string; name: string; x: number; y: number; /** room for a name */ width: number; /** side of a square of the same area */ size: number }

const DIGIT = new Uint8Array(128);
[...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'].forEach((c, i) => { DIGIT[c.charCodeAt(0)] = i; });
function unpack(text: string): number[] {
  const out: number[] = [];
  for (let i = 0, value = 0, shift = 0; i < text.length; i++) {
    const d = DIGIT[text.charCodeAt(i)];
    value |= (d & 31) << shift;
    if (d & 32) { shift += 5; continue; }
    out.push(value & 1 ? ~(value >> 1) : value >> 1);
    value = shift = 0;
  }
  return out;
}

function open(file: Packed): Layer {
  const unit = GRID / file.grid;
  const arcs = file.arcs.split(' ').map((text) => {
    const v = Int32Array.from(unpack(text), (n) => n * unit);
    for (let i = 2; i < v.length; i++) v[i] += v[i - 2];
    return v;
  });
  const rings = file.geo.map((g) => g.split(';').map((p) => p.split(',').map(unpack)));
  // One continuous relative path per ring: short text, quick to parse.
  const line = (ring: number[], close: boolean) => {
    let text = '', px = 0, py = 0;
    for (const a of ring) {
      const v = arcs[a < 0 ? ~a : a];
      const n = v.length / 2;
      for (let j = 0; j < n; j++) {
        const k = a < 0 ? n - 1 - j : j;
        const x = v[2 * k], y = v[2 * k + 1];
        if (!text) text = `M${x} ${y}l`;
        else if (x !== px || y !== py) text += `${x - px} ${y - py} `;
        px = x; py = y;
      }
    }
    // Smaller than one unit of the grid: a single square, so the shape still exists.
    if (text.endsWith('l')) return close ? `${text.slice(0, -1)}h${unit}v${unit}h${-unit}z` : '';
    return close ? text + 'z' : text;
  };
  const list = (packed: string) => { let i = 0; return unpack(packed).map((d) => (i += d)); };
  // Lines in blocks by place: when the map is zoomed in, the browser skips the blocks out of sight.
  const BLOCK = 90 * GRID;
  const mesh = (packed: string) => {
    const blocks = new Map<string, string>();
    for (const a of list(packed)) { const v = arcs[a], half = (v.length >> 2) * 2, at = `${Math.floor(v[half] / BLOCK)},${Math.floor(v[half + 1] / BLOCK)}`; blocks.set(at, (blocks.get(at) ?? '') + line([a], false)); }
    return [...blocks.values()].filter(Boolean);
  };
  const boxOf = (g: number[][][]): Box => {
    const b: Box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of g) for (const a of p[0]) { const v = arcs[a < 0 ? ~a : a]; for (let i = 0; i < v.length; i += 2) { b[0] = Math.min(b[0], v[i]); b[1] = Math.min(b[1], v[i + 1]); b[2] = Math.max(b[2], v[i]); b[3] = Math.max(b[3], v[i + 1]); } }
    return b.map((n) => n / GRID) as Box;
  };
  return { arcs, rings, boxes: rings.map(boxOf), shapes: rings.map((g) => g.map((p) => p.map((r) => line(r, true)).join('')).join('')),
    coast: mesh(file.coast), border: mesh(file.border), disputed: list(file.disputed).map((a) => line([a], false)).join('') };
}

export const places: Place[] = (data.places as [string, string, number, number, number, number][])
  .map(([key, name, x, y, width, size]) => ({ key, name, x, y, width, size }));
export const placeOf = new Map(places.map((p) => [p.key, p]));

let coarse: Layer | undefined;
export const coarseLayer = () => (coarse ??= open(low));
let detail: Promise<Layer | undefined> | undefined;
/** Detailed borders; undefined when they cannot be downloaded (the coarse ones stay). */
export const detailLayer = () => (detail ??= import('./world-high.json').then((m) => open(m.default))
  .catch(() => { detail = undefined; return undefined; }));

const near = new Map(data.near.split(';').map((x) => { const [key, list] = x.split(/:(?=[^:]*$)/); return [key, list.split(',')] as const; }));
/** Land neighbours of a map shape (shared borders in the 1:110m atlas). */
export const neighboursOf = (key: string): string[] => near.get(key) ?? [];

// Territories without their own line in the data: their two-letter codes give a name in the
// visitor's language (the atlas has only English abbreviations).
const CODES: Record<string, string> = {
  '016': 'AS', '036': 'AU', '060': 'BM', '086': 'IO', '092': 'VG', 136: 'KY', 184: 'CK', 234: 'FO', 238: 'FK', 248: 'AX', 258: 'PF', 304: 'GL',
  316: 'GU', 336: 'VA', 344: 'HK', 446: 'MO', 500: 'MS', 531: 'CW', 533: 'AW', 534: 'SX', 540: 'NC', 570: 'NU', 574: 'NF', 580: 'MP', 612: 'PN',
  630: 'PR', 652: 'BL', 654: 'SH', 660: 'AI', 663: 'MF', 666: 'PM', 732: 'EH', 796: 'TC', 831: 'GG', 832: 'JE', 833: 'IM', 850: 'VI', 876: 'WF',
};
const OTHER: Record<string, [string, string]> = {
  'name:Somaliland': ['Сомалиленд', 'Somaliland'], 'name:N. Cyprus': ['Северный Кипр', 'Northern Cyprus'], 'name:Crimea': ['Крым', 'Crimea'],
  'name:Siachen Glacier': ['Ледник Сиачен', 'Siachen Glacier'], 'name:Indian Ocean Ter.': ['Австралийские территории в Индийском океане', 'Australian Indian Ocean Territories'],
};
/** A readable name for a shape the site has no data for. */
export function territoryName(place: Place, lang: string): string {
  if (OTHER[place.key]) return OTHER[place.key][lang === 'ru' ? 0 : 1];
  const code = CODES[place.key];
  try { return (code && new Intl.DisplayNames([lang], { type: 'region' }).of(code)) || place.name; } catch { return place.name; }
}
