// The substrate as a heightfield: black aqua soil sloping from the back to the front,
// raised into a mound at the back-right, and the golden sand river through it.
// Heights are world y in cm, measured from the tank floor at y = 0.
//
// Pure maths on three's core only, so it runs in the browser and in the node tests.

import { BufferGeometry, Float32BufferAttribute } from 'three'
import { INNER, LAYOUT } from '../../data/build'
import { createNoise } from '../../../../../src/shared/lib/noise'
import { FLOOR_Y } from '../equipment/layout'

const ROWS = LAYOUT.length
const COLS = LAYOUT[0]!.length

/** Layout cells of 10 cm; the centre of cell (0, 0) is at x = -40, z = -20. */
const CELL_CM = 10
const FIRST_X = -40
const FIRST_Z = -20

/**
 * The raised soil mound under the tall stones, as [row, column] with row 0 at the back:
 * r1c7–c9 and r2c8–c9 on the layout map.
 */
export const MOUND_CELLS: readonly (readonly [number, number])[] = [
  [0, 6],
  [0, 7],
  [0, 8],
  [1, 7],
  [1, 8],
]

const SAND_GRID = LAYOUT.map((row) =>
  row.map((type) => (type === 'Sand' || type === 'SandPebbles' ? 1 : 0)),
)
const MOUND_GRID = LAYOUT.map((row, r) =>
  row.map((_, c) => (MOUND_CELLS.some(([mr, mc]) => mr === r && mc === c) ? 1 : 0)),
)

/** Soil depth at the back glass and at the front glass, away from the mound. */
const SOIL = { back: 8, front: 4 }
/** Depth of the mound at the back glass, and how much it loses toward its front edge. */
const MOUND = { top: 11.6, fall: 0.04 }
/** Sand depth at the back of the river and at the front glass. */
const SAND = { back: 4.75, front: 3.25 }

const soilNoise = createNoise(7)
const sandNoise = createNoise(23)
const bankNoise = createNoise(11)

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** A layout grid of 0s and 1s, read smoothly between cell centres and held past the edge cells. */
function bilinear(grid: readonly (readonly number[])[], x: number, z: number): number {
  const fx = Math.min(COLS - 1, Math.max(0, (x - FIRST_X) / CELL_CM))
  const fz = Math.min(ROWS - 1, Math.max(0, (z - FIRST_Z) / CELL_CM))
  const c0 = Math.floor(fx)
  const r0 = Math.floor(fz)
  const c1 = Math.min(COLS - 1, c0 + 1)
  const r1 = Math.min(ROWS - 1, r0 + 1)
  const tx = fx - c0
  const tz = fz - r0
  const back = grid[r0]![c0]! + (grid[r0]![c1]! - grid[r0]![c0]!) * tx
  const front = grid[r1]![c0]! + (grid[r1]![c1]! - grid[r1]![c0]!) * tx
  return back + (front - back) * tz
}

/**
 * A soft-edged region grown from layout cells. Its outline wanders by up to 1.2 cm, so
 * banks don't run in straight lines along the 10 cm grid. Exactly 1 at the centre of
 * every cell in the region and exactly 0 at the centre of every cell outside it.
 */
function region(grid: readonly (readonly number[])[], x: number, z: number, lo: number, hi: number) {
  const wx = x + 1.2 * bankNoise.at(z * 0.13 + 3.1, x * 0.05)
  const wz = z + 1.2 * bankNoise.at(x * 0.13 + 9.7, z * 0.05 + 4.2)
  return smoothstep(lo, hi, bilinear(grid, wx, wz))
}

/** How much of the top is sand: 0 on soil, 1 in the river, between on its banks. */
export function sandWeight(x: number, z: number): number {
  // The bank between soil and sand is about 5 cm wide: a slope soil can hold.
  return region(SAND_GRID, x, z, 0.24, 0.76)
}

