// What the creatures have to keep clear of, and the surfaces they swim over and walk on.
//
// The habitat field is the hardscape's obstacle field with the solid parts of the plants
// and the in-water equipment added. From it, a `SwimFloor` gives for any spot the lowest height a
// creature of a given size can be at and still be clear of everything: the field spread
// sideways by the creature's size, then smoothed into slopes it can follow. Because the
// floor is continuous, a creature that stays on or above it never jumps.
//
// three's core only, and pure: the same hardscape always gives the same habitat.

import { Matrix4, Vector3 } from 'three'
import { INNER } from '../../data/build'
import { addEquipmentKeepOut } from '../../scene/equipment/keepOut'
import { obstacleFieldOf, type Hardscape } from '../../scene/hardscape/source'
import { buildPlants, type PlantScene } from '../../scene/plants/layout'
import { ObstacleField } from '../obstacles'

const identity = new Matrix4()

/** The crown of a rooted rosette, where its leaf stalks crowd together: a small upright box. */
const CROWN = { radius: 1.2, height: 4.5 }

/**
 * Where the leaves are: over each cell of the tank floor, the lowest and the highest
 * leaf above it. Leaves are not solid, so they are not in the obstacle field; the
 * creatures that stand and walk on things use this to keep from standing in one.
 */
export class Canopy {
  private readonly cols: number
  private readonly rows: number
  private readonly low: Float32Array
  private readonly high: Float32Array

  constructor(private readonly cell: number) {
    this.cols = Math.ceil((INNER.xMax - INNER.xMin) / cell)
    this.rows = Math.ceil((INNER.zMax - INNER.zMin) / cell)
    this.low = new Float32Array(this.cols * this.rows).fill(Infinity)
    this.high = new Float32Array(this.cols * this.rows).fill(-Infinity)
  }

  add(x: number, y: number, z: number): void {
    const col = Math.floor((x - INNER.xMin) / this.cell)
    const row = Math.floor((z - INNER.zMin) / this.cell)
    if (col < 0 || col >= this.cols || row < 0 || row >= this.rows) return
    const i = row * this.cols + col
    if (y < this.low[i]!) this.low[i] = y
    if (y > this.high[i]!) this.high[i] = y
  }

  /** True when a leaf is within `reach` cm sideways of (x, z), somewhere between the heights y0 and y1. */
  near(x: number, z: number, y0: number, y1: number, reach: number): boolean {
    const span = Math.ceil(reach / this.cell)
    const col = Math.floor((x - INNER.xMin) / this.cell)
    const row = Math.floor((z - INNER.zMin) / this.cell)
    for (let dr = -span; dr <= span; dr++) {
      for (let dc = -span; dc <= span; dc++) {
        const r = row + dr
        const c = col + dc
        if (r < 0 || r >= this.rows || c < 0 || c >= this.cols) continue
        const i = r * this.cols + c
        if (this.low[i]! <= y1 && this.high[i]! >= y0) return true
      }
    }
    return false
  }
}

const canopies = new WeakMap<ObstacleField, Canopy>()
const leafVertices = new WeakMap<ObstacleField, Float32Array>()

/** The canopy that goes with a habitat field, if it was built by `buildHabitatField`. */
export function canopyFor(field: ObstacleField): Canopy | undefined {
  return canopies.get(field)
}

/**
 * Every vertex of every leaf at rest, in the tank, as x, y, z one after another, for a
 * habitat field built by `buildHabitatField`. Empty for any other field.
 */
export function leafVerticesFor(field: ObstacleField): Float32Array {
  return leafVertices.get(field) ?? new Float32Array(0)
}

/** The canopy of the leaves, and every vertex of every leaf. */
function leavesOf(plants: PlantScene, cell: number): { canopy: Canopy; vertices: Float32Array } {
  const canopy = new Canopy(cell)
  const v = new Vector3()
  let total = 0
  for (const batch of plants.leaves) total += batch.count * batch.geometry.getAttribute('position').count
  const vertices = new Float32Array(total * 3)
  let next = 0
  for (const batch of plants.leaves) {
    const position = batch.geometry.getAttribute('position')
    for (let i = 0; i < batch.count; i++) {
      const matrix = batch.matrixAt(i)
      for (let k = 0; k < position.count; k++) {
        v.fromBufferAttribute(position, k).applyMatrix4(matrix)
        canopy.add(v.x, v.y, v.z)
        vertices[next++] = v.x
        vertices[next++] = v.y
        vertices[next++] = v.z
      }
    }
  }
  return { canopy, vertices }
}

