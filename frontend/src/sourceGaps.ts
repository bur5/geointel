// "The source did not answer": differences on the site that come from a silent source, not from an
// event (src/geointel/risk/source_gaps.py). Texts only; nothing here changes a number.
import type { Change } from './data';

type Lang = 'ru' | 'en';
export interface SourceGap {
  key: string; state: 'failed' | 'copy' | 'back'; name_ru: string; name_en: string;
  last_ok: string | null; event_types: string[]; signs: string[];
}
/** Why a map colour differs from the previous data update (``danger.change``). */
export interface LevelCause { from: number; cause: 'source' | 'model' | 'data'; sources?: string[]; state?: 'failed' | 'back' }

const T = {
  ru: {
    failed: (n: string) => `Сегодня не ответили: ${n}. По ним показываем «нет данных», а не ноль.`,
    copy: (n: string) => `Взяты последние полученные данные: ${n}.`,
    back: (n: string) => `Снова отвечают: ${n}.`,
    note: 'Изменения с пометкой «источник» вызваны этим, а не событиями.',
    lost: 'источник не ответил', returned: 'появились данные', model: 'новая версия модели',
  },
  en: {
    failed: (n: string) => `No answer today: ${n}. We show "no data" for them, not zero.`,
    copy: (n: string) => `The last data received are used: ${n}.`,
    back: (n: string) => `Answering again: ${n}.`,
    note: 'Changes marked with a source come from this, not from events.',
    lost: 'the source did not answer', returned: 'data now available', model: 'new model version',
  },
};
// Ministries can be named as the cause even when the whole source answered (one page did not open).
const NAMES: Record<string, [string, string]> = {
  advisories: ['Госдепартамент США', 'US State Department'], fcdo: ['МИД Великобритании', 'UK Foreign Office'],
  ca: ['МИД Канады', 'Global Affairs Canada'], de: ['МИД Германии', 'German Foreign Office'],
};

function nameOf(key: string, gaps: SourceGap[], lang: Lang): string {
  const gap = gaps.find((g) => g.key === key);
  if (gap) return lang === 'ru' ? gap.name_ru : gap.name_en;
  return NAMES[key]?.[lang === 'ru' ? 0 : 1] ?? key;
}

/** Banner above the lists of changes; empty when every source answered. */
export function gapNotice(gaps: SourceGap[] | undefined, lang: Lang, esc: (s: string) => string): string {
  const t = T[lang];
  const names = (state: SourceGap['state']) => (gaps ?? []).filter((g) => g.state === state).map((g) => (lang === 'ru' ? g.name_ru : g.name_en)).join(', ');
  const lines = (['failed', 'copy', 'back'] as const).filter((s) => names(s)).map((s) => t[s](names(s)));
  if (!lines.length) return '';
  if (names('failed') || names('back')) lines.push(t.note);
  return `<div class="notice source-gaps" role="note"><p>${esc(lines.join(' '))}</p></div>`;
}

/** Changes since the visitor's last visit are computed in the browser: give them the same mark. */
export function markBySource(changes: Change[], gaps: SourceGap[] | undefined): Change[] {
  const moved = (gaps ?? []).filter((g) => g.state !== 'copy');
  return changes.map((change) => {
    const keys = moved.filter((g) => g.event_types.includes(change.event_type)).map((g) => g.key);
    return keys.length ? { ...change, cause: 'source' as const, sources: keys } : change;
  });
}

function sourceText(sources: string[], returned: boolean, gaps: SourceGap[], lang: Lang): string {
  return `${returned ? T[lang].returned : T[lang].lost}: ${sources.map((k) => nameOf(k, gaps, lang)).join(', ')}`;
}

export function changeCause(change: Change, gaps: SourceGap[] | undefined, lang: Lang): string {
  if (change.cause === 'model') return T[lang].model;
  if (change.cause !== 'source') return '';
  const keys = change.sources ?? [];
  const returned = keys.every((k) => (gaps ?? []).find((g) => g.key === k)?.state === 'back');
  return sourceText(keys, returned, gaps ?? [], lang);
}

/** Only when the visitor saw the same earlier level as the previous data update had. */
export function levelCause(cause: LevelCause | undefined, from: number, gaps: SourceGap[] | undefined, lang: Lang): string {
  if (!cause || cause.cause !== 'source' || cause.from !== from) return '';
  return sourceText(cause.sources ?? [], cause.state === 'back', gaps ?? [], lang);
}
