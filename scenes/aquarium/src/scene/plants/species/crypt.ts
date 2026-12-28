import { Vector3, type BufferGeometry } from 'three'
import { rngInt, rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { GOLDEN, TAU, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/**
 * Cryptocoryne wendtii 'Green': a rosette of 6-10 lance-shaped, wavy-edged leaves of 10-15 cm.
 * Each leaf is a ~36% petiole and a lanceolate blade with a crinkled, rippled margin.
 * Anchor at the crown, base at y = 0. Inner leaves stand upright, outer ones lean out (max ~34 deg).
 */
export function buildCryptClump(rng: Rng): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 3; v++) {
    const key = `crypt${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 12.5,
      width: 2.3,
      petioleFrac: 0.36,
      petioleWidth: 0.16,
      profile: leafProfile(0.42, 0.7, 0.95),
      petioleRows: 3,
      bladeRows: 22,
      cols: 6,
      bladeAngle: 0.1,
      droop: rngRange(rng, 0.3, 0.55),
      droopPow: 1.5,
      side: (v - 1) * 0.035,
      twist: (v - 1) * 0.35,
      fold: 0.2,
      camber: 0.18,
      ruffleAmp: rngRange(rng, 0.14, 0.22),
      ruffleFreq: 4 + v * 0.8 + rng() * 0.5,
      rufflePhase: v * 2.1 + rng(),
      edgeWave: 0.06,
    })
  }

  const n = rngInt(rng, 6, 10)
  const leaves: LeafInstance[] = []
  const radial = new Vector3()
  const dir = new Vector3()
  const hint = new Vector3()
  const pos = new Vector3()
  for (let k = 0; k < n; k++) {
    const f = n > 1 ? k / (n - 1) : 0
    const az = k * GOLDEN + rngRange(rng, -0.2, 0.2)
    const tilt = 0.08 + 0.52 * Math.pow(f, 0.9) + rngRange(rng, -0.04, 0.04)
    const len = rngRange(rng, 10.3, 14.7)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.88, 1.15)
    const r = 0.15 + 0.45 * f
    radial.set(Math.sin(az), 0, Math.cos(az))
    pos.copy(radial).multiplyScalar(r)
    dir.copy(radial).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt))
    hint.copy(radial).multiplyScalar(-Math.cos(tilt)).setY(Math.sin(tilt))
    leaves.push({
      matrix: leafMatrix(pos, dir, hint, sx, sy),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('crypt', geometries, leaves)
}
