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
