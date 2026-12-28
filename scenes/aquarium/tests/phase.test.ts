import { describe, expect, it } from 'vitest'
import { LOOP_SECONDS, TAU, loopSpeed, turnsPerLoop } from '../src/render/phase'

describe('loop rates', () => {
  it('bring a phase back to where it started after one loop', () => {
    for (const turns of [1, 7, 113]) {
      const phase = turnsPerLoop(turns) * LOOP_SECONDS
      expect(phase / TAU).toBeCloseTo(turns, 9)
      expect(Math.sin(phase)).toBeCloseTo(0, 9)
    }
  })

  it('bring a wrapping position back to where it started after one loop', () => {
    const span = 32.5
    for (const spans of [1, 3, 20]) {
      const travelled = loopSpeed(spans, span) * LOOP_SECONDS
      expect(travelled % span).toBeCloseTo(0, 6)
    }
  })

  it('refuse a rate that would jump at the wrap', () => {
    expect(() => turnsPerLoop(2.5)).toThrow()
    expect(() => loopSpeed(0.3, 10)).toThrow()
  })
})
