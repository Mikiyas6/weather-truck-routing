"""Hourly forecasts from Open-Meteo, looked up by place and time.

Trips that already left use Open-Meteo's archive of past forecasts. It has the same format.
"""

import math
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from django.conf import settings
from django.core.cache import cache

from .errors import PlannerError, UpstreamError
from .geometry import Point
from .http import get_json
from .risk import Weather

HOUR = 3600
FORECAST_DAYS = 15
ARCHIVE_START = datetime(2022, 1, 1, tzinfo=UTC)
CACHE_SECONDS = 30 * 60
PLACES_PER_REQUEST = 80
# Open-Meteo counts every place against its limit, so nearby checkpoints share one forecast.
# Long trips use a wider grid. The forecast models themselves are 2 to 15 miles wide.
CELL_SIZES = (0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5)
MAX_CELLS = 200
VARIABLES = ("wind_speed_10m", "wind_gusts_10m", "rain", "showers", "snowfall")


@dataclass(frozen=True)
class Forecast:
    """Hourly values. Index 0 is `start` (UTC epoch seconds)."""

    start: int
    wind: list[float]
    gust: list[float]
    rain: list[float]
    snow: list[float]

    def at(self, epoch: float) -> Weather:
        """Weather at a moment.

        Wind is a reading at the top of the hour, so it is interpolated. Rain and snow are totals
        for the hour that ends at the time stamp, so 2:20 pm uses the 3 pm value.
        """
        position = (epoch - self.start) / HOUR
        if not 0 <= position <= len(self.wind) - 1:
            raise PlannerError("The forecast does not reach the end of this trip.")
        before, after = math.floor(position), math.ceil(position)
        t = position - before
        return Weather(
            wind_mph=self.wind[before] * (1 - t) + self.wind[after] * t,
            gust_mph=self.gust[before] * (1 - t) + self.gust[after] * t,
            rain_in_hr=self.rain[after],
            snow_in_hr=self.snow[after],
        )


def is_past(departure: datetime) -> bool:
    """An hour of grace, so a trip that is just leaving still counts as current."""
    return departure < datetime.now(UTC) - timedelta(hours=1)


def check_range(start: datetime, end: datetime) -> None:
    if start < ARCHIVE_START:
        raise PlannerError("Past weather is only available from January 2022.")
    if end > datetime.now(UTC) + timedelta(days=FORECAST_DAYS):
        raise PlannerError(
            f"Forecasts only reach {FORECAST_DAYS} days ahead. Choose an earlier departure."
        )


def choose_cell_size(points: Iterable[Point]) -> float:
    points = list(points)
    for size in CELL_SIZES:
        if len({_snap(point, size) for point in points}) <= MAX_CELLS:
            return size
    return CELL_SIZES[-1]


def fetch(points: list[Point], start: datetime, end: datetime) -> list[Forecast]:
    """One forecast per point, in the same order."""
    size = choose_cell_size(points)
    cells = [_snap(point, size) for point in points]
    first = math.floor(start.timestamp() / HOUR) * HOUR
    last = math.ceil(end.timestamp() / HOUR) * HOUR
    keys = {cell: f"wx:{cell[0]}:{cell[1]}:{first}:{last}" for cell in dict.fromkeys(cells)}
    cached = cache.get_many(keys.values())
    found = {cell: cached[key] for cell, key in keys.items() if key in cached}
    missing = [cell for cell in keys if cell not in found]
    batches = [
        missing[i : i + PLACES_PER_REQUEST] for i in range(0, len(missing), PLACES_PER_REQUEST)
    ]
    if batches:
        url = settings.OPEN_METEO_ARCHIVE_URL if is_past(start) else settings.OPEN_METEO_URL
        with ThreadPoolExecutor(len(batches)) as pool:
            for batch, forecasts in zip(
                batches, pool.map(lambda b: _request(b, first, last, url), batches), strict=True
            ):
                found.update(zip(batch, forecasts, strict=True))
        cache.set_many({keys[cell]: found[cell] for cell in missing}, CACHE_SECONDS)
    return [found[cell] for cell in cells]


def _snap(point: Point, size: float) -> Point:
    return round(round(point[0] / size) * size, 3), round(round(point[1] / size) * size, 3)


def _request(cells: list[Point], first: int, last: int, url: str) -> list[Forecast]:
    data = get_json(
        "weather",
        f"{url}/v1/forecast",
        {
            "latitude": ",".join(str(lat) for lat, _ in cells),
            "longitude": ",".join(str(lon) for _, lon in cells),
            "hourly": ",".join(VARIABLES),
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timeformat": "unixtime",
            "timezone": "UTC",
            "start_hour": _hour(first),
            "end_hour": _hour(last),
        },
    )
    places = data if isinstance(data, list) else [data]
    if len(places) != len(cells) or any("hourly" not in place for place in places):
        raise UpstreamError("The weather service could not answer for this trip.")
    return [_parse(place["hourly"], first, last) for place in places]


def _parse(hourly: dict, first: int, last: int) -> Forecast:
    columns = [hourly[name] for name in VARIABLES]
    complete = hourly["time"] == list(range(first, last + 1, HOUR)) and all(
        value is not None for column in columns for value in column
    )
    if not complete:
        # Missing data must never look like calm weather.
        raise UpstreamError("The weather service has gaps in its forecast for this trip.")
    wind, gust, rain, showers, snow = columns
    rain_total = [a + b for a, b in zip(rain, showers, strict=True)]
    return Forecast(first, wind, gust, rain_total, snow)


def _hour(epoch: int) -> str:
    return datetime.fromtimestamp(epoch, UTC).strftime("%Y-%m-%dT%H:%M")
