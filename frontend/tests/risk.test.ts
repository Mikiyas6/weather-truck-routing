import { expect, test } from 'vitest'

import { toSeverity } from '../src/risk.ts'

test.each([
  ['wind', 0, 0],
  ['wind', 24.9, 0],
  ['wind', 25, 1],
  ['wind', 40, 2],
  ['wind', 45, 3],
  ['wind', 70, 4],
  ['rain', 0.25, 2],
  ['snow', 2.5, 3],
  ['risk', 2.4, 2],
] as const)('%s of %d is drawn in the colour of level %d', (layer, value, level) => {
  expect(Math.floor(toSeverity(layer, value))).toBe(level)
})

test('the position inside a level is kept, for smooth colours', () => {
  expect(toSeverity('wind', 30)).toBeCloseTo(1.5)
})
