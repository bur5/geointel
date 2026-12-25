"""Last good copy of every downloaded source (2026-12-23).

One failed download used to change the map: on 13 December 2026 UCDP did not answer and the
site showed no level-4 country in the world (Ukraine 3, Israel 1); on 22 December the protest
archive, whose data end in 2020, answered 403 and twenty countries went from level 2 to 1.
Slow data do not become wrong because a server is down for a day, so the last good file is
used with its own date, within an age limit per source. Fast signals (news, aircraft, fires)
have no fallback: yesterday's news is not today's.

The copies live in the workflow cache (``data/last-good``), not in the repository.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

INDEX = "index.json"

# Days a copy may be used. A source that is not listed has no fallback here: fast signals,
# personal-use sources (Metaculus) and GDACS, which has its own copy (docs/gdacs-fallback.md).
_FIXED = 400  # archives that are finished and no longer change
_YEARLY = 45  # yearly or monthly releases
_EVENTS = 14  # event catalogues that grow by a few rows a day
_ADVICE = 5  # ministries' travel advice, elections
MAX_AGE_DAYS: dict[str, int] = {
    **dict.fromkeys(
        (
            "ucdp_acd", "ucdp_term", "ged", "views", "coups", "irregular", "regimes",
            "vdem", "worldbank", "imf", "exposure", "milex", "gpr", "undesa", "unhcr", "eurostat",
            "inform_severity", "trade", "regions", "geonames", "volcanoes",
        ),
        _YEARLY,
    ),
    # Mass Mobilization ends in 2020; Harvard Dataverse was down from 22 December 2026.
    "protests": _FIXED,
    **dict.fromkeys(("usgs", "tsunami", "fts", "food", "jwc"), _EVENTS),
    **dict.fromkeys(("advisories", "advisories_extra", "fcdo", "elections", "easa", "fx"), _ADVICE),
}  # fmt: skip

# Without these the conflict levels are wrong for dozens of countries: with no download and no
# copy the build stops and yesterday's site stays up.
CRITICAL = ("ucdp_acd", "ged")


def _index(directory: Path) -> dict:
    path = directory / INDEX
    try:
        return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}
    except ValueError:
        return {}


def store(directory: Path, key: str, payload: bytes, record: dict) -> None:
    """Keep ``payload`` as the last good copy of ``key`` (only sources with an age limit)."""
    if key not in MAX_AGE_DAYS or not payload:
        return
    directory.mkdir(parents=True, exist_ok=True)
    (directory / f"{key}.bin").write_bytes(payload)
    index = _index(directory)
    index[key] = {k: record.get(k) for k in ("url", "version", "retrieved_at")}
    (directory / INDEX).write_text(json.dumps(index, indent=1), encoding="utf-8")


def load(
    directory: Path, key: str, error: str, now: datetime | None = None
) -> tuple[bytes, dict] | None:
    """(payload, manifest fields) of the last good copy, or None if there is none that is
    young enough. The copy keeps its own download time, so its age is shown honestly."""
    limit = MAX_AGE_DAYS.get(key)
    record = _index(directory).get(key) or {}
    path = directory / f"{key}.bin"
    if limit is None or not record.get("retrieved_at") or not path.is_file():
        return None
    when = datetime.fromisoformat(record["retrieved_at"])
    age = ((now or datetime.now(UTC)) - when).total_seconds() / 86400
    if age > limit:
        return None
    day = str(record["retrieved_at"])[:10]
    return path.read_bytes(), {
        "url": record.get("url"),
        "version": f"{record.get('version')} (copy of {day})",
        "retrieved_at": record["retrieved_at"],
        "fallback": {
            "as_of": record["retrieved_at"],
            "age_days": round(age, 1),
            "max_days": limit,
            "reason": error[:300],
            "note_ru": f"данные за {day}, источник временно недоступен",
            "note_en": f"data as of {day}, source temporarily unavailable",
        },
    }


def missing_critical(manifest: dict) -> list[str]:
    return [k for k in CRITICAL if (manifest.get(k) or {}).get("status") != "ok"]
