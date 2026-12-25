from geointel.risk.danger import apply_danger, country_danger, lower_median, type_level


def _country(iso3="AAA", risks=None, us=None, uk=None, **extra):
    base = {
        "iso3": iso3,
        "risks": risks or {},
        "advisory": {"level": us, "summary": ""} if us else None,
        "advisory_uk": {"level": uk, "restrictions": []} if uk else None,
    }
    base.update(extra)
    return base


def _risk(p1y, p1m=0.0, active=False):
    return {"active": active, "horizons": {"1m": {"p": p1m}, "1y": {"p": p1y}}}


def test_thresholds_by_class():
    assert type_level("internal_armed_conflict", 0.013) == 1
    assert type_level("internal_armed_conflict", 0.03) == 2
    assert type_level("internal_armed_conflict", 0.22) == 4
    assert type_level("coup_attempt", 0.2) == 3
    assert type_level("economic_crisis", 0.9) == 2  # class C never above 2


def test_hazards_do_not_raise_country_level():
    d = country_danger(_country(risks={"tropical_cyclone": _risk(0.9), "flood": _risk(0.8)}))
    assert d["level"] == 1
    assert {x["risk"] for x in d["drivers"]} == {"tropical_cyclone", "flood"}
    assert all(x["regional"] for x in d["drivers"])


def test_war_is_a_fact_and_abroad_is_lower():
    war = {"interstate_conflict": {"active": True}}
    assert country_danger(_country("RUS", war), intensity={"interstate": 2})["level"] == 4
    assert country_danger(_country("USA", war), intensity={"interstate": 2})["level"] == 2
    minor_internal = {"internal_armed_conflict": {"active": True}}
    # 1.22.0 (experiment D): a minor internal conflict gives 3, as a minor interstate one.
    assert country_danger(_country("IND", minor_internal), intensity={"internal": 1})["level"] == 3


def test_ministries_are_shown_not_added_and_never_lower():
    calm = _country(us=4, uk=4)
    d = country_danger(calm)
    # 1.19.0: the ministry rule did not help on the archive, so advice no longer raises.
    assert d["model_level"] == 1 and d["level"] == 1 and not d["raised_by_ministries"]
    assert d["ministry_median"] == 4 and d["divergence"] == 3
    war = _country("RUS", {"interstate_conflict": {"active": True}}, us=1, uk=1)
    assert country_danger(war, intensity={"interstate": 2})["level"] == 4


def test_lower_median_ignores_single_strict_ministry():
    assert lower_median([1, 1, 4]) == 1
    assert lower_median([2, 4]) == 2
    assert lower_median([]) is None


def test_yearly_value_sets_the_level_not_twelve_months():
    # The 1-month value is the yearly one split over twelve: ×12 would only inflate it (1.20.1).
    d = country_danger(_country(risks={"humanitarian_crisis": _risk(0.144, p1m=0.0129)}))
    assert d["level"] == 2


def test_group_types_set_level_only_when_elevated_and_hide_the_number():
    elevated = _risk(0.3)
    elevated["display"] = {"mode": "group", "group": "elevated", "ratio": 2.5}
    background = _risk(0.3)
    background["display"] = {"mode": "group", "group": "background", "ratio": 0.9}
    d = country_danger(_country(risks={"economic_crisis": elevated}))
    driver = [x for x in d["drivers"] if x["risk"] == "economic_crisis"][0]
    assert d["level"] == 2 and "p12" not in driver and driver["group"] == "elevated"
    assert country_danger(_country(risks={"economic_crisis": background}))["level"] == 1
    # Coups: "elevated" failed the check on 2016–2020 (1 December 2026): information only.
    coup = country_danger(_country(risks={"coup_attempt": elevated}))
    assert coup["level"] == 1
    assert [x for x in coup["drivers"] if x["risk"] == "coup_attempt"][0]["group"] == "elevated"


def test_other_deadly_violence_raises_the_level_but_never_to_war():
    # Rule (a), written 2026-12-09: types 2 and 3 in 12 months, 25+ -> 2, 250+ -> 3.
    assert country_danger(_country("MEX"), other_deaths={"MEX": 24})["level"] == 1
    assert country_danger(_country("MEX"), other_deaths={"MEX": 25})["level"] == 2
    d = country_danger(_country("MEX"), other_deaths={"MEX": 5000})
    assert d["level"] == 3 and d["drivers"][0] == {
        "risk": "other_violence",
        "class": "A",
        "level": 3,
        "deaths": 5000,
    }


