import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'

import { fetchHeatmap, fetchPlan } from './api.ts'
import type { Heatmap, LayerName, Plan, TripRequest } from './api.ts'
import { Results } from './components/Results.tsx'
import { Timeline } from './components/Timeline.tsx'
import { TripForm } from './components/TripForm.tsx'
import { TripSummary } from './components/TripSummary.tsx'
import { defaultTrip, STORMS } from './examples.ts'
import { readEntry, toQuery } from './tripLink.ts'
import type { EntryState } from './tripLink.ts'

const MapView = lazy(() => import('./map/MapView.tsx'))

/** A finished comparison. Going back to it is instant and asks for no new forecasts. */
interface Finished {
  plan: Plan
  heatmap: Heatmap | null
  selected: number
}

const currentEntry = () => readEntry(window.location.search, window.history.state as EntryState | null)

// A trip in the page address is compared as soon as the page opens.
const first = currentEntry()

export default function App() {
  const [trip, setTrip] = useState(first.trip ?? defaultTrip)
  const [editing, setEditing] = useState(first.editing)
  // Changes when the form must start again from the trip, without what was typed.
  const [formKey, setFormKey] = useState(0)
  const [plan, setPlan] = useState<Plan | null>(null)
  const [heatmap, setHeatmap] = useState<Heatmap | null>(null)
  const [busy, setBusy] = useState(!first.home)
  const [error, setError] = useState('')
  const [heatmapError, setHeatmapError] = useState('')
  const [selected, setSelected] = useState(0)
  const [focused, setFocused] = useState<number | null>(null)
  const [layer, setLayer] = useState<LayerName>('risk')
  const [hour, setHour] = useState(0)
  const running = useRef<AbortController | null>(null)
  const finished = useRef(new Map<string, Finished>())
  // The address of the trip on screen or on its way. Empty on the start page and after an error.
  const shown = useRef('')

  const load = useCallback(async (trip: TripRequest) => {
    running.current?.abort()
    const controller = new AbortController()
    running.current = controller
    const { signal } = controller
    const query = toQuery(trip)
    shown.current = query
    try {
      let result = finished.current.get(query)
      if (!result) {
        result = { plan: await fetchPlan(trip, signal), heatmap: null, selected: 0 }
        finished.current.set(query, result)
      }
      setPlan(result.plan)
      setHeatmap(result.heatmap)
      setSelected(result.selected)
      setFocused(null)
      setHour(0)
      setBusy(false)
      if (result.heatmap) return
      try {
        result.heatmap = await fetchHeatmap(result.plan, signal)
        setHeatmap(result.heatmap)
      } catch (problem) {
        if (!signal.aborted) setHeatmapError((problem as Error).message)
      }
    } catch (problem) {
      if (signal.aborted) return
      shown.current = ''
      setError((problem as Error).message)
      setEditing(true)
      setBusy(false)
    }
  }, [])

  const open = useCallback(
    (trip: TripRequest) => {
      setTrip(trip)
      setEditing(false)
      setBusy(true)
      setError('')
      setHeatmapError('')
      void load(trip)
    },
    [load],
  )

  /** Shows what the current history entry stands for. */
  const showEntry = useCallback(() => {
    const entry = currentEntry()
    if (!entry.home) {
      // Only the form was opened or closed. The results, or the search for them, stay as they are.
      if (toQuery(entry.trip) !== shown.current) open(entry.trip)
      setEditing(entry.editing)
      return
    }
    running.current?.abort()
    shown.current = ''
    setTrip(entry.trip ?? defaultTrip())
    setEditing(true)
    setFormKey((key) => key + 1)
    setPlan(null)
    setHeatmap(null)
    setSelected(0)
    setFocused(null)
    setHour(0)
    setBusy(false)
    setError('')
    setHeatmapError('')
  }, [open])

  const compare = useCallback(
    (next: TripRequest) => {
      const query = toQuery(next)
      const entry = currentEntry()
      // Asking again gets the newest forecast.
      finished.current.delete(query)
      if (!entry.home && entry.editing && query === toQuery(entry.trip)) {
        // The form was sent unchanged. Its results are one step back, so a second copy is not added.
        shown.current = ''
        window.history.back()
        return
      }
      // The form of a trip, also one that failed, gives its place to the new trip.
      if (!entry.home && editing) window.history.replaceState(null, '', query)
      else window.history.pushState(null, '', query)
      open(next)
    },
    [editing, open],
  )

  const submit = (next: TripRequest) => {
    // Going back to the start page finds the form as it was sent.
    if (currentEntry().home) window.history.replaceState({ draft: next } satisfies EntryState, '')
    compare(next)
  }

  const edit = () => {
    window.history.pushState({ editing: true } satisfies EntryState, '')
    setEditing(true)
  }

  const goHome = (event: React.MouseEvent) => {
    // Leaves "open in a new tab" and the like to the browser.
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (currentEntry().home) window.history.replaceState(null, '', '/')
    else window.history.pushState(null, '', '/')
    showEntry()
  }

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- It only sets state once the answer is in.
    if (!first.home) void load(first.trip)
    return () => running.current?.abort()
  }, [load])

  useEffect(() => {
    window.addEventListener('popstate', showEntry)
    return () => window.removeEventListener('popstate', showEntry)
  }, [showEntry])

  const leaveLater = useCallback(
    (departure: string) => compare({ ...trip, departure }),
    [compare, trip],
  )

  const select = useCallback((route: number) => {
    setSelected(route)
    const result = finished.current.get(shown.current)
    if (result) result.selected = route
    setFocused(null)
  }, [])

  return (
    <div className="app">
      <aside className="panel">
        <header>
          <h1><a href="/" onClick={goHome}>Weather-Aware Truck Routing</a></h1>
          <p>Compare routes by the weather on the way.</p>
        </header>
        {editing
          ? <TripForm key={formKey} initial={trip} busy={busy} onSubmit={submit} />
          : <TripSummary trip={trip} onEdit={edit} />}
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
