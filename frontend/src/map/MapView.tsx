import 'maplibre-gl/dist/maplibre-gl.css'

import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useMemo, useRef, useState } from 'react'

import type { Heatmap, LayerName, Plan } from '../api.ts'
import { formatDuration, formatMiles, formatMoment, formatTime, formatWeather } from '../format.ts'
import { RISK_COLOR, RISK_LABEL, RISK_LEVELS } from '../risk.ts'
import { HeatmapImage } from './heatmapImage.ts'
import { labelSpots, truckTracker } from './path.ts'

maplibregl.setWorkerUrl(workerUrl)

const STYLE = 'https://tiles.openfreemap.org/styles/positron'
const US: [number, number, number, number] = [-124.5, 25, -67, 49.2]
const US_PADDING = 20
const EMPTY = { type: 'FeatureCollection' as const, features: [] }

const riskColor = [
  'match',
  ['get', 'risk'],
  ...RISK_LEVELS.flatMap((level) => [level, RISK_COLOR[level]]),
  '#888',
] as unknown as ExpressionSpecification

interface Props {
  plan: Plan | null
  selected: number
  heatmap: Heatmap | null
  layer: LayerName
  hour: number
  focused: number | null
  onSelect: (route: number) => void
  onFocus: (checkpoint: number | null) => void
}