/** The obstacle field the creatures live in: hardscape, the plants' solid parts and in-water equipment. */
export function buildHabitatField(hardscape: Hardscape): ObstacleField {
  const field = obstacleFieldOf(hardscape).clone()

  // The solid parts of the plants: the rotala's stems, the rhizomes glued to
  // the stones, and the crown of each rooted rosette. Leaves are not solid: fish brush
  // through them, as they do in a real tank.
  const plants = buildPlants(hardscape)
  for (const stems of plants.stems) field.addMesh(stems.geometry, identity)
  for (const id of ['crypt', 'hygrophila'] as const) {
    for (const [x, y, z] of plants.set[id].anchors) {
      field.addBox(x - CROWN.radius, x + CROWN.radius, z - CROWN.radius, z + CROWN.radius, y + CROWN.height)
    }
  }

  addEquipmentKeepOut(field)
  const { canopy, vertices } = leavesOf(plants, field.cellCm)
  canopies.set(field, canopy)
  leafVertices.set(field, vertices)
  return field
}

/**
 * The lowest height at which a creature of a given size is clear of everything in a
 * field, as a continuous surface.
 */
export class SwimFloor {
  private readonly cell: number
  private readonly cols: number
  private readonly rows: number
  private readonly heights: Float32Array
  /** The steepest the surface gets: cm of height per cm sideways. */
  readonly slope: number

  /**
   * @param field   what to keep clear of
   * @param reach   the creature's size: how far from its centre it must be clear, in cm
   * @param slope   the steepest climb the creature makes, cm up per cm along
   */
  constructor(field: ObstacleField, reach: number, slope: number) {
    this.cell = field.cellCm
    this.cols = field.cols
    this.rows = field.rows
    this.slope = slope
    const { cols, rows } = this
    const count = cols * rows

    // 1. Spread the field sideways: over each cell, the highest thing within reach of it.
    //    The extra cell and a half covers a creature anywhere between this cell and its
    //    neighbours, which is what lets `at` blend four cells and stay clear.
    const span = Math.ceil(reach / this.cell) + 1
    const spread = new Float32Array(count)
    const offsets: [number, number][] = []
    for (let dr = -span; dr <= span; dr++) {
      for (let dc = -span; dc <= span; dc++) {
        if (Math.hypot(dr, dc) <= span + 0.5) offsets.push([dr, dc])
      }
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        let highest = -Infinity
        for (const [dr, dc] of offsets) {
          const r = row + dr
          const c = col + dc
          if (r < 0 || r >= rows || c < 0 || c >= cols) continue
          const top = field.cellTop(c, r)
          if (top > highest) highest = top
        }
        spread[row * cols + col] = highest
      }
    }

    // 2. Ease every cliff into a slope: each cell is at least as high as any other cell
    //    less the climb to it. Two sweeps do it exactly for steps along rows, columns and
    //    diagonals.
    const side = slope * this.cell
    const diagonal = side * Math.SQRT2
    const h = spread
    const relax = (i: number, j: number, drop: number) => {
      if (h[j]! - drop > h[i]!) h[i] = h[j]! - drop
    }
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        const i = row * cols + col
        if (col > 0) relax(i, i - 1, side)
        if (row > 0) {
          relax(i, i - cols, side)
          if (col > 0) relax(i, i - cols - 1, diagonal)
          if (col < cols - 1) relax(i, i - cols + 1, diagonal)
        }
      }
    }
    for (let row = rows - 1; row >= 0; row--) {
      for (let col = cols - 1; col >= 0; col--) {
        const i = row * cols + col
        if (col < cols - 1) relax(i, i + 1, side)
        if (row < rows - 1) {
          relax(i, i + cols, side)
          if (col < cols - 1) relax(i, i + cols + 1, diagonal)
          if (col > 0) relax(i, i + cols - 1, diagonal)
        }
      }
    }
    this.heights = h
  }

  /**
   * The height at (x, z) above which a creature's centre is clear by its reach.
   * Continuous. Outside the glass it is the value at the nearest point inside.
   */
  at(x: number, z: number): number {
    const fx = Math.min(this.cols - 1, Math.max(0, (x - INNER.xMin) / this.cell - 0.5))
    const fz = Math.min(this.rows - 1, Math.max(0, (z - INNER.zMin) / this.cell - 0.5))
    const col0 = Math.floor(fx)
    const row0 = Math.floor(fz)
    const col1 = Math.min(this.cols - 1, col0 + 1)
    const row1 = Math.min(this.rows - 1, row0 + 1)
    const tx = fx - col0
    const tz = fz - row0
    const h = this.heights
    const a = h[row0 * this.cols + col0]!
    const b = h[row0 * this.cols + col1]!
    const c = h[row1 * this.cols + col0]!
    const d = h[row1 * this.cols + col1]!
    // Each of the four cells already covers a creature anywhere between them (the
    // extra cell of spread in step 1), so the blend of the four does too.
    return a * (1 - tx) * (1 - tz) + b * tx * (1 - tz) + c * (1 - tx) * tz + d * tx * tz
  }
}
