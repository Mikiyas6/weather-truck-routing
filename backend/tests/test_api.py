from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
import pytest
from rest_framework.test import APIClient

from .conftest import open_meteo, osrm, step

CHICAGO, DENVER = {"lat": 41.88, "lon": -87.63}, {"lat": 39.74, "lon": -104.99}
A, B = (41.88, -87.63), (39.74, -104.99)
NORTH = [A, (43.5, -89), (42.5, -103), B]
SOUTH = [A, (38.5, -90), (37.5, -103), B]


def trip(**changes):
    tomorrow = (datetime.now() + timedelta(days=1)).strftime("%Y-%m-%dT08:00")
    return {
        "origin": CHICAGO,
        "destination": DENVER,
        "departure": tomorrow,
        "load_lb": 42000,
        "interval_miles": 25,
        **changes,
    }


def post(url, body):
    return APIClient().post(url, body, format="json")


def windy_in_the_south(request):
    if "route" in request.url.path:
        return osrm(
            [[step(SOUTH, 1000, 16, ref="I 70")]],
            [[step([A, B], 1050, 17, ref="I 80 Expr;US 6")]],
            [[step(NORTH, 1100, 18, ref="I 90")]],
        )
    latitudes = [float(v) for v in request.url.params["latitude"].split(",")]
    places = open_meteo(request).json()
    for place, latitude in zip(places, latitudes, strict=True):
        if latitude < 38.6:
            place["hourly"]["wind_speed_10m"] = [40.0] * len(place["hourly"]["time"])
    return httpx.Response(200, json=places)


def test_plan_recommends_the_safer_route_over_the_faster_one(upstream):
    upstream(windy_in_the_south)
    response = post("/api/plan/", trip())
    assert response.status_code == 200
    data = response.json()
    assert data["recommended"] == 0
    assert [r["name"] for r in data["routes"]] == ["via I-80", "via I-90", "via I-70"]
    risky = data["routes"][2]
    assert risky["worst"] == "severe"  # 40 mph is High, raised by a 42,000 lb load.
    assert any(c["load_rule"] for c in risky["checkpoints"])
    assert data["explanation"].endswith("1 h faster.")


def test_plan_times_are_local_to_each_place(upstream):
    upstream(windy_in_the_south)
    data = post("/api/plan/", trip()).json()
    assert data["departure"]["local"].endswith("T08:00")
    assert data["departure"]["zone"] in ("CST", "CDT")
    # 17 hours after 8 am Central is 1 am Central, which is midnight in Denver.
    assert data["routes"][0]["arrival"]["local"].endswith("T00:00")
    assert data["routes"][0]["arrival"]["zone"] in ("MST", "MDT")


def test_sections_join_up_and_checkpoints_cover_the_route(upstream):
    upstream(windy_in_the_south)
    for route in post("/api/plan/", trip()).json()["routes"]:
        sections = route["sections"]
        for before, after in zip(sections, sections[1:], strict=False):
            assert before["coordinates"][-1] == after["coordinates"][0]
            assert before["risk"] != after["risk"]
        assert sum(route["miles_by_risk"].values()) == pytest.approx(route["miles"], abs=0.3)
        assert route["checkpoints"][-1]["mile"] == route["miles"]


def test_the_cost_of_the_safer_route_is_explained(upstream):
    upstream(windy_in_the_south)
    data = post("/api/plan/", trip()).json()
    assert data["trade_off"].startswith("It takes 1 h longer than the fastest route (I-70),")
    assert "Severe miles" in data["trade_off"]


def test_waiting_is_suggested_when_the_wind_drops_later(upstream):
    leaving = datetime.now(UTC).replace(minute=0, second=0, microsecond=0) + timedelta(days=1)
    calm_from = leaving.timestamp() + 5 * 3600

    def storm(request):
        if "route" in request.url.path:
            return osrm([[step([A, B], 1000, 16)]])
        return open_meteo(request, wind_speed_10m=lambda t: 60 if t < calm_from else 5)

    upstream(storm)
    local = leaving.astimezone(ZoneInfo("America/Chicago")).strftime("%Y-%m-%dT%H:%M")
    data = post("/api/plan/", trip(departure=local)).json()
    assert data["recommended"] is None
    safer = data["safer_departure"]
    assert safer["hours"] == 5
    assert safer["gain"] == "avoids all High, Severe and No Travel miles"

    # The promise has to hold when the driver takes the advice.
    later = post("/api/plan/", trip(departure=safer["departure"]["local"])).json()
    assert later["recommended"] == 0
    assert later["safer_departure"] is None


@pytest.mark.parametrize(
    ("departure", "host", "past"),
    [
        ("2025-12-17T04:00", "historical-forecast-api.open-meteo.com", True),
        (None, "api.open-meteo.com", False),
    ],
)
def test_past_trips_use_the_archive(upstream, departure, host, past):
    hosts = set()

    def record(request):
        if "route" not in request.url.path:
            hosts.add(request.url.host)
        return windy_in_the_south(request)

    upstream(record)
    data = post("/api/plan/", trip(**({"departure": departure} if departure else {}))).json()
    assert data["past"] is past
    assert hosts == {host}


def test_nothing_is_recommended_when_every_route_is_closed(upstream):
    def storm(request):
        if "route" in request.url.path:
            return windy_in_the_south(request)
        return open_meteo(request, wind_speed_10m=60)

    upstream(storm)
    data = post("/api/plan/", trip()).json()
    assert data["recommended"] is None
    assert all(route["closed"] for route in data["routes"])


@pytest.mark.parametrize(
    "changes",
    [
        {"load_lb": -1},
        {"load_lb": 90_000},
        {"interval_miles": 30},
        {"departure": "2027-02-30T08:00"},
        {"departure": "soon"},
        {"origin": {"lat": 51.5, "lon": -0.1}},
        {"destination": None},
    ],
)
def test_bad_input_is_rejected(changes):
    assert post("/api/plan/", trip(**changes)).status_code == 400


@pytest.mark.parametrize(
    ("changes", "message"),
    [
        ({"departure": "2020-01-01T08:00"}, "from January 2022"),
        ({"departure": "2099-01-01T08:00"}, "only reach"),
        ({"destination": CHICAGO}, "less than a mile"),
    ],
)
def test_impossible_trips_are_explained(changes, message):
    response = post("/api/plan/", trip(**changes))
    assert response.status_code == 422
    assert message in response.json()["detail"]


def test_a_service_that_is_down_is_a_502_with_a_plain_message(upstream):
    upstream(lambda r: httpx.Response(503))
    response = post("/api/plan/", trip())
    assert response.status_code == 502
    assert response.json()["detail"].startswith("The routing service is not answering")


def test_heatmap_accepts_the_corridor_from_the_plan(upstream):
    upstream(windy_in_the_south)
    plan = post("/api/plan/", trip()).json()
    response = post(
        "/api/heatmap/",
        {
            "departure_utc": plan["departure"]["utc"],
            "load_lb": plan["load_lb"],
            "corridor": plan["corridor"],
        },
    )
    assert response.status_code == 200
    assert len(response.json()["layers"]["risk"]) == len(plan["corridor"]["cells"])


def test_short_place_search_does_not_call_the_service():
    assert APIClient().get("/api/places/?q=c").json() == {"results": []}
