import type { Checkpoint, Moment } from './api.ts'

/** Local wall clock times come as "2026-12-30T08:00". Reading them as UTC keeps the browser's zone out. */
const asDate = (local: string) => new Date(`${local}:00Z`)
const time = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })
const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' })
const day = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })

export const formatTime = (moment: Moment) => `${time.format(asDate(moment.local))} ${moment.zone}`
export const formatMoment = (moment: Moment) => `${day.format(asDate(moment.local))}, ${formatTime(moment)}`

/** Without the date: "Wed 4:41 PM MST". */
export const formatArrival = (moment: Moment) => `${weekday.format(asDate(moment.local))} ${formatTime(moment)}`

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`
}

/** A departure as typed into the form: "Wed, Dec 17, 2025, 4:00 AM". */
export function formatDeparture(local: string): string {
  const date = asDate(local)
  return `${day.format(date)}, ${date.getUTCFullYear()}, ${time.format(date)}`
}

export const formatMiles = (miles: number) => `${Math.round(miles).toLocaleString('en-US')} mi`

export function formatWeather(point: Checkpoint): string {
  const parts = [`Wind ${Math.round(point.wind_mph)} mph, gusts ${Math.round(point.gust_mph)}`]
  if (point.rain_in_hr >= 0.005) parts.push(`rain ${point.rain_in_hr.toFixed(2)} in/hr`)
  if (point.snow_in_hr >= 0.005) parts.push(`snow ${point.snow_in_hr.toFixed(2)} in/hr`)
  return parts.join(', ')
}

/** Tomorrow at 8 am. Always in the future, whatever the origin's time zone. */
export function defaultDeparture(): string {
  const date = new Date(Date.now() + 24 * 3600_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T08:00`
}
