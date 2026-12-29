"""Daily Telegram digest for the Owner: what changed since the previous run.

Sent only when the repository secrets ``TELEGRAM_BOT_TOKEN`` and ``TELEGRAM_CHAT_ID`` exist and
something material changed (or on Mondays, as a weekly summary). The token is read from the
environment and never printed or stored. Message text is built only from GeoIntel's own files.
"""

import html
import json
import os
from collections.abc import Mapping
from datetime import date, timedelta

from geointel.risk import source_gaps
from geointel.risk.early_signals import last_known_active

SEND_URL = "https://api.telegram.org/bot{token}/sendMessage"
SITE_URL = "https://bur5.github.io/geointel/"
PRIORITY = ("EST", "LVA", "LTU", "POL", "FIN", "BLR", "UKR", "RUS", "MDA", "GEO", "IRN", "IRQ")
NAMES_RU = {
    "EST": "Эстония",
    "LVA": "Латвия",
    "LTU": "Литва",
    "POL": "Польша",
    "FIN": "Финляндия",
    "BLR": "Беларусь",
    "UKR": "Украина",
    "RUS": "Россия",
    "MDA": "Молдова",
    "GEO": "Грузия",
    "IRN": "Иран",
    "IRQ": "Ирак",
}
# a change of the yearly probability counts when it is at least 1 percentage point and 15%
ABS_CHANGE, REL_CHANGE = 0.01, 0.15


def _pct(p: float) -> str:
    return f"{p * 100:.1f}%".replace(".", ",")


def _cause(today: Mapping, before: Mapping | None, gaps: list[Mapping] | None) -> str:
    """ " (источник не ответил: …)" when the change comes from a silent source, else ""."""
    note = source_gaps.scenario_note(today, before, gaps or [])
    return f" ({note})" if note else ""


def scenario_changes(
    today: Mapping, previous: Mapping | None, gaps: list[Mapping] | None = None
) -> list[str]:
    before = {s["key"]: s for s in (previous or {}).get("scenarios", [])}
    lines = []
    for s in today.get("scenarios", []):
        old = before.get(s["key"])
        shown = s.get("display") or {}
        if old is None or (shown and not shown.get("shown")):
            continue  # hidden scenarios stay out of the digest as they are off the site
        note = _cause(s, old, gaps)
        now = s["horizons"]["1y"]["p"]
        was = old["horizons"]["1y"]["p"]
        if shown and not shown.get("number"):
            # No exact number on the site: report only a change of the word (audit F9).
            w_now = (shown.get("horizons") or {}).get("1y", {}).get("word_ru")
            w_was = ((old.get("display") or {}).get("horizons") or {}).get("1y", {}).get("word_ru")
            if w_now and w_was and w_now != w_was:
                arrow = "▲" if now > was else "▼"
                lines.append(f"{arrow} {s['title_ru']}: в течение года {w_was} → {w_now}{note}")
            continue
        if abs(now - was) >= ABS_CHANGE and abs(now - was) >= REL_CHANGE * max(was, 1e-6):
            arrow = "▲" if now > was else "▼"
            lines.append(f"{arrow} {s['title_ru']}: {_pct(was)} → {_pct(now)} за год{note}")
    return lines


LEVEL_RU = {"green": "фон", "yellow": "повышенный", "orange": "высокий", "red": "ТРЕВОГА"}
ORDER = ("green", "yellow", "orange", "red")


def alert_changes(
    today: Mapping, previous: Mapping | None, gaps: list[Mapping] | None = None
) -> list[str]:
    earlier = {s["key"]: s for s in (previous or {}).get("scenarios", [])}
    before = {k: s.get("alert") for k, s in earlier.items()}
    lines = []
    for s in today.get("scenarios", []):
        if s.get("display") and not s["display"].get("shown"):
            continue
        now, was = s.get("alert"), before.get(s["key"])
        if not now or not was or now["level"] == was["level"]:
            continue
        arrow = "▲" if ORDER.index(now["level"]) > ORDER.index(was["level"]) else "▼"
        lines.append(
            f"{arrow} {s['title_ru']}: {LEVEL_RU[was['level']]} → {LEVEL_RU[now['level']]}"
            + _cause(s, earlier.get(s["key"]), gaps)
        )
    return lines


# Chapters of the digest, by theme (owner's choice, 2026-11-28). A sign goes to the first
# chapter whose event types it applies to.
CHAPTERS = (
    ("war", "Война между странами", {"interstate_conflict"}),
    ("internal", "Внутренние конфликты", {"internal_armed_conflict"}),
    ("politics", "Протесты и политика", {"mass_protest", "political_crisis", "coup_attempt"}),
    ("economy", "Экономика", {"economic_crisis"}),
    (
        "hazards",
        "Бедствия и гуманитарная ситуация",
        {
            "humanitarian_crisis",
            "major_earthquake",
            "tsunami",
            "tropical_cyclone",
            "flood",
            "volcano",
            "drought",
            "wildfire",
        },
    ),
    ("other", "Прочее", set()),
)


