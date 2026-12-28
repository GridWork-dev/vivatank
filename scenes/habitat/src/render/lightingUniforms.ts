import { uniform } from 'three/tsl'
import { Color } from 'three/webgpu'
import { lightingParams } from './lookParams'
import type { Look } from './timeOfDay'

export function lightingUniforms(look: Look) {
  return {
    tankLightIntensity: uniform(look.tank).onFrameUpdate(() => look.tank),
    tankLightColor: uniform(new Color(lightingParams(look).tankLightColor)),
  }
}
