"""Assemble the public risk snapshot JSON and the changes since the previous snapshot."""

import copy
from collections.abc import Iterable, Mapping
from datetime import UTC, datetime

from geointel.risk.countries import universe
from geointel.risk.model import METHOD_NAME, TypeHistory, assess_type
from geointel.risk.taxonomy import EVENT_TYPES, HORIZONS, EventType

SCHEMA = "geointel-risk-snapshot-v1"


def coup_groups(history: TypeHistory, regimes: dict) -> dict[str, str]:
    """Group countries by V-Dem Regimes of the World (0 closed autocracy … 3 liberal
    democracy) and whether coups or attempts happened in 2+ of the last 20 years."""
    recent_from = history.end_year - 19
    groups = {}
    for iso3, item in regimes.items():
        regime = int(round(float(item["value"])))
        # Two or more coup years in 20 years: one disputed episode (the Cline Center codes
        # 6 January 2021 as an attempt) must not move a stable democracy into the coup group;
        # the episode stays in the country's own history (Fable round 4, #3; 1.10.0).
        recent = sum(1 for y in history.years_with_event.get(iso3, ()) if y >= recent_from) >= 2
        groups[iso3] = f"{regime}|{'coup20' if recent else 'none20'}"
    return groups


TEN_YEAR_SHOWN = frozenset(
    {
        EventType.MAJOR_EARTHQUAKE,
        EventType.TSUNAMI,
        EventType.VOLCANO,
        EventType.TROPICAL_CYCLONE,
        EventType.FLOOD,
        EventType.DROUGHT,
        EventType.WILDFIRE,
    }
)
COUP_WORLD_CAP = 2.0
DEMOCRACY_GROUPS = frozenset({"2|none20", "3|none20"})

CHANGE_THRESHOLD = 0.02

METHOD = {
    "name": METHOD_NAME,
    "calibration": "checked_on_history",
    "interval": "90% posterior interval",
    "description_en": (
        "Historical base rates since 1990 per country, shrunk towards the global distribution "
        "(empirical Bayes) and weighted towards recent years. Armed conflicts use a two-state "
        "model: for an ongoing conflict the probability that it is still active at the end of "
        "the horizon, otherwise the probability of onset; the 1-month internal-conflict number "
        "comes from a monthly model (at least one death in state-based fighting in the month). "
        "Some types use trained models, and early warning signs adjust the numbers at half "
        "weight. Every rule is checked on past years (tuning 2000–2015, validation 2016–2020, "
        "a closed control period 2021–2025); where a number showed no skill it is shown as a "
        "group or a status instead of a percentage. Forecasts are also stored each month and "
        "checked against what happened."
    ),
    "description_ru": (
        "Исторические частоты с 1990 года по каждой стране, сглаженные к мировому распределению "
        "(эмпирический Байес) с повышенным весом последних лет. Для вооружённых конфликтов — "
        "модель двух состояний: для идущего конфликта вероятность, что он ещё будет идти в "
        "конце срока, иначе вероятность начала; число на 1 месяц для внутреннего конфликта "
        "даёт помесячная модель (хотя бы один погибший в боях с участием государства за месяц). "
        "Для части событий используются обученные модели, а ранние признаки меняют числа "
        "вполсилы. Каждое правило проверено на прошлых годах (настройка 2000–2015, проверка "
        "2016–2020, закрытый контрольный период 2021–2025); где число не показало точности, "
        "вместо процента показана группа или статус. Прогнозы также сохраняются каждый месяц и "
        "сверяются с тем, что произошло."
    ),
}


def _round(value: float) -> float:
    return round(value, 4)


# Types whose per-country probability is not better than a simple rule on the time machine
# (coups +0.02, economic crisis about 0): the site shows a group, "background" or "elevated"
# (2× the world average or more), instead of a percentage (Fable round 5, 3.6.8; 1.17.0).
GROUP_DISPLAY = ("coup_attempt", "economic_crisis")
ELEVATED_RATIO = 2.0


