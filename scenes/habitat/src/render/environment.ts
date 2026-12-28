import { useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { mix, screenUV, vec3 } from 'three/tsl'
import type { Scene } from 'three/webgpu'
import { loadStudioTexture } from '../../../../src/studioTexture'
import { markFailed, markLoaded } from '../app/sceneReady'
import { colorByLook, lookUniforms } from './lookUniforms'
import { lightingParams } from './lookParams'
import type { Look } from './timeOfDay'

/** The trace of light left in a dark room, so nothing is ever lit by exactly nothing. */
const DARK_ROOM = 0.005

/** How strongly the studio lights the scene: full in a bright room, a trace at night. */
function environmentIntensity(look: Look): number {
  return DARK_ROOM + lightingParams(look).roomIntensity * (0.28 + 0.72 * look.room)
}

/**
 * The plain backdrop behind the tank. A soft vertical gradient:
 * neutral light grey for the Catalog look, a little dimmer and warmer in the morning,
 * near-black at dusk and night.
 */
function backdrop(look: Look) {
  const u = lookUniforms(look)
  const upper = colorByLook(u, {
    morning: [0.74, 0.73, 0.71],
    catalog: [0.98, 0.99, 1.0],
    midnight: [0.006, 0.008, 0.011],
    lightsOut: [0.006, 0.015, 0.036],
  })
  const lower = colorByLook(u, {
    morning: [0.5, 0.49, 0.48],
    catalog: [0.66, 0.67, 0.69],
    midnight: [0.002, 0.003, 0.004],
    lightsOut: [0.002, 0.007, 0.017],
  })
  return mix(upper, lower, screenUV.y.smoothstep(0.15, 1)).mul(vec3(1))
}

type NodeScene = Scene & { backgroundNode: unknown; environmentIntensity: number }

/**
 * Lights the scene with the studio HDRI and draws the backdrop, both following `look`.
 *
 * The HDRI is used for lighting and reflections only. A neutral gradient serves as the backdrop.
 *
 * Pass `liveLook`: the hook keeps reading it, so the room dims with the day without a
 * re-render.
 */
export function useEnvironment(look: Look): void {
  const scene = useThree((state) => state.scene) as NodeScene

  useEffect(() => {
    let cancelled = false
    void loadStudioTexture().then((texture) => {
      if (cancelled) return texture.dispose()
      scene.environment = texture
      markLoaded('environment')
    }).catch((error: unknown) => {
      if (!cancelled) markFailed('environment', error)
    })
    return () => {
      cancelled = true
      scene.environment?.dispose()
      scene.environment = null
    }
  }, [scene])

  useEffect(() => {
    scene.backgroundNode = backdrop(look)
    return () => {
      scene.backgroundNode = null
    }
  }, [scene, look])

  useFrame(() => {
    scene.environmentIntensity = environmentIntensity(look)
  })
}
