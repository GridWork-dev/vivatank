// The water a swimmer may be in: clear of every leaf, of the stones and wood, of the
// glass and of the surface.
//
// Fish avoid the leaves. The leaf and habitat fields are combined into one distance: for any
// point in the tank, how much clear water there is around it. It is worked out once, on
// a fine grid, and read back smoothly.
//
// A school is then kept to that water by construction, not by sampling. A swimmer is
// placed as its group's centre plus an offset, and the offset is shortened until it is
// no longer than the room the centre has: every point within that room of the centre is
// clear, whatever the offset was. Room changes smoothly with the centre, so the offset
// does too, and a school simply draws in where the water narrows.
//
// Pure: the same leaves and habitat always give the same water.

import { INNER } from '../../data/build'
import type { SwimFloor } from './habitat'

/** Size of one cell of the grid, in cm. */
const CELL = 0.5
/** The grid covers the tank from the floor to this height. */
const TOP = 34
/** Distances beyond this are not worth telling apart. */
const FAR = 16

/**
 * How much the grid's distance may overstate the true one: a leaf vertex is rounded to
 * the middle of its cell, and the distance is read between cell centres. Each costs half
 * a cell diagonal. A hair more, for rounding.
 */
const SLACK = 2 * ((Math.sqrt(3) / 2) * CELL) + 0.02

/** The squared distance, in cells, from every cell to the nearest seed. Felzenszwalb and Huttenlocher. */
function squaredDistances(seed: Uint8Array, nx: number, ny: number, nz: number): Float32Array {
  const BIG = 1e20
  const grid = new Float32Array(seed.length)
  for (let i = 0; i < seed.length; i++) grid[i] = seed[i] ? 0 : BIG

  const longest = Math.max(nx, ny, nz)
  const f = new Float64Array(longest)
  const v = new Int32Array(longest)
  const z = new Float64Array(longest + 1)

  const pass = (n: number, stride: number, lines: number, base: (line: number) => number) => {
    for (let line = 0; line < lines; line++) {
      const start = base(line)
      for (let q = 0; q < n; q++) f[q] = grid[start + q * stride]!
      let k = 0
      v[0] = 0
      z[0] = -BIG
      z[1] = BIG
      for (let q = 1; q < n; q++) {
        let p = v[k]!
        let s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p)
        while (s <= z[k]!) {
          k--
          p = v[k]!
          s = (f[q]! + q * q - (f[p]! + p * p)) / (2 * q - 2 * p)
        }
        k++
        v[k] = q
        z[k] = s
        z[k + 1] = BIG
      }
      k = 0
      for (let q = 0; q < n; q++) {
        while (z[k + 1]! < q) k++
        const p = v[k]!
        grid[start + q * stride] = (q - p) * (q - p) + f[p]!
      }
    }
  }

  const layer = nx * ny
  pass(nx, 1, ny * nz, (line) => line * nx)
  pass(ny, nx, nx * nz, (line) => Math.floor(line / nx) * layer + (line % nx))
  pass(nz, layer, nx * ny, (line) => line)
  return grid
}

/**
 * How much clear water there is around every point of the tank, for the largest of the
 * schooling species. Smaller ones have a little more than they need.
 */
export class ClearWater {
  private readonly nx = Math.round((INNER.xMax - INNER.xMin) / CELL)
  private readonly ny = Math.round(TOP / CELL)
  private readonly nz = Math.round((INNER.zMax - INNER.zMin) / CELL)
  private readonly distance: Float32Array

  /**
   * @param leaves     x, y, z of every vertex of every leaf, in the tank, one after another
   * @param floor      the lowest height a centre may be at over each spot, clear of anything solid
   * @param allowance  how far above that floor the centre is kept
   * @param leafReach  how far from any leaf vertex the centre is kept
   */
  constructor(
    leaves: ArrayLike<number>,
    floor: Pick<SwimFloor, 'at'>,
    allowance: number,
    private readonly leafReach: number,
  ) {
    const { nx, ny, nz } = this
    const seed = new Uint8Array(nx * ny * nz)

    for (let i = 0; i + 2 < leaves.length; i += 3) {
      const ix = Math.floor((leaves[i]! - INNER.xMin) / CELL)
      const iy = Math.floor(leaves[i + 1]! / CELL)
      const iz = Math.floor((leaves[i + 2]! - INNER.zMin) / CELL)
      if (ix < 0 || ix >= nx || iy < 0 || iy >= ny || iz < 0 || iz >= nz) continue
      seed[(iz * ny + iy) * nx + ix] = 1
    }

    // The solid below the floor, lowered by the leaf reach, so that one distance serves
    // both: the room is the distance less the leaf reach. (Lowering a surface by r puts
    // it at most r farther from any point; so the room found this way is never too much.)
    const high = (x: number, z: number) => floor.at(x, z) + allowance - leafReach
    for (let iz = 0; iz < nz; iz++) {
      const z0 = INNER.zMin + iz * CELL
      for (let ix = 0; ix < nx; ix++) {
        const x0 = INNER.xMin + ix * CELL
        // The highest the floor gets anywhere in this cell.
        const top = Math.max(
          high(x0, z0),
          high(x0 + CELL, z0),
          high(x0, z0 + CELL),
          high(x0 + CELL, z0 + CELL),
          high(x0 + CELL / 2, z0 + CELL / 2),
        )
        for (let iy = 0; iy < ny && iy * CELL < top; iy++) seed[(iz * ny + iy) * nx + ix] = 1
      }
    }

    const squared = squaredDistances(seed, nx, ny, nz)
    this.distance = squared
    for (let i = 0; i < squared.length; i++) squared[i] = Math.min(FAR, Math.sqrt(squared[i]!) * CELL)
  }

