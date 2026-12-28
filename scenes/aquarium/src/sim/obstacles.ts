// Where the solid things in the tank are, as a raster of heights.
//
// Every solid is treated as a column from its top down to the floor: the substrate, and
// later the stones, wood and pebbles. That is exact for this build, which has no caves or
// overhangs, and it makes "is this point inside something?" one array lookup.
// Creature motion and the clearance tests are built on it.
//
// three's core only, so it runs in the browser and in the node tests.

import { Vector3, type BufferGeometry, type Matrix4 } from 'three'
import { INNER } from '../data/build'
import { FLOOR_Y } from '../scene/equipment/layout'

const a = new Vector3()
const b = new Vector3()
const c = new Vector3()

export class ObstacleField {
  /** Size of one raster cell in cm. */
  readonly cellCm: number
  /** Raster size: columns along x, rows along z. */
  readonly cols: number
  readonly rows: number
  /** Height of the tallest solid over each cell, sampled at the cell's centre. */
  private readonly heights: Float32Array

  constructor(cellCm = 0.5) {
    this.cellCm = cellCm
    this.cols = Math.ceil((INNER.xMax - INNER.xMin) / cellCm)
    this.rows = Math.ceil((INNER.zMax - INNER.zMin) / cellCm)
    this.heights = new Float32Array(this.cols * this.rows).fill(FLOOR_Y)
  }

  /** x of the centre of a column of cells. */
  xOf(col: number): number {
    return INNER.xMin + (col + 0.5) * this.cellCm
  }

  /** z of the centre of a row of cells. */
  zOf(row: number): number {
    return INNER.zMin + (row + 0.5) * this.cellCm
  }

  /** Height stored for one cell. */
  cellTop(col: number, row: number): number {
    return this.heights[row * this.cols + col]!
  }

  /** A copy of this field, to add more to without changing the original. */
  clone(): ObstacleField {
    const copy = new ObstacleField(this.cellCm)
    copy.heights.set(this.heights)
    return copy
  }

  /** Adds an upright box: everything from the floor up to `top` over the given span of x and z. */
  addBox(xMin: number, xMax: number, zMin: number, zMax: number, top: number): void {
    for (let row = 0; row < this.rows; row++) {
      const z = this.zOf(row)
      if (z < zMin || z > zMax) continue
      for (let col = 0; col < this.cols; col++) {
        const x = this.xOf(col)
        if (x >= xMin && x <= xMax) this.raise(col, row, top)
      }
    }
  }

  private raise(col: number, row: number, height: number): void {
    const i = row * this.cols + col
    if (height > this.heights[i]!) this.heights[i] = height
  }

