import { expect, test } from 'vitest'

import { formatArrival, formatDeparture, formatDuration, formatMoment } from '../src/format.ts'

const MOMENT = { utc: '2025-12-18T00:41:00+00:00', local: '2025-12-17T17:41', zone: 'MST' }

test('times show the wall clock at the place, whatever the browser time zone', () => {
  expect(formatMoment(MOMENT)).toBe('Wed, Dec 17, 5:41 PM MST')
  expect(formatArrival(MOMENT)).toBe('Wed 5:41 PM MST')
  expect(formatDeparture('2025-12-17T04:00')).toBe('Wed, Dec 17, 2025, 4:00 AM')
})

test('durations', () => {
  expect(formatDuration(45)).toBe('45 min')
  expect(formatDuration(541)).toBe('9 h 1 min')
})
