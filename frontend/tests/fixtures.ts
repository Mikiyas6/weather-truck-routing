import type { Checkpoint, Moment, Route } from '../src/api.ts'
import type { RiskLevel } from '../src/risk.ts'

export const DEPARTURE = '2026-12-31T14:00:00+00:00'

const momentAfter = (hours: number): Moment => {
  const utc = new Date(Date.parse(DEPARTURE) + hours * 3600_000).toISOString()
  return { utc, local: utc.slice(0, 16), zone: 'UTC' }
}

/** A straight route at one latitude. Each checkpoint is [mile, hours after departure, risk]. */
export function makeRoute(points: [number, number, RiskLevel][], lat = 40): Route {
  const miles = points[points.length - 1][0]
  const longitude = (mile: number) => -100 + (mile / miles) * 10
  const checkpoints: Checkpoint[] = points.map(([mile, hours, risk]) => ({
    mile,
    lat,
    lon: longitude(mile),
    arrival: momentAfter(hours),
    risk,
    causes: [],
    load_rule: null,
    wind_mph: 10,
    gust_mph: 20,
    rain_in_hr: 0,
    snow_in_hr: 0,
  }))
  const hours = points[points.length - 1][1]
  return {
    name: 'via I-80',
    miles,
    minutes: hours * 60,
    arrival: momentAfter(hours),
    closed: false,
    average_risk: 0,
    worst: 'low',
    miles_by_risk: { low: miles, moderate: 0, high: 0, severe: 0, no_travel: 0 },
    sections: [{
      risk: 'low',
      coordinates: Array.from({ length: 101 }, (_, i) => [-100 + i / 10, lat] as [number, number]),
    }],
    checkpoints,
  }
}
