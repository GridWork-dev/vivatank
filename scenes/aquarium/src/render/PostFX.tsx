import { useSceneProblems } from '../app/sceneReady'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js'
import { ao } from 'three/addons/tsl/display/GTAONode.js'
import { smaa } from 'three/addons/tsl/display/SMAANode.js'
import {
  convertToTexture,
  float,
  mix,
  pass,
  renderOutput,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec4,
} from 'three/tsl'
import {
  RenderPipeline,
  Vector3,
  type Camera,
  type Node,
  type Scene,
  type TextureNode,
  type WebGPURenderer,
} from 'three/webgpu'
import { useViewer } from '../state/viewer'
import { DOF, dofShows, focusDistanceFrom } from './depthOfField'
import { addFrame, govern, newFrameWindow, newGovernor, restartWindow } from '../../../../src/shared/render/adaptiveDpr'
import { liveLook } from './timeOfDay'
import { pipelineParams, type Quality } from './pipeline'
import { DepthCopyNode, ShaftPassNode, upsampleByDepth } from './postNodes'
import { shaftVolume } from './volume/LightShafts'

/** Ambient occlusion: how far it looks for occluders (cm) and how strongly it darkens. */
const AO = { radius: 2.6, thickness: 1.4, strength: 0.85 }
/**
 * Bloom: only light sources and their glints glow, in a wide soft halo. The threshold is
 * well above white: the white film behind the tank sits at about 1.3 under the full
 * tank light, and with a threshold near 1 its glow veiled everything in front of it.
 */
const BLOOM = { threshold: 2, radius: 0.35 }
/** Vignette: where the darkening starts and where it is complete, from the centre (0) to a corner (1). */
const VIGNETTE = { from: 0.42, to: 1.08 }

const forward = new Vector3()

interface Chain {
  pipeline: RenderPipeline
  /** These follow the look every frame. */
  bloomStrength: { value: number }
  dofAmount: { value: number }
  vignette: { value: number }
  focusDistance: { value: number }
  /** 1 while the depth of field has something to blur, else 0 and its passes are skipped. */
  dofOn: { value: number }
  dispose(): void
}

/**
 * Builds the post chain for a quality setting:
 * scene pass → ambient occlusion → light shafts → bloom → depth of field → vignette → SMAA.
 */
function buildChain(renderer: WebGPURenderer, scene: Scene, camera: Camera, quality: Quality): Chain {
  const fixed = pipelineParams(liveLook, quality)

  // The scene, multisampled on High.
  const scenePass = pass(scene, camera, { samples: fixed.msaaSamples })
  // The picture so far, without its alpha: every step below works on colour alone.
  let color: Node<'vec3'> = scenePass.getTextureNode('output').rgb

  // The scene's depth. The glass writes none, so this is the depth of the stones, plants
  // and substrate, also where they are seen through a pane. The half-resolution effects
  // read the copy (see `DepthCopyNode`).
  const sceneViewZ = scenePass.getViewZNode()
  const depthCopy = new DepthCopyNode(scenePass.getTextureNode('depth'), fixed.effectScale)
  const effectDepth = depthCopy.getTextureNode()

  // Ambient occlusion in crevices and under leaves.
  let aoPass: ReturnType<typeof ao> | undefined
  if (fixed.gtao) {
    // No normals are given: the node works them out from the depth.
    aoPass = ao(effectDepth, null as unknown as Node, camera)
    aoPass.resolutionScale = fixed.effectScale
    aoPass.samples.value = fixed.aoSamples
    aoPass.radius.value = AO.radius
    aoPass.thickness.value = AO.thickness
    const occlusion = upsampleByDepth(aoPass.getTextureNode(), effectDepth, sceneViewZ, camera).r
    color = color.mul(mix(float(1), occlusion, AO.strength))
  }

  // The light shafts, from a pass of their own at a lower resolution. They are soft, so
  // little is lost, and from inside the tank they were the most expensive thing drawn.
  let shaftPass: ShaftPassNode | undefined
  if (fixed.godrays) {
    shaftVolume.material.sceneDepthNode = effectDepth
    shaftVolume.material.steps = fixed.shaftSteps
    shaftVolume.material.needsUpdate = true
    shaftPass = new ShaftPassNode(scene, camera)
    shaftPass.setResolutionScale(fixed.effectScale)
    const shafts = upsampleByDepth(shaftPass.getTextureNode('output'), effectDepth, sceneViewZ, camera)
    color = color.add(shafts.rgb)
  }

  // Bloom on what is brighter than white: the LED strip and the strongest caustics.
  const bloomPass = bloom(vec4(color, 1), 0, BLOOM.radius, BLOOM.threshold)
  color = color.add(bloomPass.rgb)

  // Depth of field, focused mid-tank. three's node takes its blur from the distance to
  // the focal plane in world units, with a smooth start that hides a subtle setting. So
  // it is handed a made-up depth, one that makes it produce the blur worked out here:
  // none within the sharp zone, then growing with the defocus (see `DOF`).
  const focusDistance = uniform(100)
  const dofAmount = uniform(0)
  const distance = sceneViewZ.negate()
  const fromPlane = distance.sub(focusDistance)
  const defocus = fromPlane.abs().div(distance.add(DOF.soften))
  const blur = defocus
    .sub(DOF.sharp)
    .mul(dofAmount.mul(DOF.gain))
    .clamp(0, 1)
    .mul(distance.lessThan(DOF.backdrop).select(1, 0))
  // The node applies smoothstep(0, 1, x) to this; the square root keeps the result
  // close to proportional where the blur is slight.
  const madeUp = focusDistance.add(blur.sqrt().mul(fromPlane.sign()))
  // The picture so far goes into a texture once. The depth of field reads it, and so
  // does the output when the depth of field is off: from 3/4, Front and Top nothing in
  // view is far enough out of focus to blur, and its six passes are then skipped
  // (`dofShows`). A uniform picks between the two, so switching recompiles nothing.
  const sharpPicture = convertToTexture(vec4(color, 1)) as unknown as TextureNode
  const dofPass = dof(sharpPicture, madeUp.negate(), focusDistance, float(1), float(DOF.bokeh))
  const dofOn = uniform(1)
  const blurPicture = dofPass.updateBefore.bind(dofPass)
  dofPass.updateBefore = (frame) => (dofOn.value > 0 ? blurPicture(frame) : undefined)
  color = mix(sharpPicture.rgb, (dofPass as unknown as Node<'vec4'>).rgb, dofOn)

  // Vignette.
  const vignette = uniform(0)
  const fromCentre = screenUV.sub(0.5).mul(vec2(2, 2)).length().div(Math.SQRT2)
  color = color.mul(smoothstep(VIGNETTE.from, VIGNETTE.to, fromCentre).mul(vignette).oneMinus())

  // Tone mapping and colour space, then SMAA on the finished picture.
  const pipeline = new RenderPipeline(renderer)
  pipeline.outputColorTransform = false
  pipeline.outputNode = smaa(renderOutput(vec4(color, 1)))

  return {
    pipeline,
    bloomStrength: bloomPass.strength,
    dofAmount,
    vignette,
    focusDistance,
    dofOn,
    dispose() {
      shaftVolume.material.sceneDepthNode = null
      shaftVolume.material.needsUpdate = true
      scenePass.dispose()
      depthCopy.dispose()
      aoPass?.dispose()
      shaftPass?.dispose()
      bloomPass.dispose()
      dofPass.dispose()
      pipeline.dispose()
    },
  }
}

