import { useFrame } from '@react-three/fiber'
import { liveLook } from '../timeOfDay'
import { lightingParams } from '../lookParams'
import { RIG, barLights, causticLight, roomLight } from './rig'

/**
 * The tank light and the room light.
 *
 * The tank light is a row of shadow-casting spot lights along the bar, plus a projector
 * that carries the caustic net. Together they always give the same total light: the
 * more vivid the caustics, the more of it comes through the projector. Their colour is
 * the light's own, WRGB white through the photoperiod and blue on moonlight.
 *
 * Everything follows `liveLook` each frame. Nothing here re-renders.
 */
export function TankLightRig() {
  useFrame(() => {
    const params = lightingParams(liveLook)
    const output = (params.tankLightIntensity + params.moonIntensity) * RIG.full
    const netShare = RIG.causticShare * params.causticIntensity

    for (const light of barLights) {
      light.color.set(params.tankLightColor)
      light.intensity = (output * (1 - netShare)) / barLights.length
    }
    causticLight.color.set(params.tankLightColor)
    causticLight.intensity = output * netShare
    roomLight.intensity = params.roomIntensity * RIG.room
  })

  return (
    <>
      {[...barLights, causticLight].map((light) => (
        <group key={light.uuid}>
          <primitive object={light} />
          <primitive object={light.target} />
        </group>
      ))}
      <primitive object={roomLight} />
    </>
  )
}
