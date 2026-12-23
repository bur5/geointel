from geointel.risk import backtest_danger as bd


def _group(rows, iso3, year, index):
    return [r for r in rows if r["iso3"] == iso3 and r["year"] == year][index]


def test_fresh_fighting_uses_only_what_was_known():
    # 30 deaths in March 2010: known from May (two months later), in the yearly release from
    # July 2011 on.
    monthly = {"AAA": {(2010, 3): 30.0}}
    rows = bd._fresh_rows(monthly, {"AAA": None}, 2009, 2012)
    assert _group(rows, "AAA", 2010, 3)["group"] == "quiet"  # April 2010
    assert _group(rows, "AAA", 2010, 4)["group"] == "fresh"  # May 2010
    assert _group(rows, "AAA", 2011, 3)["group"] == "fresh"  # April 2011: last known month 02.11
    assert _group(rows, "AAA", 2011, 4)["group"] == "quiet"  # March 2010 left the 12 months
    assert _group(rows, "AAA", 2011, 6)["group"] == "known_minor"  # July 2011: release of 2010
    # Truth: the 12 months from the start of the month.
    assert _group(rows, "AAA", 2009, 2)["y"] == 0  # March 2009 .. February 2010
    assert _group(rows, "AAA", 2009, 3)["y"] == 1  # April 2009 .. March 2010
    assert _group(rows, "AAA", 2010, 3)["y"] == 0


def test_fresh_fighting_decision():
    monthly, countries = {}, {}
    for i in range(40):
        iso3 = f"Q{i:02d}"
        countries[iso3] = None
        monthly[iso3] = {}
    for i in range(12):  # conflicts that start in January 2005 and go on for three years
        monthly[f"Q{i:02d}"] = {(y, m): 10.0 for y in (2005, 2006, 2007) for m in range(1, 13)}
    out = bd.check_fresh_fighting(monthly, countries, {"tuning": (2000, 2015)})
    assert out["adopted"] and out["tuning"]["fresh"]["rate"] > out["tuning"]["quiet"]["rate"]
    empty = bd.check_fresh_fighting({}, countries, {"tuning": (2000, 2015)})
    assert not empty["adopted"]
