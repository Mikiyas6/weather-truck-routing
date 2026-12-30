from planner.services.departure import find_safer_delay
from planner.services.recommend import score_route
from planner.services.risk import Risk


def route(**miles):
    return score_route([(length, Risk[name.upper()]) for name, length in miles.items()], 3600)


def find(now, later, max_hours=24):
    """`later` is the score after each number of hours. Hours that are not listed match `now`."""
    return find_safer_delay(now, lambda hours: later.get(hours, now), max_hours)


def test_a_trip_without_danger_does_not_look_for_a_later_start():
    def refuse(hours):
        raise AssertionError("Not needed")

    assert find_safer_delay(route(low=90, moderate=10), refuse, 24) is None


def test_the_shortest_wait_wins_among_equally_safe_ones():
    calm = route(low=100)
    delay = find(route(severe=20), {3: route(high=20), 6: calm, 9: calm})
    assert (delay.hours, delay.gain) == (6, "avoids all High, Severe and No Travel miles")


def test_nothing_is_suggested_when_waiting_does_not_help():
    assert find(route(severe=20), {5: route(severe=30)}) is None


def test_a_wait_past_the_end_of_the_forecast_is_not_offered():
    assert find(route(severe=20), {5: route(low=1)}, max_hours=4) is None
    assert find(route(severe=20), {}, max_hours=0) is None


def test_the_gain_names_what_changes():
    assert "from 40 to 10" in find(route(severe=40), {2: route(severe=10)}).gain
    assert "opens a route" in find(route(no_travel=5), {2: route(severe=10)}).gain
