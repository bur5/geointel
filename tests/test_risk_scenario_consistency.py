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
