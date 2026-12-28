import { abs, float, fract, smoothstep } from 'three/tsl'
import type { Node } from 'three/webgpu'
import type { PlantId } from '../../data/build'

/**
 * Veins per species: how many side veins run up each half of the blade, how steeply they
 * sweep toward the tip, and how strongly the veins show against the leaf.
 */
const VEINS: Record<PlantId, { count: number; sweep: number; strength: number }> = {
  crypt: { count: 7, sweep: 2.4, strength: 0.5 },
  buce: { count: 5, sweep: 1.6, strength: 0.35 },
  anubiasPetite: { count: 5, sweep: 1.2, strength: 0.4 },
  hygrophila: { count: 6, sweep: 1.0, strength: 0.6 },
  rotala: { count: 0, sweep: 0, strength: 0.35 },
  javaFern: { count: 16, sweep: 0.9, strength: 0.7 },
  anubiasNana: { count: 9, sweep: 1.3, strength: 0.6 },
}

/**
 * The vein pattern of a leaf, painted in the shader from its UVs (u across the blade with
 * the midrib at 0.5, v from base to tip): 0 on the blade, up to the species' strength on
 * a vein. A pale midrib that fades toward the tip, and fine side veins sweeping out
 * from it toward the margin.
 */
export function leafVeins(kind: PlantId, u: Node<'float'>, v: Node<'float'>) {
  const { count, sweep, strength } = VEINS[kind]
  const off = abs(u.sub(0.5))
  const midrib = smoothstep(0.05, 0.012, off).mul(smoothstep(1.0, 0.75, v).mul(0.7).add(0.3))
  if (count === 0) return midrib.mul(float(strength))

  // A side vein is a line of constant (v - sweep × distance from the midrib).
  const stripe = abs(fract(v.sub(off.mul(sweep)).mul(count)).sub(0.5))
  const side = smoothstep(0.1, 0.03, stripe)
    // None on the midrib itself, fading out before the margin.
    .mul(smoothstep(0.03, 0.08, off))
    .mul(smoothstep(0.5, 0.3, off))
    .mul(0.45)
  return midrib.max(side).mul(float(strength))
}
