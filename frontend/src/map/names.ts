// Names and small-country dots. Names appear while zooming in, the largest countries first, and
// never cover each other; a country too small to see or press at this scale gets a dot instead.
import { placeOf, places, type Place } from './geo';
import { project } from './project';
import type { View } from './view';

const NS = 'http://www.w3.org/2000/svg';
/** Neutral captions for disputed territories: name, place, smallest size of the map to show it. */
const CAPTIONS: [ru: string, en: string, lon: number, lat: number, from: number][] = [
  ['Западная Сахара', 'Western Sahara', -13.4, 24.6, 2600], ['Кашмир', 'Kashmir', 75.6, 34.2, 4200], ['Аксайчин', 'Aksai Chin', 79.4, 35.2, 6000],
  ['Голанские высоты', 'Golan Heights', 35.8, 33.02, 12000], ['Абьей', 'Abyei', 28.4, 9.75, 6000], ['Халаибский треугольник', 'Halaib Triangle', 35.3, 22.35, 5200],
  ['Аруначал-Прадеш', 'Arunachal Pradesh', 94.6, 28.1, 5200],
];
/** Below this size (side of a square of the same area, world units) a country also gets a dot. */
const SMALL = 3.4;
/** The dot gives way to the shape once the shape is at least this large on screen. */
const SEEN = 8;

interface Name { key: string; x: number; y: number; el: SVGTextElement; lines: string[]; rank: number; size: number; room: number; from: number; shown: boolean; font: number; w: number; h: number; dx: number; dy: number; dot: boolean }
interface Box { x0: number; y0: number; x1: number; y1: number }
const hits = (a: Box, b: Box) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

let pen: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
function textWidth(text: string, size: number, family: string) {
  const id = `${size}|${text}`;
  if (!widths.has(id)) {
    pen ??= document.createElement('canvas').getContext('2d');
    if (!pen) return text.length * size * 0.58;
    pen.font = `500 ${size}px ${family}`;
    widths.set(id, pen.measureText(text).width);
  }
  return widths.get(id)!;
}

/** One line, or the most even split in two or three when the name is long. */
function split(text: string): string[] {
  const words = text.split(/(?<=[-–])|\s+/).filter(Boolean);
  if (text.length < 13 || words.length < 2) return [text];
  const join = (list: string[]) => list.reduce((a, w) => (a && !/-$/.test(a) ? `${a} ${w}` : a + w), '');
  let best = [text], score = Infinity;
  const consider = (lines: string[], cost: number) => { const s = Math.max(...lines.map((l) => l.length)) + cost; if (s < score) { score = s; best = lines; } };
  for (let i = 1; i < words.length; i++) {
    consider([join(words.slice(0, i)), join(words.slice(i))], 0);
    for (let j = i + 1; j < words.length; j++) consider([join(words.slice(0, i)), join(words.slice(i, j)), join(words.slice(j))], 5);
  }
  return best;
}

export class Names {
  private list: Name[] = [];
  constructor(private layer: SVGGElement, private family: string, lang: string, nameOf: (p: Place) => string | undefined) {
    const add = (key: string, text: string, x: number, y: number, size: number, room: number, from: number, dot: boolean) => {
      const el = document.createElementNS(NS, 'text');
      const lines = split(text);
      lines.forEach((line, i) => {
        const span = document.createElementNS(NS, 'tspan');
        span.setAttribute('x', '0');
        span.setAttribute('dy', i ? '1.12em' : '0');
        span.textContent = line;
        el.append(span);
      });
      el.setAttribute('class', from ? 'gi-name gi-caption' : 'gi-name');
      this.list.push({ key, x, y, el, lines, size, room, from, dot, rank: from ? 6 : size, shown: false, font: 0, w: 0, h: 0, dx: 0, dy: 0 });
    };
    for (const p of places) { const text = nameOf(p); if (text) add(p.key, text, p.x, p.y, p.size, p.width, 0, p.size < SMALL); }
    for (const [ru, en, lon, lat, from] of CAPTIONS) { const [x, y] = project(lon, lat); add('', lang === 'ru' ? ru : en, x, y, 0, 0, from, false); }
    this.list.sort((a, b) => b.rank - a.rank);
  }
  /** Ink and halo for each name, by the colour of its country. */
  paint(styleOf: (key: string) => { ink: string; halo: string } | undefined) {
    for (const n of this.list) {
      const s = n.key ? styleOf(n.key) : undefined;
      n.el.style.fill = s?.ink ?? '';
      n.el.style.stroke = s?.halo ?? '';
    }
  }
  /** The page's font has arrived: measure again. */
  measureAgain() { widths.clear(); for (const n of this.list) n.font = 0; }
  dim(off: (key: string) => boolean) { for (const n of this.list) n.el.classList.toggle('is-off', !!n.key && off(n.key)); }

