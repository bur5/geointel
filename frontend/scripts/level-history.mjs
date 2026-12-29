// Builds the level history for the small line on a country page from daily copies of signals.json:
//   node scripts/level-history.mjs <folder with YYYY-MM-DD-signals.json> <signals.json to extend> <out.json>
// Adds danger.history = { from, levels: one digit per day, versions } to every country. The site shows
// the line only when the field is there. The publishing workflow does not run this script yet.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [folder, latest, out] = process.argv.slice(2);
const DAYS = 90;
const files = readdirSync(folder).filter((f) => /^\d{4}-\d{2}-\d{2}-signals\.json$/.test(f)).sort();
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const published = new Map(files.map((f) => [f.slice(0, 10), read(join(folder, f))]));
const first = Date.parse(files[0].slice(0, 10)), last = Date.parse(files.at(-1).slice(0, 10));
const days = Array.from({ length: Math.min(DAYS, (last - first) / 864e5 + 1) }, (_, i) => new Date(last - i * 864e5).toISOString().slice(0, 10)).reverse();
const versions = [];
let seen;
days.forEach((d, i) => { const v = published.get(d)?.model_version; if (v && seen && v !== seen) versions.push([i, v]); seen = v ?? seen; });
const signals = read(latest);
for (const [iso, c] of Object.entries(signals.countries)) {
  if (c.danger) c.danger.history = { from: days[0], levels: days.map((d) => published.get(d)?.countries[iso]?.danger?.level ?? '-').join(''), versions };
}
writeFileSync(out, JSON.stringify(signals));
console.log(`${days.length} days, ${versions.length} model versions, ${Object.keys(signals.countries).length} countries`);
