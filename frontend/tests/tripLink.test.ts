import { expect, test } from 'vitest'

import { fromQuery, toQuery } from '../src/tripLink.ts'

const TRIP = {
  origin: { label: 'Salt Lake City, Utah', lat: 40.7608, lon: -111.891 },
  destination: { label: "Coeur d'Alene & Co, Idaho", lat: 47.6777, lon: -116.7805 },
  departure: '2025-12-17T04:00',
  load_lb: 42000,
  interval_miles: 10,
}

test('a trip survives the round trip through the page address', () => {
  expect(fromQuery(toQuery(TRIP))).toEqual(TRIP)
})

test.each([
  ['nothing', ''],
  ['a missing place', toQuery(TRIP).replace('from=', 'x=')],
  ['a missing load', toQuery(TRIP).replace('load=42000', 'load=')],
  ['an interval that is not offered', toQuery(TRIP).replace('every=10', 'every=1')],
  ['a broken date', toQuery(TRIP).replace('2025-12-17', 'soon')],
])('%s opens the empty form', (_, query) => {
  expect(fromQuery(query)).toBeNull()
})