def mark_grouped(snapshot: dict, keys: tuple[str, ...] = GROUP_DISPLAY) -> None:
    for key in keys:
        rows = [
            r
            for c in snapshot["countries"]
            if (r := c["risks"].get(key)) and r.get("question") == "onset_within"
        ]
        values = [r["horizons"]["1y"]["p"] for r in rows if r["horizons"].get("1y")]
        if not values:
            continue
        mean = sum(values) / len(values)
        for r in rows:
            p = r["horizons"]["1y"]["p"]
            ratio = p / mean if mean else 1.0
            r["display"] = {
                "mode": "group",
                "group": "elevated" if ratio >= ELEVATED_RATIO else "background",
                "ratio": round(ratio, 1),
            }


# Interstate war: the per-country onset probability was not better than the world rate on
# the time machine, and experiment C (rivalries) did not pass (docs/backtest-rules.md). By
# the owner's decision recorded before the run, the site shows only whether such a war is
# going on, the preparation signs and one sentence on the world rate (1.17.0).
STATUS_ONLY = ("interstate_conflict",)


def mark_status(snapshot: dict, keys: tuple[str, ...] = STATUS_ONLY) -> None:
    for key in keys:
        for c in snapshot["countries"]:
            r = c["risks"].get(key)
            if r and r.get("question") == "onset_within":
                r["display"] = {"mode": "status"}
                r["hidden_horizons"] = ["1m", "1y", "5y", "10y"]


# Event types whose 1-month chance is split from the yearly one with a cluster factor
# (event-months per event-year): the monthly time machine found tsunami months 1.5× more
# frequent than an even split gives; the clustered split passed (docs/backtest-rules.md).
CLUSTERED_MONTHS = ("tsunami",)


def cluster_factor(events: Iterable[Mapping], hazard: str, sources: tuple[str, ...]) -> float:
    months: dict[str, set] = {}
    for e in events:
        if e.get("hazard") != hazard or e.get("source") not in sources:
            continue
        if not e.get("year") or not e.get("month"):
            continue
        for iso3 in e.get("countries") or []:
            months.setdefault(iso3, set()).add((int(e["year"]), int(e["month"])))
    ev_months = sum(len(v) for v in months.values())
    ev_years = sum(len({y for y, _ in v}) for v in months.values())
    return ev_months / ev_years if ev_years else 1.0


def apply_cluster(snapshot: dict, key: str, k: float) -> int:
    """1-month chance = 1 − (1 − yearly chance)^(k/12), for p and its range."""
    changed = 0
    for c in snapshot["countries"]:
        r = c["risks"].get(key)
        if not r or "1y" not in r.get("horizons", {}):
            continue
        year = r["horizons"]["1y"]
        r["horizons"]["1m"] = {
            f: _round(1 - (1 - year[f]) ** (k / 12)) for f in ("p", "low", "high")
        }
        r["month_cluster"] = round(k, 2)
        changed += 1
    return changed


def _lower_confidence(label: str) -> str:
    return {"high": "medium", "medium": "low"}.get(label, label)


