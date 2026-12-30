import { useEffect, useId, useState } from 'react'

import { searchPlaces } from '../api.ts'
import type { Place } from '../api.ts'

interface Props {
  label: string
  value: Place | null
  onChange: (place: Place | null) => void
}

/** A text box with place suggestions. The trip only accepts a place picked from the list. */
export function PlaceInput({ label, value, onChange }: Props) {
  const id = useId()
  const [text, setText] = useState(value?.label ?? '')
  const [shown, setShown] = useState(value)
  const [options, setOptions] = useState<Place[]>([])
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [note, setNote] = useState('')

  // The parent changed the place, for example with the swap button.
  if (value !== shown) {
    setShown(value)
    if (value) setText(value.label)
  }

  useEffect(() => {
    if (!open || text.trim().length < 2) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const places = await searchPlaces(text.trim(), controller.signal)
        setOptions(places)
        setActive(0)
        setNote(places.length ? '' : 'No US place found with that name.')
      } catch (error) {
        if (!controller.signal.aborted) setNote((error as Error).message)
      }
    }, 220)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [text, open])

  const pick = (place: Place) => {
    onChange(place)
    setText(place.label)
    setOpen(false)
    setOptions([])
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(false)
    if (!open || !options.length) return
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      setActive((active + step + options.length) % options.length)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      pick(options[active])
    }
  }

  const listed = open && text.trim().length >= 2 && options.length > 0
  return (
    <div className="field place">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        required
        placeholder="City or address"
        aria-expanded={listed}
        aria-controls={`${id}-list`}
        aria-activedescendant={listed ? `${id}-${active}` : undefined}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          setOpen(true)
          setNote('')
          if (value) onChange(null)
        }}
        onFocus={(event) => event.target.select()}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
      />
      {listed && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {options.map((place, i) => (
            <li
              key={`${place.lat},${place.lon}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              // Before the input's blur, which would close the list first.
              onPointerDown={(event) => {
                event.preventDefault()
                pick(place)
              }}
              onPointerEnter={() => setActive(i)}
            >
              {place.label}
            </li>
          ))}
        </ul>
      )}
      {note && <p className="note" role="status">{note}</p>}
    </div>
  )
}
