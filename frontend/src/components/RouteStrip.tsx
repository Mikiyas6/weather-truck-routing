import type { Route } from '../api.ts'
import { RISK_COLOR, RISK_LABEL, RISK_LEVELS } from '../risk.ts'
import { stretchesByMile } from '../stretches.ts'

/** The whole route as one bar, start to end, coloured by the risk on each stretch. */
export function RouteStrip({ route }: { route: Route }) {
  const summary = RISK_LEVELS.filter((level) => route.miles_by_risk[level] > 0)
    .map((level) => `${RISK_LABEL[level]} ${Math.round(route.miles_by_risk[level])} miles`)
    .join(', ')
  return (
    <div className="strip" role="img" aria-label={`Risk along the route: ${summary}`}>
      {stretchesByMile(route).map(({ risk, from, to }) => (
        <span key={from} style={{ flexGrow: to - from, background: RISK_COLOR[risk] }} />
      ))}
    </div>
  )
}
