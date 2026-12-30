import type { Place, TripRequest } from './api.ts'

/** Keeps the trip in the page address, so a reload or a shared link opens the same comparison. */
export function toQuery(trip: TripRequest): string {
  const at = ({ lat, lon, label }: Place) => `${lat},${lon},${label}`
  return `?${new URLSearchParams({
    from: at(trip.origin),
    to: at(trip.destination),
    leave: trip.departure,
    load: String(trip.load_lb),
    every: String(trip.interval_miles),
  })}`
}

/** The trip in a page address, or null when it is missing or damaged. The server checks the limits. */
export function fromQuery(query: string): TripRequest | null {
  const params = new URLSearchParams(query)
  const origin = parsePlace(params.get('from'))
  const destination = parsePlace(params.get('to'))
  const departure = params.get('leave') ?? ''
  const load_lb = Number(params.get('load') || NaN)
  const interval_miles = Number(params.get('every'))
  if (!origin || !destination || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(departure)) return null
  if (!Number.isFinite(load_lb) || ![10, 25, 50].includes(interval_miles)) return null
  return { origin, destination, departure, load_lb, interval_miles }
}

function parsePlace(text: string | null): Place | null {
  const match = text?.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(.+)$/)
  return match ? { lat: Number(match[1]), lon: Number(match[2]), label: match[3] } : null
}
