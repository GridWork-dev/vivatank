import { useMemo } from 'react'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { fadeFromOverhead, solidMaterial } from '../../../../../src/shared/render/materials/equipment'
import { equipmentLayout } from './layout'

/** The food drum's length along the feeder, at its back end. */
const DRUM_LENGTH = 5.2

/**
 * An automatic feeder in the style of the generic drum design: a small light-grey unit with
 * a round food drum on its back end, resting on the lid with the drum over the gap
 * behind it. No branding.
 */
export function Feeder() {
  const { feeder } = equipmentLayout()
  const body = useMemo(() => fadeFromOverhead(solidMaterial('#b8bbbf', 0.48)), [])
  const drum = useMemo(() => fadeFromOverhead(solidMaterial('#45484d', 0.3)), [])
  const panel = useMemo(() => fadeFromOverhead(solidMaterial('#1d1f22', 0.35)), [])

  const width = feeder.max[0] - feeder.min[0]
  const height = feeder.max[1] - feeder.min[1]
  const length = feeder.max[2] - feeder.min[2]
  const bodyLength = length - DRUM_LENGTH
  const bodyGeometry = useMemo(
    () => new RoundedBoxGeometry(width, height, bodyLength, 4, 0.7),
    [width, height, bodyLength],
  )

  const bodyZ = feeder.max[2] - bodyLength / 2
  const drumRadius = height * 0.46
  const midY = feeder.min[1] + height / 2
  return (
    <group>
      <mesh geometry={bodyGeometry} material={body} position={[0, midY, bodyZ]} />
      {/* Display and two buttons on top. */}
      <mesh material={panel} position={[0, feeder.max[1] + 0.02, bodyZ + 0.9]}>
        <boxGeometry args={[width * 0.52, 0.06, bodyLength * 0.3]} />
      </mesh>
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          material={panel}
          position={[side * 1.0, feeder.max[1] + 0.05, bodyZ - 1.5]}
          rotation-x={Math.PI / 2}
        >
          <circleGeometry args={[0.45, 20]} />
        </mesh>
      ))}
      <mesh
        material={drum}
        position={[0, midY, feeder.min[2] + DRUM_LENGTH / 2]}
        rotation-x={Math.PI / 2}
      >
        <cylinderGeometry args={[drumRadius, drumRadius, DRUM_LENGTH, 40]} />
      </mesh>
    </group>
  )
}
