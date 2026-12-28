// Small pieces the creatures' paths are built from. Everything here is a pure function
// of time, so a creature's place at any moment can be worked out without knowing where
// it was the moment before: switching views or scrubbing the day never makes it jump.

import { createRng } from '../../../../../src/shared/lib/rng'

export const TAU = Math.PI * 2

export function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x))
}

export function mix(a: number, b: number, s: number): number {
  return a + (b - a) * s
}

export function smoothstep(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * (3 - 2 * t)
}

/** Like smoothstep, but its speed and acceleration are both zero at each end. */
export function smootherstep(x: number): number {
  const t = clamp(x, 0, 1)
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Brings any number into (-1, 1): unchanged near zero, levelling off toward ±1. */
export function softClip(u: number): number {
  return u / (1 + u ** 6) ** (1 / 6)
}

/** `x` modulo `period`, in [0, period), for any x. */
export function wrap(x: number, period: number): number {
  return ((x % period) + period) % period
}

/** A seed from a few small integers, so each creature and each axis gets its own numbers. */
export function seedOf(...parts: number[]): number {
  let h = 2166136261
  for (const part of parts) {
    h ^= part + 0x9e3779b9
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

// Periods in the ratio 1 : 1/φ : 1/(1+√3). No two share a common multiple, so the sum
// never repeats, and certainly not within a minute.
const RATIOS = [1, 1.6180339887, 2.7320508076]
const SHARES = [0.55, 0.3, 0.15]

/**
 * A value that wanders in [-1, 1] and never repeats: three sine waves of unrelated
 * periods. `period` is that of the slowest and largest, in seconds.
 */
export function wander(seed: number, period: number): (t: number) => number {
  const rng = createRng(seed)
  const base = (TAU / period) * (0.85 + 0.3 * rng())
  const waves = RATIOS.map((ratio, k) => ({
    rate: base * ratio,
    phase: rng() * TAU,
    share: SHARES[k]!,
  }))
  return (t) => {
    let sum = 0
    for (const wave of waves) sum += wave.share * Math.sin(wave.rate * t + wave.phase)
    return sum
  }
}
