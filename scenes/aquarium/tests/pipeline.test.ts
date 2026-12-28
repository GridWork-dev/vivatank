import { describe, expect, it } from 'vitest'
import {
  addFrame,
  govern,
  newFrameWindow,
  newGovernor,
  nextDpr,
  restartWindow,
} from '../../../src/shared/render/adaptiveDpr'
import { RIG } from '../src/render/lights/rig'
import { pipelineParams } from '../src/render/pipeline'
import { evaluateLook, PRESET_TIMES } from '../src/render/timeOfDay'

const at = (hours: number, quality: 'high' | 'balanced' = 'high') =>
  pipelineParams(evaluateLook(hours), quality)

describe('pipelineParams', () => {
  it('High: SMAA with MSAA ×4, pixel ratio 1.0 to 1.5, effects at half resolution', () => {
    const high = at(PRESET_TIMES.midday, 'high')
    expect(high.aa).toBe('smaa')
    expect(high.msaaSamples).toBe(4)
    expect(high.dprMax).toBe(1.5)
    expect(high.dprMin).toBe(1.0)
    expect(high.effectScale).toBe(0.5)
    expect(high.gtao).toBe(true)
    expect(high.godrays).toBe(true)
  })

  it('Balanced: SMAA without MSAA, pixel ratio fixed at 1.0, cheaper volume and occlusion', () => {
    const balanced = at(PRESET_TIMES.midday, 'balanced')
    const high = at(PRESET_TIMES.midday, 'high')
    expect(balanced.aa).toBe('smaa')
    expect(balanced.msaaSamples).toBe(0)
    expect(balanced.dprMax).toBe(1.0)
    expect(balanced.dprMin).toBe(1.0)
    expect(balanced.effectScale).toBeLessThanOrEqual(0.5)
    expect(balanced.shaftSteps).toBeLessThan(high.shaftSteps)
    expect(balanced.aoSamples).toBeLessThan(high.aoSamples)
  })

  it('keeps the shafts within their budget: steps × bar lights is light-and-shadow lookups per pixel', () => {
    for (const quality of ['high', 'balanced'] as const) {
      expect(at(PRESET_TIMES.dusk, quality).shaftSteps * RIG.barLights).toBeLessThanOrEqual(64)
    }
  })

  it('makes bloom and vignette stronger at Dusk than at Midday', () => {
    for (const quality of ['high', 'balanced'] as const) {
      expect(at(PRESET_TIMES.dusk, quality).bloomStrength).toBeGreaterThan(
        at(PRESET_TIMES.midday, quality).bloomStrength,
      )
      expect(at(PRESET_TIMES.dusk, quality).vignette).toBeGreaterThan(
        at(PRESET_TIMES.midday, quality).vignette,
      )
    }
  })

  it('has a slight depth of field at Midday, and gentle bloom', () => {
    const midday = at(PRESET_TIMES.midday)
    expect(midday.dofAmount).toBeGreaterThan(0)
    expect(midday.dofAmount).toBeLessThanOrEqual(1)
    expect(midday.bloomStrength).toBeGreaterThan(0)
    expect(midday.bloomStrength).toBeLessThan(at(PRESET_TIMES.dusk).bloomStrength)
  })

  it('never rebuilds the chain for the time of day: only the strengths follow the look', () => {
    const fixed = ['gtao', 'godrays', 'aa', 'msaaSamples', 'effectScale', 'dprMin', 'dprMax', 'shaftSteps', 'aoSamples'] as const
    for (const quality of ['high', 'balanced'] as const) {
      const base = at(0, quality)
      for (let i = 1; i < 96; i++) {
        const params = at(i / 4, quality)
        for (const key of fixed) expect(params[key], `${key} at ${i / 4}`).toBe(base[key])
        for (const key of ['bloomStrength', 'dofAmount', 'vignette'] as const) {
          expect(Number.isFinite(params[key])).toBe(true)
          expect(params[key]).toBeGreaterThanOrEqual(0)
          expect(params[key]).toBeLessThanOrEqual(1)
        }
      }
    }
  })

  it('changes smoothly through the day', () => {
    let previous = at(0)
    for (let i = 1; i <= 2400; i++) {
      const params = at(i / 100)
      for (const key of ['bloomStrength', 'dofAmount', 'vignette'] as const) {
        expect(Math.abs(params[key] - previous[key]), `${key} at ${i / 100}`).toBeLessThan(0.05)
      }
      previous = params
    }
  })
})

