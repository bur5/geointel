// Colour arithmetic for the risk scale: how different two colours look to people with normal sight and
// with the three kinds of colour blindness (Machado, Oliveira, Fernandes 2009, full severity; distance
// in OKLab × 100), contrast (WCAG 2) and how a colour looks on a black-and-white printer.
type Colour = number[];
type Matrix = number[][] | null;
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const gamma = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** '#rrggbb', 'rgb(r g b / a)' or 'rgb(r, g, b)' → [r, g, b, a], 0–1. */
export function parse(text: string): Colour {
  const t = text.trim();
  if (t[0] === '#') { const h = t.length === 4 ? [...t.slice(1)].map((c) => c + c).join('') : t.slice(1); return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).concat(1); }
  const n = t.match(/[\d.]+/g)!.map(Number);
  return [n[0] / 255, n[1] / 255, n[2] / 255, n[3] ?? 1];
}
export const over = (top: Colour, base: Colour): Colour => [0, 1, 2].map((i) => top[i] * top[3] + base[i] * (1 - top[3])).concat(1);
export const luminance = (c: Colour) => { const [r, g, b] = c.slice(0, 3).map(linear); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a: Colour, b: Colour) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const SIGHT: Record<string, Matrix> = {
  normal: null,
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
export function oklab(c: Colour, sight?: Matrix) {
  let v = c.slice(0, 3).map(linear);
  if (sight) v = sight.map((m) => Math.min(1, Math.max(0, m[0] * v[0] + m[1] * v[1] + m[2] * v[2])));
  const [r, g, b] = v;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export const distance = (a: Colour, b: Colour, sight?: Matrix) => { const x = oklab(a, sight), y = oklab(b, sight); return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
/** The same colour on a printer without colour. */
export const grey = (c: Colour): Colour => { const v = gamma(luminance(c)); return [v, v, v, 1]; };

