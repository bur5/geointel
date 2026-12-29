"""A silent source is named as the cause of a change, never shown as an event (24 Dec 2026)."""

import json
from datetime import date

from geointel.risk import early_signals, notify, source_checks, source_gaps
from geointel.risk.warning_signs import make_sign

TODAY = date(2026, 12, 24)


def _source(key, status="ok", **extra):
    return {"key": key, "status": status, **extra}


def _gaps(now, before=()):
    return source_gaps.gaps(list(now), list(before), {"gpsjam": {"last_ok": "2026-12-21T09:00"}})


def test_states_failed_copy_and_back():
    now = [
        _source("protests", "failed"),
        _source("fcdo", fallback={"as_of": "2026-12-22"}),
        _source("coups"),
        _source("advisories_extra", parts={"de": "copy"}),
        _source("trade", "failed"),  # nothing on the changes page depends on it
    ]
    rows = _gaps(now, [_source("coups", "failed")])
    assert {r["key"]: r["state"] for r in rows} == {
        "protests": "failed", "fcdo": "copy", "de": "copy", "coups": "back",
    }  # fmt: skip
    both = _gaps([_source("advisories_extra", "failed")])
    assert {r["key"] for r in both} == {"ca", "de"}


def test_probability_changes_carry_their_cause():
    changes = [{"event_type": "coup_attempt"}, {"event_type": "flood"}]
    source_gaps.mark_changes(changes, _gaps([_source("regimes", "failed")]), ("1.25.0", "1.25.0"))
    assert changes[0] == {"event_type": "coup_attempt", "cause": "source", "sources": ["regimes"]}
    assert "cause" not in changes[1]  # new data, an ordinary change
    source_gaps.mark_changes(changes[1:], [], ("1.24.0", "1.25.0"))
    assert changes[1]["cause"] == "model"
    # A copy of yesterday's file moves nothing, so it explains nothing.
    fresh = [{"event_type": "flood"}]
    source_gaps.mark_changes(fresh, _gaps([_source("gdacs", fallback={})]), ("1", "1"))
    assert "cause" not in fresh[0]


def _danger(level, by, ministries, drivers=()):
    return {
        "danger": {
            "map_level": level,
            "map_by": by,
            "ministries": [{"key": k, "level": 3} for k in ministries],
            "drivers": [{"risk": r, "level": n} for r, n in drivers],
        }
    }


def test_level_changes_name_the_ministry_that_did_not_answer():
    before = {"countries": {"BHR": _danger(1, "ministries", ["us", "uk", "ca", "de"])}}
    now = {"countries": {"BHR": _danger(3, "ministries", ["us", "uk", "ca"])}}
    out = source_gaps.mark_levels(now, before, _gaps([_source("fcdo")]))
    assert out["BHR"] == {"from": 1, "cause": "source", "sources": ["de"], "state": "failed"}
    assert now["countries"]["BHR"]["danger"]["change"] is out["BHR"]
    # The other way round: the ministry is back.
    out = source_gaps.mark_levels(before, now, [])
    assert out["BHR"]["state"] == "back" and out["BHR"]["sources"] == ["de"]


def test_level_changes_from_a_lost_driver_new_data_and_a_new_model():
    drivers = [("mass_protest", 2)]
    before = {"countries": {"X": _danger(2, "model", ["us"], drivers)}}
    now = {"countries": {"X": _danger(1, "model", ["us"])}}
    lost = _gaps([_source("protests", "failed")])
    assert source_gaps.mark_levels(now, before, lost)["X"]["sources"] == ["protests"]
    assert source_gaps.mark_levels(now, before, [])["X"] == {"from": 2, "cause": "data"}
    assert source_gaps.mark_levels(now, before, [], same_model=False)["X"]["cause"] == "model"
    # The model set both colours: a ministry that is absent is not the cause.
    quiet = {"countries": {"X": _danger(1, "model", [])}}
    assert source_gaps.mark_levels(quiet, before, [])["X"]["cause"] == "data"
    assert source_gaps.mark_levels(now, now, lost) == {}


def test_a_sign_of_a_silent_source_does_not_vanish():
    rows = _gaps([_source("gpsjam", "failed"), _source("military", "failed")])
    countries = {
        "EST": {"signs": [make_sign("military_air", "no_data", "мало дней", "too few days")]},
        "FRA": {"signs": []},
    }
    history = {"EST": [["2026-12-23", 1.2, ["gps_jamming"]]], "FRA": [["2026-12-23", 1.0, []]]}
    assert source_gaps.explain_signs(countries, rows, history, TODAY, make_sign) == 2
    texts = {s["key"]: (s["status"], s["value_ru"]) for s in countries["EST"]["signs"]}
    assert texts["gps_jamming"] == ("no_data", "источник не ответил, последние данные 2026-12-21")
    assert texts["military_air"] == ("no_data", "источник не ответил")
    assert countries["FRA"]["signs"] == []  # it had no such sign: nothing is invented


