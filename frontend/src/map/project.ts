// Equal Earth projection (Šavrič, Patterson, Jenny, 2018): equal areas, so a country never looks
// bigger or smaller than it is. The same formula and centre as in scripts/build-map.mjs.
import places from './world-places.json';

const [A1, A2, A3, A4] = [1.340264, -0.081106, 0.000893, 0.003796];
const M = Math.sqrt(3) / 2;
const RAD = Math.PI / 180;
const CENTRE = 11;
const [x0, y0, scale] = places.frame;
export const WIDTH = places.width, HEIGHT = places.height;

/** Longitude and latitude in degrees → a point of the world frame (1000 units wide). */
export function project(lon: number, lat: number): [number, number] {
  const l = Math.asin(M * Math.sin(lat * RAD));
  const l2 = l * l, l6 = l2 * l2 * l2;
  const west = lon < CENTRE - 180 ? lon + 360 : lon;
  const x = ((west - CENTRE) * RAD * Math.cos(l)) / (M * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2)));
  return [(x - x0) * scale, (-l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2)) - y0) * scale];
}

/** The way back: a point of the world frame → longitude (continuous, may pass 180) and latitude. */
export function unproject(px: number, py: number): [number, number] {
  const x = px / scale + x0, y = -(py / scale + y0);
  let l = y;
  for (let i = 0; i < 8; i++) {
    const l2 = l * l, l6 = l2 * l2 * l2;
    const step = (l * (A1 + A2 * l2 + l6 * (A3 + A4 * l2)) - y) / (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2));
    l -= step;
    if (Math.abs(step) < 1e-9) break;
  }
  const l2 = l * l, l6 = l2 * l2 * l2;
  return [CENTRE + (M * x * (A1 + 3 * A2 * l2 + l6 * (7 * A3 + 9 * A4 * l2))) / Math.cos(l) / RAD, Math.asin(Math.sin(l) / M) / RAD];
}