def build_snapshot(
    histories: Mapping[EventType, TypeHistory | None],
    sources: list[dict],
    generated_at: datetime | None = None,
    previous: dict | None = None,
    extras: dict | None = None,
) -> dict:
    generated_at = generated_at or datetime.now(UTC)
    countries = universe()
    first_years = {c.iso3: c.first_year for c in countries}
    risks: dict[str, dict] = {c.iso3: {} for c in countries}
    type_entries = []
    for spec in EVENT_TYPES:
        history = histories.get(spec.key)
        entry = {
            "key": spec.key.value,
            "label_en": spec.label_en,
            "label_ru": spec.label_ru,
            "resolution_en": spec.resolution_en,
            "resolution_ru": spec.resolution_ru,
            "modeled": spec.modeled,
            "group": spec.group,
            "available": history is not None,
        }
        if history is not None:
            entry.update(
                source=history.source,
                data_window=[history.start_year, history.end_year],
                records=history.records,
                unresolved_labels=history.unresolved_labels,
            )
            fallback = (history.metadata or {}).get("fallback")
            if fallback:
                entry["fallback"] = fallback
            groups = None
            world_cap = None
            # 10-year forecasts are shown only for natural hazards, whose yearly rate is
            # stable over decades; for political events a one-year rate extended over ten
            # years has never been checked (Fable round 5, 3.6.7; 1.17.0).
            hidden: list[str] = [] if spec.key in TEN_YEAR_SHOWN else ["10y"]
            if hidden:
                entry["hidden_horizons"] = hidden
            if spec.key == EventType.COUP_ATTEMPT:
                # Chosen on the time machine's tuning period (docs/backtest-rules.md, run 4):
                # democracies without coups are pooled with each other, every other country
                # with the world, and the prior weighs at most twice a country's own record.
                # 10-year coup forecasts cannot be checked and are not shown (1.11.0).
                world_cap = COUP_WORLD_CAP
                if (extras or {}).get("regimes"):
                    groups = {
                        c: g
                        for c, g in coup_groups(history, extras["regimes"]).items()
                        if g in DEMOCRACY_GROUPS
                    }
                    entry["grouping"] = "democracies without coups pooled; others: world"
            for item in assess_type(history, first_years, spec.persistent_state, groups, world_cap):
                risks[item.iso3][spec.key.value] = {
                    "question": item.question.value,
                    "active": item.active,
                    "state_as_of": item.state_as_of,
                    # Last-good snapshot instead of today's data: one step less confident.
                    "confidence": _lower_confidence(item.confidence)
                    if fallback
                    else item.confidence,
                    "horizons": {
                        key: {"p": _round(v.p), "low": _round(v.low), "high": _round(v.high)}
                        for key, v in item.horizons.items()
                    },
                    "basis": {
                        "exposure_years": item.exposure_years,
                        "event_years": item.event_years,
                        "last_event_year": item.last_event_year,
                    },
                }
                if hidden:
                    risks[item.iso3][spec.key.value]["hidden_horizons"] = hidden
        type_entries.append(entry)

    snapshot = {
        "schema": SCHEMA,
        "generated_at": generated_at.isoformat(),
        "method": METHOD,
        "horizons": [
            {"key": h.key, "years": h.years, "label_en": h.label_en, "label_ru": h.label_ru}
            for h in HORIZONS
        ],
        "event_types": type_entries,
        "sources": sources,
        "countries": [
            {
                "iso3": c.iso3,
                "iso2": c.iso2,
                "numeric": c.numeric,
                "name": c.name,
                "risks": risks[c.iso3],
                "advisory": (extras or {}).get("advisories", {}).get(c.iso3),
                "advisory_uk": (extras or {}).get("fcdo", {}).get(c.iso3),
                "advisories": (extras or {}).get("ministries", {}).get(c.iso3),
                "humanitarian_severity": (extras or {}).get("severity", {}).get(c.iso3),
                "profile": (extras or {}).get("profiles", {}).get(c.iso3),
                "outlook": (extras or {}).get("outlook", {}).get(c.iso3),
                "democracy": (extras or {}).get("democracy", {}).get(c.iso3),
                "gpr": (extras or {}).get("gpr", {}).get(c.iso3),
                "elections": (extras or {}).get("elections", {}).get(c.iso3, []),
            }
            for c in countries
        ],
    }
    mark_grouped(snapshot)
    mark_status(snapshot)
    snapshot["changes"] = diff_snapshots(previous, snapshot) if previous else []
    snapshot["previous_generated_at"] = previous.get("generated_at") if previous else None
    return snapshot


def refresh_changes(snapshot: dict, previous: dict | None) -> None:
    """Recompute ``changes`` once every step that moves a number has run."""
    snapshot["changes"] = diff_snapshots(previous, snapshot) if previous else []


