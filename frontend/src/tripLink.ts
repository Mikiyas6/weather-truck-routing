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

/** What a browser history entry remembers besides its address. */
export interface EntryState {
  /** The form is open over the results of the trip in the address. */
  editing?: boolean
  /** What the start page's form held when it was sent. */
  draft?: TripRequest
}

/** What a history entry shows: the results of a trip, its form, or the start page when there is no trip. */
export type Entry =
  | { home: false; trip: TripRequest; editing: boolean }
  | { home: true; trip: TripRequest | null; editing: true }

export function readEntry(query: string, state: EntryState | null): Entry {
  const trip = fromQuery(query)
  return trip
    ? { home: false, trip, editing: state?.editing ?? false }
    : { home: true, trip: state?.draft ?? null, editing: true }
}

function parsePlace(text: string | null): Place | null {
  const match = text?.match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(.+)$/)
  return match ? { lat: Number(match[1]), lon: Number(match[2]), label: match[3] } : null
}
