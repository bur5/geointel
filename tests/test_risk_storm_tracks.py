"""Cyclones are placed by their whole path, not by its last point (site audit, 24 Dec 2026).

The fixture is the real GDACS geometry of Hurricane Ian (2022), zones thinned eightfold: its last
point lies in Virginia, its hurricane winds crossed western Cuba, Florida and South Carolina.
"""

import json
from pathlib import Path

import pytest

from geointel.risk import fetch
from geointel.risk.hazards import build_hazard_details
from geointel.risk.regional import build_regional
from geointel.risk.regions import RegionIndex, annotate
from geointel.risk.sources import gdacs_tracks as gt

IAN = json.loads((Path(__file__).parent / "fixtures" / "risk" / "gdacs_track_ian.json").read_text())


def _box(iso2, code, name, x0, y0, x1, y1):
    ring = [[x0 + (x1 - x0) * i / 20, y0] for i in range(20)]
    ring += [[x1, y0 + (y1 - y0) * i / 20] for i in range(20)]
    ring += [[x1 - (x1 - x0) * i / 20, y1] for i in range(20)]
    ring += [[x0, y1 - (y1 - y0) * i / 20] for i in range(21)]
    return {
        "type": "Feature",
        "properties": {"iso_a2": iso2, "name_en": name, "name_ru": name, "adm1_code": code},
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


INDEX = RegionIndex(
    {
        "features": [
            _box("US", "FL", "Florida", -83, 25.2, -80.1, 30.6),
            _box("US", "GA", "Georgia", -85.5, 30.7, -81.0, 35.0),
            _box("US", "SC", "South Carolina", -80.9, 32.5, -78.9, 34.8),
            _box("US", "VA", "Virginia", -80.0, 36.8, -76.0, 39.0),
            _box("US", "ME", "Maine", -71, 43, -67, 47),
            _box("CU", "PR", "Pinar del Rio", -84.9, 21.9, -83.0, 22.9),
            _box("CU", "GU", "Guantanamo", -75.5, 20.0, -74.2, 20.5),
            _box("FJ", "E", "East", -180, -19, -178, -16),
        ]
    }
)


def _event(year=2022, event_id="1000923", countries=("CUB", "USA")):
    return {
        "hazard": "TC", "id": f"TC-{event_id}", "source": "gdacs", "name": "IAN-22", "year": year,
        "month": 9, "alert": "Red", "countries": list(countries), "severity": "",
        "lat": 37.3, "lon": -78.2,
    }  # fmt: skip


def _placed(events, tracks):
    annotate(events, INDEX)
    return gt.place(events, tracks, INDEX)


def test_compact_keeps_zones_and_the_observed_path_only():
    track = gt.compact(IAN, "38")
    assert set(track["zones"]) == {"60", "90", "120"} and len(track["zones"]["120"]) == 2
    assert len(track["path"]) == 35  # 36 pieces, one of them a forecast
    assert len(json.dumps(track)) < 6000
    with pytest.raises(ValueError):
        gt.compact({"features": []}, "1")  # an empty answer is not "touched nothing"


def test_ian_hit_florida_not_virginia():
    event = _event()
    assert _placed([event], {"1000923": gt.compact(IAN, "38")}) == {"known": 1, "unknown": 0}
    usa, cuba = event["hits"]["USA"], event["hits"]["CUB"]
    assert {r[2] for r in usa["regions"]} == {"FL", "SC", "GA"} and usa["zone"] == 90
    assert usa["strongest"] == ["FL", "SC"]  # Georgia had 90 km/h, not hurricane winds
    assert [r[2] for r in cuba["regions"]] == ["PR"]
    assert "region_en" not in event
    details = build_hazard_details([event])["countries"]
    storm = details["USA"]["tropical_cyclone"]
    assert {r["en"] for r in storm["regions"]} == {"Florida", "South Carolina", "Georgia"}
    assert storm["paths"] == {"known": 1, "total": 1}
    shown = storm["events"][0]
    assert shown["region_en"] == "Florida, South Carolina" and shown["lat"] < 31
    assert details["CUB"]["tropical_cyclone"]["events"][0]["lat"] == pytest.approx(22.3, abs=0.5)


def test_weak_wind_zone_is_used_only_without_a_strong_one():
    track = {"episode": "1", "path": [], "zones": {"60": [[[-84, 26], [-82, 26], [-82, 28]]]}}
    hit = gt.regions_hit(track, INDEX, "USA")
    assert hit["zone"] == 60 and [r[2] for r in hit["regions"]] == ["FL"]
    assert gt.regions_hit(track, INDEX, "CUB") is None  # affected by rain only: no region named


def test_zone_across_the_180th_meridian():
    ring = [[178, -20], [-177, -20], [-177, -15], [178, -15], [178, -20]]
    geometry = {"type": "Polygon", "coordinates": [ring]}
    payload = {"features": [{"geometry": geometry, "properties": {"Class": "Poly_Orange"}}]}
    track = gt.compact(payload, "1")
    assert [r[2] for r in gt.regions_hit(track, INDEX, "FJI")["regions"]] == ["E"]


def test_regional_frequency_counts_every_region_of_the_path():
    events = [_event(y, str(y), ["USA"]) for y in range(2008, 2026, 3)]
    _placed(events, {str(y): gt.compact(IAN, "38") for y in range(2008, 2026, 3)})
    storm = build_regional(INDEX, events, {}, {}, [], 2025)["USA"]["hazards"]["tropical_cyclone"]
    years = {r["code"]: r["years"] for r in storm["regions"]}
    assert years["FL"] == years["SC"] == 6 and years["VA"] == years["ME"] == 0
    assert storm["paths"] == {"known": 6, "total": 6}


def test_unknown_paths_withhold_the_list_instead_of_undercounting():
    events = [_event(y, str(y), ["USA"]) for y in (2020, 2021, 2022)]
    _placed(events, {"2022": gt.compact(IAN, "38")})
    assert events[0]["hits"] is None
    storm = build_regional(INDEX, events, {}, {}, [], 2025)["USA"]["hazards"]["tropical_cyclone"]
    assert storm["regions"] == [] and storm["paths"] == {"known": 1, "total": 3}
    card = build_hazard_details(events)["countries"]["USA"]["tropical_cyclone"]
    assert card["count"] == 3 and card["regions"] == []
    unknown = [e for e in card["events"] if e["year"] == 2020][0]
    assert unknown["lat"] is None and unknown["region_en"] is None


def test_active_alert_covers_the_path_one_step_lower_at_the_edge():
    alert = {**_event(), "date": "2022-09-28"}
    _placed([alert], {"1000923": gt.compact(IAN, "38")})
    regions = build_regional(INDEX, [], {"USA": [alert]}, {}, [], 2025)["USA"]["regions"]
    levels = {r["code"]: r["level"] for r in regions}
    assert levels == {"FL": 4, "SC": 4, "GA": 3, "VA": 1, "ME": 1}
    # The path is not loaded yet: the region nearest to where the storm is now, as before.
    fresh = {**_event(), "date": "2022-10-02"}
    _placed([fresh], {})
    regions = build_regional(INDEX, [], {"USA": [fresh]}, {}, [], 2025)["USA"]["regions"]
    assert {r["code"] for r in regions if r["level"] == 4} == {"VA"}


def _feature(event_id, episode, hazard="TC"):
    return {"properties": {"eventtype": hazard, "eventid": event_id, "episodeid": episode}}


def test_download_only_new_storms_and_new_episodes(tmp_path, monkeypatch):
    events = tmp_path / "gdacs.json"
    features = [_feature(1, 5), _feature(2, 9), _feature(3, 1), _feature(4, 1, "FL")]
    events.write_text(json.dumps({"features": features}))
    old = {"episode": "5", "zones": {}, "path": [[0, 0, 1, 1, "TS"]]}
    cached = {"1": old, "2": {**old, "episode": "8"}, "77": old}
    monkeypatch.setattr(fetch, "_read_cache", lambda name: {"storms": cached})
    asked = []

    class Answer:
        def json(self):
            return IAN

    def get(_client, url, **_kw):
        asked.append(url)
        if "eventid=2&" in url:
            raise RuntimeError("503")
        return Answer()

    monkeypatch.setattr(fetch, "_get", get)
    payload, _url, version = fetch._gdacs_tracks(None, events)
    storms = json.loads(payload)["storms"]
    assert [u.split("eventid=")[1] for u in asked] == ["3&episodeid=1", "2&episodeid=9"]
    assert set(storms) == {"1", "2", "3"}  # storm 77 left the GDACS list
    assert storms["2"]["episode"] == "8"  # the earlier episode stays until the new one loads
    assert version == "3 of 3 storms (1 new, 1 failed, 0 still to load)"