def diff_snapshots(previous: dict, current: dict, threshold: float = CHANGE_THRESHOLD) -> list:
    """Probability moves of at least ``threshold`` and question/state flips."""
    before = {c["iso3"]: c["risks"] for c in previous.get("countries", [])}
    changes = []
    for country in current["countries"]:
        old_risks = before.get(country["iso3"], {})
        for event_type, risk in country["risks"].items():
            old = old_risks.get(event_type)
            if old is None:
                continue
            if old.get("question") != risk["question"]:
                changes.append(
                    {
                        "iso3": country["iso3"],
                        "event_type": event_type,
                        "kind": "state_change",
                        "from": old.get("question"),
                        "to": risk["question"],
                    }
                )
                continue
            for horizon, value in risk["horizons"].items():
                if horizon in risk.get("hidden_horizons", ()):
                    continue
                previous_p = old.get("horizons", {}).get(horizon, {}).get("p")
                if previous_p is None:
                    continue
                delta = value["p"] - previous_p
                if abs(delta) >= threshold:
                    changes.append(
                        {
                            "iso3": country["iso3"],
                            "event_type": event_type,
                            "kind": "probability_change",
                            "horizon": horizon,
                            "from": previous_p,
                            "to": value["p"],
                            "delta": _round(delta),
                        }
                    )
    changes.sort(key=lambda c: -abs(c.get("delta", 1.0)))
    return changes


HORIZON_KEYS = ("1m", "1y", "5y", "10y")


def _hidden(risk: Mapping) -> set[str]:
    """Horizons whose numbers the site does not show: all of them for a status-only or
    group-only type (unless the event is under way), else the listed hidden horizons."""
    display = risk.get("display") or {}
    if display.get("mode") in ("status", "group") and risk.get("question") == "onset_within":
        return set(HORIZON_KEYS)
    return set(risk.get("hidden_horizons") or ())


def public_snapshot(snapshot: Mapping) -> dict:
    """The published risk.json without the numbers the site withholds (owner's decision of
    2026-11-29 on Fable round 7, #1): interstate onset (status only), coups and economic crises
    (group only) and hidden horizons lose their probabilities; the display fields stay. The full
    model output is kept separately for the forward check (``internal/``)."""
    out = copy.deepcopy(dict(snapshot))
    for c in out.get("countries", []):
        for risk in (c.get("risks") or {}).values():
            hidden = _hidden(risk)
            if not hidden:
                continue
            for field in ("horizons", "own_horizons"):
                if isinstance(risk.get(field), dict):
                    risk[field] = {h: v for h, v in risk[field].items() if h not in hidden}
            if (risk.get("display") or {}).get("mode") != "group":
                # A group-only type keeps its own list (its 1-5-year group label is shown);
                # it simply carries no numbers.
                risk["hidden_horizons"] = sorted(
                    set(risk.get("hidden_horizons") or ()) | hidden, key=HORIZON_KEYS.index
                )
            risk.pop("annual", None)
    out["changes"] = [
        ch
        for ch in out.get("changes", [])
        if ch.get("kind") == "state_change" or ch.get("horizon") not in _hidden_of(out, ch)
    ]
    return out


def _hidden_of(snapshot: Mapping, change: Mapping) -> set[str]:
    for c in snapshot.get("countries", []):
        if c.get("iso3") == change.get("iso3"):
            return set(
                ((c.get("risks") or {}).get(change.get("event_type")) or {}).get("hidden_horizons")
                or ()
            )
    return set()


def public_signals(signals: Mapping, snapshot: Mapping) -> dict:
    """signals.json without the sign-adjusted numbers of withheld horizons and types."""
    out = copy.deepcopy(dict(signals))
    risks = {c["iso3"]: c.get("risks") or {} for c in snapshot.get("countries", [])}
    for code, entry in (out.get("countries") or {}).items():
        for key, adj in (entry.get("adjusted") or {}).items():
            hidden = _hidden((risks.get(code) or {}).get(key) or {})
            if hidden and isinstance(adj, dict):
                for field in ("horizons", "base"):
                    if isinstance(adj.get(field), dict):
                        adj[field] = {h: v for h, v in adj[field].items() if h not in hidden}
        alert = entry.get("alert") or {}
        if alert.get("risk") and _hidden((risks.get(code) or {}).get(alert["risk"]) or {}):
            alert["p1m"] = None
    return out
