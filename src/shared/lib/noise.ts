/**
 * Seeded value noise. Like everything generated here it is deterministic: the same seed
 * always gives the same field. Built on `createRng`; no `Math.random`.
 */

import { createRng } from './rng'

const SIZE = 256
const MASK = SIZE - 1

interface Noise {
  /** Smooth noise in [-1, 1] with features about 1 unit across. */
  at(x: number, y: number): number
  /** `octaves` layers of `at`, each twice as fine and half as strong. Stays in [-1, 1]. */
  fbm(x: number, y: number, octaves: number): number
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

export function createNoise(seed: number): Noise {
  const rng = createRng(seed)
  const values = Float32Array.from({ length: SIZE }, () => rng() * 2 - 1)
  // A shuffled table of indices turns a lattice point into a slot in `values`.
  const order = Uint8Array.from({ length: SIZE }, (_, i) => i)
  for (let i = SIZE - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const swap = order[i]!
    order[i] = order[j]!
    order[j] = swap
  }
  const lattice = (ix: number, iy: number) => values[order[(order[ix & MASK]! + iy) & MASK]!]!

  const at = (x: number, y: number) => {
    const ix = Math.floor(x)
    const iy = Math.floor(y)
    const tx = fade(x - ix)
    const ty = fade(y - iy)
    const top = lattice(ix, iy) + (lattice(ix + 1, iy) - lattice(ix, iy)) * tx
    const bottom = lattice(ix, iy + 1) + (lattice(ix + 1, iy + 1) - lattice(ix, iy + 1)) * tx
    return top + (bottom - top) * ty
  }

  const fbm = (x: number, y: number, octaves: number) => {
    let sum = 0
    let strength = 1
    let total = 0
    let scale = 1
    for (let i = 0; i < octaves; i++) {
      // Each octave is shifted so their lattices don't line up.
      sum += at(x * scale + i * 17.3, y * scale - i * 9.1) * strength
      total += strength
      strength *= 0.5
      scale *= 2
    }
    return sum / total
  }

  return { at, fbm }
}