export default function MapView(props: Props) {
  const { plan, selected, heatmap, layer, hour, focused } = props
  const container = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<maplibregl.Map | null>(null)
  const [failed, setFailed] = useState(false)
  // The map's event handlers are added once, so they read the newest props from here.
  const latest = useRef(props)
  useEffect(() => {
    latest.current = props
  })

  useEffect(() => {
    const instance = new maplibregl.Map({
      container: container.current!,
      style: STYLE,
      bounds: US,
      fitBoundsOptions: { padding: US_PADDING },
      attributionControl: { compact: true },
      dragRotate: false,
      pitchWithRotate: false,
      maxZoom: 14,
    })
    instance.touchZoomRotate.disableRotation()
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    // Not 'load', which also waits for the background tiles and would hold back the routes.
    instance.once('style.load', () => {
      addLayers(instance)
      addHandlers(instance, latest)
      setMap(instance)
    })
    instance.on('error', () => {
      if (!instance.isStyleLoaded() && !instance.getSource('routes')) setFailed(true)
    })
    return () => instance.remove()
  }, [])

  // Routes and checkpoints
  useEffect(() => {
    if (!map) return
    const routes = map.getSource<GeoJSONSource>('routes')!
    const checkpoints = map.getSource<GeoJSONSource>('checkpoints')!
    routes.setData(plan ? {
      type: 'FeatureCollection',
      features: plan.routes.flatMap((route, index) =>
        route.sections.map((section) => ({
          type: 'Feature' as const,
          properties: { route: index, risk: section.risk },
          geometry: { type: 'LineString' as const, coordinates: section.coordinates },
        })),
      ),
    } : EMPTY)
    checkpoints.setData(plan ? {
      type: 'FeatureCollection',
      features: plan.routes.flatMap((route, index) =>
        route.checkpoints.map((point, i) => ({
          type: 'Feature' as const,
          id: index * 10_000 + i,
          properties: {
            route: index,
            index: i,
            risk: point.risk,
            // Shown when zoomed in. Fewer labels on trips with many checkpoints.
            rank: i % 8 === 0 ? 0 : i % 4 === 0 ? 1 : 2,
            time: formatTime(point.arrival),
          },
          geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
        })),
      ),
    } : EMPTY)
    // Without a plan, on the start page, the whole country.
    const bounds = plan ? new maplibregl.LngLatBounds() : maplibregl.LngLatBounds.convert(US)
    for (const route of plan?.routes ?? []) {
      for (const section of route.sections) for (const point of section.coordinates) bounds.extend(point)
    }
    const fit = (duration: number) => map.fitBounds(bounds, { padding: plan ? fitPadding(map) : US_PADDING, duration })
    fit(900)
    // On a phone the map grows when results arrive, which would stop the movement half way.
    // Once the driver has moved the map, it is left alone.
    const refit = () => fit(0)
    const release = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) map.off('resize', refit)
    }
    map.on('resize', refit)
    map.on('movestart', release)
    return () => {
      map.off('resize', refit)
      map.off('movestart', release)
    }
  }, [map, plan])

  useEffect(() => {
    if (!map) return
    const isSelected: ExpressionSpecification = ['==', ['get', 'route'], selected]
    map.setFilter('route-other-casing', ['!', isSelected])
    map.setFilter('route-other', ['!', isSelected])
    map.setFilter('route-casing', isSelected)
    map.setFilter('route-line', isSelected)
    map.setFilter('checkpoint', isSelected)
    map.setFilter('checkpoint-time', isSelected)
  }, [map, plan, selected])

  // Start and end pins
  useEffect(() => {
    if (!map || !plan) return
    const points = plan.routes[0].checkpoints
    const pins = [points[0], points[points.length - 1]].map((point, i) => {
      const element = document.createElement('div')
      element.className = 'pin'
      element.textContent = i ? 'B' : 'A'
      return new maplibregl.Marker({ element }).setLngLat([point.lon, point.lat]).addTo(map)
    })
    return () => pins.forEach((pin) => pin.remove())
  }, [map, plan])

  // A summary on each route, which also selects it
  useEffect(() => {
    if (!map || !plan) return
    const spots = labelSpots(plan.routes)
    const markers = plan.routes.map((route, index) => {
      const element = document.createElement('button')
      element.type = 'button'
      element.className = index === selected ? 'route-label is-selected' : 'route-label'
      element.style.setProperty('--risk', RISK_COLOR[route.worst])
      element.setAttribute('aria-pressed', String(index === selected))
      const time = document.createElement('strong')
      time.textContent = formatDuration(route.minutes)
      const risk = document.createElement('span')
      const miles = Math.max(route.miles_by_risk[route.worst], 1)
      risk.textContent = route.worst === 'low' ? 'Low risk' : `${formatMiles(miles)} ${RISK_LABEL[route.worst]}`
      element.append(time, risk)
      element.addEventListener('click', (event) => {
        event.stopPropagation()
        latest.current.onSelect(index)
      })
      const { position, above } = spots[index]
      return new maplibregl.Marker({ element, anchor: above ? 'bottom' : 'top', offset: [0, above ? -10 : 10] })
        .setLngLat(position)
        .addTo(map)
    })
    return () => markers.forEach((marker) => marker.remove())
  }, [map, plan, selected])

  // Heatmap
  const image = useMemo(() => (heatmap ? new HeatmapImage(heatmap) : null), [heatmap])
  useEffect(() => {
    if (!map || !image) return
    map.addSource('heatmap', {
      type: 'canvas',
      canvas: image.canvas,
      coordinates: image.corners,
      animate: false,
    })
    map.addLayer(
      { id: 'heatmap', type: 'raster', source: 'heatmap', paint: { 'raster-fade-duration': 0 } },
      'route-other-casing',
    )
    return () => {
      map.removeLayer('heatmap')
      map.removeSource('heatmap')
    }
  }, [map, image])
  useEffect(() => {
    if (!map || !image) return
    image.draw(layer, hour)
    // Uploads the new picture once, without redrawing the map all the time.
    const source = map.getSource<maplibregl.CanvasSource>('heatmap')!
    source.play()
    source.pause()
    map.triggerRepaint()
  }, [map, image, layer, hour])

  // The truck at the slider's hour
  const truck = useRef<maplibregl.Marker | null>(null)
  const track = useMemo(
    () => (plan ? truckTracker(plan.routes[selected], plan.departure.utc) : null),
    [plan, selected],
  )
  useEffect(() => {
    if (!map || !plan) return
    const element = document.createElement('div')
    element.className = 'truck'
    element.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 6h12v10H2zM15 9h4l3 4v3h-7z"/><circle cx="6.5" cy="17.5" r="2"/><circle cx="18" cy="17.5" r="2"/></svg>'
    truck.current = new maplibregl.Marker({ element }).setLngLat([0, 0]).addTo(map)
    return () => {
      truck.current?.remove()
      truck.current = null
    }
  }, [map, plan])
  useEffect(() => {
    if (track) truck.current?.setLngLat(track(hour))
  }, [map, track, hour])

  // Details of the checkpoint under the pointer or picked in the list
  useEffect(() => {
    if (!map || !plan || focused === null) return
    const point = plan.routes[selected].checkpoints[focused]
    if (!point) return
    const content = document.createElement('div')
    const lines: [string, string][] = [
      ['popup-risk', RISK_LABEL[point.risk]],
      ['popup-time', `Mile ${formatMiles(point.mile).replace(' mi', '')}, ${formatMoment(point.arrival)}`],
      ['popup-weather', formatWeather(point)],
    ]
    if (point.load_rule) lines.push(['popup-rule', `Load rule: ${point.load_rule}`])
    for (const [className, text] of lines) {
      const line = document.createElement('div')
      line.className = className
      line.textContent = text
      if (className === 'popup-risk') line.style.setProperty('--risk', RISK_COLOR[point.risk])
      content.append(line)
    }
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12, maxWidth: '260px' })
      .setLngLat([point.lon, point.lat])
      .setDOMContent(content)
      .addTo(map)
    return () => {
      popup.remove()
    }
  }, [map, plan, selected, focused])

  return (
    <div className="map-canvas" ref={container}>
      {failed && <p className="map-error">The map background could not load. Reload the page to try again.</p>}
    </div>
  )
}

