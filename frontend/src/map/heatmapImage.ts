import type { Heatmap, LayerName } from '../api.ts'
import { RISK_COLOR, RISK_LEVELS, toSeverity } from '../risk.ts'

type Corner = [number, number]

const RADIANS = Math.PI / 180
const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * RADIANS) / 2))
const latitude = (y: number) => (2 * Math.atan(Math.exp(y)) - Math.PI / 2) / RADIANS

const MAX_PIXELS = 90_000
const COLOR_STEPS = 256

/**
 * Draws the forecast grid as one small image that the map stretches over the corridor.
 *
 * Which grid cells feed each pixel, and by how much, is worked out once. Moving the slider only
 * blends numbers and looks up colours, so a frame takes a few milliseconds.
 */
export class HeatmapImage {
  readonly canvas = document.createElement('canvas')
  /** Top left, top right, bottom right, bottom left, as MapLibre wants them. */
  readonly corners: [Corner, Corner, Corner, Corner]

  private readonly pixels: ImageData
  private readonly context: CanvasRenderingContext2D
  private readonly covered: Int32Array
  private readonly cells: Int32Array
  private readonly weights: Float32Array
  private readonly coverage: Float32Array
  private readonly severity = new Map<LayerName, Float32Array>()
  private readonly current: Float32Array
  private readonly data: Heatmap

  constructor(data: Heatmap) {
    this.data = data
    this.current = new Float32Array(data.cells.length)
    const rows = data.cells.map((cell) => cell[0])
    const columns = data.cells.map((cell) => cell[1])
    const south = Math.min(...rows) - 1
    const north = Math.max(...rows) + 1
    const west = Math.min(...columns) - 1
    const east = Math.max(...columns) + 1
    const { step } = data
    const top = mercatorY(north * step)
    const bottom = mercatorY(south * step)
    this.corners = [
      [west * step, north * step],
      [east * step, north * step],
      [east * step, south * step],
      [west * step, south * step],
    ]

    const ratio = ((east - west) * step * RADIANS) / (top - bottom)
    const height = Math.max(2, Math.round(Math.sqrt(MAX_PIXELS / ratio)))
    const width = Math.max(2, Math.round(height * ratio))
    this.canvas.width = width
    this.canvas.height = height
    this.context = this.canvas.getContext('2d')!
    this.pixels = this.context.createImageData(width, height)

    const span = east - west + 1
    const index = new Map(data.cells.map(([row, column], i) => [(row - south) * span + column - west, i]))
    const covered: number[] = []
    const cells: number[] = []
    const weights: number[] = []
    const coverage: number[] = []
    for (let y = 0; y < height; y++) {
      const row = latitude(top - ((y + 0.5) / height) * (top - bottom)) / step - south
      for (let x = 0; x < width; x++) {
        const column = ((x + 0.5) / width) * (east - west)
        const r = Math.floor(row)
        const c = Math.floor(column)
        const near: [number, number][] = []
        let total = 0
        for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
          const cell = index.get((r + dr) * span + c + dc)
          const weight = (1 - Math.abs(row - r - dr)) * (1 - Math.abs(column - c - dc))
          if (cell === undefined || weight <= 0) continue
          near.push([cell, weight])
          total += weight
        }
        if (total < 0.02) continue
        covered.push(y * width + x)
        // Fades out towards the edge of the corridor.
        coverage.push(total * total * (3 - 2 * total))
        for (let i = 0; i < 4; i++) {
          cells.push(near[i]?.[0] ?? 0)
          weights.push((near[i]?.[1] ?? 0) / total)
        }
      }
    }
    this.covered = Int32Array.from(covered)
    this.cells = Int32Array.from(cells)
    this.weights = Float32Array.from(weights)
    this.coverage = Float32Array.from(coverage)
  }

  draw(layer: LayerName, hour: number): void {
    const { current, cells, weights, covered, coverage } = this
    const values = this.valuesFor(layer)
    const hours = this.data.hours + 1
    const before = Math.min(Math.floor(hour), hours - 1)
    const after = Math.min(before + 1, hours - 1)
    const t = hour - before
    for (let i = 0; i < current.length; i++) {
      current[i] = values[i * hours + before] * (1 - t) + values[i * hours + after] * t
    }
    const out = this.pixels.data
    for (let i = 0, k = 0; i < covered.length; i++, k += 4) {
      const value =
        current[cells[k]] * weights[k] +
        current[cells[k + 1]] * weights[k + 1] +
        current[cells[k + 2]] * weights[k + 2] +
        current[cells[k + 3]] * weights[k + 3]
      const color = Math.min(Math.round((value / 4) * (COLOR_STEPS - 1)), COLOR_STEPS - 1) * 4
      const pixel = covered[i] * 4
      out[pixel] = PALETTE[color]
      out[pixel + 1] = PALETTE[color + 1]
      out[pixel + 2] = PALETTE[color + 2]
      out[pixel + 3] = PALETTE[color + 3] * coverage[i]
    }
    this.context.putImageData(this.pixels, 0, 0)
  }

  private valuesFor(layer: LayerName): Float32Array {
    let values = this.severity.get(layer)
    if (!values) {
      values = Float32Array.from(this.data.layers[layer].flat(), (value) => toSeverity(layer, value))
      this.severity.set(layer, values)
    }
    return values
  }
}

/** Colours for 0 to 4, changing quickly at each whole number so the levels stay readable. */
const PALETTE = buildPalette()

function buildPalette(): Uint8ClampedArray {
  const colors = RISK_LEVELS.map((level) => {
    const value = parseInt(RISK_COLOR[level].slice(1), 16)
    return [value >> 16, (value >> 8) & 255, value & 255]
  })
  const opacity = [0.12, 0.34, 0.52, 0.62, 0.7, 0.76]
  const palette = new Uint8ClampedArray(COLOR_STEPS * 4)
  for (let i = 0; i < COLOR_STEPS; i++) {
    const severity = (i / (COLOR_STEPS - 1)) * 4
    const level = Math.min(Math.floor(severity), 4)
    // Blends over the last fifth of a level.
    const blend = level < 4 ? Math.max(0, (severity - level - 0.8) / 0.2) : 0
    const from = colors[level]
    const to = colors[Math.min(level + 1, 4)]
    for (let c = 0; c < 3; c++) palette[i * 4 + c] = from[c] + (to[c] - from[c]) * blend
    palette[i * 4 + 3] = 255 * (opacity[level] + (opacity[level + 1] - opacity[level]) * (severity - level))
  }
  return palette
}
