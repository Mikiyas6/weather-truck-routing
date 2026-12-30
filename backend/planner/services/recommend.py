"""Ranks routes in the order the brief asks for. Pure functions, no I/O."""

from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from .risk import Risk


@dataclass(frozen=True)
class RouteScore:
    miles_by_risk: dict[Risk, float]
    average_risk: float
    travel_seconds: float

    @property
    def is_closed(self) -> bool:
        """True when any part of the route is No Travel, so it can't be driven as planned."""
        return self.miles_by_risk[Risk.NO_TRAVEL] > 0

    @property
    def danger(self) -> tuple:
        """The miles a driver would wait to avoid. All zero when nothing is worse than Moderate."""
        return (
            self.is_closed,
            round(self.miles_by_risk[Risk.NO_TRAVEL]),
            round(self.miles_by_risk[Risk.SEVERE]),
            round(self.miles_by_risk[Risk.HIGH]),
        )

    @property
    def sort_key(self) -> tuple:
        # Rounded so that a difference nobody would notice can't decide a comparison
        # and hide a real difference further down the list.
        return (
            round(self.miles_by_risk[Risk.NO_TRAVEL]),
            round(self.miles_by_risk[Risk.SEVERE]),
            round(self.miles_by_risk[Risk.HIGH]),
            round(self.average_risk, 2),
            self.travel_seconds,
        )


def score_route(segments: Iterable[tuple[float, Risk]], travel_seconds: float) -> RouteScore:
    """Each segment is the stretch of road one checkpoint stands for: (miles, risk)."""
    miles = dict.fromkeys(Risk, 0.0)
    for length, risk in segments:
        miles[risk] += length
    total = sum(miles.values())
    average = sum(risk * length for risk, length in miles.items()) / total if total else 0.0
    return RouteScore(miles, average, travel_seconds)


def rank(scores: Sequence[RouteScore]) -> list[int]:
    """Indexes from best to worst. Routes with No Travel miles always come last."""
    return sorted(range(len(scores)), key=lambda i: (scores[i].is_closed, *scores[i].sort_key))


def explain(best: RouteScore, others: Sequence[RouteScore]) -> str:
    """One sentence saying which rule decided the recommendation."""
    if best.is_closed:
        return "Every route has No Travel conditions at the time you would be there."
    rivals = [score for score in others if not score.is_closed]
    if not rivals:
        if others:
            return "It is the only route without No Travel conditions."
        return "It is the only route found."
    runner_up = min(rivals, key=lambda score: score.sort_key)
    _, severe, high, average, seconds = best.sort_key
    _, severe2, high2, average2, seconds2 = runner_up.sort_key
    if severe != severe2:
        return f"Fewest severe miles: {severe} against {severe2} on the next best route."
    if high != high2:
        return f"Fewest high-risk miles: {high} against {high2} on the next best route."
    if average != average2:
        return f"Lowest average risk: {average:.2f} against {average2:.2f} on the next best route."
    gain = seconds2 - seconds
    if round(gain / 60) == 0:
        return "Weather risk and travel time match the next best route."
    return f"Weather risk is the same as the next best route, and it is {_duration(gain)} faster."


def trade_off(best: RouteScore, fastest: RouteScore, fastest_name: str) -> str:
    """What the recommendation costs in time, and what the fastest route would have meant."""
    extra = best.travel_seconds - fastest.travel_seconds
    if best.is_closed or round(extra / 60) <= 0:
        return ""
    text = f"It takes {_duration(extra)} longer than the fastest route ({fastest_name})"
    dangers = [
        f"{max(round(fastest.miles_by_risk[risk]), 1)} {label} miles"
        for risk, label in (
            (Risk.NO_TRAVEL, "No Travel"),
            (Risk.SEVERE, "Severe"),
            (Risk.HIGH, "High"),
        )
        if fastest.miles_by_risk[risk] > 0
    ]
    return f"{text}, which has {' and '.join(dangers[:2])}." if dangers else f"{text}."


def _duration(seconds: float) -> str:
    hours, minutes = divmod(round(seconds / 60), 60)
    return " ".join(f"{n} {unit}" for n, unit in ((hours, "h"), (minutes, "min")) if n)