def test_fresh_fighting_at_home_gives_level_three():
    # Saudi Arabia, 23 December 2026: 25+ battle deaths at home, model level 1.
    assert country_danger(_country("SAU"), state_deaths={"SAU": 24})["level"] == 1
    d = country_danger(_country("SAU"), state_deaths={"SAU": 31.0})
    assert d["level"] == 3 and d["drivers"][0]["risk"] == "fresh_fighting"
    assert d["drivers"][0]["deaths"] == 31
    # Never war level from this rule, and no second line next to a listed conflict.
    assert country_danger(_country("SAU"), state_deaths={"SAU": 5000})["level"] == 3
    active = {"active": True, "horizons": {}}
    listed = country_danger(
        _country("SAU", risks={"internal_armed_conflict": active}),
        intensity={"internal": 1},
        state_deaths={"SAU": 40},
    )
    assert listed["level"] == 3
    assert "fresh_fighting" not in [x["risk"] for x in listed["drivers"]]


def test_trend_is_separate_from_level():
    d = country_danger(_country(), alert={"ratio": 2.0, "risk": "coup_attempt"})
    assert d["level"] == 1 and d["trend"]["direction"] == "up"


def test_foreigner_risks_from_advisory_text():
    c = _country(us=4)
    c["advisory"]["summary"] = "Risk of wrongful detention and terrorism."
    keys = [f["key"] for f in country_danger(c)["foreigners"]]
    assert keys == ["detention", "terrorism"]


def test_apply_danger_histogram():
    snapshot = {"countries": [_country("AAA"), _country("BBB", us=4, uk=4)]}
    signals = {"countries": {}}
    hist = apply_danger(snapshot, signals)
    assert hist[1] == 2
    assert signals["danger_scale"]["hazard_cap"] == 1


def test_coup_group_shrinkage_lowers_stable_democracies():
    from geointel.risk.model import TypeHistory, assess_type
    from geointel.risk.taxonomy import EventType

    years = {}
    countries = {}
    groups = {}
    for i in range(12):
        countries[f"D{i:02d}"] = None
        groups[f"D{i:02d}"] = "3|none20"
    for i in range(12):
        code = f"A{i:02d}"
        countries[code] = None
        groups[code] = "1|coup20"
        years[code] = frozenset({1995 + i, 2010 + i % 10})
    history = TypeHistory(
        event_type=EventType.COUP_ATTEMPT,
        source="t",
        start_year=1990,
        end_year=2025,
        years_with_event={k: v for k, v in years.items()},
    )
    world = {r.iso3: r for r in assess_type(history, countries, False)}
    grouped = {r.iso3: r for r in assess_type(history, countries, False, groups)}
    assert grouped["D00"].horizons["10y"].p < world["D00"].horizons["10y"].p
    assert grouped["A00"].horizons["1y"].p >= world["A00"].horizons["1y"].p * 0.9


def test_every_scenario_has_a_resolution_source():
    from datetime import date

    from geointel.risk.resolution import SOURCES, scenario_resolution
    from geointel.risk.scenarios import CATALOGUE

    for scenario in CATALOGUE:
        res = scenario_resolution(scenario.key, date(2026, 11, 27))
        assert res["source_ru"] and res["source_en"], scenario.key
        assert res["window"]["1y"]["to"] == "2027-11-27"
        assert scenario.event_ru and scenario.event_en
    assert set(SOURCES) == {s.key for s in CATALOGUE}


def test_every_event_type_has_a_resolution_rule():
    from geointel.risk.taxonomy import EVENT_TYPES

    for spec in EVENT_TYPES:
        assert spec.resolution_ru and spec.resolution_en, spec.key


def test_conflict_onset_probability_gives_at_most_level_3():
    d = country_danger(_country("AZE", {"internal_armed_conflict": _risk(0.28)}))
    assert d["level"] == 3


def test_regional_median_lifts_country_to_4_at_most():
    from geointel.risk.danger import apply_regional

    d = apply_regional(
        {"level": 2},
        {"level_median": 5, "level_max": 5, "max_regions": [], "max_population_share": 0.6},
    )
    assert d["level"] == 4 and d["regional"]["median"] == 5


