"""Events that come in series: after one strike the next is likelier in the coming weeks.

The monthly hazard is μ + Σ α·β^(age - 1) over the event-months of the last 24 months: a constant
part and a push from every recent event that fades with time (a discrete Hawkes process). The
yearly probability of a scenario is not changed here; only its split over the twelve months is.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping

WINDOW = 24  # months of past events that count


def decay_hazards(
    ages: Iterable[int], params: Mapping[str, float], months: int = 12
) -> list[float]:
    """Hazard of each coming month if no new event happens. ``ages``: how many months ago the
    past event-months were (1 = the last one)."""
    push = params["alpha"] * sum(params["beta"] ** (a - 1) for a in ages)
    return [params["mu"] + push * params["beta"] ** m for m in range(months)]


def first_month_share(hazards: list[float]) -> float:
    """The first month's part of the year's hazard (the even split gives 1/12)."""
    return hazards[0] / sum(hazards)