describe('nextDpr', () => {
  it('steps down by 0.1 when the frame rate is under 50', () => {
    expect(nextDpr(1.5, 40, 1, 1.5)).toBe(1.4)
    expect(nextDpr(1.2, 49.9, 1, 1.5)).toBe(1.1)
  })

  it('steps up by 0.1 when the frame rate is over 58', () => {
    expect(nextDpr(1.0, 62, 1, 1.5)).toBe(1.1)
    expect(nextDpr(1.4, 59, 1, 1.5)).toBe(1.5)
  })

  it('holds between 50 and 58, so it does not hunt', () => {
    expect(nextDpr(1.3, 50, 1, 1.5)).toBe(1.3)
    expect(nextDpr(1.3, 55, 1, 1.5)).toBe(1.3)
    expect(nextDpr(1.3, 58, 1, 1.5)).toBe(1.3)
  })

  it('stays within its limits', () => {
    expect(nextDpr(1.0, 40, 1, 1.5)).toBe(1.0)
    expect(nextDpr(1.5, 120, 1, 1.5)).toBe(1.5)
    expect(nextDpr(1.0, 10, 1, 1)).toBe(1.0)
    expect(nextDpr(1.0, 120, 1, 1)).toBe(1.0)
    // A value outside the limits is brought inside them.
    expect(nextDpr(2, 55, 1, 1.5)).toBe(1.5)
  })

  it('lands on exact tenths however many steps it takes', () => {
    let dpr = 1.5
    for (let i = 0; i < 5; i++) dpr = nextDpr(dpr, 30, 1, 1.5)
    expect(dpr).toBe(1.0)
    for (let i = 0; i < 3; i++) dpr = nextDpr(dpr, 60, 1, 1.5)
    expect(dpr).toBe(1.3)
  })

  it('ignores a frame rate that is not a number', () => {
    expect(nextDpr(1.3, Number.NaN, 1, 1.5)).toBe(1.3)
  })
})

describe('frame window', () => {
  const run = (window: ReturnType<typeof newFrameWindow>, delta: number, frames: number) => {
    const results: number[] = []
    for (let i = 0; i < frames; i++) {
      const fps = addFrame(window, delta)
      if (fps !== null) results.push(fps)
    }
    return results
  }

  // A little over a second of frames, so rounding never leaves a window open.
  const second = (fps: number) => Math.ceil(fps * 1.02)

  const started = () => {
    const window = newFrameWindow()
    run(window, 1 / 60, second(60))
    return window
  }

  it('reports the average frame rate once a second', () => {
    const results = run(started(), 1 / 60, 2 * second(60))
    expect(results.length).toBe(2)
    for (const fps of results) expect(fps).toBeCloseTo(60, 0)
  })

  it('reports a slow second as slow', () => {
    const results = run(started(), 1 / 40, second(40))
    expect(results.length).toBe(1)
    // A frame or two of the faster second before it are still in the count.
    expect(results[0]).toBeGreaterThan(39)
    expect(results[0]).toBeLessThan(41)
  })

  it('throws away a second with a hitch in it: a load, a shader compile, a hidden tab', () => {
    const window = started()
    expect(run(window, 1 / 60, 30)).toEqual([])
    // The hitch closes the second, and the second has no result.
    expect(addFrame(window, 0.6)).toBeNull()
    const after = run(window, 1 / 60, second(60))
    expect(after.length).toBe(1)
    expect(after[0]).toBeCloseTo(60, 0)
  })

  it('still reads a machine so slow that every frame is long', () => {
    const results = run(started(), 1 / 3, 8)
    expect(results.length).toBeGreaterThanOrEqual(1)
    for (const fps of results) expect(fps).toBeLessThan(5)
  })

  it('skips the second after a restart, while the new size settles', () => {
    const window = started()
    run(window, 1 / 60, 30)
    restartWindow(window)
    expect(run(window, 1 / 30, second(30))).toEqual([])
    const after = run(window, 1 / 60, second(60))
    expect(after.length).toBe(1)
    expect(after[0]).toBeCloseTo(60, 0)
  })

  it('starts by skipping a second, so start-up is never measured', () => {
    expect(run(newFrameWindow(), 1 / 20, 25)).toEqual([])
  })
})

