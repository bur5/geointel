from geointel.risk import source_checks


def test_volume_drop_and_empty_answer():
    now = {
        "a": {"status": "ok", "bytes": 4000},
        "b": {"status": "ok", "bytes": 50},
        "c": {"status": "failed", "bytes": 0},
    }
    before = {"a": {"bytes": 10000}, "b": {"bytes": 60}}
    out = source_checks.volume(now, before)
    assert "объём упал" in out["a"][0] and "почти пустой" in out["b"][0] and "c" not in out


def test_value_ranges():
    snap = {
        "countries": [
            {
                "iso3": "AAA",
                "risks": {"x": {"horizons": {"1y": {"p": 1.2, "low": 0.1, "high": 0.9}}}},
                "humanitarian_severity": {"score": 4.2, "category": "3"},
                "democracy": {"value": 0.5},
            },
            {
                "iso3": "BBB",
                "risks": {},
                "humanitarian_severity": {"score": 12, "category": "7"},
                "democracy": {"value": 2},
            },
        ]
    }
    out = source_checks.values(snap)
    assert set(out) == {"model", "inform_severity", "democracy"}
    assert len(out["inform_severity"]) == 2
