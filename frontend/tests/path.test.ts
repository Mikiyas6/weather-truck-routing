import { expect, test } from 'vitest'

import { labelSpots, truckTracker } from '../src/map/path.ts'
import { DEPARTURE, makeRoute } from './fixtures.ts'

test('the truck starts at the origin and waits at the destination', () => {
  const at = truckTracker(makeRoute([[0, 0, 'low'], [100, 2, 'low']]), DEPARTURE)
  expect(at(0)).toEqual([-100, 40])
  expect(at(48)[0]).toBeCloseTo(-90)
})

test('the truck follows the arrival times, not an average speed', () => {
  // Half the road takes 3 of the 4 hours.
  const at = truckTracker(makeRoute([[0, 0, 'low'], [50, 3, 'low'], [100, 4, 'low']]), DEPARTURE)
  expect(at(3)[0]).toBeCloseTo(-95)
  expect(at(2)[0]).toBeCloseTo(-100 + 10 / 3)
})

test('labels sit on the outer side of their routes', () => {
  const north = makeRoute([[0, 0, 'low'], [100, 2, 'low']], 42)
  const south = makeRoute([[0, 0, 'low'], [100, 2, 'low']], 38)
  const [upper, lower] = labelSpots([north, south])
  expect(upper).toMatchObject({ above: true })
  expect(lower).toMatchObject({ above: false })
  expect(upper.position[1]).toBe(42)
})

test('a single route still gets a label', () => {
  expect(labelSpots([makeRoute([[0, 0, 'low'], [100, 2, 'low']])])[0].position[1]).toBe(40)
})
