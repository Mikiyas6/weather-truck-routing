from datetime import datetime

import httpx
import pytest
from django.core.cache import cache

from planner.services import http


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    """No test may reach the network or wait for a retry."""
    cache.clear()
    monkeypatch.setattr(http, "RETRY_DELAYS", (0, 0))

    def refuse(request):
        raise AssertionError(f"Unexpected request to {request.url}")

    monkeypatch.setattr(http, "client", httpx.Client(transport=httpx.MockTransport(refuse)))


@pytest.fixture
def upstream(monkeypatch):
    """Answers requests to the outside services with a function: request -> httpx.Response."""

    def use(handler):
        monkeypatch.setattr(http, "client", httpx.Client(transport=httpx.MockTransport(handler)))

    return use


def encode_polyline(points):
    out, last = [], (0, 0)
    for lat, lon in points:
        now = (round(lat * 1e5), round(lon * 1e5))
        for value in (now[0] - last[0], now[1] - last[1]):
            value = ~(value << 1) if value < 0 else value << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        last = now
    return "".join(out)


def step(points, miles, hours, ref="I 80", name=""):
    return {
        "geometry": encode_polyline(points),
        "distance": miles * 1609.344,
        "duration": hours * 3600,
        "ref": ref,
        "name": name,
    }


def osrm(*routes):
    """Each route is a list of legs and each leg a list of steps."""
    return httpx.Response(
        200,
        json={"code": "Ok", "routes": [{"legs": [{"steps": s} for s in legs]} for legs in routes]},
    )


def open_meteo(request, **values):
    """A forecast with the same value in every hour, or a function of the hour's epoch."""
    params = request.url.params
    first, last = (
        int(datetime.fromisoformat(params[key] + "+00:00").timestamp())
        for key in ("start_hour", "end_hour")
    )
    times = list(range(first, last + 1, 3600))
    hourly = {"time": times}
    for variable in params["hourly"].split(","):
        value = values.get(variable, 0.0)
        hourly[variable] = [value(t) if callable(value) else value for t in times]
    places = [{"hourly": hourly} for _ in params["latitude"].split(",")]
    return httpx.Response(200, json=places if len(places) > 1 else places[0])
