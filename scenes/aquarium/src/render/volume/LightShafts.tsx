import { useMemo } from 'react'
import {
  float,
  floor,
  fract,
  hash,
  instanceIndex,
  interleavedGradientNoise,
  lights,
  mix,
  screenCoordinate,
  sin,
  smoothstep,
  uv,
  vec3,
} from 'three/tsl'
import {
  AdditiveBlending,
  BoxGeometry,
  Mesh,
  Sprite,
  SpriteNodeMaterial,
  VolumeNodeMaterial,
  type Node,
  type TextureNode,
} from 'three/webgpu'
import { equipmentLayout } from '../../scene/equipment/layout'
import { LAYER, RENDER_ORDER } from '../layers'
import { lightingUniforms } from '../lightingUniforms'
import { barLights } from '../lights/rig'
import { liveLook } from '../timeOfDay'
import { LOOP_SECONDS, TAU, loopTime, wrappedPhase } from '../phase'
import { cameraUnderwater, overheadFade } from '../viewUniforms'
import { ShaftLightingModel } from './shaftModel'

/**
 * How the shafts are drawn.
 * `steps`: samples along each view ray through the water. Each one asks every bar light
 * for its light and its shadow, so the cost is steps × lights. This is the count the
 * material starts with; the post chain sets the one for the quality in use
 * (`shaftSteps` in `pipeline.ts`).
 */
export const SHAFTS = {
  steps: 10,
  /**
   * How much a centimetre of water scatters at full shaft strength. Enough that the
   * curtains read as lighter bands against the white back film at dusk, which stays white.
   */
  density: 0.0034,
  /**
   * The share of that seen from inside the water, where the camera looks along the
   * shafts through the whole tank and at full strength they would veil it.
   */
  underwater: 0.5,
  /**
   * The share of it seen looking straight down into the tank, where the shafts are
   * seen end-on and read as patches of fog along the glass.
   */
  overhead: 0.35,
  /** Motes of dust drifting in the water. */
  motes: 420,
}

const WATER = equipmentLayout().water
const WATER_SIZE = [0, 1, 2].map((i) => WATER.max[i]! - WATER.min[i]!) as [number, number, number]
const WATER_CENTRE = [0, 1, 2].map((i) => (WATER.max[i]! + WATER.min[i]!) / 2) as [number, number, number]

export class ShaftMaterial extends VolumeNodeMaterial {
  /** See `ShaftSource.sceneDepthNode`. Set by the post chain; `needsUpdate` after changing it. */
  sceneDepthNode: TextureNode | null = null

  override setupLightingModel() {
    return new ShaftLightingModel()
  }
}

/**
 * How unevenly the water glows from place to place: bright and dim bands that hang
 * straight down and slide slowly sideways, as the light does under a rippled surface.
 * It is what makes the glow read as a curtain of shafts, not a fog.
 */
function curtain(at: Node<'vec3'>) {
  const a = sin(at.x.mul(0.85).add(sin(at.z.mul(0.31).add(wrappedPhase(0.23))).mul(1.4)).add(wrappedPhase(0.41, 1.3)))
  const b = sin(at.x.mul(0.23).sub(at.z.mul(0.43)).add(wrappedPhase(-0.17, 4.1)))
  const bands = a.mul(0.5).add(0.5).mul(b.mul(0.35).add(0.65))
  // A base glow everywhere, with the bands on top.
  return bands.pow(1.6).mul(0.95).add(0.1)
}

