"""Daily health checks of the sources (Fable round 5, 3.6; owner's request 2026-11-28).

Three times a source broke silently: WFP changed its format, OWID added a column, INFORM's
0–10 index was read as a 1–5 category. These checks look for such breaks:

* volume: a source that answered "ok" but delivered less than half of yesterday's bytes;
* emptiness: an "ok" answer of a few bytes;
* value ranges: published numbers outside the range their definition allows.

Problems go into ``signals["source_checks"]``, the oddity list and the weekly Telegram section.
"""

from __future__ import annotations

import math
import re
from collections.abc import Mapping
from datetime import date

MIN_BYTES = 200
DROP = 0.5
# Incremental sources (GDELT, GPSJam, FIRMS) fetch only days missing from their cache, so a
# second run on the same day legitimately answers "0 new days" in a few bytes. They are judged
# by the age of the latest day they hold instead (Fable round 6, finding 5).
INCREMENTAL = re.compile(r"new days; latest (\d{4}-\d{2}-\d{2}|none)")
STALE_DAYS = 3
# Sources whose whole answer is a small table of counts: a few hundred bytes is normal.
SMALL_BY_DESIGN = ("military",)


def volume(manifest: Mapping, previous: Mapping | None) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for key, item in manifest.items():
        if not isinstance(item, Mapping) or item.get("status") != "ok":
            continue
        size = item.get("bytes")
        if not isinstance(size, int | float):
            continue
        problems = []
        incremental = INCREMENTAL.search(str(item.get("version") or ""))
        if incremental:
            latest = incremental.group(1)
            today = str(item.get("retrieved_at") or "")[:10]
            if latest == "none":
                problems.append("нет ни одного дня данных")
            elif today:
                age = (date.fromisoformat(today) - date.fromisoformat(latest)).days
                if age > STALE_DAYS:
                    problems.append(f"последний день данных {latest} ({age} дн. назад)")
            if problems:
                out[key] = problems
            continue
        if size < MIN_BYTES and key not in SMALL_BY_DESIGN:
            problems.append(f"ответ почти пустой ({int(size)} байт)")
        before = ((previous or {}).get(key) or {}).get("bytes")
        if isinstance(before, int | float) and before >= MIN_BYTES and size < DROP * before:
            problems.append(f"объём упал с {int(before):,} до {int(size):,} байт".replace(",", " "))
        if problems:
            out[key] = problems
    return out


def _bad(value, lo: float, hi: float) -> bool:
    return isinstance(value, int | float) and (math.isnan(value) or not lo <= value <= hi)


def values(snapshot: Mapping) -> dict[str, list[str]]:
    """Numbers outside the range their definition allows."""
    out: dict[str, list[str]] = {}

    def add(source: str, text: str) -> None:
        items = out.setdefault(source, [])
        if len(items) < 3:
            items.append(text)

    for c in snapshot.get("countries", []):
        iso3 = c.get("iso3", "")
        for key, risk in (c.get("risks") or {}).items():
            for h, v in (risk.get("horizons") or {}).items():
                for field in ("p", "low", "high"):
                    if _bad((v or {}).get(field), 0.0, 1.0):
                        add("model", f"{iso3} {key} {h}: вероятность вне 0–1")
        sev = c.get("humanitarian_severity") or {}
        if _bad(sev.get("score"), 0.0, 10.0):
            add("inform_severity", f"{iso3}: индекс INFORM {sev.get('score')} вне 0–10")
        try:
            cat = int(str(sev.get("category") or 0))
        except ValueError:
            cat = -1
        if sev and not 1 <= cat <= 5:
            add("inform_severity", f"{iso3}: категория INFORM «{sev.get('category')}» вне 1–5")
        demo = c.get("democracy") or {}
        if isinstance(demo, Mapping) and _bad(demo.get("value"), 0.0, 1.0):
            add("democracy", f"{iso3}: индекс демократии {demo.get('value')} вне 0–1")
    return out


def check(snapshot: Mapping, manifest: Mapping, previous_manifest: Mapping | None) -> dict:
    merged: dict[str, list[str]] = {}
    for part in (volume(manifest, previous_manifest), values(snapshot)):
        for key, problems in part.items():
            merged.setdefault(key, []).extend(problems)
    return {key: {"problems": problems} for key, problems in merged.items()}
