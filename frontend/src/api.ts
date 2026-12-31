import type { RiskLevel } from './risk.ts'

export interface Place {
  label: string
  lat: number
  lon: number
}

/** A moment, with the wall clock where it happens. */
export interface Moment {
  utc: string
  local: string
  zone: string
}

export interface Checkpoint {
  mile: number
  lat: number
  lon: number
  arrival: Moment
  risk: RiskLevel
  causes: ('wind' | 'rain' | 'snow')[]
  load_rule: string | null
  wind_mph: number
  gust_mph: number
  rain_in_hr: number
  snow_in_hr: number
}

export interface Route {
  name: string
  miles: number
  minutes: number
  arrival: Moment
  closed: boolean
  average_risk: number
  worst: RiskLevel
  miles_by_risk: Record<RiskLevel, number>
  sections: { risk: RiskLevel; coordinates: [number, number][] }[]
  checkpoints: Checkpoint[]
}

export interface Corridor {
  step: number
  cells: [number, number][]
}

export interface Plan {
  departure: Moment
  load_lb: number
  interval_miles: number
  /** The trip has already left, so the weather comes from the archive. */
  past: boolean
  recommended: number | null
  explanation: string
  /** What the recommended route costs in time. Empty when it is also the fastest. */
  trade_off: string
  safer_departure: { hours: number; departure: Moment; gain: string } | null
  routes: Route[]
  corridor: Corridor
}

export type LayerName = 'risk' | 'wind' | 'rain' | 'snow'

export interface Heatmap extends Corridor {
  start: string
  hours: number
  /** layers.wind[cell][hour] */
  layers: Record<LayerName, number[][]>
}

export interface TripRequest {
  origin: Place
  destination: Place
  departure: string
  load_lb: number
  interval_miles: number
}

export async function searchPlaces(query: string, signal: AbortSignal): Promise<Place[]> {
  const data = await request<{ results: Place[] }>(
    `/api/places/?q=${encodeURIComponent(query)}`,
    { signal },
  )
  return data.results
}

export function fetchPlan(trip: TripRequest, signal: AbortSignal): Promise<Plan> {
  const at = ({ lat, lon }: Place) => ({ lat, lon })
  return post('/api/plan/', { ...trip, origin: at(trip.origin), destination: at(trip.destination) }, signal)
}

export function fetchHeatmap(plan: Plan, signal: AbortSignal): Promise<Heatmap> {
  const { departure, load_lb, corridor } = plan
  return post('/api/heatmap/', { departure_utc: departure.utc, load_lb, corridor }, signal)
}

function post<T>(url: string, body: unknown, signal: AbortSignal): Promise<T> {
  return request(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
}

async function request<T>(url: string, init: RequestInit): Promise<T> {
  const unreachable = (error: unknown) => {
    if (init.signal?.aborted) throw error
    throw new Error('Could not reach the server. Check your connection and try again.')
  }
  const response = await fetch(url, init).catch(unreachable)
  if (!response.ok) {
    const problem = await response.json().catch(() => null)
    throw new Error(problem?.detail ?? 'Some trip details are not valid. Check them and try again.')
  }
  // The connection can also drop here, after a good start and before the whole answer is in.
  return response.json().catch(unreachable)
}