function shaftMaterial(): ShaftMaterial {
  const { shaftIntensity } = lightingUniforms(liveLook)
  const material = new ShaftMaterial()
  material.steps = SHAFTS.steps
  // A different start along the ray for every pixel turns banding into fine grain.
  material.offsetNode = interleavedGradientNoise(screenCoordinate.xy)
  material.scatteringNode = ({ positionRay }: { positionRay: Node<'vec3'> }) =>
    curtain(positionRay)
      .mul(shaftIntensity)
      .mul(mix(float(SHAFTS.density), float(SHAFTS.density * SHAFTS.underwater), cameraUnderwater))
      // Looking straight down, the shafts are seen end-on and read as patches of fog
      // over the stones, so they thin out with the things that hang over the tank.
      .mul(mix(float(SHAFTS.overhead), float(1), overheadFade))
  // Lit by the bar lights only. The caustic projector is left out: its net, sampled at
  // every step of every ray, would cost far more than it shows.
  material.lightsNode = lights(barLights)
  material.blending = AdditiveBlending
  return material
}

/**
 * Motes: specks of dust adrift in the water, lit where the shafts are strong. Each one
 * rises or sinks slowly, wraps round at the surface and the floor, and wobbles sideways.
 * Where each is comes from its number alone, so there is nothing to keep track of.
 */
function moteMaterial(): SpriteNodeMaterial {
  const { shaftIntensity } = lightingUniforms(liveLook)
  const id = float(instanceIndex)
  const seed = (n: number) => hash(id.add(n * 131.7))

  // Whole trips through the water per clock loop, so a mote is back where it started
  // when the clock wraps. Up for most, down for a few.
  const trips = floor(seed(4).mul(4)).sub(1).add(seed(5).greaterThan(0.75).select(0, 1))
  const rise = fract(seed(1).add(trips.mul(loopTime().div(LOOP_SECONDS))))
  const wobble = (n: number, rate: number) => sin(wrappedPhase(rate).add(seed(n).mul(TAU)))

  const material = new SpriteNodeMaterial()
  material.positionNode = vec3(
    seed(0).sub(0.5).mul(WATER_SIZE[0] - 3).add(wobble(6, 0.31).mul(0.9)).add(WATER_CENTRE[0]),
    rise.mul(WATER_SIZE[1] - 1).add(WATER.min[1] + 0.5),
    seed(2).sub(0.5).mul(WATER_SIZE[2] - 3).add(wobble(7, 0.27).mul(0.9)).add(WATER_CENTRE[2]),
  )
  // A soft round speck, a millimetre or so across, that glints on and off as it turns.
  material.scaleNode = seed(3).mul(0.09).add(0.07)
  const dot = smoothstep(0.5, 0.1, uv().sub(0.5).length())
  const glint = wobble(8, 1.7).mul(0.4).add(0.6)
  material.colorNode = vec3(0.75, 0.95, 1.0)
  material.opacityNode = dot.mul(glint).mul(shaftIntensity).mul(0.55)
  material.blending = AdditiveBlending
  material.transparent = true
  material.depthWrite = false
  return material
}

/**
 * The shaft volume, made once: a box the size of the water. It sits in the scene on a
 * layer of its own, and the post chain draws that layer in a separate pass at a lower
 * resolution (see `PostFX`). The view camera doesn't see the layer, so without the post
 * chain there are no shafts.
 */
export const shaftVolume: Mesh<BoxGeometry, ShaftMaterial> = (() => {
  const volume = new Mesh(new BoxGeometry(...WATER_SIZE), shaftMaterial())
  volume.position.set(...WATER_CENTRE)
  // The shadows of the bar lights are what cut the glow into shafts.
  volume.receiveShadow = true
  volume.layers.set(LAYER.shafts)
  return volume
})()

/**
 * The light in the water itself: shafts under the tank light, broken by the shadows of
 * stones and plants, and motes drifting through them. Strong in the Midnight look,
 * faint by day.
 */
export function LightShafts() {
  const motes = useMemo(() => {
    const sprites = new Sprite(moteMaterial())
    ;(sprites as Sprite & { count: number }).count = SHAFTS.motes
    // Motes move in the shader; their bounds are the whole water.
    sprites.frustumCulled = false
    sprites.renderOrder = RENDER_ORDER.shafts
    return sprites
  }, [])

  return (
    <>
      <primitive object={shaftVolume} />
      <primitive object={motes} />
    </>
  )
}
