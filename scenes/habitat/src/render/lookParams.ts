import type { Look } from './timeOfDay'

export function lightingParams(look: Look) {
  return {
    tankLightIntensity: look.tank,
    tankLightColor: '#fff0d2',
    roomIntensity: 0.13 + look.room * (0.66 + 0.37 * look.catalog),
  }
}