def _chapter(sign_key: str, catalogue: Mapping[str, Mapping]) -> str:
    applies = set((catalogue.get(sign_key) or {}).get("applies") or [])
    if sign_key == "hazard_alert":
        return "hazards"
    for key, _title, types in CHAPTERS:
        if applies & types:
            return key
    return "other"


def _fingerprint(code: str, sign: Mapping) -> str:
    return f"{code}|{sign['key']}|{str(sign.get('value_ru') or '').strip()}"


def _fresh_news(sign: Mapping, today: date | None) -> bool:
    """A dated news item from the last two days (a new headline under a sign already active)."""
    stamp = str(sign.get("date") or "")[:10]
    if not stamp or today is None or not sign.get("value_ru"):
        return False
    try:
        return date.fromisoformat(stamp) >= today - timedelta(days=2)
    except ValueError:
        return False


def new_items(
    signals: Mapping,
    history: Mapping[str, list],
    catalogue: Mapping[str, Mapping],
    sent: Mapping[str, str] | None = None,
    today: date | None = None,
) -> list[dict]:
    """Signs in priority countries worth reporting today, one item per distinct (sign, text)
    with the countries it concerns.

    A sign is reported when it switched on since the previous record, or (2026-12-05) when it is
    a dated news item from the last two days that was not reported on an earlier day: a sign
    that stays active for days (strikes on Kyiv, troop movements) carries a new headline each
    day, and reporting only switch-ons hid almost all of them. ``sent`` maps fingerprints of
    items reported earlier to their date; items recorded for today itself are reported again,
    so a second run on the same day rebuilds the same digest."""
    sent = sent or {}
    stamp = today.isoformat() if today else ""
    merged: dict[tuple[str, str], dict] = {}
    for code in PRIORITY:
        entry = signals.get("countries", {}).get(code)
        if not entry:
            continue
        rows = sorted(history.get(code, []), key=lambda r: r[0])
        today_rows = [r for r in rows if r[0] == signals.get("generated_at", "")[:10]]
        earlier = [r for r in rows if r not in today_rows]
        before = last_known_active(earlier) if earlier else None
        if before is None:
            continue
        for sign in entry.get("signs", []):
            if sign.get("status") != "active":
                continue
            fingerprint = _fingerprint(code, sign)
            reported = sent.get(fingerprint)
            if reported and reported < stamp:
                continue
            if sign["key"] in before and not _fresh_news(sign, today):
                continue
            label = (catalogue.get(sign["key"]) or {}).get("label_ru", sign["key"])
            value = str(sign.get("value_ru") or sign.get("summary_ru") or "").strip()
            item = merged.setdefault(
                (sign["key"], value),
                {
                    "chapter": _chapter(sign["key"], catalogue),
                    "sign": sign["key"],
                    "label": label,
                    "value": value,
                    "countries": [],
                    "reports": 0,
                    "fingerprints": [],
                },
            )
            name = NAMES_RU.get(code, code)
            if name not in item["countries"]:
                item["countries"].append(name)
            item["reports"] = max(item["reports"], int(sign.get("reports") or 0))
            item["fingerprints"].append(fingerprint)
    return list(merged.values())


def source_health(signals: Mapping) -> list[str]:
    """Sources that failed today or have not answered for several days (weekly section)."""
    lines = []
    for key, item in sorted((signals.get("freshness") or {}).items()):
        checks = (signals.get("source_checks") or {}).get(key) or {}
        if item.get("status") != "ok":
            lines.append(f"• {key}: не ответил сегодня ({item.get('status')})")
        elif item.get("stale"):
            lines.append(f"• {key}: данные старше {item.get('age_days', 0):.0f} дн.")
        for problem in checks.get("problems", []):
            lines.append(f"• {key}: {problem}")
    return lines or ["Все источники ответили."]


def _esc(text: str) -> str:
    return html.escape(str(text), quote=False)


def _scenario_year(item: dict) -> str:
    """A number only where an outside forecast backs it; otherwise the word (1.20.0)."""
    shown = item.get("display") or {}
    if shown.get("number"):
        return f"{_pct(item['horizons']['1y']['p'])} за год"
    return f"{(shown.get('horizons') or {}).get('1y', {}).get('word_ru', '—')} в течение года"


