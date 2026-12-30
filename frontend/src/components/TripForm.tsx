import { useState } from 'react'

import type { Place, TripRequest } from '../api.ts'
import { defaultDeparture } from '../format.ts'
import { PlaceInput } from './PlaceInput.tsx'

const INTERVALS = [10, 25, 50]
const EXAMPLE: { origin: Place; destination: Place } = {
  origin: { label: 'Chicago, Illinois', lat: 41.8756, lon: -87.6244 },
  destination: { label: 'Denver, Colorado', lat: 39.7392, lon: -104.9849 },
}

function loadHint(load: number): string {
  if (load > 40_000) return 'Over 40,000 lb: 35 to 44 mph wind counts as Severe, and 45 mph or more as No Travel.'
  if (load > 30_000) return 'Over 30,000 lb: 45 mph wind or more counts as No Travel.'
  return 'Up to 30,000 lb: the standard wind limits apply.'
}

interface Props {
  busy: boolean
  hasPlan: boolean
  onSubmit: (trip: TripRequest) => void
}

export function TripForm({ busy, hasPlan, onSubmit }: Props) {
  const [origin, setOrigin] = useState<Place | null>(EXAMPLE.origin)
  const [destination, setDestination] = useState<Place | null>(EXAMPLE.destination)
  const [departure, setDeparture] = useState(defaultDeparture)
  const [load, setLoad] = useState('42000')
  const [interval, setInterval] = useState(25)
  const [problem, setProblem] = useState('')

  const submit = (every: number) => {
    if (!origin || !destination) {
      setProblem('Pick the origin and destination from the suggestions.')
      return
    }
    setProblem('')
    onSubmit({ origin, destination, departure, load_lb: Number(load), interval_miles: every })
  }

  return (
    <form
      className="trip-form"
      onSubmit={(event) => {
        event.preventDefault()
        submit(interval)
      }}
    >
      <div className="places">
        <PlaceInput label="Origin" value={origin} onChange={setOrigin} />
        <PlaceInput label="Destination" value={destination} onChange={setDestination} />
        <button
          type="button"
          className="swap"
          aria-label="Swap origin and destination"
          onClick={() => {
            setOrigin(destination)
            setDestination(origin)
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 13V3M2 6l3-3 3 3M11 3v10M8 10l3 3 3-3" /></svg>
        </button>
      </div>
      <div className="pair">
        <div className="field">
          <label htmlFor="departure">Departure (origin time)</label>
          <input
            id="departure"
            type="datetime-local"
            required
            value={departure}
            onChange={(event) => setDeparture(event.target.value.slice(0, 16))}
          />
        </div>
        <div className="field">
          <label htmlFor="load">Load weight (lb)</label>
          <input
            id="load"
            type="number"
            inputMode="numeric"
            required
            min={0}
            max={80000}
            step="any"
            aria-describedby="load-hint"
            value={load}
            onChange={(event) => setLoad(event.target.value)}
          />
        </div>
      </div>
      <p className="note" id="load-hint">{loadHint(Number(load))}</p>
      <div className="form-end">
        <fieldset className="segments">
          <legend>Check weather every</legend>
          {INTERVALS.map((miles) => (
            <label key={miles}>
              <input
                type="radio"
                name="interval"
                checked={interval === miles}
                onChange={(event) => {
                  setInterval(miles)
                  if (hasPlan && event.target.form?.checkValidity()) submit(miles)
                }}
              />
              <span>{miles} mi</span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Comparing…' : 'Compare routes'}
        </button>
      </div>
      {problem && <p className="error" role="alert">{problem}</p>}
    </form>
  )
}
