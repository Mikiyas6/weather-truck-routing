import type { TripRequest } from './api.ts'
import { defaultDeparture } from './format.ts'

const CHICAGO = { label: 'Chicago, Illinois', lat: 41.8756, lon: -87.6244 }
const DENVER = { label: 'Denver, Colorado', lat: 39.7392, lon: -104.9849 }
const SACRAMENTO = { label: 'Sacramento, California', lat: 38.58, lon: -121.49 }
const RENO = { label: 'Reno, Nevada', lat: 39.5296, lon: -119.8138 }
const SALT_LAKE_CITY = { label: 'Salt Lake City, Utah', lat: 40.7608, lon: -111.891 }

export const defaultTrip = (): TripRequest => ({
  origin: CHICAGO,
  destination: DENVER,
  departure: defaultDeparture(),
  load_lb: 42_000,
  interval_miles: 25,
})

/** Real past storms, so the risk rules can be seen at work on a day with calm weather. */
export const STORMS: { name: string; detail: string; trip: TripRequest }[] = [
  {
    name: 'Windstorm on I-80',
    detail: 'Salt Lake City to Denver, Dec 17, 2025',
    trip: {
      origin: SALT_LAKE_CITY,
      destination: DENVER,
      departure: '2025-12-17T04:00',
      load_lb: 42_000,
      interval_miles: 10,
    },
  },
  {
    name: 'Snowstorm at Donner Pass',
    detail: 'Sacramento to Reno, Apr 11, 2026',
    trip: {
      origin: SACRAMENTO,
      destination: RENO,
      departure: '2026-04-11T19:00',
      load_lb: 38_000,
      interval_miles: 10,
    },
  },
]
