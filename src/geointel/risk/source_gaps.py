"""Changes on the site that come from a silent source, not from an event (24 December 2026).

When a download fails, a number, a sign or a colour can move although nothing happened in the
world: the median of the ministries is taken over three of them, a sign vanishes, a market price
is missing. This module says which sources did not answer, what each of them feeds, and marks
such changes, so that the site and the Telegram digest write "the source did not answer".

It changes no probability and no level: it only names the cause of a change.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from datetime import date

_GDACS_EVENTS = ("tropical_cyclone", "flood", "volcano", "drought", "wildfire")
_NEWS_SIGNS = (
    "posture", "mobilization", "personnel", "medical", "logistics", "masking", "rhetoric",
    "legal", "staged", "diplomatic", "airspace", "cyber", "economic_prep", "war_economy",
    "intel_warning", "hybrid", "deterrence", "deescalation", "unrest", "repression",
    "elite_split", "leader_exit", "snap_election", "impeachment", "emergency_rule",
)  # fmt: skip

# source key → (Russian name, English name, event types, signs, ministry key).
# Only sources whose absence can be seen on the site; the rest are listed on the method page.
FEEDS: dict[str, tuple[str, str, tuple[str, ...], tuple[str, ...], str | None]] = {
    "advisories": ("Госдепартамент США", "US State Department", (), ("advisory_departure",), "us"),
    "fcdo": ("МИД Великобритании", "UK Foreign Office", (), (), "uk"),
    "ca": ("МИД Канады", "Global Affairs Canada", (), (), "ca"),
    "de": ("МИД Германии", "German Foreign Office", (), (), "de"),
    "ucdp_acd": (
        "UCDP (войны и конфликты)", "UCDP (wars and conflicts)",
        ("internal_armed_conflict", "interstate_conflict"), (), None,
    ),
    "ged": (
        "UCDP GED (погибшие в боях)", "UCDP GED (battle deaths)",
        ("internal_armed_conflict", "interstate_conflict"), (), None,
    ),
    "coups": ("база переворотов", "coup data", ("coup_attempt",), (), None),
    "regimes": ("политические режимы (V-Dem)", "political regimes (V-Dem)",
                ("coup_attempt",), (), None),
    "protests": ("база протестов", "protest data", ("mass_protest",), (), None),
    "worldbank": ("Всемирный банк", "World Bank", ("economic_crisis",), (), None),
    "fts": ("ООН: гуманитарные планы", "UN humanitarian appeals", ("humanitarian_crisis",), (),
            None),
    "inform_severity": ("INFORM (тяжесть кризисов)", "INFORM (crisis severity)",
                        ("humanitarian_crisis",), (), None),
    "usgs": ("USGS (землетрясения)", "USGS (earthquakes)", ("major_earthquake",), (), None),
    "tsunami": ("NOAA (цунами)", "NOAA (tsunamis)", ("tsunami",), (), None),
    "gdacs": ("GDACS (стихийные бедствия)", "GDACS (natural disasters)", _GDACS_EVENTS,
              ("hazard_alert",), None),
    "markets": ("рынок прогнозов Polymarket", "Polymarket", (), (), None),
    "metaculus": ("Metaculus", "Metaculus", (), (), None),
    "newswire": ("лента новостей", "news feed", (), _NEWS_SIGNS, None),
    "gdelt": ("GDELT (новости мира)", "GDELT (world news)", (),
              ("gdelt_armed", "gdelt_protest", "gdelt_repression", "gdelt_external"), None),
    "gpsjam": ("GPSJam (помехи навигации)", "GPSJam (navigation interference)", (),
               ("gps_jamming",), None),
    "ioda": ("IODA (отключения интернета)", "IODA (internet outages)", (),
             ("internet_outage",), None),
    "firms": ("NASA FIRMS (пожары)", "NASA FIRMS (fires)", (), ("fires_anomaly",), None),
    "military": ("ADS-B (военные самолёты)", "ADS-B (military aircraft)", (), ("military_air",),
                 None),
    "media": ("GDELT (российские СМИ)", "GDELT (Russian media)", (),
              ("media_mobilization", "media_martial_law"), None),
    "telegram": ("каналы Telegram", "Telegram channels", (),
                 ("kw_military", "kw_emergency", "kw_coup", "kw_unrest", "kw_hybrid"), None),
    "sentinel": ("спутник Sentinel-1", "Sentinel-1 satellite", (), ("satellite_change",), None),
    "easa": ("EASA (предупреждения для авиации)", "EASA (airspace warnings)", (),
             ("airspace_warning",), None),
    "jwc": ("страховщики судов (JWC)", "ship insurers (JWC)", (), ("war_risk_listed",), None),
    "fx": ("курсы валют", "exchange rates", (), ("currency_crash",), None),
    "food": ("ВПП ООН (цены на еду)", "WFP (food prices)", (), ("food_price_spike",), None),
    "imf": ("МВФ", "IMF", (), ("imf_crisis", "high_inflation"), None),
    "elections": ("календарь выборов", "election calendar", (), ("election_soon",), None),
}  # fmt: skip
MINISTRY_SOURCE = {feed[4]: key for key, feed in FEEDS.items() if feed[4]}
NO_ANSWER_RU, NO_ANSWER_EN = "источник не ответил", "the source did not answer"


def name(key: str, lang: str = "ru") -> str:
    feed = FEEDS.get(key)
    return feed[0 if lang == "ru" else 1] if feed else key


def states(sources: Iterable[Mapping]) -> dict[str, str]:
    """ "failed" (no data today) or "copy" (an earlier copy is used); answered ones are left out."""
    out = {}
    sources = list(sources)
    for item in sources:
        if item.get("status") == "failed":
            out[str(item.get("key"))] = "failed"
        elif item.get("fallback"):
            out[str(item.get("key"))] = "copy"
    # Canada and Germany come in one file: each says for itself whether it answered.
    joint = next((s for s in sources if s.get("key") == "advisories_extra"), None) or {}
    whole = "failed" if joint.get("status") == "failed" else None
    whole = whole or ("copy" if joint.get("fallback") else None)
    for key in ("ca", "de"):
        if state := whole or (joint.get("parts") or {}).get(key):
            out[key] = state
    return {k: v for k, v in out.items() if k in FEEDS}


def gaps(
    sources: list[Mapping], previous: list[Mapping] | None, freshness: Mapping | None = None
) -> list[dict]:
    """Sources without today's data ("failed", "copy") and those that are back after a failure
    ("back": numbers that moved with them moved because the data returned)."""
    now, before = states(sources), states(previous or [])
    rows = []
    for key, feed in FEEDS.items():
        state = now.get(key) or ("back" if before.get(key) == "failed" else None)
        if state is None:
            continue
        origin = "advisories_extra" if key in ("ca", "de") else key
        rows.append(
            {
                "key": key,
                "state": state,
                "name_ru": feed[0],
                "name_en": feed[1],
                "last_ok": ((freshness or {}).get(origin) or {}).get("last_ok"),
                "event_types": list(feed[2]),
                "signs": list(feed[3]),
            }
        )
    return rows


def _by(rows: Iterable[Mapping], field: str, wanted: tuple[str, ...]) -> dict[str, list[str]]:
    out: dict[str, list[str]] = {}
    for row in rows:
        if row["state"] in wanted:
            for item in row[field]:
                out.setdefault(item, []).append(row["key"])
    return out


def mark_changes(
    changes: list[dict], rows: list[Mapping], versions: tuple[str | None, str | None]
) -> None:
    """Add ``cause`` to probability changes: "source" when a source of that number failed or came
    back between the two runs, "model" when the rules changed. No mark: new data."""
    lost = _by(rows, "event_types", ("failed", "back"))
    for change in changes:
        if keys := lost.get(change.get("event_type", "")):
            change["cause"], change["sources"] = "source", keys
        elif versions[0] and versions[0] != versions[1]:
            change["cause"] = "model"


def mark_levels(
    signals: Mapping, previous: Mapping | None, rows: list[Mapping], same_model: bool = True
) -> dict[str, dict]:
    """Say why a map colour differs from the previous run (``danger["change"]``):

    * ``source``: a ministry that counted yesterday has no data today or the other way round, or
      what drove the level comes from a source that failed or came back;
    * ``model``: a new model version;
    * ``data``: new data, the ordinary case."""
    earlier = (previous or {}).get("countries") or {}
    fed = _by(rows, "event_types", ("failed", "back"))
    out: dict[str, dict] = {}
    for code, entry in (signals.get("countries") or {}).items():
        danger = entry.get("danger") or {}
        old = (earlier.get(code) or {}).get("danger") or {}
        if not danger.get("map_level") or not old.get("map_level"):
            continue
        if danger["map_level"] == old["map_level"]:
            continue
        lost, gained = (
            _ministries(old) - _ministries(danger),
            _ministries(danger) - _ministries(old),
        )
        drivers = _top_drivers(old) ^ _top_drivers(danger)
        by_source = [MINISTRY_SOURCE[k] for k in sorted(lost | gained) if k in MINISTRY_SOURCE]
        if "ministries" not in (danger.get("map_by"), old.get("map_by")):
            by_source = []
        by_source += [key for risk in sorted(drivers) for key in fed.get(risk, [])]
        cause = "source" if by_source else "data" if same_model else "model"
        note = {"from": old["map_level"], "cause": cause}
        if by_source:
            note["sources"] = list(dict.fromkeys(by_source))
            note["state"] = "back" if gained and not lost else "failed"
            if not lost and not gained:
                back = {r["key"] for r in rows if r["state"] == "back"}
                note["state"] = "back" if set(note["sources"]) <= back else "failed"
        danger["change"] = out[code] = note
    return out


def _ministries(danger: Mapping) -> set[str]:
    return {str(m.get("key")) for m in danger.get("ministries") or []}


def _top_drivers(danger: Mapping) -> set[str]:
    drivers = danger.get("drivers") or []
    top = max((d.get("level", 1) for d in drivers), default=1)
    return {str(d.get("risk")) for d in drivers if d.get("level", 1) == top and top > 1}


def unobserved_signs(rows: Iterable[Mapping]) -> set[str]:
    """Signs nobody looked at today, because their only source failed."""
    return {sign for row in rows if row["state"] == "failed" for sign in row["signs"]}


def explain_signs(
    countries: Mapping[str, dict],
    rows: list[Mapping],
    history: Mapping[str, list],
    today: date,
    make_sign,
) -> int:
    """A sign whose source failed is shown as "the source did not answer", instead of vanishing
    or reading "too few days observed". News signs stay as they are: they live in a 30-day cache."""
    lost = _by(rows, "signs", ("failed",))
    day = {row["key"]: str(row.get("last_ok") or "")[:10] for row in rows}
    changed = 0
    for code, entry in countries.items():
        present = {s["key"] for s in entry.get("signs") or []}
        recent = set()
        for row in history.get(code) or []:
            if 0 < (today - date.fromisoformat(row[0])).days <= 7:
                recent |= set(row[2])
        for sign, keys in lost.items():
            if sign in _NEWS_SIGNS:
                continue
            since = day.get(keys[0]) or ""
            ru = NO_ANSWER_RU + (f", последние данные {since}" if since else "")
            en = NO_ANSWER_EN + (f", last data {since}" if since else "")
            for item in entry.get("signs") or []:
                if item["key"] == sign and item["status"] == "no_data":
                    item["value_ru"], item["value_en"] = ru, en
                    changed += 1
            if sign not in present and sign in recent:
                entry["signs"].append(
                    make_sign(sign, "no_data", ru, en, source=name(keys[0], "en"))
                )
                changed += 1
    return changed


def scenario_note(today: Mapping, before: Mapping | None, rows: Iterable[Mapping]) -> str:
    """Words for the digest when a scenario moved together with a source, else ""."""
    if not before:
        return ""
    market, was = today.get("market_status"), before.get("market_status")
    if market != was and "unavailable" in (market, was):
        if market == "unavailable":
            return f"{NO_ANSWER_RU}: {name('markets')}"
        return f"снова есть данные: {name('markets')}"
    lost = _by(rows, "signs", ("failed",))
    keys = {i.get("key") for i in before.get("indicators") or []}
    keys -= {i.get("key") for i in today.get("indicators") or []}
    sources = sorted({s for k in keys for s in lost.get(str(k), [])})
    return f"{NO_ANSWER_RU}: {', '.join(name(s) for s in sources)}" if sources else ""