  /** Moves the visible names; cheap, runs on every frame. */
  move(v: View) {
    for (const n of this.list) if (n.shown) n.el.setAttribute('transform', `translate(${(n.x * v.s + v.x + n.dx).toFixed(1)} ${(n.y * v.s + v.y + n.dy).toFixed(1)})`);
  }
  /** Chooses which names fit; runs a few times a second while zooming and once at the end. */
  layout(v: View, zoom: number, width: number, height: number, taken: Box[], dots: Map<string, { x: number; y: number; r: number }>, first?: string, inside?: (key: string, x: number, y: number) => boolean) {
    const boxes = [...taken];
    for (const d of dots.values()) { const x = d.x * v.s + v.x, y = d.y * v.s + v.y; boxes.push({ x0: x - d.r, y0: y - d.r, x1: x + d.r, y1: y + d.r }); }
    const world = v.s * 1000;
    const order = first ? [...this.list].sort((a, b) => Number(b.key === first) - Number(a.key === first)) : this.list;
    for (const n of order) {
      if (inside) this.follow(n, v, zoom, width, height, inside);
      const x = n.x * v.s + v.x, y = n.y * v.s + v.y;
      let ok = zoom > 1.35 && (n.from ? world >= n.from : true) && x > 4 && y > 8 && x < width - 4 && y < height - 8;
      const dot = n.key ? dots.get(n.key) : undefined;
      if (ok) {
        const side = n.size * v.s;
        const font = n.from ? 11 : side > 230 ? 15 : side > 110 ? 13 : 11.5;
        if (font !== n.font) { n.font = font; n.w = Math.max(...n.lines.map((l) => textWidth(l, font, this.family))) + 4; n.h = n.lines.length * font * 1.12 + 2; n.el.style.fontSize = `${font}px`; }
        // A name may stick out of its country a little, or a lot when the country is a thin strip.
        ok = !!n.from || (dot ? world > 5200 : n.room * v.s > n.w * 0.8 || side > n.w * 0.72);
      }
      if (ok) {
        // Above or below a dot; centred on a country, or a little aside when something is in the way.
        const side = n.size * v.s, dx = Math.min(16, side * 0.16), dy = Math.min(12, side * 0.16);
        const tries: [number, number][] = dot ? [[0, -(dot.r + n.h / 2 + 2)], [0, dot.r + n.h / 2 + 2]]
          : [[0, 0], [0, dy], [0, -dy], [-dx, 0], [dx, 0], [-dx, dy], [dx, dy], [-dx, -dy], [dx, -dy]];
        ok = tries.some(([dx, dy]) => {
          const cx = (dot ? dot.x * v.s + v.x : x) + dx, cy = (dot ? dot.y * v.s + v.y : y) + dy;
          const box = { x0: cx - n.w / 2 - 3, x1: cx + n.w / 2 + 3, y0: cy - n.h / 2 - 2, y1: cy + n.h / 2 + 2 };
          if (box.x0 < 2 || box.x1 > width - 2 || box.y0 < 2 || box.y1 > height - 2 || boxes.some((b) => hits(b, box))) return false;
          boxes.push(box);
          n.dx = cx - x;
          n.dy = cy - y - n.h / 2 + n.font * 0.92;
          return true;
        });
      }
      if (ok !== n.shown) {
        n.shown = ok;
        if (ok) { if (!n.el.isConnected) this.layer.append(n.el); void n.el.getBoundingClientRect(); }
        n.el.classList.toggle('is-shown', ok);
      }
    }
    this.move(v);
  }
  /** A large country with its middle out of sight: its name moves to the part that is in sight. */
  private follow(n: Name, v: View, zoom: number, width: number, height: number, inside: (key: string, x: number, y: number) => boolean) {
    const home = n.key ? placeOf.get(n.key) : undefined;
    if (!home) return;
    n.x = home.x; n.y = home.y;
    const x = home.x * v.s + v.x, y = home.y * v.s + v.y;
    const mx = Math.min(70, width / 6), my = Math.min(26, height / 8);
    if (zoom < 1.35 || home.size * v.s < 150 || (x > mx && y > my && x < width - mx && y < height - my)) return;
    let best = Infinity;
    for (let i = 0; i < 9; i++) for (let j = 0; j < 7; j++) {
      const px = mx + ((width - 2 * mx) * i) / 8, py = my + ((height - 2 * my) * j) / 6;
      const far = Math.hypot(px - x, (py - y) * 1.5) + Math.hypot(px - width / 2, py - height / 2) * 0.4;
      if (far < best && inside(n.key, px, py) && inside(n.key, px - 34, py) && inside(n.key, px + 34, py) && inside(n.key, px, py - 14) && inside(n.key, px, py + 14)) {
        best = far; n.x = (px - v.x) / v.s; n.y = (py - v.y) / v.s;
      }
    }
  }
}

/** Where the dots go at this scale: small countries only, pushed apart so that each can be pressed. */
export function dotPlaces(v: View, width: number, has: (key: string) => boolean): Map<string, { x: number; y: number; r: number }> {
  const r = width < 560 ? 2.3 : 3.4;
  const dots = places.filter((p) => p.size < SMALL && p.size * v.s < SEEN && has(p.key))
    .map((p) => ({ key: p.key, hx: p.x * v.s, hy: p.y * v.s, x: p.x * v.s, y: p.y * v.s, r }));
  const gap = r * 1.9;
  for (let step = 0; step < 14; step++) {
    for (let i = 0; i < dots.length; i++) for (let j = i + 1; j < dots.length; j++) {
      const a = dots[i], b = dots[j];
      let dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d >= gap) continue;
      if (d < 0.01) { dx = 0.1; dy = 0.1; }
      const push = (gap - d) / 2 / Math.max(d, 0.14);
      a.x -= dx * push; a.y -= dy * push; b.x += dx * push; b.y += dy * push;
    }
    for (const p of dots) { p.x += (p.hx - p.x) * 0.04; p.y += (p.hy - p.y) * 0.04; }
  }
  return new Map(dots.map((p) => [p.key, { x: p.x / v.s, y: p.y / v.s, r: p.r }]));
}
export const isSmall = (key: string) => (placeOf.get(key)?.size ?? 9) < SMALL;