  /**
   * How far a centre at (x, y, z) may be moved, in any direction, and stay clear of every
   * leaf, stone, piece of wood and plant stem. Read smoothly between cell centres; never
   * more than the true room. Negative if the point is not clear.
   */
  room(x: number, y: number, z: number): number {
    const { nx, ny, nz, distance } = this
    const fx = Math.min(nx - 1, Math.max(0, (x - INNER.xMin) / CELL - 0.5))
    const fy = Math.min(ny - 1, Math.max(0, y / CELL - 0.5))
    const fz = Math.min(nz - 1, Math.max(0, (z - INNER.zMin) / CELL - 0.5))
    const x0 = Math.floor(fx)
    const y0 = Math.floor(fy)
    const z0 = Math.floor(fz)
    const x1 = Math.min(nx - 1, x0 + 1)
    const y1 = Math.min(ny - 1, y0 + 1)
    const z1 = Math.min(nz - 1, z0 + 1)
    const tx = fx - x0
    const ty = fy - y0
    const tz = fz - z0
    const at = (iz: number, iy: number, ix: number) => distance[(iz * ny + iy) * nx + ix]!
    const lerp = (a: number, b: number, s: number) => a + (b - a) * s
    const row = (iz: number, iy: number) => lerp(at(iz, iy, x0), at(iz, iy, x1), tx)
    const gap = lerp(lerp(row(z0, y0), row(z0, y1), ty), lerp(row(z1, y0), row(z1, y1), ty), tz)
    return gap - this.leafReach - SLACK
  }
}

type Vec3 = [number, number, number]

/** What a swimmer of one species keeps clear of, besides what `ClearWater` knows of. */
export interface Edges {
  water: ClearWater
  /** Kept this far from the glass, in cm. */
  glass: number
  /** The highest its centre goes. */
  ceiling: number
}

/**
 * How far from `c` a swimmer may be put in any direction and still be in clear water:
 * the smallest of its room to the leaves, stones and floor, the glass and the surface.
 * Negative if `c` is not clear itself.
 */
export function roomAt(edges: Edges, c: readonly [number, number, number]): number {
  const [x, y, z] = c
  return Math.min(
    edges.water.room(x, y, z),
    x - INNER.xMin - edges.glass,
    INNER.xMax - x - edges.glass,
    z - INNER.zMin - edges.glass,
    INNER.zMax - z - edges.glass,
    edges.ceiling - y,
  )
}

/**
 * The point that is `target` as far as the water from `c` allows: `target` itself if `c`
 * has the room, otherwise on the way there. Every point it can return is within the room
 * of `c`, so it is clear. `share` (0 to 1) is how much of the room may be used, for a
 * point that is itself to be the centre of something. `c` must be clear.
 */
export function reach(
  edges: Edges,
  c: readonly [number, number, number],
  target: readonly [number, number, number],
  share = 1,
): Vec3 {
  const dx = target[0] - c[0]
  const dy = target[1] - c[1]
  const dz = target[2] - c[2]
  const length = Math.hypot(dx, dy, dz)
  if (length < 1e-9) return [c[0], c[1], c[2]]

  // How far along the way each kind of limit allows, as a share of it.
  let along = (edges.water.room(c[0], c[1], c[2]) * share) / length
  const toward = (room: number, step: number) => {
    if (step < -1e-9) along = Math.min(along, (room * share) / -step)
  }
  toward(c[0] - INNER.xMin - edges.glass, dx)
  toward(INNER.xMax - c[0] - edges.glass, -dx)
  toward(c[2] - INNER.zMin - edges.glass, dz)
  toward(INNER.zMax - c[2] - edges.glass, -dz)
  if (dy > 1e-9) along = Math.min(along, ((edges.ceiling - c[1]) * share) / dy)

  along = Math.max(0, Math.min(1, along))
  return [c[0] + dx * along, c[1] + dy * along, c[2] + dz * along]
}
