/**
 * Seeded, deterministic random numbers. No Math.random anywhere in generated geometry,
 * so the same seed always rebuilds the same scene.
 */

/** mulberry32: returns a generator of floats in [0, 1). The seed is coerced to a uint32. */
export function createRng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Uniform float in [a, b). */
export function rngRange(rng: () => number, a: number, b: number): number {
  return a + (b - a) * rng()
}

/** Uniform integer in [a, b] (both inclusive). */
export function rngInt(rng: () => number, a: number, b: number): number {
  return a + Math.floor(rng() * (b - a + 1))
}

/** Roughly normal in [-1, 1]: the mean of three uniforms, rescaled. */
export function rngSoft(rng: () => number): number {
  return ((rng() + rng() + rng()) / 3) * 2 - 1
}
