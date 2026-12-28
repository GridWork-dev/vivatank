import { sandTop, POOLS, poolRim } from './crabitat'
import { TANK } from './build'

export interface Placement {
  node: string
  instance?: string
  position: [number, number, number]
  rotationY: number
  tilt: [number, number]
  scale?: [number, number, number]
  height?: number
  depth?: number
}

const rad = Math.PI / 180
function stone(
  node: string, x: number, z: number, bottom: number, turn: number,
  tilt: [number, number] = [0, 0], scale?: [number, number, number],
): Placement {
  return { node, position: [x, bottom, z], rotationY: turn * rad, tilt: [tilt[0] * rad, tilt[1] * rad], scale }
}

const floor = TANK.glass
export const STONE_PLACEMENTS: readonly Placement[] = [
  // Paired foundations and their upright boulders, with a third stone spanning the opening.
  { ...stone('stone_mid_1', -10.0, -6, floor, 24, [0, 0], [1.16, 1, 1.18]), height: 7.3 },
  { ...stone('stone_mid_2', 10.0, -6.5, floor, -40, [0, 0], [1.14, 1, 1.19]), height: 7.55 },
  stone('stone_tall_1', -10.25, -6, 8.26, -9, [-4, -12], [0.90, 1.15, 1.05]),
  stone('stone_tall_2', 11.3, -7, 8.5, 26, [-4, 7], [0.93, 1.17, 1.02]),
  { ...stone('stone_tall_3', 2.6, -7.8, 22.32, -22, [5, 65], [0.72, 1.17, 1.12]), height: 5.55 },
  // Buried supports under the right ledge and low stones at the back of the hollow.
  stone('stone_mid_3', 32, -1, 8.0, 20, [0, 0], [1.01, 1.38, 0.94]),
  { ...stone('stone_mid_4', 33.6, -1.6, 22.1, 8, [78, 0], [0.99, 0.93, 0.89]), height: 3.50 },
  { ...stone('stone_mid_5', 32, -1, floor, 8, [0, 0], [1.21, 1, 1.18]), height: 7.08 },
  stone('stone_mid_6', 12, -12.2, 13.2, 113, [-9, 8], [0.86, 1.24, 0.86]),
  stone('stone_mid_7', -33.3, -4.6, 12.2, -58, [0, -10], [0.78, 1.10, 0.80]),
  { ...stone('stone_mid_6', -15.5, -11.6, 14.3, 51, [24, 25], [0.77, 0.92, 0.73]), instance: 'arch-shoulder' },
  { ...stone('stone_mid_7', 29.7, 3.3, 13.3, -83, [15, 20], [0.85, 0.83, 0.83]), instance: 'ledge-shoulder' },
  { ...stone('stone_mid_8', 0, 9.65, floor, 0, [0, 0], [0.66, 1, 1]), height: 6.95, depth: 28.6 },
]

const scatter: readonly (readonly [number, number])[] = [
  [-41,-10], [-37,-7], [-33,-9], [-28,-2], [-14,-2], [-15,-12], [-12,-14],
  [-11,-18], [-5,-19], [6,-17], [10,-19], [13,-17], [18,-19], [21,-19],
  [39,-10], [20,-18], [37,-8.4], [38,6], [40,6], [28,18.1], [-40,10],
]
export const PEBBLE_PLACEMENTS = [
  ...POOLS.flatMap((pool, i) => [0, 1].map((j) =>
    stone(`pebble_${String(i * 2 + j + 1).padStart(2, '0')}`, pool.x + pool.ramp * (3.2 + j * 1.45),
      pool.z + (pool.id === 'salt' ? 1.15 : 0), poolRim(pool) - (pool.id === 'salt' ? 3.35 : 4.4) + j * 0.95, 47 + j * 40, [0, 0], [1, 1.24, 1]))),
  ...scatter.map(([x, z], i) => stone(`pebble_${String(i + 5).padStart(2, '0')}`,
    x, z, sandTop(x, z) - 0.58, (i * 137.5) % 360)),
]
