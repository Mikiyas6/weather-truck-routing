import pytest

from planner.services.risk import Risk, Weather, assess, classify_rain, classify_snow, classify_wind

LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL = Risk


@pytest.mark.parametrize(
    ("mph", "expected"),
    [
        (0, LOW), (24.9, LOW), (25, MODERATE), (34, MODERATE), (34.9, MODERATE), (35, HIGH),
        (44, HIGH), (45, SEVERE), (54, SEVERE), (54.9, SEVERE), (55, NO_TRAVEL), (80, NO_TRAVEL),
    ],
)  # fmt: skip
def test_wind_bands(mph, expected):
    assert classify_wind(mph) is expected


@pytest.mark.parametrize(
    ("rate", "expected"),
    [
        (0, LOW), (0.09, LOW), (0.10, MODERATE), (0.24, MODERATE), (0.25, HIGH), (0.49, HIGH),
        (0.50, SEVERE), (1.00, SEVERE), (1.01, NO_TRAVEL),
    ],
)  # fmt: skip
def test_rain_bands(rate, expected):
    assert classify_rain(rate) is expected


@pytest.mark.parametrize(
    ("rate", "expected"),
    [
        (0, LOW), (0.4, LOW), (0.5, MODERATE), (0.9, MODERATE), (1.0, HIGH), (1.9, HIGH),
        (2.0, SEVERE), (3.0, SEVERE), (3.1, NO_TRAVEL),
    ],
)  # fmt: skip
def test_snow_bands(rate, expected):
    assert classify_snow(rate) is expected


@pytest.mark.parametrize(
    ("mph", "load", "expected"),
    [
        (55, 0, NO_TRAVEL),
        (45, 30_000, SEVERE),
        (45, 30_001, NO_TRAVEL),
        (54, 45_000, NO_TRAVEL),
        (44, 40_000, HIGH),
        (44, 40_001, SEVERE),
        (35, 45_000, SEVERE),
        (34, 80_000, MODERATE),
    ],
)
def test_load_rules(mph, load, expected):
    result = assess(Weather(mph, mph, 0, 0), load)
    assert result.risk is expected
    assert (result.load_rule is not None) == (classify_wind(mph) is not expected)


def test_worst_condition_wins_and_is_named():
    result = assess(Weather(wind_mph=30, gust_mph=40, rain_in_hr=0.0, snow_in_hr=2.5), 20_000)
    assert result.risk is SEVERE
    assert result.causes == ["snow"]


def test_gusts_do_not_change_the_level():
    assert assess(Weather(20, 70, 0, 0), 45_000).risk is LOW


def test_calm_weather_has_no_cause():
    assert assess(Weather(5, 8, 0, 0), 45_000).causes == []
