from geointel.risk.snapshot import mark_grouped


def _c(iso3, p, question="onset_within"):
    return {
        "iso3": iso3,
        "risks": {"coup_attempt": {"question": question, "horizons": {"1y": {"p": p}}}},
    }


def test_grouped_display_marks_background_and_elevated():
    snap = {
        "countries": [
            _c("A", 0.01),
            _c("B", 0.01),
            _c("C", 0.01),
            _c("D", 0.07),
            _c("E", 0.5, "active_at_end"),
        ]
    }
    mark_grouped(snap, ("coup_attempt",))
    by = {c["iso3"]: c["risks"]["coup_attempt"].get("display") for c in snap["countries"]}
    assert by["A"]["group"] == "background" and by["D"]["group"] == "elevated"
    assert by["E"] is None


def test_tsunami_month_uses_cluster_factor():
    from geointel.risk.snapshot import apply_cluster, cluster_factor

    events = [
        {"hazard": "TS", "source": "ncei", "year": 2001, "month": m, "countries": ["JPN"]}
        for m in (3, 4, 9)
    ] + [{"hazard": "TS", "source": "ncei", "year": 2005, "month": 1, "countries": ["JPN"]}]
    k = cluster_factor(events, "TS", ("ncei",))
    assert k == 2.0
    snap = {
        "countries": [
            {
                "risks": {
                    "tsunami": {
                        "horizons": {
                            "1y": {"p": 0.12, "low": 0.05, "high": 0.2},
                            "1m": {"p": 0.0, "low": 0, "high": 0},
                        }
                    }
                }
            }
        ]
    }
    apply_cluster(snap, "tsunami", k)
    one = snap["countries"][0]["risks"]["tsunami"]["horizons"]["1m"]["p"]
    assert abs(one - (1 - 0.88 ** (2 / 12))) < 1e-3
