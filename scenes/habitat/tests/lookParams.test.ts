import { expect, it } from 'vitest'
import { lightingParams } from '../src/render/lookParams'
import { evaluateLook, PRESET_TIMES } from '../src/render/timeOfDay'

it('lights the day in warm white, ramps at dusk and leaves a dim room fill at night', () => {
  const [day, dusk, night] = [PRESET_TIMES.midday, PRESET_TIMES.dusk, PRESET_TIMES.night].map((time) =>
    lightingParams(evaluateLook(time)))
  expect(day!.tankLightIntensity).toBe(0.4)
  expect(day!.tankLightColor).toBe('#fff0d2')
  expect(dusk!.tankLightIntensity).toBe(0.2)
  expect(night!.tankLightIntensity).toBe(0)
  expect(night!.roomIntensity).toBeGreaterThan(0)
  expect(night!.roomIntensity).toBeLessThan(day!.roomIntensity * 0.2)
})
