import { describe, expect, it } from 'vitest'
import { lightingParams, type LightingParams } from '../src/render/lookParams'
import { evaluateLook, PRESET_TIMES } from '../src/render/timeOfDay'

const at = (hours: number) => lightingParams(evaluateLook(hours))
const morning = at(PRESET_TIMES.morning)
const midday = at(PRESET_TIMES.midday)
const dusk = at(PRESET_TIMES.dusk)
const night = at(PRESET_TIMES.night)

/** Every quarter hour of the day. */
const DAY = Array.from({ length: 97 }, (_, i) => at(i / 4))
const maxOf = (key: 'roomIntensity' | 'shaftIntensity' | 'causticIntensity') =>
  Math.max(...DAY.map((p) => p[key]))

describe('lightingParams', () => {
  it('makes the shafts strongest at Dusk, weaker at Midday, weakest at Night', () => {
    expect(dusk.shaftIntensity).toBeGreaterThan(midday.shaftIntensity)
    expect(midday.shaftIntensity).toBeGreaterThan(night.shaftIntensity)
  })

  it('makes the caustics vivid at Dusk, subtle at Midday and a faint shimmer at Night', () => {
    expect(dusk.causticIntensity).toBeGreaterThan(midday.causticIntensity)
    expect(midday.causticIntensity).toBeGreaterThan(0)
    expect(night.causticIntensity).toBeLessThanOrEqual(0.1 * dusk.causticIntensity)
    expect(night.causticIntensity).toBeGreaterThan(0)
  })

  it('lights the room at Midday and darkens it by Dusk', () => {
    const max = maxOf('roomIntensity')
    expect(midday.roomIntensity).toBeGreaterThanOrEqual(0.9 * max)
    expect(dusk.roomIntensity).toBeLessThanOrEqual(0.1 * max)
  })

  it('has the tank light off in the Morning and on moonlight at Night', () => {
    expect(morning.tankLightIntensity).toBe(0)
    expect(night.moonIntensity).toBeGreaterThan(0)
    expect(night.tankLightIntensity).toBe(0)
    expect(midday.tankLightIntensity).toBe(1)
    expect(midday.moonIntensity).toBe(0)
  })

  it('gives finite values every quarter hour of the day', () => {
    DAY.forEach((params, i) => {
      for (const [key, value] of Object.entries(params) as [keyof LightingParams, unknown][]) {
        const numbers = typeof value === 'string' ? [] : Array.isArray(value) ? value : [value]
        for (const n of numbers) expect(Number.isFinite(n), `${key} at ${i / 4}`).toBe(true)
        if (typeof value === 'string') expect(value, `${key} at ${i / 4}`).toMatch(/^#[0-9a-f]{6}$/)
      }
    })
  })

  it('never goes negative, and keeps intensities within 0 to 1', () => {
    for (const params of DAY) {
      for (const key of [
        'tankLightIntensity',
        'roomIntensity',
        'causticIntensity',
        'shaftIntensity',
        'moonIntensity',
        'hazeLit',
      ] as const) {
        expect(params[key], key).toBeGreaterThanOrEqual(0)
        expect(params[key], key).toBeLessThanOrEqual(1)
      }
      expect(params.hazeDensity).toBeGreaterThan(0)
      for (const channel of params.hazeColor) expect(channel).toBeGreaterThanOrEqual(0)
    }
  })

  it('changes smoothly through the day, like the look it comes from', () => {
    let previous = at(0)
    for (let i = 1; i <= 2400; i++) {
      const params = at(i / 100)
      for (const key of ['tankLightIntensity', 'roomIntensity', 'causticIntensity', 'shaftIntensity'] as const) {
        expect(Math.abs(params[key] - previous[key]), `${key} at ${i / 100}`).toBeLessThan(0.05)
      }
      previous = params
    }
  })

  it('colours the tank light white by day and blue on moonlight', () => {
    const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16))
    const [dr, dg, db] = rgb(midday.tankLightColor) as [number, number, number]
    expect(Math.max(dr, dg, db) - Math.min(dr, dg, db)).toBeLessThan(40)
    expect(Math.min(dr, dg, db)).toBeGreaterThan(200)
    const [nr, , nb] = rgb(night.tankLightColor) as [number, number, number]
    expect(nb).toBeGreaterThan(nr * 2)
    // Dusk is still the full white light, in a dark room.
    expect(dusk.tankLightColor).toBe(midday.tankLightColor)
  })

  it('owns the water haze: thicker and teal at Dusk, thin by day, lit by the tank light', () => {
    expect(dusk.hazeDensity).toBeGreaterThan(midday.hazeDensity * 1.5)
    const [r, g, b] = dusk.hazeColor
    expect(b).toBeGreaterThan(r * 3)
    expect(g).toBeGreaterThan(r * 3)
    expect(midday.hazeLit).toBe(1)
    expect(morning.hazeLit).toBe(0)
  })
})
