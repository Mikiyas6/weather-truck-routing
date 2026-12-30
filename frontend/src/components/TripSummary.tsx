import type { TripRequest } from '../api.ts'
import { formatDeparture } from '../format.ts'

/** The trip in two lines. Takes the form's place, so all three routes fit on the screen. */
export function TripSummary({ trip, onEdit }: { trip: TripRequest; onEdit: () => void }) {
  const town = (label: string) => label.split(',')[0]
  return (
    <section className="trip-summary" aria-label="Your trip">
      <div>
        <h2>{town(trip.origin.label)} to {town(trip.destination.label)}</h2>
        <p>Leaves {formatDeparture(trip.departure)}</p>
        <p>{trip.load_lb.toLocaleString('en-US')} lb, weather every {trip.interval_miles} mi</p>
      </div>
      <button type="button" className="secondary" onClick={onEdit}>Change trip</button>
    </section>
  )
}
