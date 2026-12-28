// How deeply two placed meshes run into each other.
//
// Each mesh is rasterised from above into the lowest and highest surface over every
// 0.25 cm cell. Where both meshes cover a cell and their spans overlap, they intersect
// there. The depth of the intersection is the smaller of how tall it is and how wide it
// is, so two stones that merely touch along a steep face score near zero.

import { Vector3, type BufferGeometry, type Matrix4 } from 'three'

const CELL = 0.25

interface Spans {
  x0: number
  z0: number
  cols: number
  rows: number
  low: Float32Array
  high: Float32Array
}

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()

function spansOf(geometry: BufferGeometry, matrix: Matrix4, box: { x0: number; z0: number; x1: number; z1: number }): Spans {
  const cols = Math.ceil((box.x1 - box.x0) / CELL)
  const rows = Math.ceil((box.z1 - box.z0) / CELL)
  const low = new Float32Array(cols * rows).fill(Infinity)
  const high = new Float32Array(cols * rows).fill(-Infinity)
  const position = geometry.getAttribute('position')
  const index = geometry.getIndex()
  const count = index ? index.count : position.count
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix)
    b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1).applyMatrix4(matrix)
    c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2).applyMatrix4(matrix)
    const area = (b.x - a.x) * (c.z - a.z) - (c.x - a.x) * (b.z - a.z)
    if (Math.abs(area) < 1e-9) continue
    const col0 = Math.max(0, Math.floor((Math.min(a.x, b.x, c.x) - box.x0) / CELL))
    const col1 = Math.min(cols - 1, Math.floor((Math.max(a.x, b.x, c.x) - box.x0) / CELL))
    const row0 = Math.max(0, Math.floor((Math.min(a.z, b.z, c.z) - box.z0) / CELL))
    const row1 = Math.min(rows - 1, Math.floor((Math.max(a.z, b.z, c.z) - box.z0) / CELL))
    for (let row = row0; row <= row1; row++) {
      const z = box.z0 + (row + 0.5) * CELL
      for (let col = col0; col <= col1; col++) {
        const x = box.x0 + (col + 0.5) * CELL
        const wb = ((x - a.x) * (c.z - a.z) - (c.x - a.x) * (z - a.z)) / area
        const wc = ((b.x - a.x) * (z - a.z) - (x - a.x) * (b.z - a.z)) / area
        const wa = 1 - wb - wc
        if (wa < -1e-6 || wb < -1e-6 || wc < -1e-6) continue
        const y = wa * a.y + wb * b.y + wc * c.y
        const cell = row * cols + col
        if (y < low[cell]!) low[cell] = y
        if (y > high[cell]!) high[cell] = y
      }
    }
  }
  return { x0: box.x0, z0: box.z0, cols, rows, low, high }
}

interface Solid {
  geometry: BufferGeometry
  matrix: Matrix4
  bounds: { min: { x: number; z: number }; max: { x: number; z: number } }
}

/** Depth in cm to which two placed meshes intersect; 0 if they don't. */
export function overlapCm(first: Solid, second: Solid): number {
  const box = {
    x0: Math.max(first.bounds.min.x, second.bounds.min.x),
    z0: Math.max(first.bounds.min.z, second.bounds.min.z),
    x1: Math.min(first.bounds.max.x, second.bounds.max.x),
    z1: Math.min(first.bounds.max.z, second.bounds.max.z),
  }
  if (box.x1 <= box.x0 || box.z1 <= box.z0) return 0
  const p = spansOf(first.geometry, first.matrix, box)
  const q = spansOf(second.geometry, second.matrix, box)

  const { cols, rows } = p
  const inside = new Uint8Array(cols * rows)
  let tallest = 0
  for (let i = 0; i < inside.length; i++) {
    const depth = Math.min(p.high[i]!, q.high[i]!) - Math.max(p.low[i]!, q.low[i]!)
    if (depth > 0) {
      inside[i] = 1
      tallest = Math.max(tallest, depth)
    }
  }
  if (tallest === 0) return 0

  // Width of the intersection: twice the farthest any of its cells is from its edge.
  let deepest = 0
  const reach = Math.ceil(Math.min(cols, rows) / 2) + 1
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!inside[row * cols + col]) continue
      let toEdge = Infinity
      for (let dr = -reach; dr <= reach && toEdge > 0; dr++) {
        for (let dc = -reach; dc <= reach; dc++) {
          const r = row + dr
          const k = col + dc
          const out = r < 0 || r >= rows || k < 0 || k >= cols || !inside[r * cols + k]
          if (out) toEdge = Math.min(toEdge, Math.hypot(dr, dc) - 0.5)
        }
      }
      deepest = Math.max(deepest, toEdge)
    }
  }
  return Math.min(tallest, 2 * Math.max(0, deepest) * CELL)
}
