import { describe, expect, it } from 'vitest'
import { LIGHT, TANK } from '../src/data/build'
import { RIG, barLights, roomLight } from '../src/render/lights/rig'

describe('the light rig', () => {
  it('has three to five shadow-casting spot lights along the bar', () => {
    expect(RIG.barLights).toBeGreaterThanOrEqual(3)
    expect(RIG.barLights).toBeLessThanOrEqual(5)
    expect(barLights).toHaveLength(RIG.barLights)
    for (const light of barLights) {
      expect(light.castShadow).toBe(true)
      expect(light.shadow.mapSize.x).toBe(RIG.shadowMap)
      // Along the bar, over the middle of the tank front to back, above the rim, pointing straight down.
      expect(Math.abs(light.position.x)).toBeLessThan(LIGHT.length / 2)
      expect(light.position.z).toBe(0)
      expect(light.position.y).toBeGreaterThan(TANK.outer.h + LIGHT.heightAboveRim)
      expect(light.target.position.x).toBe(light.position.x)
      expect(light.target.position.y).toBeLessThan(light.position.y)
      // Its shadow reaches from above the rim to below the tank floor.
      expect(light.position.y - light.shadow.camera.near).toBeGreaterThan(TANK.outer.h)
      expect(light.position.y - light.shadow.camera.far).toBeLessThan(TANK.glass)
    }
    const xs = barLights.map((light) => light.position.x)
    expect(Math.min(...xs)).toBeCloseTo(-Math.max(...xs))
  })

  it('lights the room from the front-left and above, without a shadow', () => {
    expect(roomLight.position.x).toBeLessThan(0)
    expect(roomLight.position.z).toBeGreaterThan(0)
    expect(roomLight.position.y).toBeGreaterThan(TANK.outer.h)
    expect(roomLight.castShadow).toBe(false)
  })

  it('starts dark: every light is off until the look sets it', () => {
    for (const light of [...barLights, roomLight]) expect(light.intensity).toBe(0)
  })


})
