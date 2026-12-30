import { memo } from 'react'

import type { Plan, Route } from '../api.ts'
import { formatArrival, formatDuration, formatMiles, formatMoment, formatWeather } from '../format.ts'
import { RISK_COLOR, RISK_LABEL, RISK_LEVELS } from '../risk.ts'
import { RouteStrip } from './RouteStrip.tsx'

interface Props {
  plan: Plan
  selected: number
  focused: number | null
  onSelect: (route: number) => void
  onFocus: (checkpoint: number | null) => void
  onLeaveLater: (departure: string) => void
}

// The slider changes the app's state on every frame. This list does not depend on it.
export const Results = memo(function Results({ plan, selected, focused, onSelect, onFocus, onLeaveLater }: Props) {
  const best = plan.recommended === null ? null : plan.routes[plan.recommended]
  return (
    <div className="results">
      <div className={best ? 'verdict' : 'verdict verdict-stop'} role="status">
        {plan.past && <p className="verdict-past">Looking back, with the archived forecast for that day</p>}
        <h2>{best ? `Take the route ${best.name}` : 'Do not travel at this time'}</h2>
        <p>{plan.explanation}</p>
        {plan.trade_off && <p>{plan.trade_off}</p>}
        {!best && <p>The routes below are listed from least bad to worst.</p>}
      </div>
      {plan.safer_departure && (
        <div className="safer">
          <p>
            <strong>Leaving {plan.safer_departure.hours} h later</strong>, at{' '}
            {formatMoment(plan.safer_departure.departure)}, {plan.safer_departure.gain}.
          </p>
          <button type="button" className="secondary" onClick={() => onLeaveLater(plan.safer_departure!.departure.local)}>
            Compare then
          </button>
        </div>
      )}
      {plan.routes.length < 3 && (
        <p className="note">Only {plan.routes.length} clearly different {plan.routes.length === 1 ? 'route exists' : 'routes exist'} for this trip.</p>
      )}
      <ol className="routes">
        {plan.routes.map((route, i) => (
          <li key={i}>
            <button type="button" className="route" aria-pressed={i === selected} onClick={() => onSelect(i)}>
              <RouteSummary route={route} recommended={i === plan.recommended} />
            </button>
          </li>
        ))}
      </ol>
      <Checkpoints route={plan.routes[selected]} focused={focused} onFocus={onFocus} />
    </div>
  )
})

function RouteSummary({ route, recommended }: { route: Route; recommended: boolean }) {
  const risky = RISK_LEVELS.slice(1).reverse().filter((level) => route.miles_by_risk[level] >= 0.5)
  return (
    <>
      <span className="route-top">
        <span className="route-name">{route.name.replace(/^via /, '')}</span>
        {recommended && <span className="tag tag-best">Recommended</span>}
        {route.closed && <span className="tag tag-closed">No Travel</span>}
      </span>
      <RouteStrip route={route} />
      <span className="route-facts">
        <strong>{formatDuration(route.minutes)}</strong>
        <span>{formatMiles(route.miles)}</span>
        <span>arrives {formatArrival(route.arrival)}</span>
      </span>
      <span className="route-risk">
        {risky.length
          ? risky.map((level) => (
              <span key={level} className="risk-miles">
                <i style={{ background: RISK_COLOR[level] }} />
                {formatMiles(Math.max(route.miles_by_risk[level], 1))} {RISK_LABEL[level]}
              </span>
            ))
          : <span className="risk-miles"><i style={{ background: RISK_COLOR.low }} />Low risk all the way</span>}
        <span className="average">average risk {route.average_risk.toFixed(2)} of 4</span>
      </span>
    </>
  )
}

function Checkpoints({ route, focused, onFocus }: { route: Route; focused: number | null; onFocus: Props['onFocus'] }) {
  return (
    <section className="checkpoints">
      <h3>{route.checkpoints.length} checkpoints on {route.name.replace(/^via /, '')}</h3>
      <ol onPointerLeave={() => onFocus(null)}>
        {route.checkpoints.map((point, i) => (
          <li key={i}>
            <button
              type="button"
              className={i === focused ? 'checkpoint is-focused' : 'checkpoint'}
              onPointerEnter={(event) => event.pointerType === 'mouse' && onFocus(i)}
              onFocus={() => onFocus(i)}
              onClick={() => onFocus(i)}
            >
              <span className="mile">{Math.round(point.mile).toLocaleString('en-US')}<small> mi</small></span>
              <span className="when">{formatMoment(point.arrival)}</span>
              <span className="risk-miles"><i style={{ background: RISK_COLOR[point.risk] }} />{RISK_LABEL[point.risk]}</span>
              <span className="weather">{formatWeather(point)}</span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  )
}
