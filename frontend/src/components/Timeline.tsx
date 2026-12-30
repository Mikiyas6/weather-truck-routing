import { useEffect, useMemo, useState } from 'react'

import type { Heatmap, LayerName, Plan, Route } from '../api.ts'
import { formatMoment } from '../format.ts'
import { LAYER_UNIT, RISK_COLOR, RISK_LABEL, RISK_LEVELS, THRESHOLDS } from '../risk.ts'
import { stretchesByHour } from '../stretches.ts'
import type { Stretch } from '../stretches.ts'

const LAYERS: { name: LayerName; label: string }[] = [
  { name: 'risk', label: 'Risk' },
  { name: 'wind', label: 'Wind' },
  { name: 'rain', label: 'Rain' },
  { name: 'snow', label: 'Snow' },
]
const HOURS = 48
const HOURS_PER_SECOND = 5

interface Props {
  plan: Plan
  route: Route
  heatmap: Heatmap | null
  error: string
  layer: LayerName
  hour: number
  onLayer: (layer: LayerName) => void
  onHour: React.Dispatch<React.SetStateAction<number>>
}

export function Timeline({ plan, route, heatmap, error, layer, hour, onLayer, onHour }: Props) {
  const [playing, setPlaying] = useState(false)
  const drive = useMemo(() => stretchesByHour(route, plan.departure.utc), [route, plan])
  const now = drive.find((stretch) => hour < stretch.to)

  useEffect(() => {
    if (!playing) return
    let frame = 0
    let last = performance.now()
    const tick = (now: number) => {
      // Capped, so the forecast does not jump ahead after the tab was in the background.
      const elapsed = Math.min((now - last) / 1000, 0.1)
      last = now
      onHour((current) => Math.min(current + elapsed * HOURS_PER_SECOND, HOURS))
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing, onHour])

  if (playing && hour >= HOURS) setPlaying(false)

  return (
    <div className="timeline">
      <div className="timeline-top">
        <fieldset className="segments">
          <legend className="hidden">Map colours show</legend>
          {LAYERS.map(({ name, label }) => (
            <label key={name}>
              <input type="radio" name="layer" checked={layer === name} onChange={() => onLayer(name)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <Legend layer={layer} />
      </div>
      <div className="timeline-main">
        <button
          type="button"
          className="play"
          aria-label={playing ? 'Pause' : 'Play the forecast'}
          disabled={!heatmap}
          onClick={() => {
            if (!playing && hour >= HOURS) onHour(0)
            setPlaying(!playing)
          }}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d={playing ? 'M4 3h3v10H4zM9 3h3v10H9z' : 'M5 3l8 5-8 5z'} /></svg>
        </button>
        <div className="slider">
          <input
            type="range"
            min={0}
            max={HOURS}
            step={0.25}
            value={hour}
            disabled={!heatmap}
            aria-label="Hours after departure"
            aria-valuetext={`${Math.round(hour)} hours after departure`}
            style={{ '--drive': driveGradient(drive) } as React.CSSProperties}
            onChange={(event) => {
              setPlaying(false)
              onHour(Number(event.target.value))
            }}
          />
          <div className="ticks" aria-hidden="true">
            {[0, 12, 24, 36, 48].map((tick) => <span key={tick}>{tick ? `+${tick} h` : 'Departure'}</span>)}
          </div>
        </div>
        <output className="clock">
          <strong>+{Math.round(hour)} h</strong>
          <span>{formatMoment(clockAt(plan, hour))}</span>
          <span className="truck-now">
            {now ? <><i style={{ background: RISK_COLOR[now.risk] }} />{RISK_LABEL[now.risk]} at the truck</> : 'Truck has arrived'}
          </span>
        </output>
      </div>
      {error ? <p className="error" role="alert">The weather map could not load. {error}</p>
        : !heatmap && <p className="note" role="status">Loading the weather map…</p>}
    </div>
  )
}

/** Colours the slider's track with the risk the truck meets at each hour of its drive. */
function driveGradient(drive: Stretch[]): string {
  const at = (hours: number) => `${Math.min((hours / HOURS) * 100, 100).toFixed(2)}%`
  const stops = drive.map(({ risk, from, to }) => `${RISK_COLOR[risk]} ${at(from)} ${at(to)}`)
  return `linear-gradient(90deg, ${stops.join(', ')}, #d5dde3 ${at(drive[drive.length - 1].to)})`
}

/** The origin's wall clock some hours after departure. */
function clockAt({ departure }: Plan, hour: number) {
  const local = new Date(Date.parse(`${departure.local}:00Z`) + Math.round(hour * 4) * 900_000)
  return { ...departure, local: local.toISOString().slice(0, 16) }
}

function Legend({ layer }: { layer: LayerName }) {
  const marks = layer === 'risk' ? null : THRESHOLDS[layer]
  // Wind counts as No Travel from 55 mph, rain and snow only above their last limit.
  const mark = (i: number) => (i === 4 && layer !== 'wind' ? `over ${marks![3]}` : `${marks![i - 1]}+`)
  return (
    <ul className="legend" aria-label="Colour key">
      {RISK_LEVELS.map((level, i) => (
        <li key={level}>
          <i style={{ background: RISK_COLOR[level] }} />
          {marks ? (i ? mark(i) : `under ${marks[0]}`) : RISK_LABEL[level]}
        </li>
      ))}
      {layer !== 'risk' && <li className="unit">{LAYER_UNIT[layer]}</li>}
    </ul>
  )
}
