"""AI panel ("консилиум"): independent judgemental forecasts kept next to the model.

The panel never feeds the model. Each file ``data/panel/<day>.json`` holds five separate passes
per scenario and horizon (base rates, news, sceptic, advocate, markets and surveys). They are
pooled as the mean in logit space without the lowest and the highest pass, and scored by the
same resolutions and windows as the model's own track record (``accuracy.py``).
"""

import json
import math
from datetime import date, timedelta
from pathlib import Path

from geointel.risk.accuracy import RESOLUTIONS_CHECKED, _happened
from geointel.risk.resolution import HORIZON_DAYS

SCHEMA = "geointel-panel-v1"
HORIZONS = ("1m", "1y")


def _logit(p: float) -> float:
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def pool(estimates: list[float | None]) -> dict:
    """Trimmed logit mean, the full range of the passes and their spread.

    ``None`` means the pass had nothing to go on; it is left out, never read as zero. With fewer
    than four estimates nothing is trimmed.
    """
    given = sorted(p for p in estimates if p is not None)
    if not given:
        raise ValueError("no estimates to pool")
    kept = given[1:-1] if len(given) >= 4 else given
    mean = sum(_logit(p) for p in kept) / len(kept)
    logits = [_logit(p) for p in given]
    centre = sum(logits) / len(logits)
    spread = math.sqrt(sum((x - centre) ** 2 for x in logits) / len(logits))
    return {
        "p": round(1 / (1 + math.exp(-mean)), 4),
        "low": given[0],
        "high": given[-1],
        "spread_logit": round(spread, 2),
        "n": len(given),
    }


def load(path: Path) -> dict:
    panel = json.loads(path.read_text(encoding="utf-8"))
    if panel.get("schema") != SCHEMA:
        raise ValueError(f"unexpected schema in {path.name}: {panel.get('schema')}")
    return panel


def score(panel: dict, today: date, checked: str | None = None) -> dict:
    """Brier score of the panel, and of the model on the same questions where it was recorded.

    Same rules as ``accuracy.build``: the outcome comes from ``accuracy.RESOLUTIONS``, and a
    window counts only once it has ended and the events were checked up to its end.
    """
    start = date.fromisoformat(panel["date"])
    checked_day = date.fromisoformat(checked or RESOLUTIONS_CHECKED)
    rows, waiting = [], 0
    for item in panel["scenarios"]:
        for horizon in HORIZONS:
            end = start + timedelta(days=HORIZON_DAYS[horizon])
            if end > today or end > checked_day:
                waiting += 1
                continue
            outcome = _happened(item["key"], start, end)
            p = item["horizons"][horizon]["p"]
            row = {
                "key": item["key"],
                "horizon": horizon,
                "outcome": outcome,
                "p": p,
                "brier": round((p - outcome) ** 2, 6),
            }
            model_p = (item["horizons"][horizon].get("model") or {}).get("p")
            if model_p is not None:
                row["model_p"] = model_p
                row["model_brier"] = round((model_p - outcome) ** 2, 6)
            rows.append(row)
    return {"rows": rows, "waiting": waiting, "summary": _summary(rows)}


def _summary(rows: list[dict]) -> dict:
    """Mean Brier per horizon; panel and model are compared only on questions both answered."""
    out = {}
    for horizon in HORIZONS:
        mine = [r for r in rows if r["horizon"] == horizon]
        if not mine:
            continue
        both = [r for r in mine if "model_brier" in r]
        out[horizon] = {
            "n": len(mine),
            "events": sum(r["outcome"] for r in mine),
            "panel_brier": round(sum(r["brier"] for r in mine) / len(mine), 6),
            "n_both": len(both),
            "panel_brier_both": (
                round(sum(r["brier"] for r in both) / len(both), 6) if both else None
            ),
            "model_brier_both": (
                round(sum(r["model_brier"] for r in both) / len(both), 6) if both else None
            ),
        }
    return out