def test_foreigner_tags_whole_words_and_elevated_crime_health():
    from geointel.risk.danger import foreigner_risks

    plain = {
        "advisory": {
            "summary": "The ministry determines and examines health and crime information "
            "for travellers; petty crime exists as everywhere."
        }
    }
    assert foreigner_risks(plain) == []
    serious = {
        "advisory": {
            "summary": "Violent crime is common. Landmines remain near the border. "
            "A cholera outbreak was reported. Terrorists may attack."
        }
    }
    keys = {x["key"] for x in foreigner_risks(serious)}
    assert keys == {"crime", "mines", "health", "terrorism"}


def test_fighting_abroad_from_deaths_on_home_soil():
    from geointel.risk.danger import fought_abroad, war_level

    assert fought_abroad("USA", None)  # no GED: the fallback list
    assert not fought_abroad("RUS", None)
    assert fought_abroad("RUS", {"RUS": 3.0}) and not fought_abroad("RUS", {"RUS": 400.0})
    assert not fought_abroad("USA", {"USA": 30.0})
    assert war_level("ISR", "interstate", 2, abroad=False) == 4
    assert war_level("ISR", "interstate", 2, abroad=True) == 2


def test_inform_category_not_index_sets_level():
    from geointel.risk.danger import severity_level

    assert severity_level({"score": 4.2, "category": "3"}) == 2  # medium crisis
    assert severity_level({"score": 7.1, "category": "4"}) == 3
    assert severity_level({"score": 9.5, "category": "5"}) == 3
    assert severity_level({"score": 6.5, "category": ""}) == 3  # no category: index ≥ 6
    assert severity_level(None) == 2


def test_interstate_onset_probability_sets_no_level():
    from geointel.risk.danger import country_danger

    country = {
        "iso3": "ARM",
        "risks": {
            "interstate_conflict": {
                "question": "onset_within",
                "active": False,
                "horizons": {"1m": {"p": 0.02}, "1y": {"p": 0.25}},
            }
        },
    }
    assert country_danger(country)["level"] == 1


def test_two_assessments_map_by_higher():
    from geointel.risk import danger

    d = {
        "level": 3,
        "ministry_median": 4,
        "ministries": [{"level": 4, "updated": "2026-10-13"}] * 4,
    }
    out = danger.add_travel(dict(d))
    assert out["travel"]["level"] == 4 and out["map_level"] == 4 and out["map_by"] == "ministries"
    assert out["level"] == 3
    one = danger.add_travel({"level": 2, "ministry_median": 4, "ministries": [{"level": 4}]})
    assert (
        one["travel"]["status"] == "no_data" and one["map_level"] == 2 and one["map_by"] == "model"
    )


def test_digest_scenarios_follow_the_site_rule():
    from geointel.risk.notify import scenario_changes

    def sc(key, p, word, shown=True, number=False):
        return {
            "key": key,
            "title_ru": key,
            "horizons": {"1y": {"p": p}},
            "display": {"shown": shown, "number": number, "horizons": {"1y": {"word_ru": word}}},
        }

    before = {
        "scenarios": [
            sc("a", 0.1, "маловероятно"),
            sc("b", 0.1, "маловероятно", shown=False),
            sc("c", 0.1, "маловероятно", number=True),
        ]
    }
    now = {
        "scenarios": [
            sc("a", 0.2, "возможно"),
            sc("b", 0.4, "возможно", shown=False),
            sc("c", 0.2, "возможно", number=True),
        ]
    }
    lines = scenario_changes(now, before)
    assert any("a: в течение года маловероятно → возможно" in x for x in lines)
    assert not any(x.split()[1].startswith("b") for x in lines)
    assert any("10,0% → 20,0%" in x for x in lines)


def test_unknown_intensity_is_not_minor():
    internal = {"internal_armed_conflict": _risk(0.9, active=True)}
    d = country_danger(_country("NGA", internal))
    driver = [x for x in d["drivers"] if x["risk"] == "internal_armed_conflict"][0]
    assert d["level"] == 3 and driver["intensity"] is None
    assert country_danger(_country("NGA", internal), intensity={"internal": 1})["level"] == 3