function fitPadding(map: maplibregl.Map) {
  const { clientWidth, clientHeight } = map.getContainer()
  // Leaves room for the timeline at the bottom, which is taller on a phone, and for the labels.
  const timeline = clientWidth < 600 ? 230 : 150
  return {
    top: Math.min(72, clientHeight * 0.14),
    bottom: Math.min(timeline + 50, clientHeight * 0.54),
    left: Math.min(48, clientWidth * 0.08),
    right: Math.min(56, clientWidth * 0.12),
  }
}

function addLayers(map: maplibregl.Map) {
  map.addSource('routes', { type: 'geojson', data: EMPTY })
  map.addSource('checkpoints', { type: 'geojson', data: EMPTY })
  const firstLabel = map.getStyle().layers.find((layer) => layer.type === 'symbol')?.id
  const line = (id: string, color: string | ExpressionSpecification, width: number, opacity = 1) =>
    map.addLayer(
      {
        id,
        type: 'line',
        source: 'routes',
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': color, 'line-width': width, 'line-opacity': opacity },
      },
      firstLabel,
    )
  line('route-other-casing', '#ffffff', 6, 0.9)
  line('route-other', riskColor, 3, 0.6)
  line('route-casing', '#17324a', 9)
  line('route-line', riskColor, 5)
  map.addLayer({
    id: 'checkpoint',
    type: 'circle',
    source: 'checkpoints',
    paint: {
      'circle-color': riskColor,
      'circle-stroke-color': '#ffffff',
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 3, 3, 7, 6, 10, 8],
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 3, 1, 7, 2],
    },
  })
  map.addLayer({
    id: 'checkpoint-time',
    type: 'symbol',
    source: 'checkpoints',
    layout: {
      'text-field': ['get', 'time'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 11,
      'text-variable-anchor': ['bottom', 'top', 'left', 'right'],
      'text-radial-offset': 0.9,
      'text-padding': 16,
      'symbol-sort-key': ['get', 'rank'],
      'text-optional': true,
    },
    paint: { 'text-color': '#17324a', 'text-halo-color': '#ffffff', 'text-halo-width': 1.6 },
  })
}

function addHandlers(map: maplibregl.Map, latest: { current: Props }) {
  const pointer = (on: boolean) => () => {
    map.getCanvas().style.cursor = on ? 'pointer' : ''
  }
  for (const id of ['route-other', 'route-other-casing']) {
    map.on('mouseenter', id, pointer(true))
    map.on('mouseleave', id, pointer(false))
  }
  const focus = (event: maplibregl.MapLayerMouseEvent) => {
    const index = event.features?.[0]?.properties.index
    if (typeof index === 'number' && index !== latest.current.focused) latest.current.onFocus(index)
    pointer(true)()
  }
  map.on('mousemove', 'checkpoint', focus)
  map.on('mouseleave', 'checkpoint', () => {
    pointer(false)()
    latest.current.onFocus(null)
  })
  map.on('click', (event) => {
    const { x, y } = event.point
    const near: [[number, number], [number, number]] = [[x - 8, y - 8], [x + 8, y + 8]]
    const [checkpoint] = map.queryRenderedFeatures(near, { layers: ['checkpoint'] })
    if (checkpoint) return latest.current.onFocus(checkpoint.properties.index)
    const [route] = map.queryRenderedFeatures(near, { layers: ['route-other'] })
    if (route) latest.current.onSelect(route.properties.route)
    else latest.current.onFocus(null)
  })
}
