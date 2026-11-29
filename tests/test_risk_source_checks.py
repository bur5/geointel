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


def test_incremental_sources_judged_by_latest_day():
    now = {
        "gdelt": {
            "status": "ok",
            "bytes": 12,
            "version": "0 new days; latest 2026-11-27",
            "retrieved_at": "2026-11-28T22:00:00+00:00",
        },
        "firms": {
            "status": "ok",
            "bytes": 12,
            "version": "0 new days; latest 2026-11-20",
            "retrieved_at": "2026-11-28T22:00:00+00:00",
        },
        "gpsjam": {
            "status": "ok",
            "bytes": 12,
            "version": "0 new days; latest none",
            "retrieved_at": "2026-11-28T22:00:00+00:00",
        },
        "military": {"status": "ok", "bytes": 144, "version": "183 positions"},
    }
    out = source_checks.volume(now, {})
    assert "gdelt" not in out and "military" not in out
    assert "2026-11-20" in out["firms"][0]
    assert "нет ни одного дня" in out["gpsjam"][0]


def test_firms_answer_without_rows_is_empty():
    from geointel.risk.sources import early

    header = "latitude,longitude,bright_ti4,scan,track,acq_date,acq_time,satellite,confidence\n"
    assert early.firms_cells(header) == {}
    assert early.firms_cells("Invalid MAP_KEY.") == {}
    rows = header + "10.1,20.2,300,0.4,0.4,2026-11-27,0000,N20,nominal\n"
    rows += "10.1,20.2,300,0.4,0.4,2026-11-27,0000,N20,low\n"
    assert early.firms_cells(rows) == {"10.0,20.25": 1}
