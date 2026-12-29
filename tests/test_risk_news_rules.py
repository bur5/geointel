"""Rule checks on news-classified signs (model 1.23.0, site audit 2026-12-10, finding B2)."""

import json
from datetime import date

from geointel.risk import news_rules, warning_signs
from geointel.risk.sources import keywords, newswire

TODAY = date(2026, 12, 10)

# The headlines behind Russia's "embassy evacuations" sign on 10 December 2026.
ENVOY_UK = "Спецпредставник Путіна використовує штучний інтелект до підготовки угоди з Україною"
ENVOY_RU = "Спецпредставитель Путина использует ИИ при подготовке соглашения с Украиной"
ENVOY_EN = "Putin's special envoy uses AI to prepare a peace deal with Ukraine"
SUMMONED = "Посла РФ вызвали в МИД Швеции : Беляев ответил на обвинения в ударах по Польше"
BORDER = "Europska država zatvara granicu s Rusijom : Moramo odgovoriti"


def _entry(sign, headline, url, domain, day="2026-12-08", country="RUS"):
    return {
        "date": day,
        "country": country,
        "actor": None,
        "sign": sign,
        "summary_ru": headline,
        "summary_en": headline,
        "url": url,
        "domain": domain,
        "headline": headline,
    }


def _snapshot(iso3="RUS", p=0.22):
    horizons = {
        "1m": {"p": 0.02, "low": 0.0, "high": 0.06},
        "1y": {"p": p, "low": 0.03, "high": 0.5},
    }
    risk = {"question": "onset_within", "horizons": horizons}
    return {
        "countries": [
            {
                "iso3": iso3,
                "risks": {"internal_armed_conflict": risk, "interstate_conflict": risk},
                "elections": [],
            }
        ]
    }


def test_negotiation_headlines_are_not_evacuations():
    for headline in (ENVOY_UK, ENVOY_RU, ENVOY_EN):
        assert news_rules.context_reject("diplomatic", headline)
    # Summoning an ambassador or closing a border is not an embassy evacuation either.
    assert news_rules.context_reject("diplomatic", SUMMONED) == "no_sign_words"
    assert news_rules.context_reject("diplomatic", BORDER) == "no_sign_words"


def test_real_evacuations_still_count():
    for headline in (
        "US tells citizens to leave Iran, warns hostilities could escalate fast",
        "US orders embassy staff to evacuate Kyiv as talks collapse",
        "Россия начала эвакуацию посольства в Киеве",
        "Посольство США закрыто, дипломаты уничтожают документы",
        "Німеччина евакуює дипломатів з Мінська",
        "La France ferme son ambassade et appelle ses ressortissants à quitter le pays",
    ):
        assert news_rules.context_reject("diplomatic", headline) is None, headline


def test_talks_and_ceasefire_are_not_escalation():
    assert news_rules.context_reject("posture", "Russian troops massed near the border") is None
    for headline in (
        "Russia and Ukraine agree ceasefire, troops to pull back from the border",
        "Переговоры в Стамбуле: стороны обсудили отвод войск",
        "Мирні переговори: Україна і Росія домовилися про обмін полоненими",
    ):
        assert news_rules.context_reject("posture", headline) == "negotiation_context"
    # Violence or a threat next to the talk keeps the sign.
    for headline in (
        "US strikes Iranian vessel in Hormuz amid Yemen peace efforts",
        "Kim Jong Un makes rare show of nuclear warheads after snubbing Trump talks",
        "Peace in Ukraine won't end Russian sabotage in Europe, Poland warns",
    ):
        assert news_rules.context_reject("rhetoric", headline) is None, headline
        # Since 1.27.0 they are not "troops near the border": no troops move in them.
        assert news_rules.context_reject("posture", headline) == "no_sign_words", headline
    # De-escalation and political signs are not affected.
    assert news_rules.context_reject("deescalation", ENVOY_EN) is None
    assert news_rules.context_reject("unrest", "Protesters reject peace deal") is None


def test_parse_reply_drops_the_misclassified_envoy_story():
    batch = [
        {
            "title": ENVOY_UK,
            "url": "https://glavcom.ua/a",
            "domain": "glavcom.ua",
            "date": "2026-11-28",
        }
    ]
    reply = json.dumps(
        [
            {
                "i": 0,
                "country": "RUS",
                "sign": "diplomatic",
                "summary_ru": ENVOY_RU,
                "summary_en": ENVOY_EN,
                "status": "happened",
                "relevance": "high",
            }
        ]
    )
    assert newswire.parse_reply(reply, batch) == []


