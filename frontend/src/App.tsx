import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { fetchHeatmap, fetchPlan } from './api.ts'
import type { Heatmap, LayerName, Plan, TripRequest } from './api.ts'
import { Results } from './components/Results.tsx'
import { Timeline } from './components/Timeline.tsx'
import { TripForm } from './components/TripForm.tsx'

const MapView = lazy(() => import('./map/MapView.tsx'))

export default function App() {
  const [plan, setPlan] = useState<Plan | null>(null)
  const [heatmap, setHeatmap] = useState<Heatmap | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [heatmapError, setHeatmapError] = useState('')
  const [selected, setSelected] = useState(0)
  const [focused, setFocused] = useState<number | null>(null)
  const [layer, setLayer] = useState<LayerName>('risk')
  const [hour, setHour] = useState(0)
  const running = useRef<AbortController | null>(null)

  useEffect(() => () => running.current?.abort(), [])

  const compare = useCallback(async (trip: TripRequest) => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    setHeatmapError('')
    try {
      const next = await fetchPlan(trip, signal)
      setPlan(next)
      setHeatmap(null)
      setSelected(0)
      setFocused(null)
      setHour(0)
      setBusy(false)
      try {
        const map = await fetchHeatmap(next, signal)
        setHeatmap(map)
      } catch (problem) {
        if (!signal.aborted) setHeatmapError((problem as Error).message)
      }
    } catch (problem) {
      if (signal.aborted) return
      setError((problem as Error).message)
      setBusy(false)
    }
  }, [])

  const select = useCallback((route: number) => {
    setSelected(route)
    setFocused(null)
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
        {plan && !error && (
          <div className={busy ? 'is-stale' : undefined} aria-busy={busy}>
            <Results plan={plan} selected={selected} focused={focused} onSelect={select} onFocus={setFocused} />
          </div>
        )}
        <footer>
          Arrival times count driving only, without rest stops or live traffic. Routes from OSRM, forecasts from
          Open-Meteo, place search from Photon, map from OpenFreeMap.
        </footer>
      </aside>
      <main className="map">
        <Suspense fallback={<p className="map-loading">Loading the map…</p>}>
          <MapView
            plan={plan}
            selected={selected}
            heatmap={heatmap}
            layer={layer}
            hour={hour}
            focused={focused}
            onSelect={select}
            onFocus={setFocused}
          />
        </Suspense>
        {plan && (
          <Timeline
            plan={plan}
            heatmap={heatmap}
            error={heatmapError}
            layer={layer}
            hour={hour}
            onLayer={setLayer}
            onHour={setHour}
          />
        )}
      </main>
    </div>
  )
}