describe('govern', () => {
  /** Runs the governor against a machine whose frame rate depends on the pixel ratio. */
  const play = (fpsAt: (dpr: number) => number, readings: number, start = 1.5) => {
    const governor = newGovernor()
    const path: number[] = []
    let dpr = start
    for (let i = 0; i < readings; i++) {
      dpr = govern(governor, dpr, fpsAt(dpr), 1, 1.5)
      path.push(dpr)
    }
    return path
  }

  it('steps down and settles when fewer pixels make the scene faster', () => {
    // 40 fps at 1.5, and the rate follows the pixel count.
    const path = play((dpr) => Math.min(60, (40 * 1.5 * 1.5) / (dpr * dpr)), 12)
    expect(path.slice(0, 2)).toEqual([1.4, 1.3])
    expect(path.at(-1)).toBe(1.3)
    expect(new Set(path.slice(2)).size).toBe(1)
  })

  it('goes back to full resolution when the frame rate is capped from outside', () => {
    // A battery saver or a 30 Hz screen: 30 fps whatever is drawn.
    const path = play(() => 30, 14)
    expect(path.slice(0, 5)).toEqual([1.4, 1.3, 1.2, 1.1, 1.0])
    // At the bottom nothing got faster, so the pixels were never the problem.
    expect(path[5]).toBe(1.5)
    for (const dpr of path.slice(5)) expect(dpr).toBe(1.5)
  })

  it('leaves the cap behind when the frame rate changes', () => {
    const governor = newGovernor()
    let dpr = 1.5
    for (let i = 0; i < 8; i++) dpr = govern(governor, dpr, 30, 1, 1.5)
    expect(dpr).toBe(1.5)
    // Mains power is back: 60 fps. Then the scene really is too slow.
    dpr = govern(governor, dpr, 60, 1, 1.5)
    expect(dpr).toBe(1.5)
    dpr = govern(governor, dpr, 42, 1, 1.5)
    expect(dpr).toBe(1.4)
  })

  it('stays low on a machine that is slow even at the lowest ratio', () => {
    // 20 fps at 1.5, 45 at 1.0: slow, but the pixels do matter.
    const path = play((dpr) => (20 * 1.5 * 1.5) / (dpr * dpr), 12)
    expect(path.at(-1)).toBe(1.0)
    for (const dpr of path.slice(5)) expect(dpr).toBe(1.0)
  })

  it('does not bounce between two ratios', () => {
    // 59.5 fps at 1.0 (over the raise line), 49.2 at 1.1 (under the lower line).
    const path = play((dpr) => Math.min(60, 59.5 / (dpr * dpr)), 40, 1.0)
    const changes = path.filter((dpr, i) => i > 0 && dpr !== path[i - 1]).length
    expect(changes).toBeLessThanOrEqual(2)
    expect(path.at(-1)).toBe(1.0)
  })

  it('tries a higher ratio again after a while', () => {
    const governor = newGovernor()
    let dpr = 1.0
    let fast = false
    const fpsAt = (d: number) => (fast ? 60 : Math.min(60, 59.5 / (d * d)))
    for (let i = 0; i < 10; i++) dpr = govern(governor, dpr, fpsAt(dpr), 1, 1.5)
    expect(dpr).toBe(1.0)
    fast = true
    for (let i = 0; i < 80; i++) dpr = govern(governor, dpr, fpsAt(dpr), 1, 1.5)
    expect(dpr).toBe(1.5)
  })

  it('does nothing when the range is a single ratio', () => {
    const governor = newGovernor()
    expect(govern(governor, 1, 30, 1, 1)).toBe(1)
    expect(govern(governor, 1, 90, 1, 1)).toBe(1)
  })
})