def test_cached_misclassifications_no_longer_raise_russia():
    """The 10 December case: three unrelated stories as one 'evacuation' sign, 22% -> 33%."""
    news = [
        _entry("diplomatic", ENVOY_UK, "https://glavcom.ua/world/envoy-1158600.html", "glavcom.ua"),
        _entry("diplomatic", SUMMONED, "https://runews24.ru/politics/posla", "runews24.ru"),
        _entry("diplomatic", BORDER, "https://dnevnik.hr/vijesti/granica", "dnevnik.hr"),
    ]
    result = warning_signs.build_signals(_snapshot(), today=TODAY, news_entries=news)
    rus = result["countries"]["RUS"]
    assert not [s for s in rus["signs"] if s["key"] == "diplomatic"]
    assert "internal_armed_conflict" not in rus["adjusted"]
    # The cache is cleaned as well.
    assert newswire.merge(news, [], "2026-11-01") == []


def test_last_stage_sign_needs_two_outlets_or_an_official_source():
    one = [
        _entry(
            "diplomatic", "Russia begins evacuating its embassy in Riga", "https://a.com/1", "a.com"
        ),
        # The same story again from the same outlet, with tracking parameters and a port.
        _entry(
            "diplomatic",
            "Russia begins evacuating its embassy in Riga",
            "https://www.a.com:443/1?utm_source=x",
            "a.com",
        ),
    ]
    rus = warning_signs.build_signals(_snapshot(), today=TODAY, news_entries=one)["countries"][
        "RUS"
    ]
    sign = next(s for s in rus["signs"] if s["key"] == "diplomatic")
    assert sign["status"] == "normal" and sign["unconfirmed"] and sign["confidence"] == "low"
    assert sign["reports"] == 1 and sign["value_ru"].startswith("Ждёт подтверждения")
    assert "internal_armed_conflict" not in rus["adjusted"]
    assert rus["alert"]["level"] == "green"

    two = [
        *one,
        _entry("diplomatic", "Russia evacuates Riga embassy staff", "https://b.org/x", "b.org"),
    ]
    rus = warning_signs.build_signals(_snapshot(), today=TODAY, news_entries=two)["countries"][
        "RUS"
    ]
    sign = next(s for s in rus["signs"] if s["key"] == "diplomatic")
    assert sign["status"] == "active" and sign["confidence"] == "medium"
    assert sign["outlets"] == 2 and sign["reports"] == 2
    assert rus["adjusted"]["internal_armed_conflict"]["factor"] > 1

    gov = [
        _entry(
            "diplomatic",
            "Ordered departure of embassy staff",
            "https://travel.state.gov/x",
            "travel.state.gov",
        )
    ]
    rus = warning_signs.build_signals(_snapshot(), today=TODAY, news_entries=gov)["countries"][
        "RUS"
    ]
    sign = next(s for s in rus["signs"] if s["key"] == "diplomatic")
    assert sign["status"] == "active" and sign["confidence"] == "high" and sign["strength"] == 1.0


def test_duplicates_of_one_story_count_once():
    items = [
        _entry("posture", "Russia masses troops near Finnish border", "https://a.com/1", "a.com"),
        _entry(
            "posture",
            "Russia masses troops near the Finnish border",
            "https://a.com/2",
            "a.com",
            "2026-12-09",
        ),
        _entry("posture", "Belarus moves tanks to Polish border", "https://b.com/1", "b.com"),
    ]
    groups = news_rules.stories(items)
    assert sorted(len(g) for g in groups) == [1, 2]
    assert news_rules.canonical_url("https://www.A.com:443/x/?utm=1#f") == "a.com/x"
    assert len(news_rules.dedupe([items[0], {**items[0], "url": "http://a.com/1/"}])) == 1


def test_telegram_keywords_ignore_talks():
    assert "emergency" in keywords.categories("Президент ввёл военное положение")
    assert keywords.categories("Переговоры о перемирии: эвакуация мирных жителей") == set()
    assert "military" not in keywords.categories("Ceasefire talks: troops to redeploy from Donbas")
    assert "military" in keywords.categories("Massing troops near the border, convoy seen")
    assert (
        news_rules.context_reject(
            "airspace", "Ludzas apkārtnē izsludinātais gaisa telpas apdraudējums"
        )
        is None
    )
