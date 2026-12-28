// Scene lights, shared with the live TankLight rig.

import { DirectionalLight, SpotLight } from 'three/webgpu'
import { LIGHT, TANK } from '../../data/build'

/**
 * How the rig is built. Named, so a lower quality setting can turn them down.
 *
 * `barLights`: shadow-casting spot lights spread along the bar. Three overlapping lights
 * soften every shadow along the bar's length, as a 90 cm strip of LEDs does.
 * `shadowMap`: side of each light's shadow map, in pixels.
 */
export const RIG: {
  barLights: number
  shadowMap: number
  full: number
  room: number
} = {
  barLights: 3,
  shadowMap: 1024,
  /** The irradiance of the tank light at full output, all its lights together. */
  full: 7.4,
  /** The studio's key light at full room brightness. */
  room: 1.1,
}

const BAR_LIGHT_Y = 54

const BAR_SPAN = LIGHT.length * 0.62
const FLOOR_Y = TANK.glass

function aimDown<T extends SpotLight>(light: T, x: number, y: number): T {
  light.position.set(x, y, 0)
  light.target.position.set(x, 0, 0)
  // No falloff with distance: these stand in for a long strip close above the habitat,
  // whose light hardly thins over 30 cm.
  light.decay = 0
  light.castShadow = true
  light.shadow.mapSize.set(RIG.shadowMap, RIG.shadowMap)
  light.shadow.camera.near = y - TANK.outer.h - 2
  light.shadow.camera.far = y - FLOOR_Y + 4
  light.shadow.bias = -0.0015
  light.shadow.normalBias = 0.12
  light.shadow.radius = 2.5
  return light
}

/** The spot lights along the bar. They carry the tank light's even, shadow-casting part. */
export const barLights: SpotLight[] = Array.from({ length: RIG.barLights }, (_, i) => {
  const along = (i / Math.max(1, RIG.barLights - 1) - 0.5) * BAR_SPAN
  const light = new SpotLight('#ffffff', 0, 0, 0.78, 0.55)
  return aimDown(light, along, BAR_LIGHT_Y)
})

/** The studio's key: a soft, shadowless light from the front-left and above. */
export const roomLight: DirectionalLight = (() => {
  const light = new DirectionalLight('#fff8ef', 0)
  light.position.set(-70, 110, 120)
  return light
})()
