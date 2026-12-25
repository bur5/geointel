// Frame of every page: the top bar on wide screens, the bar under the thumb and the menu on phones.
import type { Lang } from './data';

const icon = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON = {
  search: icon('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>'),
  close: icon('<path d="M6 6l12 12M18 6 6 18"/>'),
  back: icon('<path d="M14.5 5.5 8 12l6.5 6.5"/>'),
  next: icon('<path d="M9.5 5.5 16 12l-6.5 6.5"/>'),
  down: icon('<path d="m6 9 6 6 6-6"/>'),
  map: icon('<path d="M3.5 6.5 9 4l6 2.5L20.5 4v13.5L15 20l-6-2.5L3.5 20zM9 4v13.5M15 6.5V20"/>'),
  changes: icon('<path d="M4 8h13M13.5 4.5 17 8l-3.5 3.5M20 16H7M10.5 12.5 7 16l3.5 3.5"/>'),
  ask: icon('<path d="M4 5.5h16v11h-9L6.5 20v-3.5H4z"/><path d="M8.5 9.5h7M8.5 12.5h4.5"/>'),
  menu: icon('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  view: icon('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  star: icon('<path d="m12 4 2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L12 16.4 7 19.1l1.1-5.5L4 9.8l5.6-.7z"/>'),
  expand: icon('<path d="M4 9V4h5M20 15v5h-5M4 4l6 6M20 20l-6-6"/>'),
};

export const S = {
  ru: {
    find: 'Найти страну или раздел', search: 'Поиск', view: 'Вид', menu: 'Меню', close: 'Закрыть', map: 'Карта', changes: 'Изменения', ask: 'ИИ', askFull: 'Спросить ИИ',
    sections: 'Разделы', bar: 'Быстрые действия', toMap: 'Карта мира', side: 'Обзор мира', grab: 'Развернуть или свернуть карту',
    all: 'Все', worse: 'Хуже обычного', mine: 'Мои', filter: 'Какие страны показать', list: 'Страны по уровню', showMore: (n: number) => `Показать ещё ${n}`, showLess: 'Свернуть',
    outline: 'обведены на карте', only: (name: string, n: string) => `Только уровень «${name}» — ${n}`, clear: 'Показать все уровни', closePanel: 'Закрыть и показать весь мир',
    prev: 'Предыдущая в списке', next: 'Следующая в списке', of: (i: number, n: number) => `${i} из ${n}`, backToList: 'К списку', full: 'Открыть страну полностью', scale: 'Шкала опасности',
    legend: 'Что значит цвет', advice: 'Что делать', estimates: 'Коротко о рисках и все оценки', regionsN: (n: number) => `${n} рег. уровня 5`, follow: 'Следить', following: 'Вы следите', shortNoData: 'нет данных',
    zoom: 'Масштаб карты', skip: 'Перейти к содержимому', layer: 'Слой карты', contents: 'На этой странице', phoneMap: 'Двигайте карту пальцем, двумя — меняйте масштаб.',
  },
  en: {
    find: 'Find a country or section', search: 'Search', view: 'Display', menu: 'Menu', close: 'Close', map: 'Map', changes: 'Changes', ask: 'AI', askFull: 'Ask AI',
    sections: 'Sections', bar: 'Quick actions', toMap: 'World map', side: 'World overview', grab: 'Enlarge or shrink the map',
    all: 'All', worse: 'Worse than usual', mine: 'Mine', filter: 'Which countries to show', list: 'Countries by level', showMore: (n: number) => `Show ${n} more`, showLess: 'Show fewer',
    outline: 'outlined on the map', only: (name: string, n: string) => `Only level "${name}": ${n}`, clear: 'Show all levels', closePanel: 'Close and show the whole world',
    prev: 'Previous in the list', next: 'Next in the list', of: (i: number, n: number) => `${i} of ${n}`, backToList: 'Back to the list', full: 'Open the full country page', scale: 'Danger scale',
    legend: 'What the colour means', advice: 'What to do', estimates: 'Risks in brief and all estimates', regionsN: (n: number) => `${n} region${n === 1 ? '' : 's'} at level 5`, follow: 'Follow', following: 'Following', shortNoData: 'no data',
    zoom: 'Map zoom', skip: 'Skip to content', layer: 'Map layer', contents: 'On this page', phoneMap: 'Move the map with one finger, zoom with two.',
  },
};
export const ss = (lang: Lang) => S[lang];

/** Bar at the bottom of a phone screen: everything used often, within reach of the thumb. */
export function tabBar(lang: Lang, page: string) {
  const s = ss(lang);
  const item = (inner: string, label: string) => `${inner}<span>${label}</span>`;
  return `<nav class="tabbar" aria-label="${s.bar}">
    <a href="#overview"${page === 'overview' ? ' aria-current="page"' : ''}>${item(ICON.map, s.map)}</a>
    <a href="#changes"${page === 'changes' ? ' aria-current="page"' : ''}>${item(ICON.changes, s.changes)}</a>
    <button type="button" data-search>${item(ICON.search, s.search)}</button>
    <button type="button" data-ask-ai aria-label="${s.askFull}">${item(ICON.ask, s.ask)}</button>
    <button type="button" data-menu aria-haspopup="dialog">${item(ICON.menu, s.menu)}</button></nav>`;
}
