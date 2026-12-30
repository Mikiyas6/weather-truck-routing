"""One shared HTTP client, with a retry for brief failures."""

import time

import httpx
from django.conf import settings

from .errors import UpstreamError

client = httpx.Client(
    timeout=httpx.Timeout(20.0, connect=8.0),
    headers={"User-Agent": settings.HTTP_USER_AGENT},
    limits=httpx.Limits(max_connections=12),
)

RETRY_DELAYS = (0.6, 1.5)


def get_json(service: str, url: str, params: dict) -> dict | list:
    """GET a JSON document. 4xx answers other than 429 are returned for the caller to read."""
    for delay in (*RETRY_DELAYS, None):
        try:
            response = client.get(url, params=params)
            if response.status_code != 429 and response.status_code < 500:
                return response.json()
            busy = response.status_code == 429
        except (httpx.HTTPError, ValueError):
            busy = False
        if delay is not None:
            time.sleep(delay)
    if busy:
        raise UpstreamError(
            f"The {service} service is at its request limit. Try again in a minute."
        )
    raise UpstreamError(f"The {service} service is not answering. Try again in a moment.")
