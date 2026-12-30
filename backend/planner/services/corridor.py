"""The grid of forecast points around the routes that feeds the heatmap."""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta

from . import weather
from .geometry import MILES_PER_DEGREE, Path, Point
from .risk import severity

FORECAST_HOURS = 48
# Open-Meteo allows 600 forecasts a minute. Checkpoints use up to 200, so two new trips fit.
MAX_CELLS = 100
# Close together, so a long trip gets the finest grid that fits. The last two are coast to coast.
STEPS = (*(round(0.05 * n, 2) for n in range(1, 21)), 1.25, 1.5)
MIN_HALF_WIDTH_MILES = 12


@dataclass(frozen=True)
class Corridor:
    """Cell (row, column) is centred on (row * step, column * step) degrees."""

    step: float
    cells: list[tuple[int, int]]

    @property
    def points(self) -> list[Point]:
        return [(round(r * self.step, 4), round(c * self.step, 4)) for r, c in self.cells]


def build(paths: list[Path]) -> Corridor:
    """The finest grid that covers a band around every route without too many forecasts."""
    for step in STEPS:
        cells = _cells(paths, step)
        if len(cells) <= MAX_CELLS:
            break
    return Corridor(step, sorted(cells))


def _cells(paths: list[Path], step: float) -> set[tuple[int, int]]:
    # Just over one step, so there are forecasts on both sides of the road.
    half_width = max(MIN_HALF_WIDTH_MILES, step * MILES_PER_DEGREE * 1.01)
    cells: set[tuple[int, int]] = set()
    for path in paths:
        stride = step * MILES_PER_DEGREE / 3
        for i in range(int(path.length_miles / stride) + 2):
            (lat, lon), _ = path.at(min(i * stride, path.length_miles))
            lon_miles = MILES_PER_DEGREE * math.cos(math.radians(lat))
            rows = range(
                math.ceil((lat - half_width / MILES_PER_DEGREE) / step),
                math.floor((lat + half_width / MILES_PER_DEGREE) / step) + 1,
            )
            columns = range(
                math.ceil((lon - half_width / lon_miles) / step),
                math.floor((lon + half_width / lon_miles) / step) + 1,
            )
            for row in rows:
                for column in columns:
                    dy = (row * step - lat) * MILES_PER_DEGREE
                    dx = (column * step - lon) * lon_miles
                    if dx * dx + dy * dy <= half_width * half_width:
                        cells.add((row, column))
        if len(cells) > MAX_CELLS * 4:
            break  # Already far too many, so go straight to the next step size.
    return cells


def heatmap(corridor: Corridor, departure: datetime, load_lb: float) -> dict:
    """Risk, wind, rain and snow for every cell, for hours 0 to 48 after departure."""
    end = departure + timedelta(hours=FORECAST_HOURS)
    weather.check_range(departure, end)
    forecasts = weather.fetch(corridor.points, departure, end)
    times = [departure.timestamp() + hour * 3600 for hour in range(FORECAST_HOURS + 1)]
    layers = {"risk": [], "wind": [], "rain": [], "snow": []}
    for forecast in forecasts:
        hours = [forecast.at(time) for time in times]
        layers["risk"].append([round(severity(w, load_lb), 2) for w in hours])
        layers["wind"].append([round(w.wind_mph, 1) for w in hours])
        layers["rain"].append([round(w.rain_in_hr, 3) for w in hours])
        layers["snow"].append([round(w.snow_in_hr, 2) for w in hours])
    return {
        "step": corridor.step,
        "cells": corridor.cells,
        "start": departure.isoformat(),
        "hours": FORECAST_HOURS,
        "layers": layers,
    }
