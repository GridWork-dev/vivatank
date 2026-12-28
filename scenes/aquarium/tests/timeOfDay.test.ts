import { describe, expect, it } from 'vitest'
import {
  wrapHours,
  advanceTime,
  evaluateLook,
  formatClock,
  PRESET_TIMES,
  SCHEDULE,
  type Look,
} from '../src/render/timeOfDay'

const FIELDS = ['room', 'tank', 'moon', 'catalog', 'midnight', 'lightsOut'] as const

describe('evaluateLook', () => {
  it('is the Catalog look at Midday (15:00)', () => {
    const look = evaluateLook(PRESET_TIMES.midday)
    expect(Math.abs(look.room - 1)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(look.tank - 1)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(look.catalog - 1)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(look.midnight)).toBeLessThanOrEqual(0.02)
    expect(Math.abs(look.lightsOut)).toBeLessThanOrEqual(0.02)
  })

  it('is the Midnight look at Dusk (18:30): dark room, tank light full', () => {
    const look = evaluateLook(PRESET_TIMES.dusk)
    expect(look.midnight).toBeGreaterThanOrEqual(0.98)
    expect(look.room).toBeLessThanOrEqual(0.05)
    expect(look.tank).toBeGreaterThanOrEqual(0.98)
  })

  it('is lights-out with moonlight at Night (22:00)', () => {
    const look = evaluateLook(PRESET_TIMES.night)
    expect(look.lightsOut).toBeGreaterThanOrEqual(0.98)
    expect(look.tank).toBeLessThanOrEqual(0.02)
    expect(look.moon).toBeGreaterThan(0)
  })

  it('is room daylight with the tank light off in the Morning (09:00)', () => {
    const look = evaluateLook(PRESET_TIMES.morning)
    expect(look.room).toBeGreaterThanOrEqual(0.98)
    expect(look.tank).toBeLessThanOrEqual(0.02)
    expect(look.catalog).toBeLessThanOrEqual(0.02)
  })

  it('keeps every field in [0, 1] and changes by less than 0.05 per 0.01 h, across midnight too', () => {
    let previous = evaluateLook(0)
    // 0.01, 0.02, … 23.99, then 24.00, which wraps to 0: the last step is 23.99 → 0.
    for (let i = 1; i <= 2400; i++) {
      const look = evaluateLook(i / 100)
      for (const field of FIELDS) {
        expect(look[field]).toBeGreaterThanOrEqual(0)
        expect(look[field]).toBeLessThanOrEqual(1)
        expect(Math.abs(look[field] - previous[field])).toBeLessThan(0.05)
      }
      previous = look
    }
    expect(evaluateLook(24)).toEqual(evaluateLook(0))
  })

  it('is pure: the same hour always gives the same look, whatever was asked before', () => {
    const dusk = evaluateLook(18.5)
    evaluateLook(22)
    evaluateLook(15)
    expect(evaluateLook(18.5)).toEqual(dusk)
  })

  it('wraps hours outside [0, 24)', () => {
    expect(evaluateLook(39)).toEqual(evaluateLook(15))
    expect(evaluateLook(-2)).toEqual(evaluateLook(22))
  })

  it('follows the lighting schedule between the presets', () => {
    // Tank light ramps up 13:00–13:30 and down 19:00–19:30.
    expect(evaluateLook(13).tank).toBeCloseTo(0)
    expect(evaluateLook(13.25).tank).toBeCloseTo(0.5)
    expect(evaluateLook(13.5).tank).toBeCloseTo(1)
    expect(evaluateLook(19).tank).toBeCloseTo(1)
    expect(evaluateLook(19.25).tank).toBeCloseTo(0.5)
    expect(evaluateLook(19.5).tank).toBeCloseTo(0)
    // The room dims 17:30–18:30 while the tank light stays full.
    expect(evaluateLook(17.5).room).toBeCloseTo(1)
    expect(evaluateLook(18).room).toBeCloseTo(0.5)
    expect(evaluateLook(18).tank).toBeCloseTo(1)
    expect(evaluateLook(18).catalog + evaluateLook(18).midnight).toBeCloseTo(1)
    // Moonlight only while the tank light is off in a dark room.
    expect(evaluateLook(3).moon).toBeCloseTo(1)
    expect(evaluateLook(15).moon).toBeCloseTo(0)
    expect(evaluateLook(9).moon).toBeCloseTo(0)
  })
})

describe('SCHEDULE', () => {
  it('lists keyframes in time order within [0, 24) with every field in [0, 1]', () => {
    expect(SCHEDULE.length).toBeGreaterThan(1)
    SCHEDULE.forEach((keyframe, i) => {
      expect(keyframe.t).toBeGreaterThanOrEqual(0)
      expect(keyframe.t).toBeLessThan(24)
      const before = SCHEDULE[i - 1]
      if (before) expect(keyframe.t).toBeGreaterThan(before.t)
      for (const field of FIELDS) {
        const value: Look[typeof field] = keyframe.look[field]
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(1)
      }
    })
  })
})

describe('PRESET_TIMES', () => {
  it('matches the preset times', () => {
    expect(PRESET_TIMES).toEqual({ morning: 9, midday: 15, dusk: 18.5, night: 22 })
  })
})

describe('advanceTime', () => {
  it('advances 1 simulated hour per 10 s at 1×', () => {
    expect(advanceTime(15, 10, 1)).toBeCloseTo(16)
  })

  it('advances four times as fast at 4×', () => {
    expect(advanceTime(15, 10, 4)).toBeCloseTo(19)
  })

  it('wraps past midnight into [0, 24)', () => {
    expect(advanceTime(23.95, 1, 1)).toBeCloseTo(0.05)
  })

  it('stays in [0, 24) over many loops of a long session', () => {
    let hours = 15
    // Two hours of real time at 4× in 1/60 s frames: 48 simulated hours.
    for (let frame = 0; frame < 2 * 3600 * 60; frame++) {
      hours = advanceTime(hours, 1 / 60, 4)
      if (hours < 0 || hours >= 24) throw new Error(`hours left [0, 24): ${hours}`)
    }
    expect(hours).toBeCloseTo((15 + 48) % 24, 4)
  })
})

describe('formatClock', () => {
  it('shows hours as a 24-hour clock', () => {
    expect(formatClock(15)).toBe('15:00')
    expect(formatClock(18.5)).toBe('18:30')
    expect(formatClock(9.25)).toBe('09:15')
    expect(formatClock(0)).toBe('00:00')
  })

  it('never shows 24:00 or a minute that has not been reached', () => {
    expect(formatClock(23.9999)).toBe('23:59')
    expect(formatClock(13.4999)).toBe('13:29')
  })

  it('does not lose a minute to rounding error when the slider sets whole minutes', () => {
    // (123 / 60) * 60 is 122.99999999999999, and 21 other minutes of the day do the same.
    expect(formatClock(123 / 60)).toBe('02:03')
    for (let minute = 0; minute < 24 * 60; minute++) {
      const clock = formatClock(minute / 60)
      const [hh, mm] = clock.split(':').map(Number)
      expect(hh! * 60 + mm!).toBe(minute)
    }
  })
})

it('wraps negative hours to the preceding evening', () => {
  expect(wrapHours(-1)).toBe(23)
})
