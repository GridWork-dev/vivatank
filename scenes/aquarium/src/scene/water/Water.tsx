import { useMemo } from 'react'
import { RENDER_ORDER } from '../../render/layers'
import { liveLook } from '../../render/timeOfDay'
import { waterSurfaceMaterial, waterVolumeMaterial } from '../../render/materials/water'
import { equipmentLayout } from '../equipment/layout'

/** The water: its haze, and the rippled surface on top. */
export function Water() {
  const { water } = equipmentLayout()
  const volume = useMemo(() => waterVolumeMaterial(liveLook), [])
  const surface = useMemo(() => waterSurfaceMaterial(), [])

  const size = [0, 1, 2].map((i) => water.max[i]! - water.min[i]!) as [number, number, number]
  const centre = [0, 1, 2].map((i) => (water.max[i]! + water.min[i]!) / 2) as [
    number,
    number,
    number,
  ]

  return (
    <>
      <mesh position={centre} material={volume} renderOrder={RENDER_ORDER.waterVolume}>
        <boxGeometry args={size} />
      </mesh>
      <mesh
        position={[centre[0], water.max[1], centre[2]]}
        rotation-x={-Math.PI / 2}
        material={surface}
        renderOrder={RENDER_ORDER.waterSurface}
      >
        <planeGeometry args={[size[0], size[2]]} />
      </mesh>
    </>
  )
}
