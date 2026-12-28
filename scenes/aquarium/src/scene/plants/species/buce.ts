import { Vector3, type BufferGeometry } from 'three'
import { rngInt, rngRange, rngSoft } from '../../../../../../src/shared/lib/rng'
import type { LeafInstance, PlantBuild } from '../types'
import { TAU, TubeBuilder, finishBuild, leafExtentY, leafMatrix, wrapPhase, type Rng } from './helpers'
import { createLeafGeometry, DEFAULT_LEAF, leafProfile } from './leaf-shape'

/**
 * Bucephalandra 'Brownie Ghost': a creeping rhizome (about 4-7 cm, along +x, hugging the surface at
 * y ~ 0.13) with 6-10 small leaves of 2-3 cm. Leaves are elliptic-lanceolate on a very short
 * petiole, with a V fold and a wavy margin; they fan out to both sides and face up.
 * Anchor at the rhizome start; +y is the attach normal (the stone surface).
 */
export function buildBuceRhizome(rng: Rng): PlantBuild {
  const geometries: Record<string, BufferGeometry> = {}
  const keys: string[] = []
  for (let v = 0; v < 3; v++) {
    const key = `buce${v}`
    keys.push(key)
    geometries[key] = createLeafGeometry({
      ...DEFAULT_LEAF,
      length: 2.5,
      width: 0.95 + v * 0.08,
      petioleFrac: 0.14,
      petioleWidth: 0.07,
      profile: leafProfile(0.46, 0.75, 0.9),
      petioleRows: 1,
      bladeRows: 10,
      cols: 4,
      bladeAngle: 0.15,
      droop: rngRange(rng, 0.15, 0.35),
      droopPow: 1.4,
      side: (v - 1) * 0.05,
      twist: (v - 1) * 0.35,
      fold: 0.3,
      camber: 0.12,
      ruffleAmp: 0.05,
      ruffleFreq: 2.5 + v * 0.5,
      rufflePhase: v * 2 + rng(),
      edgeWave: 0.04,
    })
  }

  const n = rngInt(rng, 6, 10)
  const length = n * rngRange(rng, 0.62, 0.78)
  const wobbleZ = rngRange(rng, 0.15, 0.35)
  const wobbleP = rng() * TAU
  const wobbleY = rngRange(rng, 0.03, 0.08)
  const rhizome = (t: number): Vector3 =>
    new Vector3(
      t * length,
      0.13 + wobbleY * Math.sin(TAU * t * 1.3 + wobbleP),
      wobbleZ * Math.sin(TAU * t * 0.9 + wobbleP * 0.7),
    )

  const tubes = new TubeBuilder()
  const K = 9
  const points: Vector3[] = []
  const radii: number[] = []
  for (let k = 0; k < K; k++) {
    const t = k / (K - 1)
    points.push(rhizome(t))
    radii.push(0.125 - 0.025 * t)
  }
  tubes.addTube(points, radii, 5, rng() * TAU, new Vector3(0, 1, 0))

  const leaves: LeafInstance[] = []
  const dir = new Vector3()
  const hint = new Vector3()
  for (let i = 0; i < n; i++) {
    const t = clamp01((i + 0.5 + rngRange(rng, -0.25, 0.25)) / n)
    const side = i % 2 === 0 ? 1 : -1
    const theta = rngRange(rng, 0.3, 0.95)
    const lean = rngRange(rng, -0.35, 0.35)
    dir.set(lean, Math.cos(theta), side * Math.sin(theta))
    hint.set(0, Math.sin(theta), -side * Math.cos(theta))
    const len = rngRange(rng, 2.1, 2.9)
    const key = keys[Math.floor(rng() * keys.length)]!
    const sy = len / leafExtentY(geometries[key]!)
    const sx = sy * rngRange(rng, 0.9, 1.12)
    leaves.push({
      matrix: leafMatrix(rhizome(t), dir, hint, sx, sy, rngRange(rng, -0.2, 0.2)),
      leaf: key,
      tint: rngSoft(rng),
      phase: wrapPhase(rng() * TAU),
    })
  }
  return finishBuild('buce', geometries, leaves, tubes.build())
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x))
}