/** Top of the soil, whether or not sand lies over it. */
export function soilTop(x: number, z: number): number {
  const depth = (z - INNER.zMin) / (INNER.zMax - INNER.zMin)
  const slope = SOIL.back + (SOIL.front - SOIL.back) * depth
  const mound = MOUND.top - MOUND.fall * (z - INNER.zMin)
  const raised = slope + (mound - slope) * region(MOUND_GRID, x, z, 0.12, 0.88)
  // Gentle unevenness, a hand's width across, with a finer ripple on top.
  const uneven = 0.22 * soilNoise.fbm(x * 0.09, z * 0.09, 3) + 0.05 * soilNoise.at(x * 0.6, z * 0.6)
  return raised + uneven
}

function sandSurface(x: number, z: number): number {
  const depth = (z - INNER.zMin) / (INNER.zMax - INNER.zMin)
  const slope = SAND.back + (SAND.front - SAND.back) * depth
  // Low dunes left by the flow, running across the river.
  return slope + 0.09 * Math.sin(x * 0.35 + z * 0.2) + 0.07 * sandNoise.at(x * 0.4, z * 0.5)
}

/** Top of the sand, or null where there is none. */
export function sandTop(x: number, z: number): number | null {
  return sandWeight(x, z) > 0.5 ? sandSurface(x, z) : null
}

/** Top of the substrate: the sand in the river, the soil elsewhere, a slope where they meet. */
export function substrateTop(x: number, z: number): number {
  const weight = sandWeight(x, z)
  if (weight >= 1) return sandSurface(x, z)
  const soil = soilTop(x, z)
  if (weight <= 0) return soil
  return soil + (sandSurface(x, z) - soil) * weight
}

/** Spacing of the terrain mesh, and how far it stays off the glass. */
const MESH = { step: 0.5, inset: 0.02 }

/**
 * The substrate mesh: the top surface, plus the cross-section seen through the four
 * walls. Vertex attributes: `sand` (0 soil … 1 sand) and `uv` in cm, laid flat on top
 * and upright on the cross-section, for tiling textures at true scale.
 */
export function buildSubstrateGeometry(): BufferGeometry {
  const x0 = INNER.xMin + MESH.inset
  const x1 = INNER.xMax - MESH.inset
  const z0 = INNER.zMin + MESH.inset
  const z1 = INNER.zMax - MESH.inset
  const nx = Math.round((x1 - x0) / MESH.step) + 1
  const nz = Math.round((z1 - z0) / MESH.step) + 1
  const xAt = (i: number) => x0 + ((x1 - x0) * i) / (nx - 1)
  const zAt = (j: number) => z0 + ((z1 - z0) * j) / (nz - 1)

  const position: number[] = []
  const sand: number[] = []
  const uv: number[] = []
  const index: number[] = []

  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xAt(i)
      const z = zAt(j)
      position.push(x, substrateTop(x, z), z)
      sand.push(sandWeight(x, z))
      uv.push(x, z)
    }
  }
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i
      index.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1)
    }
  }

  // One wall: a strip from the surface down to the glass floor along `points`.
  // `flip` picks the winding whose front faces the glass.
  const wall = (points: [number, number][], along: (x: number, z: number) => number, flip: boolean) => {
    const base = position.length / 3
    for (const [x, z] of points) {
      const top = substrateTop(x, z)
      const weight = sandWeight(x, z)
      position.push(x, top, z, x, FLOOR_Y, z)
      sand.push(weight, weight)
      uv.push(along(x, z), top, along(x, z), FLOOR_Y)
    }
    for (let k = 0; k < points.length - 1; k++) {
      const a = base + k * 2
      if (flip) index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
      else index.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
    }
  }
  const xs = Array.from({ length: nx }, (_, i) => xAt(i))
  const zs = Array.from({ length: nz }, (_, j) => zAt(j))
  wall(xs.map((x) => [x, z1]), (x) => x, false) // front
  wall(xs.map((x) => [x, z0]), (x) => x, true) // back
  wall(zs.map((z) => [x0, z]), (_, z) => z, false) // left
  wall(zs.map((z) => [x1, z]), (_, z) => z, true) // right

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3))
  geometry.setAttribute('sand', new Float32BufferAttribute(sand, 1))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  return geometry
}
