import math
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from planner.services import corridor, geocoding, routing, weather
from planner.services.errors import PlannerError, UpstreamError
from planner.services.geometry import Path, haversine_miles
from planner.services.risk import Weather, assess, severity

from .conftest import open_meteo, osrm, step

START = datetime(2027, 1, 5, 14, 20, tzinfo=UTC)


def line(points, mph=60):
    miles = [0.0]
    for a, b in zip(points, points[1:], strict=False):
        miles.append(miles[-1] + haversine_miles(a, b))
    return Path(points, miles, [m / mph * 3600 for m in miles])


# Weather


def test_wind_is_interpolated_and_rain_uses_the_hour_that_contains_the_moment():
    forecast = weather.Forecast(0, [10, 20, 30], [15, 25, 35], [0.1, 0.2, 0.3], [0, 1, 2])
    result = forecast.at(1.5 * 3600)
    assert (result.wind_mph, result.gust_mph) == (25, 30)
    assert (result.rain_in_hr, result.snow_in_hr) == (0.3, 2)


def test_time_outside_the_forecast_is_an_error():
    with pytest.raises(PlannerError):
        weather.Forecast(0, [1, 1], [1, 1], [0, 0], [0, 0]).at(3 * 3600)


def test_fetch_adds_showers_to_rain(upstream):
    upstream(lambda r: open_meteo(r, rain=0.1, showers=0.2, wind_speed_10m=12, snowfall=0.4))
    [forecast] = weather.fetch([(40, -100)], START, START + timedelta(hours=3))
    result = forecast.at(START.timestamp())
    assert result.rain_in_hr == pytest.approx(0.3)
    assert (result.wind_mph, result.snow_in_hr) == (12, 0.4)


def test_nearby_points_share_a_forecast_and_the_cache_is_reused(upstream):
    asked = []

    def handler(request):
        asked.append(len(request.url.params["latitude"].split(",")))
        return open_meteo(request)

    upstream(handler)
    points = [(40.0, -100.0), (40.001, -100.001), (41.0, -100.0)]
    assert len(weather.fetch(points, START, START + timedelta(hours=3))) == 3
    weather.fetch(points, START, START + timedelta(hours=3))
    assert asked == [2]


def test_gaps_in_the_forecast_never_pass_as_calm_weather(upstream):
    upstream(lambda r: open_meteo(r, wind_speed_10m=None))
    with pytest.raises(UpstreamError):
        weather.fetch([(40, -100)], START, START + timedelta(hours=3))


def test_request_limit_is_reported(upstream):
    calls = []
    upstream(lambda r: calls.append(1) or httpx.Response(429, json={}))
    with pytest.raises(UpstreamError, match="limit"):
        weather.fetch([(40, -100)], START, START + timedelta(hours=3))
    assert len(calls) == 3


# Heatmap


@pytest.mark.parametrize("load", [20_000, 35_000, 45_000])
def test_heatmap_severity_agrees_with_the_checkpoint_level(load):
    for wind in range(0, 70):
        for rain in (0, 0.09, 0.1, 0.3, 0.7, 1.0, 1.2):
            for snow in (0, 0.5, 1.5, 3.0, 3.5):
                conditions = Weather(wind, wind, rain, snow)
                level = assess(conditions, load).risk
                assert math.floor(severity(conditions, load)) == level


@pytest.mark.parametrize("latitude", [40, 40.05, 40.13, 40.2, 40.3])
def test_corridor_surrounds_the_route_and_stays_small(latitude):
    path = line([(latitude, -100 + i * 0.1) for i in range(101)])
    grid = corridor.build([path])
    assert len(grid.cells) <= corridor.MAX_CELLS
    rows = [lat for lat, _ in grid.points]
    assert min(rows) < latitude < max(rows)


def test_two_new_trips_fit_in_the_weather_limit():
    assert 2 * (weather.MAX_CELLS + corridor.MAX_CELLS) <= 600


def test_heatmap_has_a_value_for_hours_0_to_48(upstream):
    upstream(lambda r: open_meteo(r, wind_speed_10m=40))
    departure = datetime.now(UTC) + timedelta(hours=5)
    result = corridor.heatmap(corridor.Corridor(0.5, [(80, -200), (81, -200)]), departure, 45_000)
    assert [len(cell) for cell in result["layers"]["wind"]] == [49, 49]
    assert result["layers"]["risk"][0][0] == 3.5  # High wind, raised to Severe by the load.


# Routing

