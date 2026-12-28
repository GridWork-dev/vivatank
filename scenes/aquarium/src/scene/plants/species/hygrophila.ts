import { Vector3, type BufferGeometry } from 'three'
import { rngInt, rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { GOLDEN, TAU, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

const LOBES = 6

/** Ovate envelope cut into `LOBES` rounded lobes with sharp sinuses (pinnatifid), no lobes near the base. */
function pinnatifidProfile(cut: number): (s: number) => number {
  const env = leafProfile(0.5, 0.65, 0.85)
  return (s: number) => {
    const e = env(s)
    if (e <= 0) return 0
    const p = (s * LOBES) % 1
    const bump = Math.pow(Math.sin(Math.PI * p), 0.55)
    const fade = Math.min(1, Math.max(0, (s - 0.06) / 0.14))
    const depth = cut * fade
    return e * (1 - depth + depth * bump)
  }
}

/**
 * Hygrophila pinnatifida: a low spreading rosette of 7-11 deeply lobed leaves, 12-18 cm.
 * Six lobe pairs on each side, a prominent midrib fold and a ruffled margin; a short petiole.
 * Olive-brown on top, reddish underneath (the underside colour is in PLANT_COLORS).
 * Leaves lean 17-43 deg from vertical (plus the arch), so the clump spreads about 13-14 cm from the crown.
 */
export function buildHygrophilaClump(rng: Rng): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 3; v++) {
    const key = `hygrophila${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 15,
      width: 4.4 + (v - 1) * 0.3,
      petioleFrac: 0.2,
      petioleWidth: 0.14,
      profile: pinnatifidProfile(0.55 + v * 0.04),
      petioleRows: 2,
      bladeRows: LOBES * 6,
      cols: 6,
      bladeAngle: 0.1,
      droop: rngRange(rng, 0.3, 0.45),
      droopPow: 1.4,
      side: (v - 1) * 0.04,
      twist: (v - 1) * 0.3,
      fold: 0.18,
      camber: 0.1,
      ruffleAmp: rngRange(rng, 0.12, 0.2),
      ruffleFreq: 2.5 + v * 0.7,
      rufflePhase: v * 1.7 + rng(),
      edgeWave: 0,
      sweep: 0.45,
    })
  }

  const n = rngInt(rng, 7, 11)
  const leaves: LeafInstance[] = []
  const radial = new Vector3()
  const dir = new Vector3()
  const hint = new Vector3()
  const pos = new Vector3()
  for (let k = 0; k < n; k++) {
    const f = n > 1 ? k / (n - 1) : 0
    const az = k * GOLDEN + rngRange(rng, -0.25, 0.25)
    const tilt = 0.3 + 0.45 * Math.pow(f, 0.8) + rngRange(rng, -0.05, 0.05)
    const len = rngRange(rng, 12.2, 17.8)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.9, 1.12)
    radial.set(Math.sin(az), 0, Math.cos(az))
    pos.copy(radial).multiplyScalar(0.3 + 0.7 * f)
    dir.copy(radial).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt))
    hint.copy(radial).multiplyScalar(-Math.cos(tilt)).setY(Math.sin(tilt))
    leaves.push({
      matrix: leafMatrix(pos, dir, hint, sx, sy, rngRange(rng, -0.25, 0.25)),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('hygrophila', geometries, leaves)
}
