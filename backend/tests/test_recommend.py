import pytest

from planner.services.recommend import explain, rank, score_route, trade_off
from planner.services.risk import Risk


def route(hours, **miles):
    segments = [(length, Risk[name.upper()]) for name, length in miles.items()]
    return score_route(segments, hours * 3600)


def test_average_risk_is_weighted_by_miles():
    score = route(1, low=75, high=25)
    assert score.average_risk == pytest.approx(0.5)


def test_fewest_severe_miles_beats_everything_below_it():
    slow_but_safe = route(20, low=100, high=400)
    fast_but_severe = route(5, low=499, severe=1)
    assert rank([fast_but_severe, slow_but_safe]) == [1, 0]


def test_high_miles_break_a_severe_tie():
    assert rank([route(5, low=80, high=20, severe=10), route(9, low=95, high=5, severe=10)])[0] == 1


def test_average_risk_breaks_a_high_tie():
    assert rank([route(5, low=50, moderate=50), route(9, low=90, moderate=10)])[0] == 1


def test_travel_time_breaks_a_full_tie():
    assert rank([route(9, low=120), route(8, low=100)]) == [1, 0]


def test_no_travel_always_loses():
    closed = route(5, low=500, no_travel=1)
    awful = route(9, severe=500)
    assert rank([closed, awful]) == [1, 0]


def test_a_fraction_of_a_no_travel_mile_still_closes_a_route():
    assert rank([route(5, low=500, no_travel=0.3), route(9, severe=500)]) == [1, 0]


@pytest.mark.parametrize(
    ("best", "other", "expected"),
    [
        (route(5, low=100), route(4, low=90, severe=10), "Fewest severe miles: 0 against 10"),
        (route(5, low=100), route(4, low=90, high=10), "Fewest high-risk miles: 0 against 10"),
        (
            route(5, low=100),
            route(4, low=50, moderate=50),
            "average risk: 0.00 against 0.50",
        ),
        (route(4, low=100), route(5, low=100), "1 h faster"),
        (route(9, severe=100), route(4, no_travel=10), "only route without No Travel"),
        (route(9, no_travel=100), route(9, no_travel=100), "Every route has No Travel"),
    ],
)
def test_explanation_names_the_deciding_rule(best, other, expected):
    assert expected in explain(best, [other])


@pytest.mark.parametrize(
    ("best", "fastest", "expected"),
    [
        (route(5, low=100), route(5, low=100), ""),
        (route(9, no_travel=5), route(5, no_travel=50), ""),
        (route(6, low=9), route(5, moderate=9), "It takes 1 h longer than the fastest route (X)."),
        (
            route(6.5, low=100),
            route(5, no_travel=10, severe=60, high=30),
            "It takes 1 h 30 min longer than the fastest route (X), "
            "which has 10 No Travel miles and 60 Severe miles.",
        ),
    ],
)
def test_trade_off_says_what_the_safer_route_costs(best, fastest, expected):
    assert trade_off(best, fastest, "X") == expected
