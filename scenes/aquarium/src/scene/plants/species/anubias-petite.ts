import { Vector3, type BufferGeometry } from 'three'
import { rngInt, rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { TAU, TubeBuilder, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/**
 * Anubias nana 'Petite': a tight cluster of 12-18 tiny round leaves, 1-1.5 cm including a short
 * petiole (about a third of the length), on a 2-2.5 cm rhizome along +x. Blades are broadly
 * rounded, glossy, held out from the petiole. Anchor at the rhizome start; +y is the attach normal.
 */
export function buildAnubiasPetiteCluster(rng: Rng): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 2; v++) {
    const key = `anubiasPetite${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 1.25,
      width: 0.68 + v * 0.06,
      petioleFrac: 0.32,
      petioleWidth: 0.07,
      profile: leafProfile(0.45, 0.55, 0.6),
      petioleRows: 2,
      bladeRows: 9,
      cols: 4,
      bladeAngle: 0.55,
      droop: rngRange(rng, 0.15, 0.3),
      droopPow: 1.4,
      side: (v - 0.5) * 0.05,
      twist: (v - 0.5) * 0.3,
      fold: 0.25,
      camber: 0.15,
    })
  }

  const rhizomeLength = rngRange(rng, 2.0, 2.5)
  const rhizome = (t: number): Vector3 => new Vector3(t * rhizomeLength, 0.14, 0.12 * Math.sin(t * 5))
  const tubes = new TubeBuilder()
  const points: Vector3[] = []
  const radii: number[] = []
  for (let k = 0; k < 5; k++) {
    points.push(rhizome(k / 4))
    radii.push(0.13 - 0.02 * (k / 4))
  }
  tubes.addTube(points, radii, 5, rng() * TAU, new Vector3(0, 1, 0))

  const n = rngInt(rng, 12, 18)
  const leaves: LeafInstance[] = []
  const dir = new Vector3()
  const hint = new Vector3()
  for (let i = 0; i < n; i++) {
    const t = (i + rng() * 0.8) / n
    const az = rng() * TAU
    const theta = rngRange(rng, 0.1, 0.85)
    const radial = new Vector3(Math.sin(az), 0, Math.cos(az))
    dir.copy(radial).multiplyScalar(Math.sin(theta)).setY(Math.cos(theta))
    hint.copy(radial).multiplyScalar(-Math.cos(theta)).setY(Math.sin(theta))
    const len = rngRange(rng, 1.03, 1.47)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.9, 1.1)
    leaves.push({
      matrix: leafMatrix(rhizome(Math.min(1, t)), dir, hint, sx, sy),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('anubiasPetite', geometries, leaves, tubes.build())
}
