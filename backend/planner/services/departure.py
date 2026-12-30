"""Looks for a later departure that misses the bad weather. Pure functions, no I/O."""

from collections.abc import Callable
from dataclasses import dataclass

from .recommend import RouteScore
from .risk import Risk

MAX_DELAY_HOURS = 24


@dataclass(frozen=True)
class SaferDelay:
    hours: int
    gain: str


def find_safer_delay(
    now: RouteScore, best_after: Callable[[int], RouteScore], max_hours: int
) -> SaferDelay | None:
    """The shortest wait that gives the least dangerous trip, or None if waiting does not help.

    `best_after(hours)` scores the best route when leaving that many hours later.
    """
    if not any(now.danger):
        return None
    later = {hours: best_after(hours) for hours in range(1, max_hours + 1)}
    hours = min(later, key=lambda h: (later[h].danger, h), default=None)
    if hours is None or later[hours].danger >= now.danger:
        return None
    return SaferDelay(hours, _gain(now, later[hours]))


def _gain(now: RouteScore, later: RouteScore) -> str:
    if not any(later.danger):
        return "avoids all High, Severe and No Travel miles"
    if now.is_closed and not later.is_closed:
        return "opens a route without No Travel conditions"
    for risk, label in (
        (Risk.NO_TRAVEL, "No Travel"),
        (Risk.SEVERE, "Severe"),
        (Risk.HIGH, "High"),
    ):
        before, after = round(now.miles_by_risk[risk]), round(later.miles_by_risk[risk])
        if before != after:
            return f"cuts {label} miles from {before} to {after}"
    return "shortens the dangerous stretch"
