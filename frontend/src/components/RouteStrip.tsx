import type { Route } from '../api.ts'
import { RISK_COLOR, RISK_LABEL, RISK_LEVELS } from '../risk.ts'

/** The whole route as one bar, start to end, coloured by the risk on each stretch. */
export function RouteStrip({ route }: { route: Route }) {
  const { checkpoints, miles } = route
  const stretches: { risk: (typeof RISK_LEVELS)[number]; length: number }[] = []
  checkpoints.forEach((point, i) => {
    const from = i ? (checkpoints[i - 1].mile + point.mile) / 2 : 0
    const to = i < checkpoints.length - 1 ? (point.mile + checkpoints[i + 1].mile) / 2 : miles
    const last = stretches[stretches.length - 1]
    if (last?.risk === point.risk) last.length += to - from
    else stretches.push({ risk: point.risk, length: to - from })
  })
  const summary = RISK_LEVELS.filter((level) => route.miles_by_risk[level] > 0)
    .map((level) => `${RISK_LABEL[level]} ${Math.round(route.miles_by_risk[level])} miles`)
    .join(', ')
  return (
    <div className="strip" role="img" aria-label={`Risk along the route: ${summary}`}>
      {stretches.map((stretch, i) => (
        <span key={i} style={{ flexGrow: stretch.length, background: RISK_COLOR[stretch.risk] }} />
      ))}
    </div>
  )
}
