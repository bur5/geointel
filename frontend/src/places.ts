// Names and places the map needs on top of the 1:110m atlas (borders themselves are untouched).

/** States too small for the atlas (28 of the 196 countries): ISO numeric id, name, longitude,
 * latitude of the main island or the capital. They are drawn as dots, so every country is on the map. */
export const SMALL_STATES: [string, string, number, number][] = [
  ['020', 'Andorra', 1.6, 42.55], ['028', 'Antigua and Barbuda', -61.8, 17.07], ['048', 'Bahrain', 50.55, 26.05],
  ['052', 'Barbados', -59.55, 13.18], ['174', 'Comoros', 43.35, -11.7], ['132', 'Cabo Verde', -23.6, 15.1],
  ['212', 'Dominica', -61.35, 15.43], ['583', 'Micronesia', 158.2, 6.9], ['308', 'Grenada', -61.68, 12.12],
  ['296', 'Kiribati', 173, 1.4], ['659', 'Saint Kitts and Nevis', -62.75, 17.33], ['662', 'Saint Lucia', -60.97, 13.9],
  ['438', 'Liechtenstein', 9.55, 47.15], ['492', 'Monaco', 7.42, 43.74], ['462', 'Maldives', 73.5, 4.2],
  ['584', 'Marshall Islands', 171.2, 7.1], ['470', 'Malta', 14.4, 35.9], ['480', 'Mauritius', 57.55, -20.28],
  ['520', 'Nauru', 166.93, -0.53], ['585', 'Palau', 134.55, 7.5], ['702', 'Singapore', 103.82, 1.35],
  ['674', 'San Marino', 12.46, 43.94], ['678', 'Sao Tome and Principe', 6.6, 0.25], ['690', 'Seychelles', 55.45, -4.65],
  ['776', 'Tonga', -175.2, -21.2], ['798', 'Tuvalu', 179.2, -8.5], ['670', 'Saint Vincent and the Grenadines', -61.2, 13.25],
  ['882', 'Samoa', -172.1, -13.75],
];

/** Shorter names for the map, where a full name does not fit the country. */
export const MAP_NAMES: Record<'ru' | 'en', Record<string, string>> = {
  ru: { CAF: 'ЦАР', COD: 'ДР Конго', COG: 'Конго', ARE: 'ОАЭ', BIH: 'Босния', DOM: 'Доминикана', GNQ: 'Экв. Гвинея', PNG: 'Папуа – Новая Гвинея', MMR: 'Мьянма', PSE: 'Палестина', TTO: 'Тринидад и Тобаго', MKD: 'Сев. Македония' },
  en: { CAF: 'CAR', COD: 'DR Congo', COG: 'Congo', ARE: 'UAE', BIH: 'Bosnia', DOM: 'Dominican Rep.', GNQ: 'Eq. Guinea', GBR: 'UK', USA: 'USA', MMR: 'Myanmar', PSE: 'Palestine', MKD: 'N. Macedonia', CZE: 'Czechia' },
};

/** Territories in the atlas without a country entry on the site: Russian names for the tooltip. */
export const TERRITORY_RU: Record<string, string> = {
  'W. Sahara': 'Западная Сахара', 'Falkland Is.': 'Фолклендские (Мальвинские) острова', Greenland: 'Гренландия',
  'Fr. S. Antarctic Lands': 'Французские Южные территории', 'Puerto Rico': 'Пуэрто-Рико', 'New Caledonia': 'Новая Каледония',
  'N. Cyprus': 'Северный Кипр', Somaliland: 'Сомалиленд', Kosovo: 'Косово',
};
