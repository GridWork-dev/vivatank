import { expect, it } from 'vitest'
import { CLIMATE, LIGHT_PERCENT, SCHEDULE_HOURS, STONE_TOP_MAX, SUBSTRATE } from '../src/data/build'
import { CARE, CARE_TABS, LABELS, readClimate } from '../src/data/care'
import { formatClock } from '../src/render/timeOfDay'

it('uses build numbers in Setup and the substrate label', () => {
  const setup = CARE.Setup.map(({ text }) => text).join(' ')
  const depth = [SUBSTRATE.front, SUBSTRATE.deep].map((cm) => Math.round(cm / 2.54)).join('–')
  expect(setup).toContain(`${depth} in`)
  expect(LABELS.substrate).toContain(`${depth} in`)
  for (const term of [STONE_TOP_MAX, `${LIGHT_PERCENT}%`, ...Object.values(SCHEDULE_HOURS).filter((_, i) => i !== 0 && i !== 3).map(formatClock),
    CLIMATE.temperature.join('–'), CLIMATE.humidity.join('–')]) {
    expect(setup).toContain(String(term))
  }
  expect(CARE_TABS).toHaveLength(3)
})

it('simulates in-range day readings and increased humidity with the light off', () => {
  const day = readClimate(14)
  const night = readClimate(23)
  expect(day.warm).toBeGreaterThanOrEqual(CLIMATE.warmDay[0])
  expect(day.warm).toBeLessThanOrEqual(CLIMATE.warmDay[1])
  expect(night.warm).toBe(CLIMATE.warmNight)
  expect(night.humidity).toBeGreaterThan(day.humidity)
  expect(night.humidity).toBeLessThanOrEqual(CLIMATE.humidityNight[1])
  expect(day.light).toBe(`On ${LIGHT_PERCENT}%`)
  expect(night.light).toBe('Off')
  expect(readClimate(19.75).light).toBe('Ramping')
})
