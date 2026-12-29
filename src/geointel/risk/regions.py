"""Assign event coordinates to first-level administrative regions (Natural Earth, public domain)."""

import json
import math
import re
from collections import defaultdict
from collections.abc import Iterable
from math import hypot

from geointel.risk.countries import universe

SOURCE = "Natural Earth admin-1 states and provinces (1:10m)"
URL = (
    "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
    "ne_10m_admin_1_states_provinces.geojson"
)
MAX_DISTANCE_DEG = 3.0
SEA_DEG = 0.2  # 12 nautical miles, the limit of territorial waters (docs/backtest-rules.md)


def _rings(geometry: dict) -> list[list[list[float]]]:
    if geometry.get("type") == "Polygon":
        return [geometry["coordinates"][0]]
    if geometry.get("type") == "MultiPolygon":
        return [poly[0] for poly in geometry["coordinates"]]
    return []


def _holes(geometry: dict) -> list[list[list[float]]]:
    """Parts cut out of a region: a city that is a region of its own (Kyiv, Damascus)."""
    if geometry.get("type") == "Polygon":
        return list(geometry["coordinates"][1:])
    if geometry.get("type") == "MultiPolygon":
        return [hole for poly in geometry["coordinates"] for hole in poly[1:]]
    return []


# Natural Earth gives a capital and the province around it the same name ("Kyiv" twice), and some
# provinces the name of a neighbour. Region code -> (English, Russian) name.
NAMES = {
    "AFG-1753": ("Daykundi", "Дайкунди"),
    "AFG-1769": ("Panjshir", "Панджшер"),
    "ARG-1295": ("Buenos Aires Province", "Провинция Буэнос-Айрес"),
    "AZE-1735": ("Lachin", "Лачинский район"),
    "BGR-2244": ("Sofia Province", "Софийская область"),
    "BLR-2345": ("Minsk Region", "Минская область"),
    "GBR-2108": ("Wirral", "Уиррал"),
    "GUY-679": ("Essequibo Islands-West Demerara", "Эссекибо-Айлендс — Вест-Демерара"),
    "HRV-1588": ("Zagreb County", "Загребская жупания"),
    "KAZ-3207": ("Almaty Region", "Алматинская область"),
    "LAO-3284": ("Vientiane Province", "Провинция Вьентьян"),
    "MDG-5860": ("Alaotra-Mangoro", "Алаутра-Мангуру"),
    "MDG-5862": ("Analamanga", "Аналаманга"),
    "MDG-5863": ("Analanjirofo", "Аналандзируфу"),
    "MDG-5868": ("Atsinanana", "Ацинанана"),
    "MDG-5871": ("Bongolava", "Бунгулава"),
    "MDG-5875": ("Itasy", "Итаси"),
    "MDG-5881": ("Vakinankaratra", "Вакинанкаратра"),
    "MEX-2727": ("Mexico City", "Мехико"),
    "MEX-2731": ("State of Mexico", "Штат Мехико"),
    "MLT-5946": ("Żebbuġ, Gozo", "Зеббудж (Гоцо)"),
    "MOZ-1927": ("Maputo Province", "Провинция Мапуту"),
    "MWI-1194": ("Karonga", "Каронга"),
    "PER-591": ("Lima Region", "Регион Лима"),
    "RUS-2364": ("Moscow Oblast", "Московская область"),
    "RUS-2399": ("Altai Krai", "Алтайский край"),
    "SYR-144": ("Rif Dimashq", "Риф-Дамаск"),
    "TTO-50": ("Eastern Tobago", "Восточный Тобаго"),
    "TTO-5090": ("Western Tobago", "Западный Тобаго"),
    "UGA-3371": ("Kiruhura", "Кирухура"),
    "UKR-321": ("Kyiv Oblast", "Киевская область"),
    "USA-3519": ("Washington", "Вашингтон (штат)"),
    "USA-3556": ("District of Columbia", "Округ Колумбия"),
    "UZB-372": ("Tashkent Region", "Ташкентская область"),
    "YEM-3496": ("Sanaa Governorate", "Мухафаза Сана"),
}
_CITY = re.compile(r"city|urban|capital", re.I)
_TOWN = re.compile(r"city|urban|capital|municipality", re.I)


def _region_names(props: dict) -> tuple[str, str, str]:
    code = str(props.get("adm1_code") or props.get("name_en") or props.get("name") or "")
    if code in NAMES:
        return (*NAMES[code], code)
    en = props.get("name_en") or props.get("name") or ""
    return en, props.get("name_ru") or en, code


