# Weather-Aware Truck Routing

Helps a truck driver pick the safest route between two US places. It compares up to three routes
by the weather the truck will meet **at the time it gets there**, the weight of the load and the
travel time, then recommends one and says why.

**[Open the app](https://weather-truck-routing-sooty.vercel.app/)**

![Salt Lake City to Denver in the windstorm of December 17, 2025. The fastest route has a No Travel stretch, so a slower one is recommended.](docs/windstorm.png)

## Try it in two minutes

On a calm day every route is green, so these open two real storms from the forecast archive:

- **[Windstorm on I-80, December 17, 2025](https://weather-truck-routing-sooty.vercel.app/?from=40.7608%2C-111.891%2CSalt+Lake+City%2C+Utah&to=39.7392%2C-104.9849%2CDenver%2C+Colorado&leave=2025-12-17T04%3A00&load=42000&every=10)**. The fastest route is closed to a 42,000 lb load, so
  a longer one wins. The app says what that costs in time, and that leaving 15 hours later avoids the
  danger. Press play to watch the wind cross the road.
- **[Snowstorm at Donner Pass, April 11, 2026](https://weather-truck-routing-sooty.vercel.app/?from=38.58%2C-121.49%2CSacramento%2C+California&to=39.5296%2C-119.8138%2CReno%2C+Nevada&leave=2026-04-11T19%3A00&load=38000&every=10)**. A 30 minute detour avoids the Severe snow.

Then press **Change trip** and plan your own. The page address always holds the current trip, so any
comparison can be shared as a link. The browser's Back and Forward buttons move between the trips you
compared, and the title at the top returns to the start page.

- **Backend:** Python 3.12, Django 5.2, Django REST Framework. No database.
- **Frontend:** React 19, TypeScript, Vite, MapLibre GL.
- **Data:** [OSRM](https://project-osrm.org) for routes, [Open-Meteo](https://open-meteo.com) for
  forecasts, [Photon](https://photon.komoot.io) for place search, [OpenFreeMap](https://openfreemap.org)
  for the map. All free and without API keys.

## Run it

You need Python 3.12 or newer and Node 22 or newer. Use two terminals.

```bash
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
DJANGO_DEBUG=true .venv/bin/python manage.py runserver
```

```bash
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173. The dev server sends `/api` calls to Django on port 8000.

Checks: `.venv/bin/pytest` and `.venv/bin/ruff check .` in `backend`, and `npm test`, `npm run lint`
and `npm run build` in `frontend`. GitHub runs them all on every push to `main`. The tests never call
a real service.

## How a trip is planned

1. **Routes** (`services/routing.py`). OSRM is asked for the direct route and its alternatives. If
   there are fewer than three, routes through points to the side of the direct line are tried, at
   10%, 20% and then 35% of its length. A route only counts as a different option if it shares at
   most 75% of its road with the ones already chosen and takes at most 1.5 times the fastest time.
   Those limits loosen only when there would otherwise be fewer than three, for example where a
   mountain range leaves few highways. If a route leaves its way just to touch a side point and comes
   back to the same place, that detour is cut out.
2. **Checkpoints** (`services/geometry.py`). One every 10, 25 or 50 miles, plus the destination. The
   arrival time at each comes from OSRM's own travel times along the route, not an average speed.
3. **Weather** (`services/weather.py`). The forecast for each checkpoint at the hour the truck is
   there.
4. **Risk** (`services/risk.py`). Each checkpoint gets the highest level that wind, rain, snow or the
   load rules give it.
5. **Recommendation** (`services/recommend.py`). See below. It names the rule that decided, and what
   the choice costs in time against the fastest route.
6. **Later start** (`services/departure.py`). If the best route still has High, Severe or No Travel
   miles, the same trip is scored for each of the next 24 hours. The shortest wait that gives the
   least danger is offered. The forecasts are already loaded, so this needs no extra requests.

### Risk levels

| | Low | Moderate | High | Severe | No Travel |
|---|---|---|---|---|---|
| Wind (mph) | under 25 | 25 to 34 | 35 to 44 | 45 to 54 | 55 or more |
| Rain (in/hr) | under 0.10 | 0.10 to 0.25 | 0.25 to 0.50 | 0.50 to 1.00 | over 1.00 |
| Snow (in/hr) | under 0.5 | 0.5 to 1.0 | 1.0 to 2.0 | 2.0 to 3.0 | over 3.0 |

| Load | Wind | Level |
|---|---|---|
| Any | 55 mph or more | No Travel |
| Over 30,000 lb | 45 to 54 mph | No Travel |
| Over 40,000 lb | 35 to 44 mph | Severe |

### Which route wins

Routes are compared in this order, moving on only when they tie:

1. No stretch where travel is not allowed
2. Fewest Severe miles
3. Fewest High miles
4. Lowest average risk (0 for Low up to 4 for No Travel, weighted by miles)
5. Shortest travel time

If every route has a No Travel stretch, nothing is recommended and the app says so.

## Where things are

| | |
|---|---|
| `backend/planner/services/trip.py` | Puts the steps above together |
| `backend/planner/services/` | One file per step. The rules are pure functions without network calls |
| `backend/planner/services/corridor.py` | The grid of forecast points behind the heatmap |
| `frontend/src/App.tsx` | All shared state: trip, plan, selected route, hour |
| `frontend/src/map/` | The map, the heatmap image and the truck's position |
| `frontend/src/components/` | Form, results and timeline |

## Choices I made where the rules were open

- **Shared edges.** The rain and snow bands share their edges (0.25 is both Moderate and High). The
  higher level is used, because the safer reading is the better mistake. The last band is "over", so
  exactly 1.00 in/hr of rain is still Severe.
- **Wind** means sustained wind at 10 m. Gusts are shown but do not set the level.
- **Miles at a level.** A checkpoint speaks for the road up to halfway to its neighbours. A shorter
  interval therefore finds short bad stretches that a longer one can miss.
- **Missing data is an error.** A gap in the forecast stops the plan instead of looking like calm
  weather.
- **Past trips** are allowed and marked as such. They use the archived forecast for that day, which
  makes the rules easy to check against a real storm.
- **Times** are local to each place, with the time zone shown. The departure is in the origin's time.
- **The 0 to 48 hour slider** counts from departure. The truck on the map moves with it, so you see
  the weather around the truck at that hour. The route lines keep the level for the truck's arrival.

## Limits

- OSRM's public server uses car roads and speeds. It knows nothing about truck heights, weights or
  speed limits, so real use needs a truck routing service. Only `services/routing.py` would change.
- Arrival times are driving time only, without rest stops, hours-of-service rules or traffic.
- Forecasts reach 15 days ahead and the archive starts in January 2022. Places must be in the lower
  48 states.
- The free services have fair-use limits. Open-Meteo allows 600 forecasts a minute, so nearby points
  share one, the heatmap grid is coarser on long trips, and forecasts are cached for 30 minutes. Two
  new trips fit in a minute. A coast to coast trip uses most of it.

## API

| | |
|---|---|
| `GET /api/places/?q=omaha` | Place suggestions |
| `POST /api/plan/` | Routes, checkpoints, risk and the recommendation |
| `POST /api/heatmap/` | 49 hourly grids of wind, rain, snow and risk along the corridor |
| `GET /api/health/` | Server check |

The heatmap is loaded after the plan, so the answer appears first. All 49 hours come at once and
the browser draws them, which is why the slider never waits for the network.

## Hosting

`vercel.json` serves the built frontend as static files and runs Django from `api/index.py`. Import
the repository in Vercel and deploy; there are no settings to fill in. Optional variables:
`DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS`, `OSRM_URL`, `PHOTON_URL`, `OPEN_METEO_URL`,
`OPEN_METEO_ARCHIVE_URL`.
