import type { Route } from '../api.ts'

const RADIANS = Math.PI / 180

export type LngLat = [number, number]

export interface LabelSpot {
  position: LngLat
  /** The route runs north of the nearest other one, so its label goes above the line. */
  above: boolean
}

/** Where to write each route's summary: the point furthest from the other routes. */
export function labelSpots(routes: Route[]): LabelSpot[] {
  const samples = routes.map((route) => {
    const line = route.sections.flatMap((section) => section.coordinates)
    return Array.from({ length: 49 }, (_, i) => line[Math.round(((i + 6) / 60) * (line.length - 1))])
  })
  return samples.map((own, route) => {
    const others = samples.flatMap((points, i) => (i === route ? [] : points))
    let best = { position: own[24], above: true }
    let widest = -1
    for (const position of own) {
      let nearest = Infinity
      let above = true
      for (const other of others) {
        const dx = (other[0] - position[0]) * Math.cos(position[1] * RADIANS)
        const gap = Math.hypot(dx, other[1] - position[1])
        if (gap < nearest) {
          nearest = gap
          above = position[1] >= other[1]
        }
      }
      if (nearest > widest && nearest < Infinity) {
        widest = nearest
        best = { position, above }
      }
    }
    return best
  })
}

/** Returns a function that gives the truck's position a number of hours after departure. */
export function truckTracker(route: Route, departureUtc: string): (hour: number) => [number, number] {
  const line = route.sections.flatMap((s, i) => (i ? s.coordinates.slice(1) : s.coordinates))
  const along = [0]
  for (let i = 1; i < line.length; i++) {
    const [x1, y1] = line[i - 1]
    const [x2, y2] = line[i]
    const dx = (x2 - x1) * Math.cos(((y1 + y2) / 2) * RADIANS)
    along.push(along[i - 1] + Math.hypot(dx, y2 - y1))
  }
  const start = Date.parse(departureUtc)
  const hours = route.checkpoints.map((c) => (Date.parse(c.arrival.utc) - start) / 3600_000)
  const share = route.checkpoints.map((c) => c.mile / route.miles)

  return (hour) => {
    const distance = interpolate(hours, share, hour) * along[along.length - 1]
    const i = segment(along, distance)
    const t = (distance - along[i]) / (along[i + 1] - along[i] || 1)
    const [x1, y1] = line[i]
    const [x2, y2] = line[i + 1]
    return [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t]
  }
}

function interpolate(xs: number[], ys: number[], x: number): number {
  if (x <= xs[0]) return ys[0]
  if (x >= xs[xs.length - 1]) return ys[ys.length - 1]
  const i = segment(xs, x)
  return ys[i] + ((ys[i + 1] - ys[i]) * (x - xs[i])) / (xs[i + 1] - xs[i] || 1)
}

/** Index i where xs[i] <= x < xs[i + 1], by binary search. */
function segment(xs: number[], x: number): number {
  let low = 0
  let high = xs.length - 2
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (xs[middle] <= x) low = middle
    else high = middle - 1
  }
  return low
}
