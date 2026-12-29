import json
from datetime import date
from pathlib import Path

import pytest

from geointel.risk import accuracy, panel
from geointel.risk.scenarios import CATALOGUE

FILES = sorted((Path(__file__).parents[1] / "data" / "panel").glob("*.json"))


def _panel(p1m, p1y, model=None):
    horizons = {"1m": {"p": p1m}, "1y": {"p": p1y}}
    if model is not None:
        horizons["1m"]["model"] = {"p": model}
    return {"date": "2026-11-25", "scenarios": [{"key": "iraq_strikes", "horizons": horizons}]}


def test_pool_drops_the_extremes_and_skips_missing_passes():
    out = panel.pool([0.5, 0.01, 0.5, 0.99, 0.5])
    assert out["p"] == 0.5 and (out["low"], out["high"]) == (0.01, 0.99) and out["n"] == 5
    # A missing pass is left out, not read as zero.
    assert panel.pool([0.2, None, 0.2, 0.2, 0.9])["p"] == 0.2
    # Too few passes to trim: all of them count.
    assert panel.pool([0.2, 0.8])["p"] == 0.5
    with pytest.raises(ValueError):
        panel.pool([None, None])


@pytest.mark.parametrize("path", FILES, ids=lambda p: p.stem)
def test_panel_files_are_complete_and_match_their_passes(path):
    data = panel.load(path)
    assert data["date"] == path.stem and "не модель" in data["label_ru"]
    assert {s["key"] for s in data["scenarios"]} == {s.key for s in CATALOGUE}
    by_pass = [p["estimates"] for p in data["passes"]]
    assert len(by_pass) == 5
    for item in data["scenarios"]:
        for horizon in panel.HORIZONS:
            cell = item["horizons"][horizon]
            assert cell["estimates"] == [p[item["key"]][horizon] for p in by_pass]
            pooled = panel.pool(cell["estimates"])
            assert {k: cell[k] for k in pooled} == pooled
        assert item["horizons"]["1m"]["p"] < item["horizons"]["1y"]["p"]
        assert item["for_ru"] and item["against_ru"] and item["would_change_ru"]
        assert item["sources"] and all(s["url"].startswith("https://") for s in item["sources"])
        assert not any("acleddata" in s["url"] for s in item["sources"])
        assert item["resolution"]["source_ru"]


def test_score_uses_the_models_resolutions_and_waits_for_the_check(monkeypatch):
    monkeypatch.setattr(accuracy, "RESOLUTIONS", {"iraq_strikes": [("2026-12-21", "https://x")]})
    # The month ended on 25 December, but events were checked only up to the 17th: not scored.
    waiting = panel.score(_panel(0.4, 0.9), date(2026, 12, 26), "2026-12-17")
    assert waiting == {"rows": [], "waiting": 2, "summary": {}}
    # Checked, but the window is still open: not scored either.
    assert panel.score(_panel(0.4, 0.9), date(2026, 12, 24), "2026-12-31")["rows"] == []

    done = panel.score(_panel(0.4, 0.9, model=0.1), date(2026, 12, 26), "2026-12-26")
    assert done["waiting"] == 1  # the year goes on
    row = done["rows"][0]
    assert row["outcome"] == 1 and row["brier"] == 0.36 and row["model_brier"] == 0.81
    month = done["summary"]["1m"]
    assert month["panel_brier_both"] == 0.36 and month["model_brier_both"] == 0.81

    # Same outcome and same Brier as the model's own track record gives for this forecast.
    history = {
        "2026-11-25": {
            "scenarios": [{"key": "iraq_strikes", "horizons": {"1m": {"p": 0.4}, "1y": {"p": 0.9}}}]
        }
    }
    own = accuracy.build(history, date(2026, 12, 26), "2026-12-26")
    assert own["summary"]["iraq_strikes"]["brier"] == row["brier"]


def test_score_without_model_numbers():
    done = panel.score(_panel(0.4, 0.9), date(2028, 1, 1), "2028-01-01")
    assert done["waiting"] == 0 and set(done["summary"]) == {"1m", "1y"}
    assert done["summary"]["1m"]["n_both"] == 0
    assert done["summary"]["1m"]["model_brier_both"] is None


def test_current_file_is_not_scored_early():
    data = json.loads(FILES[0].read_text(encoding="utf-8"))
    assert panel.score(data, date(2026, 12, 24))["rows"] == []
