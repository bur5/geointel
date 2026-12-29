"""Whole paths of tropical cyclones: the wind zones GDACS draws around each storm.

The GDACS event list gives a storm one point, the last one of its path: Ian (2022), which hit
Florida, stood in Virginia, and "hurricanes by region" named Maine and Kentucky (site audit,
24 December 2026). The geometry file of the same event has the zones where the wind reached 60,
90 and 120 km/h and the path itself; regions are counted by those zones.

* A region counts as hit when the 90 km/h zone touches it. In a country where the storm never
  had such wind the 60 km/h zone is used. No zone over the country: the storm stays a country
  event without a region; it is not moved to the nearest one.
* A storm whose geometry is not loaded has no regions. While more than ``MAX_UNKNOWN`` of a
  country's storms are like that, the regional list is withheld, not published with too few
  storms (missing is not zero).

Downloaded files are kept in a compact form (``cache/gdacs_tracks.json``), so each storm is
fetched once and again only when GDACS adds a new episode to it.
"""

from collections.abc import Iterable, Mapping

SOURCE = "GDACS — storm wind zones"
API = "https://www.gdacs.org/gdacsapi/api/polygons/getgeometry"
ZONES = {"Poly_Green": 60, "Poly_Orange": 90, "Poly_Red": 120}  # km/h
MAIN_ZONE, WEAK_ZONE = 90, 60
MAX_UNKNOWN = 0.05
TOLERANCE_DEG = 0.05  # simplification of the zones, about 5 km
STAGE = {"HU": 3, "TY": 3, "TS": 2}  # hurricane/typhoon, tropical storm; anything else weaker


def key(feature: Mapping) -> tuple[str, str] | None:
    """(event id, episode id) of a cyclone in the GDACS event list."""
    props = {str(k).lower(): v for k, v in (feature.get("properties") or {}).items()}
    if str(props.get("eventtype") or "").upper() != "TC" or not props.get("eventid"):
        return None
    return str(props["eventid"]), str(props.get("episodeid") or "")


def geometry_url(event: str, episode: str) -> str:
    return f"{API}?eventtype=TC&eventid={event}&episodeid={episode}"


def _unwrap(ring: list) -> list[list[float]]:
    """Points of a ring that crosses the 180th meridian, moved to one side of it."""
    points = [[float(p[0]), float(p[1])] for p in ring]
    lons = [p[0] for p in points]
    if lons and max(lons) - min(lons) > 180:
        points = [[x + 360 if x < 0 else x, y] for x, y in points]
    return points


