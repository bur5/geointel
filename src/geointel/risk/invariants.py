"""Daily invariants on the published data (Fable round 7, 3.4).

The six principles of the 2026-11-29 audit as automatic checks. Each check returns the
countries or items that break it; "hard" checks mark a broken principle, "soft" ones a
change worth a look. Results go into ``signals["invariants"]`` and the oddity list; they do
not stop the publication (an empty site helps nobody), but the owner sees them in Telegram.
Advice levels are computed on the site; their checks run in the site build
(``frontend/tests/invariants.spec.ts``).
"""

from __future__ import annotations

from collections.abc import Mapping

HAZARDS = frozenset(
    {"major_earthquake", "tsunami", "tropical_cyclone", "flood", "volcano", "drought", "wildfire"}
)
ORDER = ("1m", "1y", "5y", "10y")
LICENSED_OFF = ("acled", "cast")
# Countries per danger level the model has produced so far; outside these bounds something
# probably broke (written 2026-11-29 from the live distribution 57/87/38/14 and 56/82/33/25).
LEVEL_BOUNDS = {1: (30, 110), 2: (40, 130), 3: (15, 70), 4: (5, 45)}


def _keys(obj, path=""):
    if isinstance(obj, Mapping):
        for k, v in obj.items():
            yield f"{path}.{k}", str(k)
            yield from _keys(v, f"{path}.{k}")
    elif isinstance(obj, list):
        for i, v in enumerate(obj[:50]):
            yield from _keys(v, f"{path}[{i}]")


# Map colours changing in one day without a new model version: normally 0–2; 13, 14, 15, 20 and
# 22 December 2026 had 21–48, every time because a download failed (written 2026-12-23).
LEVEL_JUMP = 10


def moved_levels(signals: Mapping, previous: Mapping | None) -> list[str]:
    """Countries whose map colour differs from the previous run: "SAU 3→4 (why)"."""
    earlier = (previous or {}).get("countries") or {}
    out = []
    for code, entry in sorted((signals.get("countries") or {}).items()):
        now = (entry.get("danger") or {}).get("map_level")
        before = ((earlier.get(code) or {}).get("danger") or {}).get("map_level")
        if now and before and now != before:
            danger = entry["danger"]
            why = danger.get("map_by") or "?"
            if why == "model" and danger.get("drivers"):
                why = danger["drivers"][0].get("risk", why)
            out.append(f"{code} {before}→{now} ({why})")
    return out


