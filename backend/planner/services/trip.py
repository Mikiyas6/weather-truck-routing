"""Puts routing, weather, risk and ranking together into one trip plan."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import tzfpy

from . import corridor, routing, weather
from .errors import PlannerError
from .geometry import Checkpoint, Path, Point, haversine_miles, make_checkpoints, simplify
from .recommend import RouteScore, explain, rank, score_route
from .risk import Assessment, Risk, Weather, assess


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
    if departure < datetime.now(UTC) - timedelta(hours=1):
        raise PlannerError("The departure time has already passed at the origin.")
    weather.check_horizon(departure)

    routes = routing.find_routes(trip.origin, trip.destination)
    longest = max(route.path.duration_seconds for route in routes)
    weather.check_horizon(departure + timedelta(seconds=longest))

    checkpoints = [make_checkpoints(route.path, trip.interval_miles) for route in routes]
    stops = _forecast_stops(checkpoints, departure, longest, trip.load_lb)
    scores = [
        score_route(
            ((s.checkpoint.covers_miles, s.result.risk) for s in route_stops),
            route.path.duration_seconds,
        )
        for route, route_stops in zip(routes, stops, strict=True)
    ]
    order = rank(scores)
    best = scores[order[0]]
    grid = corridor.build([route.path for route in routes])
    return {
        "departure": _moment(departure, trip.origin),
        "load_lb": trip.load_lb,
        "interval_miles": trip.interval_miles,
        "recommended": None if best.is_closed else 0,
        "explanation": explain(best, [scores[i] for i in order[1:]]),
        "routes": [
            _route_json(routes[i], stops[i], scores[i], departure, trip.destination) for i in order
        ],
        "corridor": {"step": grid.step, "cells": grid.cells},
    }


def _forecast_stops(
    checkpoints: list[list[Checkpoint]], departure: datetime, longest: float, load_lb: float
) -> list[list[Stop]]:
    """Weather at every checkpoint of every route, at the time the truck gets there."""
    points = [checkpoint.point for route in checkpoints for checkpoint in route]
    # Always at least the heatmap's 48 hours, so the two requests can share cached forecasts.
    hours = max(longest / 3600, corridor.FORECAST_HOURS)
    end = departure + timedelta(hours=hours)
    horizon = datetime.now(UTC) + timedelta(days=weather.FORECAST_DAYS)
    end = max(min(end, horizon), departure + timedelta(seconds=longest))
    forecasts = iter(weather.fetch(points, departure, end))
    result = []
    for route in checkpoints:
        stops = []
        for checkpoint in route:
            arrival = departure + timedelta(seconds=checkpoint.seconds)
            conditions = next(forecasts).at(arrival.timestamp())
            stops.append(Stop(checkpoint, arrival, conditions, assess(conditions, load_lb)))
        result.append(stops)
    return result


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
