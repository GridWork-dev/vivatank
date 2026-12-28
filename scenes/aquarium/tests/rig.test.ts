import { describe, expect, it } from 'vitest'
import { INNER, LIGHT, TANK } from '../src/data/build'
import { RIG, barLights, causticLight, roomLight } from '../src/render/lights/rig'
import { SHAFTS } from '../src/render/volume/LightShafts'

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

  it('throws the caustic net inside the glass at the tank floor, not onto the cabinet', () => {
    const drop = causticLight.position.y - TANK.glass
    const halfDepth = Math.tan(causticLight.angle) * drop
    const halfLength = halfDepth * causticLight.aspect!
    expect(halfDepth).toBeLessThanOrEqual(INNER.zMax)
    expect(halfDepth).toBeGreaterThan(INNER.zMax - 2)
    expect(halfLength).toBeLessThanOrEqual(INNER.xMax)
    expect(halfLength).toBeGreaterThan(INNER.xMax - 2)
    expect(causticLight.castShadow).toBe(true)
  })

  it('lights the room from the front-left and above, without a shadow', () => {
    expect(roomLight.position.x).toBeLessThan(0)
    expect(roomLight.position.z).toBeGreaterThan(0)
    expect(roomLight.position.y).toBeGreaterThan(TANK.outer.h)
    expect(roomLight.castShadow).toBe(false)
  })

  it('starts dark: every light is off until the look sets it', () => {
    for (const light of [...barLights, causticLight, roomLight]) expect(light.intensity).toBe(0)
  })

  it('keeps the shafts affordable', () => {
    // Each step asks every bar light for light and shadow.
    expect(SHAFTS.steps * RIG.barLights).toBeLessThanOrEqual(64)
    expect(SHAFTS.motes).toBeLessThanOrEqual(1000)
  })
})
