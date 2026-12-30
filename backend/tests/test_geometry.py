import math

import pytest

from planner.services.geometry import (
    Path,
    decode_polyline,
    haversine_miles,
    make_checkpoints,
    offset_midpoint,
    simplify,
)


def straight_path(miles, mph=50):
    points = [(40.0, -100 + i * 0.1) for i in range(11)]
    totals = [miles * i / 10 for i in range(11)]
    return Path(points, totals, [m / mph * 3600 for m in totals])


def test_haversine_matches_a_known_distance():
    chicago, denver = (41.8781, -87.6298), (39.7392, -104.9903)
    assert haversine_miles(chicago, denver) == pytest.approx(919, abs=3)


def test_decode_polyline_matches_the_published_example():
    assert decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@") == [
        (38.5, -120.2), (40.7, -120.95), (43.252, -126.453),
    ]  # fmt: skip


@pytest.mark.parametrize("interval", [10, 25, 50])
def test_checkpoints_are_evenly_spaced_and_cover_the_route(interval):
    path = straight_path(237)
    checkpoints = make_checkpoints(path, interval)
    assert checkpoints[0].mile == 0
    assert checkpoints[-1].mile == 237
    gaps = [b.mile - a.mile for a, b in zip(checkpoints, checkpoints[1:], strict=False)]
    assert all(gap == pytest.approx(interval) for gap in gaps[:-1])
    assert 0 < gaps[-1] <= interval
    assert sum(c.covers_miles for c in checkpoints) == pytest.approx(237)


def test_exact_multiple_has_no_duplicate_end():
    assert [c.mile for c in make_checkpoints(straight_path(100), 25)] == [0, 25, 50, 75, 100]


def test_short_trip_still_has_start_and_end():
    assert [c.mile for c in make_checkpoints(straight_path(4), 50)] == [0, 4]


def test_arrival_time_follows_the_speed_of_each_stretch():
    path = Path([(40, -100), (40, -99), (40, -98)], [0, 50, 100], [0, 3600, 3600 * 3])
    assert [c.seconds for c in make_checkpoints(path, 25)] == [0, 1800, 3600, 7200, 10800]


def test_offset_midpoint_moves_sideways_by_the_fraction():
    a, b = (40.0, -100.0), (40.0, -90.0)
    up, down = offset_midpoint(a, b, 0.2), offset_midpoint(a, b, -0.2)
    assert up[0] > 40 > down[0]
    assert up[1] == pytest.approx(-95)
    assert haversine_miles((40, -95), up) == pytest.approx(0.2 * haversine_miles(a, b), rel=0.02)


def test_simplify_keeps_corners_and_drops_straight_points():
    points = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2)]
    assert simplify(points, 0.01) == [0, 2, 4]
    assert math.isclose(points[2][1], 2)