/**
 * Post-processing. Takes over drawing the frame from R3F and runs the chain,
 * with every strength following the look. Changing the quality setting rebuilds the
 * chain; changing the time of day never does.
 *
 * On High the pixel ratio adapts between 1.0 and 1.5 to hold the frame rate (see
 * `govern`); on Balanced it is fixed at 1.0. A pixel ratio fixed from the address bar
 * (`dpr=`) is left alone.
 */
export function PostFX() {
  const renderer = useThree((state) => state.gl) as unknown as WebGPURenderer
  const scene = useThree((state) => state.scene) as unknown as Scene
  const camera = useThree((state) => state.camera)
  const setDpr = useThree((state) => state.setDpr)
  const quality = useViewer((state) => state.quality)
  const pinned = useViewer((state) => state.pixelRatio)

  // Built in an effect, not during render: building hands the shaft volume the chain's
  // depth, which must be undone when the chain goes.
  const chainRef = useRef<Chain | null>(null)
  useEffect(() => {
    const chain = buildChain(renderer, scene, camera, quality)
    chainRef.current = chain
    return () => {
      chainRef.current = null
      chain.dispose()
    }
  }, [renderer, scene, camera, quality])

  // Each quality starts at the top of its pixel-ratio range.
  const frames = useRef(newFrameWindow())
  const governor = useRef(newGovernor())
  useEffect(() => {
    if (pinned !== null) return
    setDpr(dprRange(quality).max)
    restartWindow(frames.current)
    governor.current = newGovernor()
  }, [quality, pinned, setDpr])

  // A positive priority tells R3F not to draw the frame itself.
  useFrame((state, delta) => {
    const chain = chainRef.current
    if (!chain) {
      // Between chains (the first frame, or while the quality changes): draw plainly.
      renderer.render(scene, camera)
      return
    }
    const params = pipelineParams(liveLook, quality)
    chain.bloomStrength.value = params.bloomStrength
    chain.dofAmount.value = params.dofAmount
    chain.vignette.value = params.vignette

    // Focus on the middle of the tank: its distance along the way the camera looks.
    camera.getWorldDirection(forward)
    const eye = camera.position.toArray()
    const along = forward.toArray()
    chain.focusDistance.value = focusDistanceFrom(eye, along)
    chain.dofOn.value = dofShows(eye, along, params.dofAmount) ? 1 : 0

    chain.pipeline.render()

    // Once a second, step the pixel ratio toward what the frame rate allows. Nothing is
    // counted until the scene has loaded: loading says nothing about the scene's cost.
    if (pinned !== null || !useSceneProblems.getState().ready) return
    const fps = addFrame(frames.current, delta)
    if (fps === null) return
    const range = dprRange(quality)
    const current = state.viewport.dpr
    const next = govern(governor.current, current, fps, range.min, range.max)
    if (next !== current) {
      setDpr(next)
      // Every render target is rebuilt at the new size; don't judge it by that second.
      restartWindow(frames.current)
    }
  }, 1)

  return null
}

/** The pixel-ratio range of a quality setting, never above what the screen can show. */
function dprRange(quality: Quality): { min: number; max: number } {
  const params = pipelineParams(liveLook, quality)
  const screen = window.devicePixelRatio || 1
  return { min: Math.min(params.dprMin, screen), max: Math.min(params.dprMax, screen) }
}
