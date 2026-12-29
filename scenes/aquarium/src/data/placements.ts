// Where every stone, pebble and piece of wood sits.
//
// The right bank is high: the three tall stones stand on the back-right mound and the
// stones step down toward the front-right. The left bank is low. The front-centre stays
// open. The 11 main stones (5.97 L with the 25 pebbles) can't fill all 17 stone cells of the layout map, so the cells
// left over are soil, with pebbles or plants at their edges.
//
// A placement says where a piece meets the ground and how it is turned. Its exact
// transform is worked out from its mesh by `placementMatrix` in
// `src/scene/hardscape/source.ts`.

import { createRng, rngRange } from '../../../../src/shared/lib/rng'
import { INNER } from './build'
import { substrateTop } from '../scene/substrate/heightfield'

export interface Placement {
  /** Node name in stones.glb or driftwood.glb. Each node is placed at most once. */
  node: string
  /** Where the piece meets the ground: the centre of its footprint, on the substrate surface. */
  position: [number, number, number]
  /** Turn about the vertical, in radians. */
  rotationY: number
  /** Lean, in radians about the piece's own x and then z axes, applied before the turn. */
  tilt: [number, number]
  /** How far the piece's lowest point is set below the substrate at `position`, in cm. */
  sink: number
  /** Stretch along the piece's own x, y and z. Changes its volume by the product. */
  scale?: [number, number, number]
}

interface Options {
  turn?: number
  tilt?: [number, number]
  sink: number
  scale?: [number, number, number]
}

function place(node: string, x: number, z: number, options: Options): Placement {
  return {
    node,
    position: [x, substrateTop(x, z), z],
    rotationY: options.turn ?? 0,
    tilt: options.tilt ?? [0, 0],
    sink: options.sink,
    ...(options.scale ? { scale: options.scale } : {}),
  }
}

const DEG = Math.PI / 180

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/**
 * Slimming the tall stones takes about a quarter of a litre from the 6.0 L model budget.
 * Four of the others are grown by this much in every direction to put it back.
 */
const GROWN: [number, number, number] = [1.045, 1.045, 1.045]

/**
 * The 11 main stones. No two share a turn, a lean or a burial depth. The tall ones are
 * stretched a little, each differently, and two of the others lie on their sides, so
 * the pack reads as varied river stones and not as one shape repeated.
 */
export const STONE_PLACEMENTS: readonly Placement[] = [
  // The three tall stones, on the back-right mound: a slim upright one, a broad one
  // leaning on it, and a squatter slab turned end-on at the side glass.
  place('stone_tall_1', 31.4, -16.4, {
    turn: 82 * DEG,
    tilt: [5 * DEG, -9 * DEG],
    sink: 2.6,
    scale: [0.86, 1.03, 0.94],
  }),
  place('stone_tall_2', 20.4, -18.2, {
    turn: -8 * DEG,
    tilt: [-7 * DEG, 12 * DEG],
    sink: 3.0,
    scale: [1.05, 0.93, 1.06],
  }),
  place('stone_tall_3', 39.0, -7.4, {
    turn: -74 * DEG,
    tilt: [11 * DEG, 4 * DEG],
    sink: 2.3,
    scale: [0.94, 0.9, 1.02],
  }),
  // Right bank, stepping down toward the front. Two of these lie on their sides.
  place('stone_mid_1', 20.0, -9.6, {
    turn: 25 * DEG,
    tilt: [-4 * DEG, 3 * DEG],
    sink: 2.4,
    scale: GROWN,
  }),
  place('stone_mid_7', 20.4, 0.4, { turn: -55 * DEG, tilt: [78 * DEG, 6 * DEG], sink: 2.0 }),
  place('stone_mid_3', 30.2, -0.2, {
    turn: 140 * DEG,
    tilt: [6 * DEG, -5 * DEG],
    sink: 2.2,
    scale: GROWN,
  }),
  place('stone_mid_5', 30.0, 10.2, {
    turn: 70 * DEG,
    tilt: [-8 * DEG, 0],
    sink: 2.1,
    scale: GROWN,
  }),
  place('stone_mid_6', 39.4, 13.5, { turn: 12 * DEG, tilt: [0, -84 * DEG], sink: 1.9 }),
  // Left bank: low stones.
  place('stone_mid_2', -20.2, -10.0, {
    turn: -30 * DEG,
    tilt: [5 * DEG, 7 * DEG],
    sink: 2.7,
    scale: GROWN,
  }),
  place('stone_mid_4', -20.0, 0.2, { turn: 116 * DEG, tilt: [0, -8 * DEG], sink: 2.5 }),
  // Kept low: the Inside camera sits about 7 cm from this one.
  place('stone_mid_8', -30.0, 9.6, { turn: 48 * DEG, tilt: [-3 * DEG, 0], sink: 3.4 }),
]

