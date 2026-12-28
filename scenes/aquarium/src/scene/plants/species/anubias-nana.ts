import { Vector3, type BufferGeometry, type Matrix4 } from 'three'
import { rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { TAU, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/**
 * Anubias nana: one oval leaf of 4.2-5.8 cm (petiole included, about 28%) per attach frame. Broad,
 * thick, glossy blade with a prominent midrib, held out from an upright petiole. The attach frames
 * are not modified.
 */
export function buildAnubiasNana(rng: Rng, attach: Matrix4[]): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 3; v++) {
    const key = `anubiasNana${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 5,
      width: 2.1 + (v - 1) * 0.2,
      petioleFrac: 0.28,
      petioleWidth: 0.14,
      profile: leafProfile(0.42, 0.6, 0.85),
      petioleRows: 3,
      bladeRows: 12,
      cols: 6,
      bladeAngle: 0.45,
      droop: rngRange(rng, 0.2, 0.4),
      droopPow: 1.4,
      side: (v - 1) * 0.04,
      twist: (v - 1) * 0.3,
      fold: 0.3,
      camber: 0.14,
      ruffleAmp: 0.03,
      ruffleFreq: 2.5,
      rufflePhase: v * 2 + rng(),
    })
  }

  const leaves: LeafInstance[] = []
  const radial = new Vector3()
  const dir = new Vector3()
  const hint = new Vector3()
  const origin = new Vector3()
  for (const frame of attach) {
    const az = rng() * TAU
    const tilt = rngRange(rng, 0.15, 0.8)
    const len = rngRange(rng, 4.2, 5.8)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.9, 1.12)
    radial.set(Math.sin(az), 0, Math.cos(az))
    dir.copy(radial).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt))
    hint.copy(radial).multiplyScalar(-Math.cos(tilt)).setY(Math.sin(tilt))
    const local = leafMatrix(origin, dir, hint, sx, sy, rngRange(rng, -0.25, 0.25))
    leaves.push({
      matrix: frame.clone().multiply(local),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('anubiasNana', geometries, leaves)
}
