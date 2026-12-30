"""Puts routing, weather, risk and ranking together into one trip plan."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import tzfpy

from . import corridor, routing, weather
from .departure import MAX_DELAY_HOURS, find_safer_delay
from .errors import PlannerError
from .geometry import Checkpoint, Path, Point, haversine_miles, make_checkpoints, simplify
from .recommend import RouteScore, explain, rank, score_route, trade_off
from .risk import Assessment, Risk, Weather, assess
from .weather import Forecast


@dataclass(frozen=True)
class Trip:
    origin: Point
    destination: Point
    departure: datetime  # Naive: the wall clock at the origin.
    load_lb: float
    interval_miles: int


@dataclass(frozen=True)
class Stop:
    checkpoint: Checkpoint
    arrival: datetime
    weather: Weather
    result: Assessment


def zone_at(point: Point) -> ZoneInfo:
    return ZoneInfo(tzfpy.get_tz(point[1], point[0]) or "UTC")


def plan(trip: Trip) -> dict:
    if haversine_miles(trip.origin, trip.destination) < 1:
        raise PlannerError("The origin and destination are less than a mile apart.")
    departure = trip.departure.replace(tzinfo=zone_at(trip.origin)).astimezone(UTC)
    weather.check_range(departure, departure)

    routes = routing.find_routes(trip.origin, trip.destination)
    longest = max(route.path.duration_seconds for route in routes)
    weather.check_range(departure, departure + timedelta(seconds=longest))

    checkpoints = [make_checkpoints(route.path, trip.interval_miles) for route in routes]
    forecasts, forecast_end = _fetch_forecasts(checkpoints, departure, longest)

    def drive(leaving: datetime) -> tuple[list[list[Stop]], list[RouteScore]]:
        """Every route as it would be when leaving at this time."""
        stops = [
            _make_stops(*pair, leaving, trip.load_lb)
            for pair in zip(checkpoints, forecasts, strict=True)
        ]
        return stops, [
            _score(route, route_stops) for route, route_stops in zip(routes, stops, strict=True)
        ]

    stops, scores = drive(departure)
    order = rank(scores)
    best = scores[order[0]]
    fastest = min(range(len(routes)), key=lambda i: scores[i].travel_seconds)
    last_departure = forecast_end - timedelta(seconds=longest)
    delay = find_safer_delay(
        best,
        lambda hours: _best(drive(departure + timedelta(hours=hours))[1]),
        min(MAX_DELAY_HOURS, int((last_departure - departure) / timedelta(hours=1))),
    )
    grid = corridor.build([route.path for route in routes])
    return {
        "departure": _moment(departure, trip.origin),
        "load_lb": trip.load_lb,
        "interval_miles": trip.interval_miles,
        "recommended": None if best.is_closed else 0,
        "past": weather.is_past(departure),
        "explanation": explain(best, [scores[i] for i in order[1:]]),
        "trade_off": trade_off(best, scores[fastest], routes[fastest].name.removeprefix("via ")),
        "safer_departure": delay
        and {
            "hours": delay.hours,
            "departure": _moment(departure + timedelta(hours=delay.hours), trip.origin),
            "gain": delay.gain,
        },
        "routes": [
            _route_json(routes[i], stops[i], scores[i], departure, trip.destination) for i in order
        ],
        "corridor": {"step": grid.step, "cells": grid.cells},
    }


def _fetch_forecasts(
    checkpoints: list[list[Checkpoint]], departure: datetime, longest: float
) -> tuple[list[list[Forecast]], datetime]:
    """A forecast for every checkpoint of every route, and the time they all reach.

    They cover the trip and a later departure, because the driver may do better to wait.
    """
    horizon = datetime.now(UTC) + timedelta(days=weather.FORECAST_DAYS)
    arrival = departure + timedelta(seconds=longest)
    end = max(min(arrival + timedelta(hours=MAX_DELAY_HOURS), horizon), arrival)
    points = [checkpoint.point for route in checkpoints for checkpoint in route]
    found = iter(weather.fetch(points, departure, end))
    return [[next(found) for _ in route] for route in checkpoints], end


def _make_stops(
    checkpoints: list[Checkpoint], forecasts: list[Forecast], departure: datetime, load_lb: float
) -> list[Stop]:
    stops = []
    for checkpoint, forecast in zip(checkpoints, forecasts, strict=True):
        arrival = departure + timedelta(seconds=checkpoint.seconds)
        conditions = forecast.at(arrival.timestamp())
        stops.append(Stop(checkpoint, arrival, conditions, assess(conditions, load_lb)))
    return stops


def _score(route: routing.Route, stops: list[Stop]) -> RouteScore:
    segments = ((stop.checkpoint.covers_miles, stop.result.risk) for stop in stops)
    return score_route(segments, route.path.duration_seconds)


def _best(scores: list[RouteScore]) -> RouteScore:
    return scores[rank(scores)[0]]


def _route_json(
    route: routing.Route,
    stops: list[Stop],
    score: RouteScore,
    departure: datetime,
    destination: Point,
) -> dict:
    path = route.path
    arrival = departure + timedelta(seconds=path.duration_seconds)
    return {
        "name": route.name,
        "miles": round(path.length_miles, 1),
        "minutes": round(path.duration_seconds / 60),
        "arrival": _moment(arrival, destination),
        "closed": score.is_closed,
        "average_risk": round(score.average_risk, 2),
        "worst": max(stop.result.risk for stop in stops).key,
        "miles_by_risk": {risk.key: round(score.miles_by_risk[risk], 1) for risk in Risk},
        "sections": _sections(path, stops),
        "checkpoints": [_stop_json(stop) for stop in stops],
    }


def _stop_json(stop: Stop) -> dict:
    result, conditions = stop.result, stop.weather
    lat, lon = stop.checkpoint.point
    return {
        "mile": round(stop.checkpoint.mile, 1),
        "lat": round(lat, 5),
        "lon": round(lon, 5),
        "arrival": _moment(stop.arrival, stop.checkpoint.point),
        "risk": result.risk.key,
        "causes": result.causes,
        "load_rule": result.load_rule,
        "wind_mph": round(conditions.wind_mph, 1),
        "gust_mph": round(conditions.gust_mph, 1),
        "rain_in_hr": round(conditions.rain_in_hr, 3),
        "snow_in_hr": round(conditions.snow_in_hr, 2),
    }


def _sections(path: Path, stops: list[Stop]) -> list[dict]:
    """The route line cut where the risk level changes, with fewer points for the browser."""
    keep = set(simplify(path.points, max(0.02, path.length_miles / 40_000)))
    sections: list[dict] = []
    index = 0
    for stop in stops:
        start, end = stop.checkpoint.covers_from, stop.checkpoint.covers_to
        line = [path.at(start)[0]]
        while index < len(path.miles) and path.miles[index] <= end:
            if index in keep and path.miles[index] > start:
                line.append(path.points[index])
            index += 1
        line.append(path.at(end)[0])
        coordinates = [[round(lon, 5), round(lat, 5)] for lat, lon in line]
        if sections and sections[-1]["risk"] == stop.result.risk.key:
            sections[-1]["coordinates"] += coordinates[1:]
        else:
            sections.append({"risk": stop.result.risk.key, "coordinates": coordinates})
    return sections


def _moment(when: datetime, point: Point) -> dict:
    """A time in UTC, plus the wall clock where it happens."""
    local = when.astimezone(zone_at(point))
    return {
        "utc": when.isoformat(timespec="seconds"),
        "local": local.strftime("%Y-%m-%dT%H:%M"),
        "zone": local.strftime("%Z"),
    }
