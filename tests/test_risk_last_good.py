"""A server that is down for a day must not change the map (13 and 22 December 2026)."""

import json
from datetime import UTC, datetime, timedelta

import pytest

from geointel.risk import fetch, invariants, last_good

NOW = datetime(2026, 12, 23, tzinfo=UTC)


def _record(days_ago: float) -> dict:
    return {
        "url": "https://x.example/a.csv",
        "version": "26.1",
        "retrieved_at": (NOW - timedelta(days=days_ago)).isoformat(),
    }


def test_copy_keeps_its_own_date_and_age(tmp_path):
    last_good.store(tmp_path, "protests", b"rows", _record(2))
    payload, fields = last_good.load(tmp_path, "protests", "403 Forbidden", NOW)
    assert payload == b"rows"
    assert fields["retrieved_at"].startswith("2026-12-21")
    assert "copy of 2026-12-21" in fields["version"]
    assert fields["fallback"]["age_days"] == 2 and "403" in fields["fallback"]["reason"]


def test_old_copy_is_not_used(tmp_path):
    last_good.store(tmp_path, "advisories", b"rows", _record(6))
    assert last_good.load(tmp_path, "advisories", "timeout", NOW) is None


@pytest.mark.parametrize("key", ["newswire", "metaculus", "military", "gdacs"])
def test_fast_and_personal_sources_have_no_copy(tmp_path, key):
    last_good.store(tmp_path, key, b"rows", _record(0))
    assert last_good.load(tmp_path, key, "timeout", NOW) is None
    assert not list(tmp_path.iterdir())


def test_every_listed_source_exists():
    import inspect

    text = inspect.getsource(fetch.fetch_all)
    missing = [k for k in last_good.MAX_AGE_DAYS if f'"{k}"' not in text]
    assert not missing


def test_missing_conflict_data_is_critical():
    ok = {"status": "ok"}
    assert last_good.missing_critical({"ucdp_acd": ok, "ged": ok}) == []
    assert last_good.missing_critical({"ucdp_acd": ok, "ged": {"status": "failed"}}) == ["ged"]


def test_one_ministry_missing_is_taken_from_the_copy(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOINTEL_LAST_GOOD_DIR", str(tmp_path))
    yesterday = (datetime.now(UTC) - timedelta(days=1)).isoformat()
    earlier = {
        "payloads": {"ca": {"old": 1}, "de": {"Bahrain": 1}},
        "as_of": {"ca": yesterday, "de": yesterday},
    }
    last_good.store(
        tmp_path,
        "advisories_extra",
        json.dumps(earlier).encode(),
        {"url": "u", "version": "ca+de", "retrieved_at": yesterday},
    )

    from geointel.risk.sources import advisories_extra as ax

    canada = {"data": {str(i): {} for i in range(ax.MIN_COUNTRIES)}}

    class Answer:
        def json(self):
            return canada

    def get(_client, url, **_kw):
        if url == ax.GERMANY_URL:
            raise RuntimeError("503")
        return Answer()

    monkeypatch.setattr(fetch, "_get", get)
    payload, _url, version = fetch._advisories_extra(None, 2026)
    out = json.loads(payload)
    assert out["payloads"] == {"ca": canada, "de": {"Bahrain": 1}}
    assert out["as_of"]["de"] == yesterday and "de (copy of" in version


def _signals(level: int, count: int, model: str = "1.23.0") -> dict:
    return {
        "model_version": model,
        "countries": {
            f"C{i:02d}": {"danger": {"level": level, "map_level": level, "map_by": "model"}}
            for i in range(count)
        },
    }


def _jump(now: dict, before: dict | None) -> dict:
    rows = invariants.check({"countries": {}}, now, None, before)
    return next(r for r in rows if r["key"] == "level_jump")


def test_many_map_colours_changing_at_once_is_reported():
    assert not _jump(_signals(1, 12), _signals(2, 12))["ok"]
    assert _jump(_signals(1, 9), _signals(2, 9))["ok"]
    assert _jump(_signals(1, 12), _signals(2, 12, "1.22.1"))["ok"]
    assert _jump(_signals(1, 12), None)["ok"]


def test_build_stops_when_conflict_data_are_missing(tmp_path):
    from geointel.risk.__main__ import main

    raw = tmp_path / "raw"
    raw.mkdir()
    (raw / "manifest.json").write_text(json.dumps({"ged": {"status": "failed"}}))
    out = tmp_path / "site" / "risk.json"
    code = main(["build", "--raw-dir", str(raw), "--out", str(out), "--hold-critical"])
    assert code == 3 and not out.exists()
