from geointel.risk import invariants


def _base():
    snapshot = {
        "countries": [
            {
                "iso3": "AAA",
                "risks": {
                    "coup_attempt": {
                        "question": "onset_within",
                        "horizons": {"1m": {"p": 0.01}, "1y": {"p": 0.1}, "5y": {"p": 0.3}},
                    }
                },
            }
        ]
    }
    signals = {
        "countries": {
            "AAA": {
                "danger": {
                    "level": 2,
                    "model_level": 2,
                    "map_level": 2,
                    "map_by": "model",
                    "drivers": [{"risk": "coup_attempt", "level": 2, "group": "elevated"}],
                    "travel": {"status": "ok", "ministries": 3, "level": 1},
                }
            }
        }
    }
    return snapshot, signals


def test_clean_data_passes():
    snapshot, signals = _base()
    assert all(r["ok"] for r in invariants.check(snapshot, signals) if r["hard"])


def test_breaches_are_found():
    snapshot, signals = _base()
    d = signals["countries"]["AAA"]["danger"]
    d["drivers"] = [
        {"risk": "flood", "level": 3},
        {"risk": "coup_attempt", "level": 2, "group": "elevated", "p12": 0.1},
    ]
    d["level"] = 4
    d["travel"]["ministries"] = 1
    snapshot["countries"][0]["risks"]["coup_attempt"]["horizons"]["5y"]["p"] = 0.05
    snapshot["countries"][0]["acled_events"] = 3
    bad = {r["key"] for r in invariants.check(snapshot, signals) if not r["ok"]}
    assert {
        "hazard_sets_country_level",
        "group_driver_with_number",
        "travel_without_ministries",
        "level_raised_by_ministries",
        "onset_falls_with_horizon",
        "licensed_fields_published",
    } <= bad
    assert invariants.findings(invariants.check(snapshot, signals))


def test_monthly_model_horizon_is_not_checked_against_the_yearly_question():
    from geointel.risk import invariants

    risk = {
        "question": "onset_within",
        "active": False,
        "horizons": {"1m": {"p": 0.02}, "1y": {"p": 0.0125}, "5y": {"p": 0.06}},
        "horizon_events": {"1m": "state_based_death_in_month"},
    }
    snapshot = {"countries": [{"iso3": "EST", "risks": {"internal_armed_conflict": risk}}]}
    result = {r["key"]: r for r in invariants.check(snapshot, {"countries": {}})}
    assert result["onset_falls_with_horizon"]["count"] == 0