def _persist(tmp_path, rows, active, unobserved=None):
    source, target = tmp_path / "in.json", tmp_path / "out.json"
    source.write_text(json.dumps({"countries": {"EST": rows}}))
    signs = [{"key": k, "status": "active"} for k in active]
    entry = {"EST": {"signs": signs, "max_factor": 1.0}}
    trends = early_signals.persistence(source, target, entry, TODAY, unobserved)
    return trends["EST"], json.loads(target.read_text())["countries"]["EST"]


def test_a_day_without_the_source_is_not_a_day_without_the_sign(tmp_path):
    key = "gps_jamming"
    days = ["2026-12-18", "2026-12-19", "2026-12-20", "2026-12-21"]
    blind = [["2026-12-22", 1.0, [], [key]], ["2026-12-23", 1.0, [], [key]]]
    trend, _ = _persist(tmp_path, [[d, 1.2, [key]] for d in days] + blind, [key])
    assert trend["recent5"] == {key: 5}  # was 2: "a fresh spike", at half strength
    # Observed and quiet days count as before.
    quiet = [["2026-12-22", 1.0, []], ["2026-12-23", 1.0, []]]
    trend, _ = _persist(tmp_path, [[d, 1.2, [key]] for d in days] + quiet, [key])
    assert trend["recent5"] == {key: 3}
    _, rows = _persist(tmp_path, [], [], {key})
    assert rows[-1] == ["2026-12-24", 1.0, [], [key]]


def test_a_sign_that_returns_with_its_source_is_not_news_in_the_digest():
    key = "gps_jamming"
    history = {"EST": [["2026-12-22", 1.2, [key]], ["2026-12-23", 1.0, [], [key]]]}
    signals = {
        "generated_at": "2026-12-24T09:00",
        "countries": {"EST": {"signs": [{"key": key, "status": "active", "value_ru": "9%"}]}},
    }
    assert notify.new_items(signals, history, {}, {}, TODAY) == []
    history["EST"][1] = ["2026-12-23", 1.0, []]  # looked at and quiet: now it is news
    assert len(notify.new_items(signals, history, {}, {}, TODAY)) == 1


def _scenario(p, market, signs=()):
    return {
        "key": "s", "title_ru": "Перемирие", "horizons": {"1y": {"p": p}},
        "market_status": market, "indicators": [{"key": k} for k in signs],
        "alert": {"level": "yellow" if signs else "green"},
    }  # fmt: skip


def test_the_digest_says_that_the_market_did_not_answer():
    was, now = _scenario(0.27, "matched"), _scenario(0.20, "unavailable")
    line = notify.scenario_changes({"scenarios": [now]}, {"scenarios": [was]}, [])[0]
    assert line.endswith("(источник не ответил: рынок прогнозов Polymarket)")
    line = notify.scenario_changes({"scenarios": [was]}, {"scenarios": [now]}, [])[0]
    assert "снова есть данные" in line
    line = notify.scenario_changes({"scenarios": [_scenario(0.4, "matched")]}, {"scenarios": [was]})
    assert line == ["▲ Перемирие: 27,0% → 40,0% за год"]  # an ordinary change stays as it was
    was, now = _scenario(0.2, "no_match", ["gps_jamming"]), _scenario(0.2, "no_match")
    gaps = _gaps([_source("gpsjam", "failed")])
    line = notify.alert_changes({"scenarios": [now]}, {"scenarios": [was]}, gaps)[0]
    assert line.endswith("(источник не ответил: GPSJam (помехи навигации))")


def test_countries_without_a_ministry_level_are_reported():
    def country(iso3, us, uk, ca=1, de=1):
        return {
            "iso3": iso3,
            "advisory": {"level": us} if us else None,
            "advisory_uk": {"level": uk} if uk else None,
            "advisories": {k: {"level": v} for k, v in (("ca", ca), ("de", de)) if v},
        }

    snapshot = {
        "countries": [
            country("FRA", 2, 1),
            country("MEX", None, 2),
            country("USA", None, 1),
            country("GBR", 2, None),
            country("CAN", 1, 1, ca=None),
        ]
    }
    assert source_checks.coverage(snapshot) == {"advisories": ["нет уровня для MEX"]}
    silent = {"countries": [country("FRA", None, 1), country("MEX", None, 1)]}
    assert source_checks.coverage(silent) == {}  # the whole ministry: reported as a failed source
