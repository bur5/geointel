// The site's maps. Kept as one small door, so pages do not depend on how the map is built:
// the engine is in src/map, its geometry is prepared by scripts/build-map.mjs.
import { mountWorldMap, type WorldMapOptions } from './map/world';

export { drawCountryMap, type MapPoint } from './map/country';
export { neighboursOf } from './map/geo';
export type { MapTip } from './map/tip';

type Extra = Pick<WorldMapOptions, 'tip' | 'nameOf' | 'empty' | 'leaves' | 'orderOf'>;

/** Draws the world map into a .map-stage; returns a function that marks another country as selected. */
export function drawMap(
  container: HTMLElement,
  selected: string,
  classOf: (key: string) => string,
  labelOf: (key: string, name: string) => string,
  select: (key: string) => void,
  focus?: [number, number, number],
  extra: Extra = {},
) {
  return mountWorldMap(container, { selected, classOf, labelOf, select, focus, ...extra });
}
