import { describe, expect, it } from 'vitest'
import { CAUSTIC_CROSSING, CAUSTIC_LAYERS, CAUSTIC_MEAN, causticLine } from '../src/render/caustics'
import { createRng } from '../../../src/shared/lib/rng'
import { LOOP_SECONDS, TAU, turnsPerLoop } from '../src/render/phase'

/**
 * The gap between the two nearest cell centres, at random points of a Voronoi net with
 * one randomly placed centre per unit cell: the net the shader's worley node draws.
 */
function edgeSamples(count: number): number[] {
  const rng = createRng(7)
  const size = 48
  const centres = Array.from({ length: size }, (_, i) =>
    Array.from({ length: size }, (_, j) => [i + rng(), j + rng()] as const),
  )
  const samples: number[] = []
  for (let n = 0; n < count; n++) {
    const x = 3 + rng() * (size - 6)
    const y = 3 + rng() * (size - 6)
    let nearest = Infinity
    let second = Infinity
    for (let di = -2; di <= 2; di++) {
      for (let dj = -2; dj <= 2; dj++) {
        const [cx, cy] = centres[Math.floor(x) + di]![Math.floor(y) + dj]!
        const d = Math.hypot(cx - x, cy - y)
        if (d < nearest) {
          second = nearest
          nearest = d
        } else if (d < second) second = d
      }
    }
    samples.push(second - nearest)
  }
  return samples
}

describe('the caustic net', () => {
  const edges = edgeSamples(60_000)
  const meanFor = (width: number) =>
    edges.reduce((sum, edge) => sum + causticLine(edge, width), 0) / edges.length

  it('draws a line that is brightest on a cell edge and gone a line-width away', () => {
    expect(causticLine(0, 0.2)).toBe(1)
    expect(causticLine(0.2, 0.2)).toBe(0)
    expect(causticLine(0.5, 0.2)).toBe(0)
    expect(causticLine(0.05, 0.2)).toBeGreaterThan(causticLine(0.1, 0.2))
  })

  it('records the true average of each layer, so the pattern can be made to average 1', () => {
    for (const layer of CAUSTIC_LAYERS) {
      expect(layer.mean / meanFor(layer.width), `width ${layer.width}`).toBeGreaterThan(0.95)
      expect(layer.mean / meanFor(layer.width), `width ${layer.width}`).toBeLessThan(1.05)
    }
  })

  it('redistributes light without adding any: the whole pattern averages 1', () => {
    // The two layers are independent, so the average of their product is the product of their averages.
    const [a, b] = CAUSTIC_LAYERS.map((layer) => meanFor(layer.width)) as [number, number]
    const average =
      (CAUSTIC_LAYERS[0]!.weight * a + CAUSTIC_LAYERS[1]!.weight * b + CAUSTIC_CROSSING * a * b) /
      CAUSTIC_MEAN
    expect(average).toBeGreaterThan(0.95)
    expect(average).toBeLessThan(1.05)
  })

  it('has lines several times brighter than the average, so the net reads as a net', () => {
    const peak = (CAUSTIC_LAYERS[0]!.weight + CAUSTIC_LAYERS[1]!.weight + CAUSTIC_CROSSING) / CAUSTIC_MEAN
    expect(peak).toBeGreaterThan(4)
  })

  it('comes back to where it started at the end of the clock loop, so it never jumps', () => {
    for (const layer of CAUSTIC_LAYERS) {
      for (const turns of layer.turns) {
        expect(Number.isInteger(turns)).toBe(true)
        expect(turns).not.toBe(0)
        const phase = turnsPerLoop(turns) * LOOP_SECONDS
        expect(Math.abs(Math.sin(phase))).toBeLessThan(1e-9)
        expect(Math.abs(Math.cos(phase) - 1)).toBeLessThan(1e-9)
      }
    }
  })

  it('shimmers at a natural pace: each warp turns once every one to five seconds', () => {
    for (const layer of CAUSTIC_LAYERS) {
      for (const turns of layer.turns.slice(0, 2)) {
        const seconds = TAU / Math.abs(turnsPerLoop(turns))
        expect(seconds).toBeGreaterThan(1)
        expect(seconds).toBeLessThan(5)
      }
    }
  })

  it('never repeats within the loop: no two rates share a factor', () => {
    const turns = CAUSTIC_LAYERS.flatMap((layer) => layer.turns.map(Math.abs))
    const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
    for (let i = 0; i < turns.length; i++) {
      for (let j = i + 1; j < turns.length; j++) expect(gcd(turns[i]!, turns[j]!)).toBe(1)
    }
  })
})