def check(
    snapshot: Mapping,
    signals: Mapping,
    scenarios: Mapping | None = None,
    previous: Mapping | None = None,
) -> list[dict]:
    out: list[dict] = []

    def add(key: str, hard: bool, principle: int, items: list[str], note: str) -> None:
        out.append(
            {
                "key": key,
                "hard": hard,
                "principle": principle,
                "ok": not items,
                "count": len(items),
                "items": items[:12],
                "note": note,
            }
        )

    danger = {k: (v.get("danger") or {}) for k, v in (signals.get("countries") or {}).items()}

    # 3. No country-wide level from a natural hazard.
    add(
        "hazard_sets_country_level",
        True,
        1,
        [
            f"{c}: {d['risk']} level {d['level']}"
            for c, x in danger.items()
            for d in x.get("drivers", [])
            if d.get("risk") in HAZARDS and d.get("level", 1) > 1
        ],
        "natural hazards are regional notes only",
    )

    # 6. Horizons: "will start" never falls with the horizon; 12 months = 1 year.
    falling = []
    for c in snapshot.get("countries", []):
        for key, r in (c.get("risks") or {}).items():
            if r.get("active") or r.get("question") == "active_at_end":
                continue
            h = r.get("horizons") or {}
            own = r.get("horizon_events") or {}  # another event (the monthly model, 1.22.0)
            seq = [h[k]["p"] for k in ORDER if k in h and "p" in (h[k] or {}) and k not in own]
            if any(b < a - 1e-9 for a, b in zip(seq, seq[1:], strict=False)):
                falling.append(f"{c['iso3']} {key}")
    add("onset_falls_with_horizon", True, 4, falling, "'will start' must not fall with horizon")

    year_p = {
        (c["iso3"], k): ((r.get("horizons") or {}).get("1y") or {}).get("p")
        for c in snapshot.get("countries", [])
        for k, r in (c.get("risks") or {}).items()
    }
    # The level uses the sign-adjusted horizons where signs exist (danger._horizons).
    for c, x in (signals.get("countries") or {}).items():
        for k, a in (x.get("adjusted") or {}).items():
            p = (((a or {}).get("horizons") or {}).get("1y") or {}).get("p")
            if p is not None:
                year_p[(c, k)] = p
    p12 = [
        f"{c}: {d['risk']} {d['p12']} vs {year_p.get((c, d['risk']))}"
        for c, x in danger.items()
        for d in x.get("drivers", [])
        if d.get("p12") is not None
        and year_p.get((c, d["risk"])) is not None
        and abs(d["p12"] - year_p[(c, d["risk"])]) > 0.0015
    ]
    add("p12_differs_from_year", True, 4, p12, "the 12-month figure is the yearly one")

    # 2. Hidden numbers do not reach the level: group drivers carry no probability.
    add(
        "group_driver_with_number",
        True,
        2,
        [
            f"{c}: {d['risk']}"
            for c, x in danger.items()
            for d in x.get("drivers", [])
            if d.get("group") and d.get("p12") is not None
        ],
        "coups and economic crises set no level from a hidden probability",
    )

    # 3/4. Missing is not zero: an active conflict states its intensity or says it is unknown;
    # visitors' advice says "no data" with fewer than two ministries.
    add(
        "travel_without_ministries",
        True,
        3,
        [
            c
            for c, x in danger.items()
            if (x.get("travel") or {}).get("status") == "ok"
            and (x.get("travel") or {}).get("ministries", 0) < 2
        ],
        "fewer than two ministries is 'no data'",
    )

    # 5. Ministries never raise the GeoIntel level; the map colour says who set it.
    raised = []
    no_by = []
    for c, x in danger.items():
        if not x:
            continue
        regional = x.get("regional") or {}
        floor = min(regional.get("median") or 1, 4)
        if x.get("level", 1) > max(x.get("model_level", 1), floor):
            raised.append(c)
        if x.get("map_level") is None or x.get("map_by") not in ("model", "ministries"):
            no_by.append(c)
    add("level_raised_by_ministries", True, 5, raised, "ministries are shown, never added")
    add("map_colour_without_source", True, 5, no_by, "map_level and map_by must be filled")

    # 6. Licences: no ACLED/CAST fields in the published files.
    leaked = sorted(
        {
            path
            for doc in (snapshot, signals, scenarios or {})
            for path, key in _keys(doc)
            if any(key.lower().startswith(x) for x in LICENSED_OFF)
        }
    )
    add("licensed_fields_published", True, 6, leaked, "ACLED/CAST stay out of public files")

    # Soft: the distribution of levels stays within the bounds written above.
    counts: dict[int, int] = {}
    for x in danger.values():
        if x.get("level"):
            counts[x["level"]] = counts.get(x["level"], 0) + 1
    odd = [
        f"level {lvl}: {counts.get(lvl, 0)} (expected {lo}–{hi})"
        for lvl, (lo, hi) in LEVEL_BOUNDS.items()
        if not lo <= counts.get(lvl, 0) <= hi
    ]
    add("level_distribution", False, 0, odd, "countries per danger level")

    # Many map colours changing at once is a broken download or a bug, not news.
    moved = moved_levels(signals, previous)
    same_model = (previous or {}).get("model_version") == signals.get("model_version")
    add(
        "level_jump",
        True,
        0,
        moved if same_model and len(moved) >= LEVEL_JUMP else [],
        f"{len(moved)} map colours differ from the previous run",
    )
    return out


def findings(results: list[dict]) -> list[dict]:
    """Broken checks as oddity-list items."""
    return [
        {
            "kind": "invariant_hard" if r["hard"] else "invariant_soft",
            "ru": f"проверка «{r['key']}»: {r['count']} нарушений ({', '.join(r['items'][:4])})",
            "en": f"check {r['key']}: {r['count']} breaches ({', '.join(r['items'][:4])})",
        }
        for r in results
        if not r["ok"]
    ]