A, B = (40.0, -100.0), (40.0, -95.0)
TOP = [(40, -100), (41, -99.9), (41, -95.1), (40, -95)]
LOW = [(40, -100), (39, -99.9), (39, -95.1), (40, -95)]


def test_direct_alternatives_are_used_first(upstream):
    calls = []
    flat = [A, (40.0, -97.5), B]
    upstream(
        lambda r: (
            calls.append(1)
            or osrm([[step(flat, 260, 4)]], [[step(TOP, 380, 5.5)]], [[step(LOW, 380, 5.6)]])
        )
    )
    assert len(routing.find_routes(A, B)) == 3
    assert len(calls) == 1


def test_missing_options_are_found_through_side_points(upstream):
    def handler(request):
        stops = request.url.path.rsplit("/", 1)[1].split(";")
        if len(stops) == 2:
            return osrm([[step([A, B], 260, 4)]])
        north = float(stops[1].split(",")[1]) > 40
        points = TOP if north else LOW
        return osrm([[step(points[:2], 90, 1.3)], [step(points[1:], 290, 4)]])

    upstream(handler)
    routes = routing.find_routes(A, B)
    assert len(routes) == 3
    assert routes[0].name == "via I-80"


def test_near_copies_and_long_detours_are_not_offered(upstream):
    copy = [A, (40.004, -97.5), B]
    upstream(
        lambda r: osrm([[step([A, B], 260, 4)]], [[step(copy, 261, 4.1)]], [[step(TOP, 900, 14)]])
    )
    assert len(routing.find_routes(A, B)) == 1


def test_a_longer_detour_is_accepted_only_when_nothing_better_exists(upstream):
    def handler(request):
        stops = request.url.path.rsplit("/", 1)[1].split(";")
        if len(stops) == 2:
            return osrm([[step([A, B], 260, 4)]])
        north = float(stops[1].split(",")[1]) > 40
        return osrm([[step(TOP if north else LOW, 400, 6.8 if north else 7.5)]])

    upstream(handler)
    hours = [route.path.duration_seconds / 3600 for route in routing.find_routes(A, B)]
    assert hours == pytest.approx([4, 6.8])  # 1.7 times the fastest is allowed, 1.9 is not.


def test_no_route_is_a_clear_error(upstream):
    upstream(lambda r: httpx.Response(400, json={"code": "NoRoute"}))
    with pytest.raises(PlannerError, match="No road route"):
        routing.find_routes(A, B)


def test_detour_to_a_side_point_is_cut_out():
    # East along a road, 5 miles north to touch the side point, back, and on east.
    north = [(40 + i * 0.01, -99) for i in range(8)]
    points = [(40, -100), (40, -99.5), *north, *north[-2::-1], (40, -98.5), (40, -98)]
    path = line(points)
    clean = routing.remove_detour(path, points.index(north[-1]))
    direct = haversine_miles((40, -100), (40, -98))
    assert clean.length_miles == pytest.approx(direct, abs=0.3)
    assert clean.miles == sorted(clean.miles)
    assert clean.seconds == sorted(clean.seconds)


def test_detour_that_returns_by_another_road_is_cut_out():
    # Up to the side point on one road and back on another, a mile apart, to the same junction.
    junction = (40, -99)
    loop = [(40.05, -99), (40.1, -99), (40.1, -98.98), (40.05, -98.98), (40.01, -98.98)]
    points = [(40, -100), junction, *loop, junction, (40, -98)]
    clean = routing.remove_detour(line(points), points.index((40.1, -99)))
    assert clean.length_miles == pytest.approx(haversine_miles((40, -100), (40, -98)), abs=0.4)


def test_a_route_that_passes_through_the_side_point_is_unchanged():
    path = line(TOP)
    assert routing.remove_detour(path, 1).length_miles == pytest.approx(path.length_miles)


# Place search


def test_place_labels_are_readable_unique_and_in_the_us(upstream):
    def place(**info):
        return {"properties": info, "geometry": {"coordinates": [-87.6, 41.8]}}

    features = [
        place(name="Chicago", state="Illinois", countrycode="US"),
        place(name="Chicago", state="Illinois", countrycode="US"),
        place(housenumber="1", street="Main St", city="Gary", state="Indiana", countrycode="US"),
        place(name="Windsor", state="Ontario", countrycode="CA"),
    ]
    upstream(lambda r: httpx.Response(200, json={"features": features}))
    assert [p["label"] for p in geocoding.search("chi")] == [
        "Chicago, Illinois",
        "1 Main St, Gary, Indiana",
    ]
