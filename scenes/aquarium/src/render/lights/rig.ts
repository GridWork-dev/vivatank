// The lights of the tank: plain three.js objects, made once. `TankLightRig` puts them in
// the scene and drives them from the look; `LightShafts` lists the bar lights as the
// ones that light the water.

import { Fn, mix, positionWorld, smoothstep, vec3 } from 'three/tsl'
import { DirectionalLight, ProjectorLight, SpotLight, type Node } from 'three/webgpu'
import { INNER, LIGHT, TANK } from '../../data/build'
import { causticsTextureNode } from '../caustics'
import { loopTime } from '../phase'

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
  causticShare: number
  room: number
} = {
  barLights: 3,
  shadowMap: 1024,
  /** The irradiance of the tank light at full output, all its lights together. */
  full: 3.4,
  /** The share of that light the caustic projector carries when the net is at its most vivid. */
  causticShare: 0.62,
  /** The studio's key light at full room brightness. */
  room: 1.1,
}

/**
 * Where the lights sit. Higher than the real bar (which is at y = 48): seen from under
 * water, refraction at the surface bends every ray toward the vertical, so the bar's
 * light arrives as if from farther up. It also keeps the shadow maps narrow and sharp.
 */
const BAR_LIGHT_Y = 70
const PROJECTOR_Y = 420

const BAR_SPAN = LIGHT.length * 0.62
const FLOOR_Y = TANK.glass

function aimDown<T extends SpotLight>(light: T, x: number, y: number): T {
  light.position.set(x, y, 0)
  light.target.position.set(x, 0, 0)
  // No falloff with distance: these stand in for a long strip close above the water,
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

/**
 * How sharply the caustic net is focused, by height in the tank (cm): fully at `sharp`
 * and below, down to `least` of it at `soft` and above.
 */
const CAUSTIC_FOCUS = { sharp: 3, soft: 16, least: 0.2 } as const

/** The spot lights along the bar. They carry the tank light's even, shadow-casting part. */
export const barLights: SpotLight[] = Array.from({ length: RIG.barLights }, (_, i) => {
  const along = (i / Math.max(1, RIG.barLights - 1) - 0.5) * BAR_SPAN
  const light = new SpotLight('#ffffff', 0, 0, 0.78, 0.55)
  return aimDown(light, along, BAR_LIGHT_Y)
})

/**
 * The caustic projector: one light very high over the middle of the tank that throws the
 * caustic net almost straight down onto the sand, the stones, the plants and the fish.
 */
export const causticLight: ProjectorLight = (() => {
  // The beam is a rectangle that just fits inside the glass at the tank floor, so the
  // net falls in the water and not on the cabinet. From this high its edges are nearly
  // upright, so it is hardly narrower at the surface.
  const halfDepth = INNER.zMax - 0.5
  const angle = Math.atan(halfDepth / (PROJECTOR_Y - FLOOR_Y))
  const light = new ProjectorLight('#ffffff', 0, 0, angle, 0.06)
  aimDown(light, 0, PROJECTOR_Y)
  // The beam's width over its depth: the tank's inside length over its depth front to back.
  light.aspect = (INNER.xMax - 0.5) / halfDepth
  // The pattern is drawn in the shader, in the light's own image space. three calls
  // this with the position in that image, 0 to 1 each way.
  // The surface's ripples focus the light into lines at about the depth of the sand.
  // Higher in the water the light isn't yet gathered, so the net there is soft: the same
  // light, spread more evenly. Both the net and the even light average 1.
  const pattern = Fn(([coord]: [Node<'vec3'>]) => {
    const net = causticsTextureNode(loopTime(), coord.xy)
    const focus = smoothstep(CAUSTIC_FOCUS.soft, CAUSTIC_FOCUS.sharp, positionWorld.y)
      .mul(1 - CAUSTIC_FOCUS.least)
      .add(CAUSTIC_FOCUS.least)
    return mix(vec3(1), net, focus)
  })
  ;(light as ProjectorLight & { colorNode: unknown }).colorNode = pattern
  return light
})()

/** The studio's key: a soft, shadowless light from the front-left and above. */
export const roomLight: DirectionalLight = (() => {
  const light = new DirectionalLight('#fff8ef', 0)
  light.position.set(-70, 110, 120)
  return light
})()
