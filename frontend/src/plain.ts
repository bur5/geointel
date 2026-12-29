// Plain wording for strings that come from the data files as the sources wrote them: dates,
// news outlets, disaster names and strengths, prediction-market lines. Only the wording changes;
// no number is computed or rounded here beyond what the data say.
import type { Lang } from './data';

export const plural = (n: number, one: string, few: string, many: string) => {
  const d = Math.abs(n) % 10, h = Math.abs(n) % 100;
  return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many;
};

/** Lower-cases the first letter only: "Сильное землетрясение (M6,5+)" keeps its M. */
export const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** "2026-12-24" → "24 декабря 2026 г.", "2026-06" → "июнь 2026 г."; anything else is left as is. */
export function dayText(value: string | null | undefined, lang: Lang, short = false): string {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[T ].*)?$/.exec(value ?? '');
  if (!m) return value ?? '';
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3] ?? 1)));
  return new Intl.DateTimeFormat(lang === 'ru' ? 'ru-RU' : 'en-GB', { ...(m[3] ? { day: 'numeric' } : {}), month: short ? 'short' : 'long', year: 'numeric', timeZone: 'UTC' }).format(date);
}

/** Decimal commas in Russian data strings ("4.5% ВВП"); dates such as 24.02.2022 are left alone. */
export const ruNumbers = (s: string, lang: Lang) => (lang === 'ru' ? s.replace(/(^|[^\d.])(\d+)\.(\d{1,2})(?![\d.])/g, '$1$2,$3') : s);

/** "news: a.com, b.com, c.com" → "СМИ: a.com, b.com и ещё 1". The pipeline cuts long lists at
 * 80 characters, in the middle of a name, so the last name of a cut list is dropped. */
export function sourceText(source: string | null | undefined, lang: Lang): string {
  if (!source?.startsWith('news: ')) return source ?? '';
  const raw = source.slice(6);
  const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const cut = raw.length >= 78;
  if (cut && names.length > 1) names.pop();
  const shown = names.slice(0, 3).join(', ');
  const more = names.length > 3 || cut ? (lang === 'ru' ? ' и другие' : ' and others') : '';
  return `${lang === 'ru' ? 'СМИ' : 'Media'}: ${shown}${more}`;
}

/** Sign values that read like a log line: GDELT deviations and prediction-market lines. */
export function signValue(value: string, lang: Lang): string {
  const ru = lang === 'ru';
  const z = /^z = ([+-]?)([\d.,]+) \((?:7 дней к базе|7 days vs baseline|7 days vs base)\)$/.exec(value);
  if (z) {
    const size = Number(z[2].replace(',', '.')) * (z[1] === '-' ? -1 : 1);
    const shown = `${size < 0 ? '−' : '+'}${z[2].replace(/[.,]/, ru ? ',' : '.')}`;
    if (size >= 2) return ru ? `за 7 дней заметно больше обычного (отклонение ${shown}; обычно от −2 до +2)` : `clearly more than usual over 7 days (deviation ${shown}; usually −2 to +2)`;
    return ru ? `за 7 дней как обычно (отклонение ${shown}; обычно от −2 до +2)` : `as usual over 7 days (deviation ${shown}; usually −2 to +2)`;
  }
  const market = /^([\d.,]+)% → (\d{4}-\d{2}-\d{2}); ([+-]?)([\d.,]+) pp \/ 30d\. (.+)$/.exec(value);
  if (market) {
    const [, p, until, sign, change, question] = market;
    const num = (s: string) => s.replace(/[.,]/, ru ? ',' : '.');
    const moved = Number(change.replace(',', '.')) === 0 ? (ru ? 'за 30 дней без изменений' : 'unchanged over 30 days') : `${sign === '-' ? '−' : '+'}${num(change)} ${ru ? 'п. п. за 30 дней' : 'pp over 30 days'}`;
    return ru ? `рынок даёт ${num(p)}% до ${dayText(until, lang)}; ${moved}. Вопрос рынка: «${question}»` : `the market gives ${num(p)}% until ${dayText(until, lang)}; ${moved}. Market question: "${question}"`;
  }
  return ruNumbers(value, lang);
}

const grouped = (n: string, lang: Lang) => Number(n).toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB');

