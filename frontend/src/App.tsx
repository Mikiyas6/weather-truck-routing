import { useCallback, useEffect, useRef, useState } from 'react'

import { fetchPlan } from './api.ts'
import type { Plan, TripRequest } from './api.ts'
import { TripForm } from './components/TripForm.tsx'

export default function App() {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const running = useRef<AbortController | null>(null)

  useEffect(() => () => running.current?.abort(), [])

  const compare = useCallback(async (trip: TripRequest) => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    try {
      setPlan(await fetchPlan(trip, signal))
      setBusy(false)
    } catch (problem) {
      if (signal.aborted) return
      setError((problem as Error).message)
      setBusy(false)
    }
  }, [])

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1>Weather-Aware Truck Routing</h1>
          <p>Compare routes by the weather your truck will meet on the way.</p>
        </header>
        <TripForm busy={busy} hasPlan={plan !== null} onSubmit={compare} />
        {error && <p className="error" role="alert">{error}</p>}
        {busy && <p className="progress" role="status">Finding routes and checking the weather at each stop…</p>}
        {plan && !error && <p>{plan.explanation}</p>}
      </aside>
    </div>
  )
}
