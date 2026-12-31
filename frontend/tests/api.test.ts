import { afterEach, expect, test, vi } from 'vitest'

import { fetchPlan } from '../src/api.ts'
import { defaultTrip } from '../src/examples.ts'

const answer = (body: BodyInit, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }))
const plan = () => fetchPlan(defaultTrip(), new AbortController().signal)

afterEach(() => vi.unstubAllGlobals())

test('a connection that drops during the answer is an error, not an empty plan', async () => {
  answer('{"routes": [')
  await expect(plan()).rejects.toThrow('Could not reach the server')
})

test('a problem the server explains is shown in its own words', async () => {
  answer('{"detail": "The origin and destination are less than a mile apart."}', 422)
  await expect(plan()).rejects.toThrow('less than a mile apart')
})
