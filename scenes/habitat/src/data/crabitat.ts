import { INNER, SUBSTRATE, TANK } from './build'

export const POOLS = [
  { id: 'salt', x: -33, z: -14.2, ramp: 1 },
  { id: 'fresh', x: 32, z: -14.2, ramp: -1 },
] as const
export const POOL_SIZE = { halfWidth: 7.5, halfDepth: 5, depth: 5, freeboard: 1 }
export type Pool = (typeof POOLS)[number]

export const BURROWS = [
  { x: -31, y: 8.1, width: 5.7, height: 3.0, depth: 5.7 },
  { x: -16, y: 5.1, width: 4.6, height: 1.15, depth: 3.6 },
  { x: 35, y: 9.5, width: 4.1, height: 1.3, depth: 3.2 },
] as const

export const PLATFORM_SECTION = { x: 0, y: 4.1, width: 6.7, height: 2.9, depth: 6.6 } as const

export const DECOR = {
  arch: [0, -5], ledge: [32, -1], cork: [26, 6], log: [18, 15],
  hut: [36, 14], moss: [-20, -17.8], shells: [-19, -9], food: [-3, 13],
  cuttlebone: [4.2, 14.6],
} as const

const dune = (x: number, z: number) =>
  0.56 * Math.sin(x * 0.14 + z * 0.09) + 0.39 * Math.cos(x * 0.21 - z * 0.27)

export function sandTop(x: number, z: number): number {
  const back = Math.min(1, Math.max(0, (INNER.zMax - z) / (INNER.zMax - INNER.zMin)))
  const left = Math.exp(-(((x + 36) / 19) ** 2))
  const { front, nominal, deep } = SUBSTRATE
  return TANK.glass + Math.max(front, front + (nominal - front) * back
    + (deep - nominal) * left * back ** 2 + dune(x, z) * Math.sin(Math.PI * back) ** 0.6)
}

export function poolRim(pool: Pool): number {
  return sandTop(pool.x, pool.z)
}

/** Rounded rectangular profile used by both the dish and the sand excavation. */
export function poolRadius(pool: Pool, x: number, z: number): number {
  return Math.hypot(
    ((x - pool.x) / POOL_SIZE.halfWidth) ** 2,
    ((z - pool.z) / POOL_SIZE.halfDepth) ** 2,
  ) ** 0.5
}

export function substrateTop(x: number, z: number): number {
  const natural = sandTop(x, z)
  for (const pool of POOLS) {
    const radius = poolRadius(pool, x, z)
    if (radius >= 1.18) continue
    const rim = poolRim(pool)
    // Sand meets the outer wall near the rim. The dish covers the excavation lip.
    if (radius < 0.94) return rim - POOL_SIZE.depth
    return rim + (natural - rim) * Math.min(1, (radius - 0.94) / 0.24) - 0.18
  }
  return natural
}

export const RAMP = { start: [7.5, 4], end: [31.2, 0], top: 25.15 } as const
export const LOG_BED = sandTop(...DECOR.log) - 0.15
export const HUT_BED = sandTop(...DECOR.hut) - 0.23

export function rampHeight(x: number): number {
  const [startX, startZ] = RAMP.start
  const u = Math.max(0, Math.min(1, (x - startX) / (RAMP.end[0] - startX)))
  const bottom = sandTop(startX, startZ) + 0.10
  return bottom + u * (RAMP.top - bottom)
}

export const SHELLS: readonly { x: number; z: number; angle: number; scale: number; pattern: number }[] = [
  { x: -22, z: -10, angle: -0.4, scale: 1.0, pattern: 0 },
  { x: -17.8, z: -10.2, angle: 0.8, scale: 0.90, pattern: 1 },
  { x: -19.5, z: -13.5, angle: 1.2, scale: 0.76, pattern: 2 },
  { x: -24, z: -13.9, angle: 0, scale: 0.8, pattern: 4 },
  { x: -15.2, z: -8.3, angle: -0.7, scale: 0.74, pattern: 3 },
  { x: 23, z: -11, angle: 0.7, scale: 1.04, pattern: 2 },
  { x: -37, z: 3.4, angle: 1.7, scale: 0.74, pattern: 4 },
  { x: -25.2, z: 9.4, angle: -1.3, scale: 0.95, pattern: 2 },
  { x: -9.1, z: 20.8, angle: 1.4, scale: 0.77, pattern: 1 },
  { x: 43, z: 5.4, angle: -1.2, scale: 0.71, pattern: 3 },
  { x: 17.1, z: 20.8, angle: 0.34, scale: 0.8, pattern: 0 },
]

export const GAUGE = [-35.6, 30, 23.5] as const
export const HEAT_MAT_SIZE = { length: 27.6, height: 12, thickness: 0.085 } as const
export const HEAT_MAT = [-TANK.outer.w / 2 - HEAT_MAT_SIZE.thickness / 2, 25.9, -10.4] as const
export const THERMOSTAT = [40.5, 2.35, -27.2] as const



export const BACK_CORK = { top: 31, relief: [1, 4], maxClimb: 26 } as const
export const CORK_LEDGE = { x: 13, y: 26.4, z: -20.65, width: 22, depth: 8 } as const
export const HANGING_HUT = { x: -20, y: 25.3, z: -17.4 } as const

export function corkWallZ(x: number, y: number) {
  const channel = Math.sin(x * 0.51 + 0.64 * Math.sin(y * 0.26)) * 0.46
  const creases = Math.abs(Math.sin(x * 1.73 + 0.41 * Math.sin(y * 0.49))) ** 0.36 * 1.26
  const lumps = Math.sin(x * 0.39 + y * 0.88) * Math.sin(x * 1.32 - y * 0.26) * 0.50
  const grain = Math.sin(x * 7.2 + y * 5.3) * Math.cos(x * 9.8 - y * 3.9) * 0.18
  const [min, max] = BACK_CORK.relief
  return INNER.zMin + Math.max(min, Math.min(max, 1.82 + channel + creases + lumps + grain))
}