/** Strength of a past disaster in words: GDACS and NOAA write it in English, with units. */
export function severityText(severity: string | null | undefined, lang: Lang): string {
  const s = (severity ?? '').trim();
  const ru = lang === 'ru';
  // GDACS gives floods a technical "magnitude" that says nothing to a reader.
  if (!s || /^Magnitude [\d.]+$/.test(s)) return '';
  const quake = /^M(\d+(?:\.\d+)?)$/.exec(s);
  if (quake) return ru ? `магнитуда ${quake[1].replace('.', ',')}` : `magnitude ${quake[1]}`;
  // GDACS names the last stage of a storm next to its top wind ("Tropical Depression (… 269 km/h)"):
  // the wind is what matters.
  const wind = /\(maximum wind speed of (\d+) km\/h\)$/.exec(s);
  if (wind) return ru ? `ветер до ${wind[1]} км/ч` : `winds up to ${wind[1]} km/h`;
  // NOAA has two tolls: of the wave itself and together with the earthquake that caused it.
  const toll = /^(?:([\d.]+) m)?(?:, )?(?:(?:(\d+) tsunami deaths|(tsunami deaths unknown))(?:, )?)?(?:(\d+) deaths in total)?$/.exec(s);
  if (toll) {
    const [, height, own, unknown, total] = toll;
    return [height ? (ru ? `волна ${height.replace('.', ',')} м` : `wave ${height} m`) : '',
      own ? (ru ? `погибших от волны: ${grouped(own, lang)}` : `killed by the wave: ${grouped(own, lang)}`) : '',
      unknown ? (ru ? 'число погибших от волны неизвестно' : 'deaths from the wave unknown') : '',
      total ? (ru ? `вместе с землетрясением: ${grouped(total, lang)}` : `including the earthquake: ${grouped(total, lang)}`) : ''].filter(Boolean).join(', ');
  }
  // Data published before 24 December 2026: only the total, written as "deaths".
  const wave = /^(?:([\d.]+) m)?(?:, )?(?:(\d+) deaths)?$/.exec(s);
  if (wave) {
    return [wave[1] ? (ru ? `волна ${wave[1].replace('.', ',')} м` : `wave ${wave[1]} m`) : '',
      wave[2] ? (ru ? `погибших вместе с землетрясением: ${grouped(wave[2], lang)}` : `deaths including the earthquake: ${grouped(wave[2], lang)}`) : ''].filter(Boolean).join(', ');
  }
  if (!ru) return s;
  const drought = /^(\w+) impact for agricultural drought in (\d+) km2$/.exec(s);
  if (drought) return `засуха на ${grouped(drought[2], lang)} км²`;
  const fire = /^\w+ impact for forestfire in (\d+) ha$/.exec(s);
  if (fire) return `выгорело ${grouped(fire[1], lang)} га`;
  return s;
}

/** Name of a past disaster: "Flood in Ukraine" → "Наводнение"; names of storms and places stay. */
export function hazardName(name: string | null | undefined, lang: Lang): string {
  const s = (name ?? '').trim();
  if (lang !== 'ru') return s;
  if (/^Flood in /.test(s)) return 'Наводнение';
  if (/^Forest fires in /.test(s)) return 'Лесные пожары';
  if (/^Drought in /.test(s)) return 'Засуха';
  const storm = /^Tropical Cyclone (.+)$/.exec(s);
  if (storm) return `Тропический циклон ${storm[1]}`;
  const volcano = /^Eruption\s+(.+)$/.exec(s);
  if (volcano) return `Извержение: ${volcano[1]}`;
  const quake = /^(\d+) km ([NSEW]{1,3}) of (.+)$/.exec(s);
  if (quake) return `${quake[1]} км к ${COMPASS[quake[2]] ?? quake[2]} от ${quake[3]}`;
  return s;
}
const COMPASS: Record<string, string> = {
  N: 'северу', S: 'югу', E: 'востоку', W: 'западу', NE: 'северо-востоку', NW: 'северо-западу', SE: 'юго-востоку', SW: 'юго-западу',
  NNE: 'северо-северо-востоку', NNW: 'северо-северо-западу', SSE: 'юго-юго-востоку', SSW: 'юго-юго-западу',
  ENE: 'востоко-северо-востоку', ESE: 'востоко-юго-востоку', WNW: 'западо-северо-западу', WSW: 'западо-юго-западу',
};

const CRISES_RU: [RegExp, string][] = [
  [/^Complex crisis in /i, 'комплексный кризис'], [/^Multiple crises in /i, 'несколько кризисов сразу'],
  [/^Conflict and climatic shocks in /i, 'вооружённый конфликт и климатические бедствия'],
  [/^Climatic shocks and (conflict and )?violence in /i, 'климатические бедствия и насилие'], [/^Climatic shocks in /i, 'климатические бедствия'],
  [/^Conflict in /i, 'вооружённый конфликт'], [/^Drought in /i, 'засуха'], [/^Floods? in /i, 'наводнения'],
  [/^Internal displacement in /i, 'внутренние переселенцы'], [/^(International )?displacement (from|to) /i, 'приток беженцев'],
];
/** Name of a humanitarian crisis from the INFORM Severity Index, which lists them in English. */
export const crisisName = (name: string, lang: Lang) => (lang === 'ru' ? CRISES_RU.find(([re]) => re.test(name))?.[1] ?? name : name);

/** What is worth telling a visitor about a loaded source: a real version or how much was loaded.
 * Service text of the pipeline ("skipped …: HTTP 429", "21951 tokens", sizes in bytes) is left out. */
export function sourceVersion(version: string | null | undefined, lang: Lang): string {
  const s = (version ?? '').trim();
  const ru = lang === 'ru';
  const latest = /latest (\d{4}-\d{2}-\d{2})/.exec(s);
  if (latest) return ru ? `данные по ${dayText(latest[1], lang)}` : `data up to ${dayText(latest[1], lang)}`;
  if (/^v?\d{1,4}(\.\d+)*$/.test(s) || /^\d{4}-\d{2}$/.test(s) || /^JWLA/.test(s)) return `${ru ? 'версия' : 'version'} ${s}`;
  const named = /\bv(\d+(?:\.\d+)+)$/.exec(s);
  if (named) return `${ru ? 'версия' : 'version'} ${named[1]}`;
  return '';
}
