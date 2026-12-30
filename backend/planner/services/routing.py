"""Finds three different routes with OSRM.

OSRM often returns one or two routes for a long trip. The rest come from pushing the trip
through a point to the left or right of the straight line, which sends it down another corridor.
"""

import re
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from django.conf import settings

from .errors import PlannerError
from .geometry import (
    METERS_PER_MILE,
    Path,
    Point,
    decode_polyline,
    haversine_miles,
    offset_midpoint,
)
from .http import get_json

ROUTES_WANTED = 3
# How far to push the side points, as a part of the straight-line distance.
OFFSET_ROUNDS = ((0.1, -0.1), (0.2, -0.2), (0.35, -0.35))


@dataclass(frozen=True)
class Limits:
    """What counts as a real alternative."""

    shared: float  # At most this part of the road in common with a route already chosen.
    detour: float  # At most this many times the fastest travel time.


STRICT = Limits(shared=0.75, detour=1.5)
# Only used when the strict limits leave fewer than three, as in areas with few highways.
FALLBACKS = (Limits(shared=0.75, detour=1.75), Limits(shared=0.9, detour=1.75))

CELL_DEGREES = 0.02  # About 1.4 miles, used to compare routes.

# Both directions of a highway count as the same place.
SAME_PLACE_MILES = 0.15
SAME_PLACE_DEGREES = 0.003  # At least that many miles in both directions, anywhere in the US.
DETOUR_STEP = 0.1
SHORTEST_DETOUR_MILES = 1.0


@dataclass(frozen=True)
class Route:
    path: Path
    name: str


def find_routes(origin: Point, destination: Point) -> list[Route]:
    candidates = _request([origin, destination], alternatives=True)
    routes = _pick([], candidates, STRICT)
    for offsets in OFFSET_ROUNDS:
        if len(routes) == ROUTES_WANTED:
            return routes
        vias = [offset_midpoint(origin, destination, offset) for offset in offsets]
        with ThreadPoolExecutor(len(vias)) as pool:
            for found in pool.map(lambda via: _try_via(origin, via, destination), vias):
                candidates += found
        routes = _pick(routes, candidates, STRICT)
    for limits in FALLBACKS:
        routes = _pick(routes, candidates, limits)
    return routes


def _try_via(origin: Point, via: Point, destination: Point) -> list[Route]:
    try:
        return _request([origin, via, destination])
    except PlannerError:
        return []  # The side point may be in the sea. The other options still count.


def _request(stops: list[Point], alternatives: bool = False) -> list[Route]:
    coordinates = ";".join(f"{lon:.5f},{lat:.5f}" for lat, lon in stops)
    data = get_json(
        "routing",
        f"{settings.OSRM_URL}/route/v1/driving/{coordinates}",
        {
            "alternatives": ROUTES_WANTED if alternatives else "false",
            "overview": "false",
            "steps": "true",
            "geometries": "polyline",
        },
    )
    if data.get("code") != "Ok":
        raise PlannerError("No road route was found between these two places.")
    return [_parse(route) for route in data["routes"]]


def _parse(data: dict) -> Route:
    """Builds the line from the steps, so each stretch keeps its own speed."""
    points: list[Point] = []
    miles: list[float] = []
    seconds: list[float] = []
    via_index = None
    roads: Counter[str] = Counter()
    for leg in data["legs"]:
        if points:
            via_index = len(points) - 1
        for step in leg["steps"]:
            line = decode_polyline(step["geometry"])
            if not points:
                points, miles, seconds = [line[0]], [0.0], [0.0]
            step_miles, step_seconds = step["distance"] / METERS_PER_MILE, step["duration"]
            roads[_road_name(step)] += step_miles
            gaps = [haversine_miles(a, b) for a, b in zip(line, line[1:], strict=False)]
            total = sum(gaps)
            if not total:
                continue
            for point, gap in zip(line[1:], gaps, strict=True):
                points.append(point)
                miles.append(miles[-1] + step_miles * gap / total)
                seconds.append(seconds[-1] + step_seconds * gap / total)
    if len(points) < 2:
        raise PlannerError("The origin and destination are the same place.")
    path = Path(points, miles, seconds)
    if via_index is not None:
        path = remove_detour(path, via_index)
    return Route(path, _describe(roads))


