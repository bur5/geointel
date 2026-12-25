// Text and halo colours for names on coloured countries, taken from the colours the theme has really
// painted: the same code works for any palette and any theme.
type Rgb = [number, number, number];
const parse = (c: string): Rgb | undefined => {
  const m = c.match(/^rgba?\(([\d.]+)[, ]+([\d.]+)[, ]+([\d.]+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : undefined;
};
const light = ([r, g, b]: Rgb) => {
  const f = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const DARK = '#14181f', PALE = '#ffffff';
const DARK_L = 0.0091;

/** Dark or white, whichever reads better on this fill; undefined for a pattern (hatching). */
export function inkOn(fill: string): { ink: string; halo: string } | undefined {
  const rgb = parse(fill);
  if (!rgb) return undefined;
  const l = light(rgb);
  return { ink: contrast(l, DARK_L) >= contrast(l, 1) ? DARK : PALE, halo: fill };
}
