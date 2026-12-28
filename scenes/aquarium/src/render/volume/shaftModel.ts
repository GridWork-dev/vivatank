import {
  Loop,
  cameraFar,
  cameraNear,
  cameraPosition,
  cameraViewMatrix,
  float,
  length,
  min,
  perspectiveDepthToViewZ,
  positionView,
  positionWorld,
  property,
  uniform,
  vec3,
  vec4,
  screenUV,
  viewportDepthTexture,
} from 'three/tsl'
import {
  LightingModel,
  type LightingModelDirectInput,
  type LightsNode,
  type Node,
  type NodeBuilder,
  type TextureNode,
} from 'three/webgpu'
import { waterStretch } from '../materials/water'

/** The parts of a shaft material this model reads. */
export interface ShaftSource {
  /** Samples along each view ray. */
  steps: number
  /** How much the water scatters at a point: 0 where there is nothing to light up. */
  scatteringNode: ((at: { positionRay: Node<'vec3'> }) => Node<'float'>) | null
  /** Shifts each ray's first sample by this share of a step, to trade banding for grain. */
  offsetNode: Node<'float'> | null
  /** The lights that light the water. Null means every light in the scene. */
  lightsNode: LightsNode | null
  /**
   * The depth of the opaque scene as a texture, when the shafts aren't drawn in the same
   * pass as it. It is sampled at the screen position.
   */
  sceneDepthNode: TextureNode | null
}

interface LightContext {
  positionWorld?: unknown
  shadowPositionWorld?: unknown
  positionView?: unknown
  outgoingLight: { assign(value: unknown): void }
}

/**
 * Light scattered toward the eye by the water: the shafts.
 *
 * For each pixel it walks the stretch of the view ray that lies in the water, stopping at
 * whatever solid thing is there, and at each sample asks every light of the material how
 * much light reaches that point, shadows included. So a stone or a leaf between the light
 * and the water cuts a dark slot into the glow, and what is left reads as shafts.
 *
 * three's own volumetric model walks the whole way from the camera to the far side of the
 * box. From outside the tank most of those samples would land in the air in front of it.
 * This one spends every sample in the water.
 */
export class ShaftLightingModel extends LightingModel {
  private readonly scatter = property('vec3')
  private readonly gathered = property('vec3')

  override start(builder: NodeBuilder): void {
    const material = builder.material as unknown as ShaftSource
    const context = builder.context as unknown as LightContext

    const toFragment = positionWorld.sub(cameraPosition)
    const fragmentDistance = length(toFragment)
    const direction = toFragment.div(fragmentDistance).toVar()

    // How far along the ray the opaque scene is. The fragment and the scene point are on
    // one ray, so their distances are in the ratio of their view depths.
    // The scene's depth: the pass's own, or one handed in when the shafts are drawn in a
    // pass of their own, which has no scene in it. The one handed in must be read at the
    // pixel: left to itself a texture node samples at the mesh's own UVs, and this mesh
    // is a box, so each ray was stopped by the depth of some other part of the picture.
    const depth = material.sceneDepthNode
      ? material.sceneDepthNode.sample(screenUV)
      : viewportDepthTexture()
    const sceneViewZ = perspectiveDepthToViewZ(depth, cameraNear, cameraFar)
    const sceneDistance = fragmentDistance.mul(sceneViewZ.div(positionView.z))
    const stretch = waterStretch(direction, min(fragmentDistance, sceneDistance)).toVar()

    const steps = uniform(material.steps, 'int').onRenderUpdate(() => material.steps)
    const stepSize = stretch.y.div(float(steps)).toVar()
    const travelled = stretch.x.toVar()
    if (material.offsetNode) travelled.addAssign(material.offsetNode.mul(stepSize))

    this.gathered.assign(vec3(0))
    Loop(steps, () => {
      const positionRay = cameraPosition.add(direction.mul(travelled))
      // Every light, and every shadow lookup, is worked out for this point on the ray.
      context.positionWorld = positionRay
      context.shadowPositionWorld = positionRay
      context.positionView = cameraViewMatrix.mul(vec4(positionRay, 1)).xyz

      this.scatter.assign(vec3(0))
      // The material's own lights if it names any, else the scene's. (The base class
      // always uses the scene's, which would bring in every light there is.)
      const lightsNode = material.lightsNode ?? (builder as unknown as { lightsNode: LightsNode }).lightsNode
      const setup = lightsNode as unknown as {
        setupLights(builder: NodeBuilder, lightNodes: unknown): void
        getLightNodes(builder: NodeBuilder): unknown
      }
      setup.setupLights(builder, setup.getLightNodes(builder))

      const density = material.scatteringNode ? material.scatteringNode({ positionRay }) : float(1)
      this.gathered.addAssign(this.scatter.mul(density).mul(stepSize))
      travelled.addAssign(stepSize)
    })
  }

  override direct({ lightNode, lightColor }: LightingModelDirectInput): void {
    const analytic = lightNode as unknown as { isAnalyticLightNode?: boolean; shadowNode: Node<'float'> | null }
    if (analytic.isAnalyticLightNode !== true) return
    const light = (lightColor as unknown as Node<'vec3'>).xyz.toVar()
    if (analytic.shadowNode !== null) light.mulAssign(analytic.shadowNode)
    this.scatter.addAssign(light)
  }

  override finish(builder: NodeBuilder): void {
    ;(builder.context as unknown as LightContext).outgoingLight.assign(this.gathered)
  }
}
