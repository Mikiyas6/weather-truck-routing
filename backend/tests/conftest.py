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