def _tell_apart(features: list[tuple], kinds: dict[str, tuple[str, str]]) -> list[tuple]:
    """Two regions of a country never share a name: a city gets "(city)", other twins the name
    from the source's own spelling when that differs."""
    for lang in (0, 1):
        twins = defaultdict(list)
        for k, (_box, _rings, names) in enumerate(features):
            twins[names[lang]].append(k)
        for same in twins.values():
            if len(same) < 2:
                continue
            for kind in (_CITY, _TOWN):
                cities = [k for k in same if kind.search(kinds[features[k][2][2]][0])]
                if len(cities) == 1:
                    break
            city = cities[0] if len(cities) == 1 else None
            others = [k for k in same if k != city]
            sources = [kinds[features[k][2][2]][1] for k in others]
            for k in same:
                box, rings, names = features[k]
                source = kinds[names[2]][1]
                note = ""
                if k == city:
                    note = ("city", "город")[lang]
                elif len(others) > 1 and sources.count(source) == 1 and source != names[lang]:
                    note = source
                if note:
                    new = list(names)
                    new[lang] = f"{names[lang]} ({note})"
                    features[k] = (box, rings, tuple(new))
    return features


def _inside(x: float, y: float, ring: list[list[float]]) -> bool:
    inside = False
    j = len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][0], ring[i][1]
        xj, yj = ring[j][0], ring[j][1]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            inside = not inside
        j = i
    return inside


def _segment_distance(x: float, y: float, a: list[float], b: list[float]) -> float:
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = dx * dx + dy * dy
    t = 0.0 if length == 0 else max(0.0, min(1.0, ((x - a[0]) * dx + (y - a[1]) * dy) / length))
    return hypot(x - (a[0] + t * dx), y - (a[1] + t * dy))


def _overlap(rings: list[list[list[float]]], zone: tuple) -> bool:
    zx0, zy0, zx1, zy1, outline = zone
    for ring in rings:
        for x, y, *_ in ring:
            if zx0 <= x <= zx1 and zy0 <= y <= zy1 and _inside(x, y, outline):
                return True
    return any(_inside(x, y, ring) for x, y in outline for ring in rings)


