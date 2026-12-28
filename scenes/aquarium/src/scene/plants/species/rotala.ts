import { Vector3, type BufferGeometry } from 'three'
import { rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { GOLDEN, TAU, TubeBuilder, finishBuild, leafExtentY, leafMatrix, lerp, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/** Stem height range in cm (vertical extent from the anchor plane to the stem tip). */
const ROTALA_HEIGHT: readonly [number, number] = [20.5, 27.5]

/**
 * Rotala rotundifolia 'Blood Red': `stems` upright stems of 20.5-27.5 cm in a fanned bunch, each with
 * opposite pairs of small round-ovate leaves (decussate: every node turned 90 deg). Internodes and
 * leaves shrink toward the tip. Every leaf carries exactly its stem's `phase` (also stored per vertex on the stems geometry).
 * Anchor at the middle of the bunch, stems start at y = 0.
 */
export function buildRotalaBunch(rng: Rng, stems: number): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 2; v++) {
    const key = `rotala${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 1.2,
      width: 0.85 - v * 0.15,
      petioleFrac: 0,
      petioleWidth: 0.05,
      profile: leafProfile(0.45, 0.55, 0.6 + v * 0.15),
      petioleRows: 0,
      bladeRows: 6,
      cols: 2,
      bladeAngle: 0,
      droop: 0.25 + v * 0.1,
      droopPow: 1.3,
      fold: 0.3,
      camber: 0.1,
    })
  }

  const count = Math.max(0, Math.floor(stems))
  const radius = 1.0 + 0.5 * Math.sqrt(count)
  const tubes = new TubeBuilder()
  const leaves: LeafInstance[] = []
  const ref = new Vector3(1, 0, 0)
  const T = new Vector3()
  const N1 = new Vector3()
  const B1 = new Vector3()
  const R = new Vector3()
  const dir = new Vector3()
  const hint = new Vector3()
  const pos = new Vector3()
  const eps = 1e-3

  for (let i = 0; i < count; i++) {
    const h = rngRange(rng, ROTALA_HEIGHT[0], ROTALA_HEIGHT[1])
    const phase = wrapPhase(rng() * TAU)
    const r = radius * Math.sqrt((i + 0.5) / count)
    const a = i * GOLDEN + rngRange(rng, -0.3, 0.3)
    const bx = Math.cos(a) * r
    const bz = Math.sin(a) * r
    const lean = 0.03 + 0.13 * (r / radius) + rngRange(rng, -0.02, 0.04)
    const ha = a + rngRange(rng, -0.5, 0.5)
    const hx = Math.cos(ha)
    const hz = Math.sin(ha)
    const wobAmp = rngRange(rng, 0.1, 0.45)
    const wobFreq = rngRange(rng, 0.8, 1.8)
    const wobPh = rng() * TAU
    const wobDir = rng() * TAU
    const stemPoint = (t: number, out: Vector3): Vector3 => {
      const o = h * lean * (t - 0.35 * t * t)
      const w = wobAmp * Math.sin(TAU * (t * wobFreq) + wobPh) * t
      return out.set(
        bx + hx * o + Math.cos(wobDir) * w,
        h * t,
        bz + hz * o + Math.sin(wobDir) * w,
      )
    }

    const K = 15
    const points: Vector3[] = []
    const radii: number[] = []
    for (let k = 0; k < K; k++) {
      const t = k / (K - 1)
      points.push(stemPoint(t, new Vector3()))
      radii.push(lerp(0.085, 0.03, t))
    }
    tubes.addTube(points, radii, 4, phase, ref)

    // Leaf pairs at nodes: spacing shrinks from 1.5 cm to 0.55 cm toward the tip.
    let y = 0.1 * h
    let node = 0
    const nodePhase = rng() * TAU
    while (y < h - 0.25) {
      const t = y / h
      stemPoint(t, pos)
      T.copy(stemPoint(Math.min(1, t + eps), new Vector3())).sub(stemPoint(Math.max(0, t - eps), new Vector3())).normalize()
      N1.copy(ref).addScaledVector(T, -ref.dot(T)).normalize()
      B1.crossVectors(T, N1)
      const psi = lerp(0.95, 0.55, t) + rngRange(rng, -0.1, 0.1)
      for (let pair = 0; pair < 2; pair++) {
        const th = nodePhase + node * (Math.PI / 2) + pair * Math.PI + rngRange(rng, -0.12, 0.12)
        R.copy(N1).multiplyScalar(Math.cos(th)).addScaledVector(B1, Math.sin(th))
        dir.copy(T).multiplyScalar(Math.cos(psi)).addScaledVector(R, Math.sin(psi))
        hint.copy(T).multiplyScalar(Math.sin(psi)).addScaledVector(R, -Math.cos(psi))
        const len = lerp(1.55, 0.7, Math.pow(t, 0.9)) * rngRange(rng, 0.9, 1.1)
        const key = keys[Math.floor(rng() * keys.length)]!
        const sy = len / leafExtentY(geometries[key]!)
        const sx = sy * rngRange(rng, 0.92, 1.1)
        const start = pos.clone().addScaledVector(R, 0.05)
        leaves.push({
          matrix: leafMatrix(start, dir, hint, sx, sy),
          leaf: key,
          tint: rngSoft(rng),
          phase,
        })
      }
      y += lerp(1.5, 0.55, t) * rngRange(rng, 0.9, 1.1)
      node++
    }
  }
  return finishBuild('rotala', geometries, leaves, tubes.build())
}
