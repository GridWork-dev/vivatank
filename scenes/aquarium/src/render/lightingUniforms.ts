import { uniform } from 'three/tsl'
import { Color, Vector3 } from 'three/webgpu'
import { lightingParams, type LightingParams } from './lookParams'
import type { Look } from './timeOfDay'

function build(look: Look) {
  // Worked out once a frame, by whichever uniform is asked first.
  let params = lightingParams(look)
  let stamp = -1
  const current = (frameId: number): LightingParams => {
    if (frameId !== stamp) {
      params = lightingParams(look)
      stamp = frameId
    }
    return params
  }
  const number = (key: 'tankLightIntensity' | 'roomIntensity' | 'causticIntensity' | 'shaftIntensity' | 'hazeDensity' | 'moonIntensity' | 'hazeLit') =>
    uniform(params[key]).onFrameUpdate(({ frameId }) => current(frameId)[key])

  const hazeColor = uniform(new Vector3(...params.hazeColor)).onFrameUpdate(({ frameId }, self) => {
    self.value.set(...current(frameId).hazeColor)
  })
  // The light's colour as linear RGB, ready to multiply.
  const scratch = new Color()
  const linear = (hex: string, into: Vector3) => {
    scratch.set(hex)
    return into.set(scratch.r, scratch.g, scratch.b)
  }
  const tankLightColor = uniform(linear(params.tankLightColor, new Vector3())).onFrameUpdate(
    ({ frameId }, self) => {
      linear(current(frameId).tankLightColor, self.value)
    },
  )

  return {
    tankLightIntensity: number('tankLightIntensity'),
    tankLightColor,
    roomIntensity: number('roomIntensity'),
    causticIntensity: number('causticIntensity'),
    shaftIntensity: number('shaftIntensity'),
    hazeDensity: number('hazeDensity'),
    moonIntensity: number('moonIntensity'),
    hazeColor,
    hazeLit: number('hazeLit'),
  }
}

type LightingUniforms = ReturnType<typeof build>

const cache = new WeakMap<Look, LightingUniforms>()

/**
 * TSL uniforms for `lightingParams(look)`, refreshed once a frame. Every material built
 * from the same `Look` object shares one set. Pass `liveLook` to follow the day.
 */
export function lightingUniforms(look: Look): LightingUniforms {
  let uniforms = cache.get(look)
  if (!uniforms) {
    uniforms = build(look)
    cache.set(look, uniforms)
  }
  return uniforms
}
