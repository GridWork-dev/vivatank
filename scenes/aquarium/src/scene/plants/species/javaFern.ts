import { Vector3, type BufferGeometry, type Matrix4 } from 'three'
import { rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { TAU, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/**
 * Java fern (Microsorum pteropus): one long lance leaf of 15-20 cm per attach frame, arching out from
 * the frame along its +y. A short petiole (8%), a straight-tapered pointed blade 2.3 cm wide with
 * a deep midrib fold and a faintly wavy margin. The attach frames are not modified.
 */
export function buildJavaFern(rng: Rng, attach: Matrix4[]): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 3; v++) {
    const key = `javaFern${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 17.5,
      width: 2.2 + v * 0.15,
      petioleFrac: 0.08,
      petioleWidth: 0.2,
      profile: leafProfile(0.48, 0.95, 1.05),
      petioleRows: 1,
      bladeRows: 30,
      cols: 6,
      bladeAngle: 0.05,
      droop: rngRange(rng, 0.35, 0.6),
      droopPow: 1.2,
      side: (v - 1) * 0.05,
      twist: (v - 1) * 0.45,
      fold: 0.35,
      camber: 0.08,
      ruffleAmp: 0.07,
      ruffleFreq: 5 + v,
      rufflePhase: v * 1.9 + rng(),
      edgeWave: 0.02,
    })
  }

  const leaves: LeafInstance[] = []
  const radial = new Vector3()
  const dir = new Vector3()
  const hint = new Vector3()
  const origin = new Vector3()
  for (const frame of attach) {
    const az = rng() * TAU
    const tilt = rngRange(rng, 0.05, 0.4)
    const len = rngRange(rng, 15.3, 19.7)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.88, 1.12)
    radial.set(Math.sin(az), 0, Math.cos(az))
    dir.copy(radial).multiplyScalar(Math.sin(tilt)).setY(Math.cos(tilt))
    hint.copy(radial).multiplyScalar(-Math.cos(tilt)).setY(Math.sin(tilt))
    const local = leafMatrix(origin, dir, hint, sx, sy, rngRange(rng, -0.3, 0.3))
    leaves.push({
      matrix: frame.clone().multiply(local),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('javaFern', geometries, leaves)
}
