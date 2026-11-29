from geointel.risk import scenarios


def _s(key, ps):
    return {
        "key": key,
        "horizons": {
            h: {"p": p, "low": p / 2, "high": min(1.0, p * 2)}
            for h, p in zip(scenarios.HORIZON_ORDER, ps, strict=True)
        },
    }


def test_consistent_set_passes():
    items = [
        _s("russia_nato", [0.01, 0.05, 0.2, 0.4]),
        _s("russia_nato_war", [0.002, 0.01, 0.05, 0.1]),
    ]
    assert scenarios.consistency(items) == []


def test_problems_found():
    items = [
        _s("russia_nato", [0.01, 0.05, 0.04, 0.4]),
        _s("russia_nato_war", [0.002, 0.08, 0.05, 0.1]),
    ]
    problems = scenarios.consistency(items)
    assert any("falls as the horizon grows" in p for p in problems)
    assert any("more likely than russia_nato" in p for p in problems)


def test_subset_keys_exist_in_catalogue():
    keys = {s.key for s in scenarios.CATALOGUE}
    for part, whole in scenarios.SUBSET_OF.items():
        assert part in keys and whole in keys


def test_display_words_and_numbers():
    item = _s("russia_nato", [0.01, 0.05, 0.2, 0.6])
    shown = scenarios.display({**item, "market_status": "no_match"})
    assert shown["shown"] and not shown["number"]
    assert shown["horizons"]["1y"]["word_ru"] == "маловероятно"
    assert shown["horizons"]["5y"]["word_ru"] == "возможно"
    assert shown["horizons"]["10y"]["word_en"] == "likely"
    assert scenarios.display({**item, "key": "x", "market_status": "matched"})["number"]
    assert len(scenarios.SHOWN) == 10
    assert set(scenarios.SHOWN) <= {s.key for s in scenarios.CATALOGUE}


def test_expert_basis_number_has_the_wording_the_site_replaces():
    """The site turns "Оценка GeoIntel: около N% в год" into a word for scenarios without an
    exact number (frontend/src/views.ts, detailText). A new wording would leak the number."""
    import re

    ru = re.compile(r"Оценка GeoIntel: около [\d.,]+% в год")
    en = re.compile(r"GeoIntel judgement: about [\d.,]+% a year")
    for s in scenarios.CATALOGUE:
        assert ru.search(s.expert_basis_ru), s.key
        assert en.search(s.expert_basis_en), s.key
        assert not re.search(r"\d+(?:[.,]\d+)?% в год", ru.sub("", s.expert_basis_ru)), s.key
        assert not re.search(r"\d+(?:[.,]\d+)?% a year", en.sub("", s.expert_basis_en)), s.key
