import { describe, expect, it } from 'vitest'
import { advanceTime, evaluateLook, formatClock, PRESET_TIMES, SCHEDULE, wrapHours } from '../src/render/timeOfDay'

describe('crabitat schedule', () => {
  it.each([[7, 0], [7.5, 0], [7.75, 0.2], [8, 0.4], [14, 0.4], [19.5, 0.4], [19.75, 0.2], [20, 0], [23, 0]])(
    'at %s has tank output %s', (hours, output) => expect(evaluateLook(hours).tank).toBeCloseTo(output),
  )
  it('dims the room after 18:00 and keeps the tank on until sunset', () => {
    expect(evaluateLook(18).room).toBe(1)
    expect(evaluateLook(19).room).toBeLessThan(1)
    expect(evaluateLook(19.5).room).toBe(0)
    expect(evaluateLook(19.5).tank).toBe(0.4)
  })
  it('is continuous at every keyframe and over midnight', () => {
    for (const { t } of SCHEDULE) {
      const from = evaluateLook(t - 0.00001)
      const to = evaluateLook(t + 0.00001)
      for (const key of ['tank', 'room', 'catalog', 'midnight', 'lightsOut'] as const) {
        expect(from[key]).toBeCloseTo(to[key], 6)
      }
    }
    expect(evaluateLook(-0.1)).toEqual(evaluateLook(23.9))
  })
  it('formats every preset and wraps the day at both speeds', () => {
    expect(Object.values(PRESET_TIMES).map(formatClock)).toEqual(['07:45', '14:00', '19:45', '23:00'])
    expect(wrapHours(-0.5)).toBe(23.5)
    expect(advanceTime(23, 20, 1)).toBe(1)
    expect(advanceTime(23, 5, 4)).toBe(1)
  })
})
