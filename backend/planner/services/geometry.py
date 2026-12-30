"""Distances, polylines and checkpoints. Pure functions, no I/O."""

import math
from bisect import bisect_right
from dataclasses import dataclass

EARTH_RADIUS_MILES = 3958.7613
MILES_PER_DEGREE = 69.0
METERS_PER_MILE = 1609.344

Point = tuple[float, float]  # (latitude, longitude)


@dataclass(frozen=True)
class Path:
    """A route line. miles[i] and seconds[i] are totals from the start to points[i]."""

    points: list[Point]
    miles: list[float]
    seconds: list[float]

    @property
    def length_miles(self) -> float:
        return self.miles[-1]

    @property
    def duration_seconds(self) -> float:
        return self.seconds[-1]

    def at(self, mile: float) -> tuple[Point, float]:
        """Position and travel seconds at a distance along the path."""
        i = min(max(bisect_right(self.miles, mile) - 1, 0), len(self.points) - 2)
        gap = self.miles[i + 1] - self.miles[i]
        t = min(max((mile - self.miles[i]) / gap, 0.0), 1.0) if gap else 0.0
        a, b = self.points[i], self.points[i + 1]
        point = (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)
        return point, self.seconds[i] + (self.seconds[i + 1] - self.seconds[i]) * t


def haversine_miles(a: Point, b: Point) -> float:
    lat1, lat2 = math.radians(a[0]), math.radians(b[0])
    dlat, dlon = lat2 - lat1, math.radians(b[1] - a[1])
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_MILES * math.asin(math.sqrt(min(h, 1.0)))


def decode_polyline(encoded: str, precision: int = 5) -> list[Point]:
    points, index, lat, lon = [], 0, 0, 0
    scale = 10**precision
    while index < len(encoded):
        deltas = []
        for _ in range(2):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            deltas.append(~(result >> 1) if result & 1 else result >> 1)
        lat, lon = lat + deltas[0], lon + deltas[1]
        points.append((lat / scale, lon / scale))
    return points


def offset_midpoint(a: Point, b: Point, fraction: float) -> Point:
    """The midpoint of a-b pushed sideways by a fraction of the distance. The sign is the side."""
    lat, lon = (a[0] + b[0]) / 2, (a[1] + b[1]) / 2
    shrink = math.cos(math.radians(lat))
    dx, dy = (b[1] - a[1]) * shrink, b[0] - a[0]
    return lat + fraction * dx, lon - fraction * dy / shrink


@dataclass(frozen=True)
class Checkpoint:
    mile: float
    point: Point
    seconds: float
    covers_from: float
    covers_to: float

    @property
    def covers_miles(self) -> float:
        return self.covers_to - self.covers_from


def make_checkpoints(path: Path, interval_miles: float) -> list[Checkpoint]:
    """One checkpoint at the start, one every interval and one at the destination.

    Each stands for the road up to halfway to its neighbours, so the stretches add up to
    exactly the length of the route.
    """
    total = path.length_miles
    count = max(math.ceil(total / interval_miles - 1e-9), 1)
    marks = [i * interval_miles for i in range(count)] + [total]
    edges = [0.0, *((a + b) / 2 for a, b in zip(marks, marks[1:], strict=False)), total]
    checkpoints = []
    for i, mile in enumerate(marks):
        point, seconds = path.at(mile)
        checkpoints.append(Checkpoint(mile, point, seconds, edges[i], edges[i + 1]))
    return checkpoints


def simplify(points: list[Point], tolerance_miles: float) -> list[int]:
    """Douglas-Peucker. Returns the indexes to keep."""
    keep = {0, len(points) - 1}
    stack = [(0, len(points) - 1)]
    while stack:
        start, end = stack.pop()
        if end - start < 2:
            continue
        a, b = points[start], points[end]
        kx = MILES_PER_DEGREE * math.cos(math.radians(a[0]))
        bx, by = (b[1] - a[1]) * kx, (b[0] - a[0]) * MILES_PER_DEGREE
        length_sq = bx * bx + by * by
        worst, worst_index = -1.0, start
        for i in range(start + 1, end):
            px, py = (points[i][1] - a[1]) * kx, (points[i][0] - a[0]) * MILES_PER_DEGREE
            t = min(max((px * bx + py * by) / length_sq, 0.0), 1.0) if length_sq else 0.0
            distance = math.hypot(px - t * bx, py - t * by)
            if distance > worst:
                worst, worst_index = distance, i
        if worst > tolerance_miles:
            keep.add(worst_index)
            stack += [(start, worst_index), (worst_index, end)]
    return sorted(keep)
