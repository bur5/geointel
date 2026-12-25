from geointel.risk import anomalies


def _country(iso3, coup, events=0):
    return {
        "iso3": iso3,
        "risks": {
            "coup_attempt": {
                "horizons": {"1y": {"p": coup}},
                "basis": {
                    "event_years": events,
                    "exposure_years": 36,
                    "last_event_year": 2020 if events else None,
                },
            }
        },
    }


def test_anomaly_checks():
    snapshot = {
        "countries": [_country(c, 0.075, i) for i, c in enumerate(("A1", "A2", "A3", "A4", "A5"))]
        + [_country(c, 0.02) for c in ("B1", "B2", "B3", "B4", "B5")]
        + [_country("USA", 0.09), _country("NOR", 0.001)],
        "event_types": [{"key": "coup_attempt"}],
        "sources": [{"key": "ioda", "name": "IODA", "status": "failed"}],
    }
    signals = {
        "countries": {"GBR": {"danger": {"level": 3, "model_level": 3, "ministry_median": 1}}}
    }
    previous_signals = {"countries": {"GBR": {"danger": {"level": 1}}}}
    previous = {"countries": [_country("USA", 0.01)]}
    regimes = {"USA": {"value": 3}, "NOR": {"value": 3}, "A1": {"value": 0}, "A2": {"value": 0}}
    found = anomalies.check(snapshot, signals, previous, previous_signals, regimes)
    kinds = anomalies.summary(found)
    assert kinds["level_jump"] == 1 and kinds["mfa_divergence"] == 1
    assert kinds["identical"] == 1 and kinds["source_failed"] == 1
    assert any(f["kind"] == "regime_inversion" and f["iso3"] == "USA" for f in found)
    assert any(f["kind"] == "probability_jump" and f["iso3"] == "USA" for f in found)
    assert not any(f.get("iso3") == "NOR" for f in found)


def test_region_over_country_and_imprecise_share():
    levels = {"AAA": {"r1": {"deaths_12m": 80}, "r2": {"deaths_12m": 40}}, "BBB": {}}
    totals = {
        "AAA": {"deaths_12m": 100.0, "imprecise": 0.0},
        "BBB": {"deaths_12m": 60.0, "imprecise": 30.0},
    }
    found = anomalies.check({"countries": []}, {}, None, None, None, levels, totals)
    kinds = {(f["kind"], f.get("iso3")) for f in found}
    assert ("region_over_country", "AAA") in kinds
    assert ("imprecise_share", "BBB") in kinds


def test_imprecise_events_kept_out_of_regions():
    from datetime import date

    from geointel.risk.sources import ucdp_ged

    items = [
        {
            "iso3": "AAA",
            "lat": None,
            "lon": None,
            "month": "2026-10",
            "type": 1,
            "deaths": 30.0,
            "imprecise": True,
        },
        {"iso3": "AAA", "lat": 1.0, "lon": 2.0, "month": "2026-10", "type": 1, "deaths": 10.0},
    ]
    totals = ucdp_ged.country_totals(items, date(2026, 11, 28))
    assert totals["AAA"] == {
        "deaths_12m": 40.0,
        "imprecise": 30.0,
        "state_12m": 40.0,
        "sea_12m": 0.0,
    }
    seen = []
    ucdp_ged.region_levels(
        items, lambda c, la, lo: seen.append((la, lo)) or None, date(2026, 11, 28)
    )
    assert seen == [(1.0, 2.0)]


def test_old_records_and_a_change_of_question_are_not_oddities():
    def country(iso3, p, events, last, question="onset_within"):
        return {
            "iso3": iso3,
            "risks": {
                "internal_armed_conflict": {
                    "question": question,
                    "horizons": {"1y": {"p": p}},
                    "basis": {"event_years": events, "exposure_years": 34, "last_event_year": last},
                }
            },
        }

    # Moldova (1992), El Salvador (1991) and countries with no event share one probability.
    snapshot = {
        "countries": [
            country("MDA", 0.0125, 1, 1992),
            country("SLV", 0.0125, 2, 1991),
            *[country(c, 0.0125, 0, None) for c in ("EST", "LVA", "LTU")],
            country("PNG", 0.72, 1, 2026, "active_at_end"),
        ],
        "event_types": [{"key": "internal_armed_conflict"}],
    }
    previous = {"countries": [country("PNG", 0.02, 0, None)]}
    kinds = anomalies.summary(anomalies.check(snapshot, {}, previous, {}, {}))
    assert "identical" not in kinds and "probability_jump" not in kinds