class RegionIndex:
    def __init__(self, geojson: dict):
        iso2_to_iso3 = {c.iso2: c.iso3 for c in universe()}
        self.by_country: dict[str, list[tuple]] = defaultdict(list)
        self.land: list[tuple] = []  # every shape, also those without a country code
        self._cut: dict[int, list] = {}  # holes, by the identity of the region's list of rings
        kinds: dict[str, tuple[str, str]] = {}  # region code -> (type, name in the source)
        for feature in geojson.get("features") or []:
            props = feature.get("properties") or {}
            iso3 = iso2_to_iso3.get(str(props.get("iso_a2") or "").upper())
            rings = _rings(feature.get("geometry") or {})
            if not rings:
                continue
            xs = [p[0] for r in rings for p in r]
            ys = [p[1] for r in rings for p in r]
            self.land.append(((min(xs), min(ys), max(xs), max(ys)), rings))
            if not iso3:
                continue
            names = _region_names(props)
            kinds[names[2]] = (str(props.get("type_en") or ""), str(props.get("name") or ""))
            if holes := _holes(feature.get("geometry") or {}):
                self._cut[id(rings)] = holes
            self.by_country[iso3].append(((min(xs), min(ys), max(xs), max(ys)), rings, names))
        for features in self.by_country.values():
            _tell_apart(features, kinds)

    def _covers(self, rings: list, x: float, y: float) -> bool:
        """The point is in the region itself, not in a city cut out of it. Without the holes every
        event in Kyiv, Damascus, Sanaa, Bamako, Niamey and Addis Ababa was put in the province
        around, and the capital looked calm (fixed on 24 December 2026)."""
        within = sum(_inside(x, y, ring) for ring in rings)
        return within > sum(_inside(x, y, hole) for hole in self._cut.get(id(rings), ()))

    def country_of(self, lat: float, lon: float) -> str | None:
        """Country (ISO3) whose admin-1 polygon contains the point, if any."""
        if not hasattr(self, "_bounds"):
            self._bounds = {
                code: (
                    min(f[0][0] for f in feats),
                    min(f[0][1] for f in feats),
                    max(f[0][2] for f in feats),
                    max(f[0][3] for f in feats),
                )
                for code, feats in self.by_country.items()
            }
        for code, (x0, y0, x1, y1) in self._bounds.items():
            if not (x0 <= lon <= x1 and y0 <= lat <= y1):
                continue
            for (fx0, fy0, fx1, fy1), rings, _names in self.by_country[code]:
                if fx0 <= lon <= fx1 and fy0 <= lat <= fy1 and self._covers(rings, lon, lat):
                    return code
        return None

    @classmethod
    def from_bytes(cls, payload: bytes) -> "RegionIndex":
        return cls(json.loads(payload))

    def locate(self, iso3: str, lat: float, lon: float) -> tuple[str, str] | None:
        features = self.by_country.get(iso3) or []
        for (x0, y0, x1, y1), rings, names in features:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and self._covers(rings, lon, lat):
                return names
        best, best_d = None, MAX_DISTANCE_DEG
        for (x0, y0, x1, y1), rings, names in features:
            if lon < x0 - best_d or lon > x1 + best_d or lat < y0 - best_d or lat > y1 + best_d:
                continue
            for ring in rings:
                sampled = ring[:: max(1, len(ring) // 200)] + [ring[-1]]
                for a, b in zip(sampled, sampled[1:], strict=False):
                    d = _segment_distance(lon, lat, a, b)
                    if d < best_d:
                        best, best_d = names, d
        return best

    def contains(self, iso3: str, lat: float, lon: float) -> bool:
        """The point lies on the country's territory (no "nearest region")."""
        return any(
            x0 <= lon <= x1 and y0 <= lat <= y1 and self._covers(rings, lon, lat)
            for (x0, y0, x1, y1), rings, _names in self.by_country.get(iso3) or []
        )

    def boxes(self, iso3: str) -> list[tuple[str, float, float]]:
        """(region code, centre longitude, centre latitude) of the country's regions."""
        return [
            (names[2], (x0 + x1) / 2, (y0 + y1) / 2)
            for (x0, y0, x1, y1), _rings, names in self.by_country.get(iso3) or []
        ]

    def touched(self, iso3: str, zones: Iterable[list]) -> list[tuple[str, str, str]]:
        """Names of the country's regions that a zone (a ring of [lon, lat] points) touches.

        Two shapes overlap when a corner of one lies inside the other: enough here, because
        both outlines have a point every few kilometres. Zones drawn across the 180th meridian
        are compared on both sides of it."""
        shifted = []
        for ring in zones:
            for shift in (0, -360, 360):
                moved = [[x + shift, y] for x, y in ring]
                xs, ys = [p[0] for p in moved], [p[1] for p in moved]
                if max(xs) >= -180 and min(xs) <= 180:
                    shifted.append((min(xs), min(ys), max(xs), max(ys), moved))
        found = []
        for (x0, y0, x1, y1), rings, names in self.by_country.get(iso3) or []:
            near = [z for z in shifted if z[0] <= x1 and z[2] >= x0 and z[1] <= y1 and z[3] >= y0]
            if any(_overlap(rings, zone) for zone in near):
                found.append(names)
        return found

    def at_sea(self, iso3: str, lat: float, lon: float) -> bool:
        """More than 12 nautical miles from any land of any country (disputed land counts as
        land, whoever the shapes give it to)."""
        for (x0, y0, x1, y1), rings, _names in self.by_country.get(iso3) or []:
            if x0 <= lon <= x1 and y0 <= lat <= y1 and any(_inside(lon, lat, r) for r in rings):
                return False
        shrink = max(math.cos(math.radians(lat)), 0.1)  # a degree of longitude, in latitude ones
        wide = SEA_DEG / shrink
        for (x0, y0, x1, y1), rings in self.land:
            if not (x0 - wide <= lon <= x1 + wide and y0 - SEA_DEG <= lat <= y1 + SEA_DEG):
                continue
            for ring in rings:
                if _inside(lon, lat, ring):
                    return False
                scaled = [[x * shrink, y] for x, y in ring]
                for a, b in zip(scaled, scaled[1:], strict=False):
                    if _segment_distance(lon * shrink, lat, a, b) <= SEA_DEG:
                        return False
        return bool(self.land)


def annotate(events: list[dict], index: RegionIndex) -> None:
    """Add region_en/region_ru for events with coordinates and exactly one country."""
    for event in events:
        if (
            event.get("lat") is None
            or event.get("lon") is None
            or len(event.get("countries") or []) != 1
        ):
            continue
        names = index.locate(event["countries"][0], event["lat"], event["lon"])
        if names:
            event["region_en"], event["region_ru"], event["region_code"] = names


def _simplify(ring: list[list[float]], max_points: int) -> list[list[float]]:
    step = max(1, len(ring) // max_points)
    points = ring[::step]
    if points[-1] != ring[-1]:
        points.append(ring[-1])
    return [[round(x, 3), round(y, 3)] for x, y in points]


def region_list(index: "RegionIndex", iso3: str) -> list[dict]:
    """Regions of a country: code, names and bounding-box centre."""
    result = []
    for (x0, y0, x1, y1), _rings, (en, ru, code) in index.by_country.get(iso3, []):
        result.append(
            {"code": code, "en": en, "ru": ru, "lon": (x0 + x1) / 2, "lat": (y0 + y1) / 2}
        )
    return result


def simplified_geojson(index: "RegionIndex", iso3: str, budget: int = 6000) -> dict:
    """A light GeoJSON of one country's regions for the site (about ``budget`` points)."""
    # Large regions first: a city inside a province is drawn over it and can be clicked.
    feats = sorted(
        index.by_country.get(iso3, []), key=lambda f: (f[0][0] - f[0][2]) * (f[0][3] - f[0][1])
    )
    total = sum(len(r) for _, rings, _ in feats for r in rings) or 1
    features = []
    for _bbox, rings, (en, ru, code) in feats:
        polys = []
        for ring in rings:
            share = max(8, int(budget * len(ring) / total))
            if len(ring) < 4:
                continue
            polys.append([_simplify(ring, share)])
        if polys:
            features.append(
                {
                    "type": "Feature",
                    "properties": {"code": code, "en": en, "ru": ru},
                    "geometry": {"type": "MultiPolygon", "coordinates": polys},
                }
            )
    return {"type": "FeatureCollection", "features": features}
