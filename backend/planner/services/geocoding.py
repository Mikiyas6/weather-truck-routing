"""Place search with Photon, limited to the contiguous United States."""

from django.conf import settings
from django.core.cache import cache

from .http import get_json

US_BOUNDS = "-125.0,24.4,-66.9,49.4"
CACHE_SECONDS = 24 * 3600


def search(query: str) -> list[dict]:
    key = "geo:" + query.lower().encode().hex()[:200]
    if (hit := cache.get(key)) is not None:
        return hit
    data = get_json(
        "place search",
        f"{settings.PHOTON_URL}/api/",
        {"q": query, "limit": 12, "lang": "en", "bbox": US_BOUNDS},
    )
    results: dict[str, dict] = {}
    for feature in data.get("features", []):
        info = feature["properties"]
        if info.get("countrycode") != "US":
            continue
        label = _label(info)
        lon, lat = feature["geometry"]["coordinates"]
        results.setdefault(label, {"label": label, "lat": lat, "lon": lon})
    places = list(results.values())[:6]
    cache.set(key, places, CACHE_SECONDS)
    return places


def _label(info: dict) -> str:
    street = " ".join(filter(None, [info.get("housenumber"), info.get("street")]))
    parts = [info.get("name"), street, info.get("city"), info.get("state")]
    return ", ".join(dict.fromkeys(part for part in parts if part))