  /** Adds ground whose top is `fn(x, z)`. */
  addHeightfield(fn: (x: number, z: number) => number): void {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        this.raise(col, row, fn(this.xOf(col), this.zOf(row)))
      }
    }
  }

  /**
   * Adds a mesh, placed by `matrixWorld`, by rasterising its triangles from above. Where
   * triangles overlap the highest wins, so what is kept is the mesh's top surface.
   */
  addMesh(geometry: BufferGeometry, matrixWorld: Matrix4): void {
    const position = geometry.getAttribute('position')
    const index = geometry.getIndex()
    const count = index ? index.count : position.count
    for (let i = 0; i < count; i += 3) {
      const ia = index ? index.getX(i) : i
      const ib = index ? index.getX(i + 1) : i + 1
      const ic = index ? index.getX(i + 2) : i + 2
      a.fromBufferAttribute(position, ia).applyMatrix4(matrixWorld)
      b.fromBufferAttribute(position, ib).applyMatrix4(matrixWorld)
      c.fromBufferAttribute(position, ic).applyMatrix4(matrixWorld)
      this.rasterise(a, b, c)
    }
  }

  private rasterise(p: Vector3, q: Vector3, r: Vector3): void {
    // Twice the triangle's area seen from above. Upright triangles cover no cells.
    const area = (q.x - p.x) * (r.z - p.z) - (r.x - p.x) * (q.z - p.z)
    if (Math.abs(area) < 1e-9) return

    const col0 = Math.max(0, Math.floor((Math.min(p.x, q.x, r.x) - INNER.xMin) / this.cellCm))
    const col1 = Math.min(
      this.cols - 1,
      Math.floor((Math.max(p.x, q.x, r.x) - INNER.xMin) / this.cellCm),
    )
    const row0 = Math.max(0, Math.floor((Math.min(p.z, q.z, r.z) - INNER.zMin) / this.cellCm))
    const row1 = Math.min(
      this.rows - 1,
      Math.floor((Math.max(p.z, q.z, r.z) - INNER.zMin) / this.cellCm),
    )
    // A hair of slack, so a cell centre exactly on a shared edge isn't missed by both triangles.
    const slack = -1e-6
    for (let row = row0; row <= row1; row++) {
      const z = this.zOf(row)
      for (let col = col0; col <= col1; col++) {
        const x = this.xOf(col)
        const wq = ((x - p.x) * (r.z - p.z) - (r.x - p.x) * (z - p.z)) / area
        const wr = ((q.x - p.x) * (z - p.z) - (x - p.x) * (q.z - p.z)) / area
        const wp = 1 - wq - wr
        if (wp < slack || wq < slack || wr < slack) continue
        this.raise(col, row, wp * p.y + wq * q.y + wr * r.y)
      }
    }
  }

  private inTank(x: number, z: number): boolean {
    return x >= INNER.xMin && x <= INNER.xMax && z >= INNER.zMin && z <= INNER.zMax
  }

  /** Height stored for the cell containing (x, z). */
  private cellHeight(x: number, z: number): number {
    const col = Math.min(this.cols - 1, Math.max(0, Math.floor((x - INNER.xMin) / this.cellCm)))
    const row = Math.min(this.rows - 1, Math.max(0, Math.floor((z - INNER.zMin) / this.cellCm)))
    return this.heights[row * this.cols + col]!
  }

  /**
   * Height of the top of whatever is at (x, z), read smoothly between cell centres.
   * Infinity outside the glass.
   */
  topAt(x: number, z: number): number {
    if (!this.inTank(x, z)) return Infinity
    const fx = Math.min(this.cols - 1, Math.max(0, (x - INNER.xMin) / this.cellCm - 0.5))
    const fz = Math.min(this.rows - 1, Math.max(0, (z - INNER.zMin) / this.cellCm - 0.5))
    const col0 = Math.floor(fx)
    const row0 = Math.floor(fz)
    const col1 = Math.min(this.cols - 1, col0 + 1)
    const row1 = Math.min(this.rows - 1, row0 + 1)
    const tx = fx - col0
    const tz = fz - row0
    const h = this.heights
    const back = h[row0 * this.cols + col0]! * (1 - tx) + h[row0 * this.cols + col1]! * tx
    const front = h[row1 * this.cols + col0]! * (1 - tx) + h[row1 * this.cols + col1]! * tx
    return back * (1 - tz) + front * tz
  }

  /**
   * True when the point is in a solid, in the glass or outside the tank. With an
   * `allowance`, also true when it is within that many cm of one, in any direction: use
   * a creature's body radius to ask whether its whole body is clear.
   */
  isInside(p: { x: number; y: number; z: number }, allowance = 0): boolean {
    if (
      p.x - allowance < INNER.xMin ||
      p.x + allowance > INNER.xMax ||
      p.z - allowance < INNER.zMin ||
      p.z + allowance > INNER.zMax
    ) {
      return true
    }
    if (allowance <= 0) return p.y < this.cellHeight(p.x, p.z)

    // Any column within the allowance sideways whose top is within it of the point.
    const reach = Math.ceil(allowance / this.cellCm)
    for (let dz = -reach; dz <= reach; dz++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const sideways = Math.hypot(dx, dz) * this.cellCm
        if (sideways > allowance) continue
        const top = this.cellHeight(p.x + dx * this.cellCm, p.z + dz * this.cellCm)
        // Beside a column the gap is sideways; above it, it is what is left of the allowance.
        const above = Math.sqrt(allowance * allowance - sideways * sideways)
        if (p.y - above < top) return true
      }
    }
    return false
  }
}
