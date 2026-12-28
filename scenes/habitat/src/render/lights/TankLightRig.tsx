import { Color } from 'three/webgpu'
import { useFrame } from '@react-three/fiber'
import { liveLook } from '../timeOfDay'
import { lightingParams } from '../lookParams'
import { RIG, barLights, roomLight } from './rig'

const cool = new Color('#709cff')
const warm = new Color('#fff7ed')

export function TankLightRig() {
  useFrame(() => {
    const params = lightingParams(liveLook)
    const output = params.tankLightIntensity * RIG.full

    for (const light of barLights) {
      light.color.set(params.tankLightColor)
      light.intensity = output / barLights.length
    }
    roomLight.color.copy(cool).lerp(warm, liveLook.room)
    roomLight.intensity = params.roomIntensity * RIG.room
  })

  return (
    <>
      {barLights.map((light) => (
        <group key={light.uuid}>
          <primitive object={light} />
          <primitive object={light.target} />
        </group>
      ))}
      <primitive object={roomLight} />
    </>
  )
}