def _road_name(step: dict) -> str:
    """The first road number of a step, or its street name: "I 80 Expr; US 6" becomes "I-80"."""
    ref = (step.get("ref") or "").split(";")[0].strip()
    if highway := re.match(r"(I|US) (\d+)", ref):
        return "-".join(highway.groups())
    return ref or step.get("name") or ""


def _describe(roads: Counter[str]) -> str:
    total = sum(roads.values())
    main = [name for name, length in roads.most_common(4) if name and length >= 0.08 * total]
    return "via " + ", ".join(main[:3]) if main else "Local roads"


def remove_detour(path: Path, via_index: int) -> Path:
    """Cuts the detour a route makes only to touch a side point that is off its way.

    If the route comes back after the side point to a place it already passed before it, everything
    in between was driven for nothing. The longest such stretch goes.
    """
    middle = path.miles[via_index]
    passed: dict[tuple[int, int], list[float]] = {}
    for mile in _marks(path, DETOUR_STEP):
        if mile < middle:
            passed.setdefault(_cell(path.at(mile)[0], SAME_PLACE_DEGREES), []).append(mile)
    start = end = middle
    for mile in _marks(path, DETOUR_STEP):
        if mile <= middle:
            continue
        point = path.at(mile)[0]
        row, column = _cell(point, SAME_PLACE_DEGREES)
        for cell in ((row + r, column + c) for r in (-1, 0, 1) for c in (-1, 0, 1)):
            for before in passed.get(cell, ()):
                near = haversine_miles(path.at(before)[0], point) <= SAME_PLACE_MILES
                if near and mile - before > end - start:
                    start, end = before, mile
    if end - start < SHORTEST_DETOUR_MILES:
        return path  # The road just before and after the side point is always this close.
    (start_point, start_seconds), (end_point, end_seconds) = path.at(start), path.at(end)
    cut_miles, cut_seconds = end - start, end_seconds - start_seconds
    head = [i for i, mile in enumerate(path.miles) if mile < start]
    tail = [i for i, mile in enumerate(path.miles) if mile > end]
    return Path(
        [path.points[i] for i in head] + [start_point, end_point] + [path.points[i] for i in tail],
        [path.miles[i] for i in head] + [start, start] + [path.miles[i] - cut_miles for i in tail],
        [path.seconds[i] for i in head]
        + [start_seconds, start_seconds]
        + [path.seconds[i] - cut_seconds for i in tail],
    )


def _pick(chosen: list[Route], candidates: list[Route], limits: Limits) -> list[Route]:
    """Adds candidates that are really different roads, fastest first, until there are three."""
    chosen = list(chosen)
    candidates = sorted(candidates, key=lambda route: route.path.duration_seconds)
    longest = candidates[0].path.duration_seconds * limits.detour
    for candidate in candidates:
        if len(chosen) == ROUTES_WANTED or candidate.path.duration_seconds > longest:
            break
        if all(shared_fraction(candidate.path, other.path) <= limits.shared for other in chosen):
            chosen.append(candidate)
    return chosen


def shared_fraction(path: Path, other: Path) -> float:
    """The part of a path that runs within about two miles of another one."""
    cells = {_cell(other.at(mile)[0]) for mile in _marks(other, 0.7)}
    marks = _marks(path, max(path.length_miles / 400, 0.05))
    hits = 0
    for mile in marks:
        row, column = _cell(path.at(mile)[0])
        hits += any((row + r, column + c) in cells for r in (-1, 0, 1) for c in (-1, 0, 1))
    return hits / len(marks)


def _marks(path: Path, step: float) -> list[float]:
    return [i * step for i in range(int(path.length_miles / step) + 1)] + [path.length_miles]


def _cell(point: Point, size: float = CELL_DEGREES) -> tuple[int, int]:
    return round(point[0] / size), round(point[1] / size)