/** Centre and radius (cm) of each group of pebbles, and how many it holds. */
const PEBBLE_GROUPS: readonly { x: number; z: number; radius: number; count: number }[] = [
  // The three pebbled sand cells of the layout map.
  { x: 0, z: 10, radius: 5.4, count: 6 },
  { x: -10, z: 18.6, radius: 4.6, count: 5 },
  { x: 20, z: 18.4, radius: 4.6, count: 5 },
  // Strays at the feet of the banks and in the stone cells the budget left empty.
  { x: -37.5, z: 18.8, radius: 3.4, count: 3 },
  { x: 38.5, z: 20.0, radius: 2.6, count: 2 },
  { x: -9.5, z: -18.8, radius: 3.0, count: 2 },
  { x: 9.5, z: -19.2, radius: 2.8, count: 2 },
]

/** A pebble with this much room around it has room enough. */
const PEBBLE_SPACING = 3.2

function scatterPebbles(): Placement[] {
  const rng = createRng(3507)
  const placed: Placement[] = []
  let next = 1
  for (const group of PEBBLE_GROUPS) {
    for (let i = 0; i < group.count; i++) {
      // Of a handful of random spots in the group's disc, take the one with most room
      // around it. That spreads a cluster without lining it up.
      let x = group.x
      let z = group.z
      let room = -1
      for (let attempt = 0; attempt < 40; attempt++) {
        const angle = rngRange(rng, 0, Math.PI * 2)
        const reach = group.radius * Math.sqrt(rng())
        // Pebbles are up to 5 cm across: keep their centres 3 cm off the glass.
        const cx = clamp(group.x + Math.cos(angle) * reach, INNER.xMin + 3, INNER.xMax - 3)
        const cz = clamp(group.z + Math.sin(angle) * reach, INNER.zMin + 3, INNER.zMax - 3)
        const nearest = Math.min(
          PEBBLE_SPACING * 2,
          ...placed.map((p) => Math.hypot(p.position[0] - cx, p.position[2] - cz)),
        )
        if (nearest > room) {
          room = nearest
          x = cx
          z = cz
        }
      }
      placed.push(
        place(`pebble_${String(next++).padStart(2, '0')}`, x, z, {
          turn: rngRange(rng, 0, Math.PI * 2),
          tilt: [rngRange(rng, -0.25, 0.25), rngRange(rng, -0.25, 0.25)],
          sink: rngRange(rng, 0.35, 0.8),
        }),
      )
    }
  }
  return placed
}

/** All 25 pebbles: three clusters on the sand, the rest strays along the banks. */
export const PEBBLE_PLACEMENTS: readonly Placement[] = scatterPebbles()

/** The two pieces of driftwood, which carry the java fern and the anubias. */
export const WOOD_PLACEMENTS: readonly Placement[] = [
  place('wood_fern', 10.5, -10.5, { turn: 62 * DEG, tilt: [0, 4 * DEG], sink: 1.2 }),
  place('wood_anubias', -30.0, 0.0, { turn: -35 * DEG, tilt: [0, 0], sink: 0.9 }),
]
