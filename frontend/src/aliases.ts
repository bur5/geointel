// Everyday names people type into the country search. The official names (Russian and English)
// and the ISO codes are searched as well, so only names that differ from those are listed.
export const ALIASES: Record<string, string[]> = {
  ARE: ['Эмираты', 'Объединённые Арабские Эмираты', 'Дубай', 'UAE', 'Emirates', 'Dubai'],
  BLR: ['Белоруссия', 'Belorussia'],
  BIH: ['Босния', 'БиГ'],
  CAF: ['ЦАР', 'CAR'],
  CHN: ['КНР', 'PRC'],
  CIV: ['Берег Слоновой Кости', 'Ivory Coast'],
  COD: ['ДРК', 'ДР Конго', 'Демократическая Республика Конго', 'Заир', 'DRC', 'DR Congo', 'Democratic Republic of the Congo'],
  COG: ['Республика Конго', 'Republic of the Congo'],
  CPV: ['Острова Зелёного Мыса', 'Cape Verde'],
  CZE: ['Чешская Республика', 'Czech Republic'],
  DEU: ['ФРГ'],
  GBR: ['Англия', 'Британия', 'Соединённое Королевство', 'Шотландия', 'Уэльс', 'England', 'UK', 'Great Britain', 'Scotland', 'Wales'],
  KGZ: ['Кыргызстан'],
  KOR: ['Корея', 'South Korea'],
  LAO: ['Laos'],
  MDA: ['Молдавия', 'Приднестровье', 'Transnistria'],
  MKD: ['Македония', 'Macedonia'],
  MMR: ['Бирма', 'Burma'],
  NLD: ['Голландия', 'Holland'],
  PRK: ['Северная Корея', 'North Korea', 'DPRK'],
  PSE: ['Газа', 'Сектор Газа', 'Западный берег', 'Gaza', 'West Bank', 'Palestine'],
  RUS: ['РФ', 'Российская Федерация'],
  SAU: ['КСА', 'KSA'],
  SWZ: ['Свазиленд', 'Swaziland'],
  SYR: ['Сирийская Арабская Республика'],
  TLS: ['Тимор-Лешти', 'East Timor'],
  TUR: ['Turkey'],
  USA: ['Америка', 'America', 'United States of America'],
  ZAF: ['Южная Африка'],
};

/** Names used on the site instead of the long ICU ones ("Соединенные Штаты", "Республика Корея"). */
export const SHORT_RU: Record<string, string> = { USA: 'США', KOR: 'Южная Корея', ZAF: 'ЮАР' };
