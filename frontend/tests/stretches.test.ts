import { expect, test } from 'vitest'

import { stretchesByHour, stretchesByMile } from '../src/stretches.ts'
import { DEPARTURE, makeRoute } from './fixtures.ts'

const route = makeRoute([
  [0, 0, 'low'],
  [10, 1, 'low'],
  [20, 2, 'severe'],
  [30, 4, 'low'],
])

test('a checkpoint covers the road up to halfway to its neighbours', () => {
  expect(stretchesByMile(route)).toEqual([
    { risk: 'low', from: 0, to: 15 },
    { risk: 'severe', from: 15, to: 25 },
    { risk: 'low', from: 25, to: 30 },
  ])
})

test('the same stretches can be measured in hours', () => {
  expect(stretchesByHour(route, DEPARTURE)).toEqual([
    { risk: 'low', from: 0, to: 1.5 },
    { risk: 'severe', from: 1.5, to: 3 },
    { risk: 'low', from: 3, to: 4 },
  ])
})
