import type { Route } from './api.ts'
import type { RiskLevel } from './risk.ts'

export interface Stretch {
  risk: RiskLevel
  from: number
  to: number
}

/** The route as stretches of one risk level, measured in miles. */
export const stretchesByMile = (route: Route) =>
  merge(route, route.checkpoints.map((point) => point.mile))

/** The same stretches measured in hours after departure. */
export function stretchesByHour(route: Route, departureUtc: string) {
  const start = Date.parse(departureUtc)
  return merge(route, route.checkpoints.map((point) => (Date.parse(point.arrival.utc) - start) / 3600_000))
}

/** A checkpoint stands for the road up to halfway to its neighbours, as on the server. */
function merge(route: Route, positions: number[]): Stretch[] {
  const stretches: Stretch[] = []
  route.checkpoints.forEach(({ risk }, i) => {
    const to = i < positions.length - 1 ? (positions[i] + positions[i + 1]) / 2 : positions[i]
    const last = stretches[stretches.length - 1]
    if (last?.risk === risk) last.to = to
    else stretches.push({ risk, from: last?.to ?? 0, to })
  })
  return stretches
}