def simplify(points: list[list[float]], tolerance: float = TOLERANCE_DEG) -> list[list[float]]:
    """Douglas–Peucker, without recursion."""
    from geointel.risk.regions import _segment_distance

    if len(points) < 5:
        return points
    keep = {0, len(points) - 1, len(points) // 2}
    stack = [(0, len(points) // 2), (len(points) // 2, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        far, best = tolerance, None
        for i in range(a + 1, b):
            d = _segment_distance(points[i][0], points[i][1], points[a], points[b])
            if d > far:
                far, best = d, i
        if best is not None:
            keep.add(best)
            stack += [(a, best), (best, b)]
    return [[round(points[i][0], 2), round(points[i][1], 2)] for i in sorted(keep)]


def _is_true(value) -> bool:
    return value is True or str(value).strip().lower() == "true"


def compact(payload: Mapping, episode: str) -> dict:
    """The zones and the observed path of one storm. Raises ValueError when the answer has
    neither: an empty answer must not be stored as "a storm that touched nothing"."""
    zones: dict[str, list] = {}
    path: list[list] = []
    for feature in payload.get("features") or []:
        props = {str(k).lower(): v for k, v in (feature.get("properties") or {}).items()}
        geometry = feature.get("geometry") or {}
        coords = geometry.get("coordinates") or []
        kind = str(props.get("class") or "")
        if kind in ZONES and geometry.get("type") in ("Polygon", "MultiPolygon"):
            polygons = [coords] if geometry["type"] == "Polygon" else coords
            rings = [simplify(_unwrap(p[0])) for p in polygons if p and len(p[0]) >= 4]
            zones.setdefault(str(ZONES[kind]), []).extend(rings)
        elif kind.startswith("Line_Line") and geometry.get("type") == "LineString":
            if _is_true(props.get("forecast")) or len(coords) < 2:
                continue  # a forecast piece of the path is not where the storm has been
            stage = str(props.get("polygonlabel") or "")
            path.append([*map(float, coords[0][:2]), *map(float, coords[-1][:2]), stage])
    if not zones and not path:
        raise ValueError("no wind zones and no path in the geometry file")
    return {"episode": episode, "zones": zones, "path": path}


def wanted(features: Iterable[Mapping], cached: Mapping[str, Mapping]) -> list[tuple[str, str]]:
    """Storms to download: not cached yet, or with a newer episode; the newest first."""
    todo = {}
    for feature in features:
        found = key(feature)
        if found and (cached.get(found[0]) or {}).get("episode") != found[1]:
            todo[found[0]] = found[1]
    return sorted(todo.items(), key=lambda kv: -int(kv[0]) if kv[0].isdigit() else 0)


def _point(track: Mapping, index, iso3: str, codes: set[str]) -> tuple[float, float] | None:
    """(lat, lon) for the country's map: where the centre crossed it at its strongest, or, when
    the centre stayed at sea, the point of the path closest to the regions hit."""
    points = {}
    for x1, y1, x2, y2, stage in track.get("path") or []:
        for x, y in ((x1, y1), (x2, y2)):
            points[(x, y)] = max(points.get((x, y), 0), STAGE.get(stage, 1))
    inside = [(rank, xy) for xy, rank in points.items() if index.contains(iso3, xy[1], xy[0])]
    if inside:
        x, y = max(inside, key=lambda item: item[0])[1]
        return y, x
    centres = [r for r in index.boxes(iso3) if r[0] in codes]
    if not points or not centres:
        return None
    x, y = min(
        points,
        key=lambda xy: min((xy[0] - cx) ** 2 + (xy[1] - cy) ** 2 for _code, cx, cy in centres),
    )
    return y, x


def regions_hit(track: Mapping, index, iso3: str) -> dict | None:
    """Regions of one country the storm hit: names (the strongest wind first), the zone used and
    a point for the map; None when no zone reaches the country."""
    zones = track.get("zones") or {}
    by_zone = {v: index.touched(iso3, zones.get(str(v)) or []) for v in ZONES.values()}
    used = MAIN_ZONE if by_zone[MAIN_ZONE] or by_zone[120] else WEAK_ZONE
    names: dict[str, tuple[str, str, str]] = {}
    strongest: dict[str, int] = {}
    for speed in sorted(ZONES.values(), reverse=True):
        for region in by_zone[speed] if speed >= used else ():
            names.setdefault(region[2], region)
            strongest.setdefault(region[2], speed)
    if not names:
        return None
    top = max(strongest.values())
    where = _point(track, index, iso3, set(names))
    return {
        "zone": used,
        "regions": list(names.values()),
        "strongest": sorted(c for c, v in strongest.items() if v == top),
        "lat": round(where[0], 2) if where else None,
        "lon": round(where[1], 2) if where else None,
    }


def place(events: Iterable[dict], tracks: Mapping[str, Mapping], index) -> dict[str, int]:
    """Add ``hits`` (ISO3 → regions) to every cyclone and drop the region of its last point.
    ``hits`` is None when the storm's geometry is not loaded."""
    counts = {"known": 0, "unknown": 0}
    for event in events:
        if event.get("hazard") != "TC":
            continue
        for field in ("region_en", "region_ru", "region_code"):
            event.pop(field, None)
        track = tracks.get(str(event.get("id") or "").removeprefix("TC-"))
        if not track:
            event["hits"] = None
            counts["unknown"] += 1
            continue
        counts["known"] += 1
        event["hits"] = {
            code: hit
            for code in event.get("countries") or []
            if (hit := regions_hit(track, index, code))
        }
    return counts


def coverage(events: Iterable[Mapping], iso3: str) -> dict[str, int]:
    """How many of a country's storms have a known path."""
    mine = [e for e in events if e.get("hazard") == "TC" and iso3 in (e.get("countries") or [])]
    return {"known": sum(1 for e in mine if e.get("hits") is not None), "total": len(mine)}


def enough(cover: Mapping[str, int]) -> bool:
    return cover["total"] > 0 and cover["total"] - cover["known"] <= MAX_UNKNOWN * cover["total"]
