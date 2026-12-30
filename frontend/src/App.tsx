import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { fetchHeatmap, fetchPlan } from './api.ts'
import type { Heatmap, LayerName, Plan, TripRequest } from './api.ts'
import { Results } from './components/Results.tsx'
import { Timeline } from './components/Timeline.tsx'
import { TripForm } from './components/TripForm.tsx'
import { TripSummary } from './components/TripSummary.tsx'
import { defaultTrip, STORMS } from './examples.ts'
import { fromQuery, toQuery } from './tripLink.ts'

const MapView = lazy(() => import('./map/MapView.tsx'))

// A trip in the page address is compared as soon as the page opens.
const linkedTrip = fromQuery(window.location.search)

export default function App() {
  const [trip, setTrip] = useState(linkedTrip ?? defaultTrip)
  const [editing, setEditing] = useState(!linkedTrip)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [heatmap, setHeatmap] = useState<Heatmap | null>(null)
  const [busy, setBusy] = useState(linkedTrip !== null)
  const [error, setError] = useState('')
  const [heatmapError, setHeatmapError] = useState('')
  const [selected, setSelected] = useState(0)
  const [focused, setFocused] = useState<number | null>(null)
  const [layer, setLayer] = useState<LayerName>('risk')
  const [hour, setHour] = useState(0)
  const running = useRef<AbortController | null>(null)

  const load = useCallback(async (trip: TripRequest) => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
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
      setEditing(true)
      setBusy(false)
    }
  }, [])

  const compare = useCallback(
    (trip: TripRequest) => {
      setTrip(trip)
      setEditing(false)
      setBusy(true)
      setError('')
      setHeatmapError('')
      window.history.replaceState(null, '', toQuery(trip))
      void load(trip)
    },
    [load],
  )

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- It only sets state once the answer is in.
    if (linkedTrip) void load(linkedTrip)
    return () => running.current?.abort()
  }, [load])

  const leaveLater = useCallback(
    (departure: string) => compare({ ...trip, departure }),
    [compare, trip],
  )

  const select = useCallback((route: number) => {
    setSelected(route)
    setFocused(null)
  }, [])

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1>Weather-Aware Truck Routing</h1>
          <p>Compare routes by the weather on the way.</p>
        </header>
        {editing
          ? <TripForm initial={trip} busy={busy} onSubmit={compare} />
          : <TripSummary trip={trip} onEdit={() => setEditing(true)} />}
        {error && <p className="error" role="alert">{error}</p>}
        {busy && <p className="progress" role="status">Finding routes and checking the weather at each stop…</p>}
        {!plan && !busy && (
          <section className="storms">
            <h2>Or look back at a real storm</h2>
            {STORMS.map(({ name, detail, trip }) => (
              <button key={name} type="button" className="storm" onClick={() => compare(trip)}>
                <strong>{name}</strong>
                <span>{detail}</span>
              </button>
            ))}
          </section>
        )}
        {plan && !error && (
          <div className={busy ? 'is-stale' : undefined} aria-busy={busy}>
            <Results plan={plan} selected={selected} focused={focused} onSelect={select} onFocus={setFocused} onLeaveLater={leaveLater} />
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
            route={plan.routes[selected]}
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
