// A flat map of one country (Web Mercator: right angles stay right), fitted to a box.
const RAD = Math.PI / 180;
export const mercator = (lon: number, lat: number): [number, number] => [lon * RAD, -Math.log(Math.tan(Math.PI / 4 + (Math.max(-84, Math.min(84, lat)) * RAD) / 2))];

type Polygons = number[][][][];
export interface FlatShape {
  /** Outline to fill. */
  d: string;
  /** Border to draw apart, for a region the date line cuts in two: without the cut itself. */
  edge?: string;
}

/** Regions of a country as outlines in a width × height box; a country across the date line
 * (Russia, the USA, New Zealand, Fiji) stays in one piece instead of stretching round the world. */
export function flatShapes(regions: Polygons[], width: number, height: number, pad: number): FlatShape[] {
  const points = regions.flat(3) as unknown as [number, number][];
  if (!points.length) return [];
  // The map starts after the widest empty stretch of longitudes.
  const lons = [...new Set(points.map((p) => p[0]))].sort((a, b) => a - b);
  let start = lons[0], widest = lons[0] + 360 - lons[lons.length - 1];
  for (let i = 1; i < lons.length; i++) if (lons[i] - lons[i - 1] > widest) { widest = lons[i] - lons[i - 1]; start = lons[i]; }
  const at = ([lon, lat]: number[]) => mercator(lon < start ? lon + 360 : lon, lat);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) { const [x, y] = at(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const k = Math.min((width - 2 * pad) / Math.max(x1 - x0, 1e-6), (height - 2 * pad) / Math.max(y1 - y0, 1e-6));
  const tx = width / 2 - ((x0 + x1) / 2) * k, ty = height / 2 - ((y0 + y1) / 2) * k;
  const put = (p: number[]) => { const [x, y] = at(p); return `${(x * k + tx).toFixed(1)},${(y * k + ty).toFixed(1)}`; };
  // An edge made by cutting the outline at 180°. Thinning of the file has moved some of these edges a
  // little (Chukotka), so a long straight edge next to the line counts too and is put back on it.
  const near = (a: number[], b: number[], reach: number) => a[0] * b[0] > 0 && Math.abs(a[0]) > reach && Math.abs(b[0]) > reach;
  const cut = (a: number[], b: number[]) => near(a, b, 179.9995) || (near(a, b, 179.4) && Math.abs(a[1] - b[1]) > 1);
  const mend = (r: number[][]) => r.map((p, i) => ((i && cut(r[i - 1], p)) || (r[i + 1] && cut(p, r[i + 1])) ? [Math.sign(p[0]) * 180, p[1]] : p));
  return regions.map((polygons) => {
    const rings = polygons.flat().map(mend);
    const d = rings.map((r) => `M${r.map(put).join('L')}Z`).join('');
    if (!rings.some((r) => r.some((p, i) => i > 0 && cut(r[i - 1], p)))) return { d };
    return { d, edge: rings.map((r) => r.map((p, i) => `${i && !cut(r[i - 1], p) ? 'L' : 'M'}${put(p)}`).join('')).join('') };
  });
}
