import type { Route } from '../api.ts'

const RADIANS = Math.PI / 180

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