def build(
    scenarios: Mapping,
    previous: Mapping | None,
    signals: Mapping,
    history: Mapping[str, list],
    today: date,
    force: bool = False,
    health: list[str] | None = None,
    sent: Mapping[str, str] | None = None,
    always: bool = False,
) -> dict | None:
    """The digest as Telegram HTML text plus the structured items for "more information".

    ``always`` builds a digest even on a quiet day (it is sent every morning at a fixed time
    by the Cloudflare Worker, 2026-12-05). The result's ``sent`` lists the fingerprints of the
    items shown, for the log of reported items."""
    catalogue = {c["key"]: c for c in signals.get("catalogue", [])}
    gaps = signals.get("source_gaps") or []
    changes = alert_changes(scenarios, previous, gaps) + scenario_changes(scenarios, previous, gaps)
    items = new_items(signals, history, catalogue, sent, today)
    weekly = today.weekday() == 0 or force
    if not changes and not items and not weekly and not always:
        return None
    parts = [
        f"<b>GeoIntel, {today.strftime('%d.%m.%Y')}</b>" + (" — пробная отправка" if force else "")
    ]
    if changes:
        parts.append(
            "<b>Изменились уровни тревоги и вероятности</b>\n" + "\n".join(map(_esc, changes))
        )
    shown = 0
    for key, title, _types in CHAPTERS:
        # The most widely reported first: the chapter shows at most six.
        chunk = sorted(
            (i for i in items if i["chapter"] == key), key=lambda i: -i.get("reports", 0)
        )
        if not chunk:
            continue
        lines = []
        for i in chunk[:6]:
            shown += 1
            lines.append(
                f"{shown}. <b>{_esc(', '.join(i['countries']))}</b>: {_esc(i['label'])}"
                + (f" — {_esc(i['value'])}" if i["value"] else "")
            )
            i["number"] = shown
        if len(chunk) > 6:
            lines.append(f"…и ещё {len(chunk) - 6}")
        parts.append(f"<b>{_esc(title)}</b>\n" + "\n".join(lines))
    if weekly:
        key = {s["key"]: s for s in scenarios.get("scenarios", [])}
        top = [
            f"{key[k]['title_ru']}: {_scenario_year(key[k])} "
            "(экспертная оценка, не проверена на истории)"
            for k in ("russia_nato", "belarus_front", "ukraine_ceasefire")
            if k in key
        ]
        if top:
            parts.append("<b>Неделя — сценарии</b>\n" + "\n".join(map(_esc, top)))
        if health:
            parts.append("<b>Здоровье источников</b>\n" + "\n".join(map(_esc, health)))
    odd = [
        f"• {a.get('iso3', '')} {a['ru']}".replace("•  ", "• ")
        for a in (signals.get("anomalies") or {}).get("items", [])
        if a["kind"]
        in ("level_jump", "regime_inversion", "identical", "probability_jump", "invariant_hard")
    ]
    if odd:
        parts.append(
            "<b>Проверка странностей (возможные ошибки модели)</b>\n"
            + "\n".join(map(_esc, odd[:8]))
        )
    if len(parts) == 1:
        parts.append("Существенных изменений нет.")
    parts.append(SITE_URL)
    text = "\n\n".join(parts)
    if len(text) > 4000:
        text = text[:3990] + "…"
    shown_items = sorted((i for i in items if "number" in i), key=lambda i: i["number"])
    return {
        "date": today.isoformat(),
        "text": text,
        "items": [
            {k: v for k, v in i.items() if k not in ("fingerprints", "reports")}
            for i in shown_items
        ],
        "changes": changes,
        "sent": sorted({f for i in shown_items for f in i["fingerprints"]}),
    }


def digest(
    scenarios: Mapping,
    previous: Mapping | None,
    signals: Mapping,
    history: Mapping[str, list],
    today: date,
    force: bool = False,
) -> str | None:
    built = build(scenarios, previous, signals, history, today, force)
    return None if built is None else built["text"]


def send(text: str, client=None, more: str | None = None) -> bool:
    token, chat = os.environ.get("TELEGRAM_BOT_TOKEN"), os.environ.get("TELEGRAM_CHAT_ID")
    if not token or not chat:
        print("[notify] not configured (TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID missing)")
        return False
    import httpx

    http = client or httpx.Client(timeout=30)
    response = http.post(
        SEND_URL.format(token=token),
        json={
            "chat_id": chat,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
            **(
                {
                    "reply_markup": {
                        "inline_keyboard": [
                            [{"text": "Хочу доп. информацию", "callback_data": f"more:{more}"}]
                        ]
                    }
                }
                if more
                else {}
            ),
        },
    )
    if response.status_code != 200:
        print(f"[notify] Telegram answered {response.status_code}")
        return False
    print("[notify] sent")
    return True


def load(path) -> dict | None:
    try:
        return json.loads(open(path, encoding="utf-8").read())
    except (OSError, ValueError):
        return None
