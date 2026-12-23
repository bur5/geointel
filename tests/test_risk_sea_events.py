"""A ship sunk off the coast is not fighting on the country's territory (Sri Lanka, 2026)."""

from datetime import date

from geointel.risk.regions import RegionIndex
from geointel.risk.sources import ucdp_ged


def _square(code, iso2, x, y):
    ring = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1], [x, y]]
    return {
        "properties": {
            "iso_a2": iso2,
            "adm1_code": code,
            "name": code,
            "name_en": code,
            "name_ru": code,
        },
        "geometry": {"type": "Polygon", "coordinates": [ring]},
    }


INDEX = RegionIndex({"features": [_square("L-1", "LK", 80, 6), _square("I-1", "", 78, 9)]})


def test_at_sea_is_beyond_territorial_waters_of_any_land():
    assert not INDEX.at_sea("LKA", 6.5, 80.5)  # on land
    assert not INDEX.at_sea("LKA", 5.9, 80.5)  # 0.1 degree off the coast
    assert INDEX.at_sea("LKA", 5.4, 80.5)  # 0.6 degree off the coast
    assert not INDEX.at_sea("LKA", 9.5, 78.5)  # land without a country code: not the sea


def test_deaths_at_sea_do_not_count_at_home():
    rows = ucdp_ged.mark_sea(
        [
            {"iso3": "LKA", "lat": 5.4, "lon": 80.5, "month": "2026-03", "type": 1, "deaths": 104},
            {"iso3": "LKA", "lat": 6.5, "lon": 80.5, "month": "2026-04", "type": 1, "deaths": 2},
        ],
        INDEX.at_sea,
    )
    totals = ucdp_ged.country_totals(rows, date(2026, 12, 23))["LKA"]
    assert totals["state_12m"] == 2 and totals["deaths_12m"] == 2 and totals["sea_12m"] == 104
    assert ucdp_ged.home_state_months(rows) == {"LKA": {(2026, 4): 2.0}}
    levels = ucdp_ged.region_levels(rows, INDEX.locate, date(2026, 12, 23))
    assert (levels.get("LKA") or {}).get("L-1", {}).get("deaths_12m", 0) <= 2


def test_international_waters_are_marked_when_read():
    header = "id,year,date_start,latitude,longitude,best,where_prec,country,type_of_violence"
    text = (
        header
        + "\n1,2026,2026-03-04,7,81,104,7,Sri Lanka,1\n2,2026,2026-03-04,7,81,3,6,Sri Lanka,1\n"
    )
    rows = ucdp_ged.cells(text, 2025)
    assert sorted((r["deaths"], bool(r.get("sea"))) for r in rows) == [(3.0, False), (104.0, True)]


def test_a_sourced_correction_applies_only_to_its_event():
    rows = [
        {"iso3": "LKA", "lat": 6.5, "lon": 80.5, "month": "2026-03", "type": 1, "deaths": 104},
        {"iso3": "LKA", "lat": 6.5, "lon": 80.5, "month": "2026-03", "type": 1, "deaths": 5},
        {"iso3": "LKA", "lat": 6.5, "lon": 80.5, "month": "2026-05", "type": 1, "deaths": 90},
        {"iso3": "IND", "lat": 9.5, "lon": 78.5, "month": "2026-03", "type": 1, "deaths": 90},
    ]
    marked = ucdp_ged.mark_sea(rows, INDEX.at_sea)
    assert [bool(r.get("sea")) for r in marked] == [True, False, False, False]
    assert all(source.startswith("https://") for *_x, source in ucdp_ged.AT_SEA_BY_SOURCE)
