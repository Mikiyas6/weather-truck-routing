import type { LayerName } from './api.ts'

export const RISK_LEVELS = ['low', 'moderate', 'high', 'severe', 'no_travel'] as const
export type RiskLevel = (typeof RISK_LEVELS)[number]

export const RISK_LABEL: Record<RiskLevel, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No Travel',
}

export const RISK_COLOR: Record<RiskLevel, string> = {
  low: '#2c9a70',
  moderate: '#e6b71e',
  high: '#ee7b1a',
  severe: '#cf2f36',
  no_travel: '#4a1a5c',
}

/** Where Moderate, High, Severe and No Travel start. Only for the map's colours: the server decides the risk. */
export const THRESHOLDS: Record<Exclude<LayerName, 'risk'>, readonly number[]> = {
  wind: [25, 35, 45, 55],
  rain: [0.1, 0.25, 0.5, 1],
  snow: [0.5, 1, 2, 3],
}

export const LAYER_UNIT = { wind: 'mph', rain: 'in/hr', snow: 'in/hr' } as const

/** Puts a reading on the same 0 to 4 scale as the risk layer, so every layer shares one set of colours. */
export function toSeverity(layer: LayerName, value: number): number {
  if (layer === 'risk') return value
  const bounds = THRESHOLDS[layer]
  let low = 0
  for (let level = 0; level < bounds.length; level++) {
    if (value < bounds[level]) return level + (value - low) / (bounds[level] - low)
    low = bounds[level]
  }
  return bounds.length
}
