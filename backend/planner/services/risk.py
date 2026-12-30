"""The weather and load rules. Pure functions, no I/O."""

from dataclasses import dataclass
from enum import IntEnum


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def key(self) -> str:
        return self.name.lower()


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    gust_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True)
class Assessment:
    risk: Risk
    wind: Risk
    rain: Risk
    snow: Risk
    load_rule: str | None

    @property
    def causes(self) -> list[str]:
        """The conditions that set the overall level, e.g. ["wind"]."""
        if self.risk is Risk.LOW:
            return []
        return [name for name in ("wind", "rain", "snow") if getattr(self, name) is self.risk]


# Lower bound of Moderate, High, Severe and No Travel.
WIND_BANDS = (25.0, 35.0, 45.0, 55.0)
RAIN_BANDS = (0.10, 0.25, 0.50, 1.00)
SNOW_BANDS = (0.5, 1.0, 2.0, 3.0)

HEAVY_LOAD_LB = 30_000
VERY_HEAVY_LOAD_LB = 40_000


def classify_wind(mph: float) -> Risk:
    """The brief uses whole mph (25-34, 35-44). Bands are continuous here, so 34.6 is Moderate."""
    return Risk(sum(mph >= bound for bound in WIND_BANDS))


def _classify_precipitation(rate: float, bands: tuple[float, ...]) -> Risk:
    # Neighbouring bands share a boundary in the brief (0.10-0.25, 0.25-0.50). A shared value
    # takes the higher level, except the last one, because No Travel is written as ">1.00".
    *inclusive, no_travel = bands
    if rate > no_travel:
        return Risk.NO_TRAVEL
    return Risk(sum(rate >= bound for bound in inclusive))


def classify_rain(inches_per_hour: float) -> Risk:
    return _classify_precipitation(inches_per_hour, RAIN_BANDS)


def classify_snow(inches_per_hour: float) -> Risk:
    return _classify_precipitation(inches_per_hour, SNOW_BANDS)


def apply_load_rules(wind: Risk, load_lb: float) -> tuple[Risk, str | None]:
    """Heavier loads raise the wind level. Returns the new level and the rule that raised it."""
    if wind is Risk.SEVERE and load_lb > HEAVY_LOAD_LB:
        return Risk.NO_TRAVEL, "45-54 mph wind with more than 30,000 lb: No Travel"
    if wind is Risk.HIGH and load_lb > VERY_HEAVY_LOAD_LB:
        return Risk.SEVERE, "35-44 mph wind with more than 40,000 lb: Severe"
    return wind, None


def assess(weather: Weather, load_lb: float) -> Assessment:
    """The worst of wind (after load rules), rain and snow decides the checkpoint's level."""
    wind, rule = apply_load_rules(classify_wind(weather.wind_mph), load_lb)
    rain = classify_rain(weather.rain_in_hr)
    snow = classify_snow(weather.snow_in_hr)
    return Assessment(max(wind, rain, snow), wind, rain, snow, rule)


def _position_in_band(value: float, bands: tuple[float, ...], level: Risk) -> float:
    if level is Risk.NO_TRAVEL:
        return 0.0
    low = bands[level - 1] if level else 0.0
    return min(max((value - low) / (bands[level] - low), 0.0), 0.99)


def severity(weather: Weather, load_lb: float) -> float:
    """A continuous version of the level for the heatmap: 2.4 is 40% of the way through High.

    int(severity) always equals the checkpoint level for the same weather and load.
    """
    wind_band = classify_wind(weather.wind_mph)
    wind, _ = apply_load_rules(wind_band, load_lb)
    rain, snow = classify_rain(weather.rain_in_hr), classify_snow(weather.snow_in_hr)
    wind_position = _position_in_band(weather.wind_mph, WIND_BANDS, wind_band)
    return max(
        wind + (0.0 if wind is Risk.NO_TRAVEL else wind_position),
        rain + _position_in_band(weather.rain_in_hr, RAIN_BANDS, rain),
        snow + _position_in_band(weather.snow_in_hr, SNOW_BANDS, snow),
    )
