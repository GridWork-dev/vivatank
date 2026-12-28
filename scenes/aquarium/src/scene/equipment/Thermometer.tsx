import { useMemo } from 'react'
import { INNER } from '../../data/build'
import { RENDER_ORDER } from '../../render/layers'
import { clearPartMaterial, solidMaterial } from '../../../../../src/shared/render/materials/equipment'
import { equipmentLayout } from './layout'

const LENGTH = 12
const RADIUS = 0.42

/**
 * A small glass stick thermometer on a suction cup, on the inside of the right glass.
 */
export function Thermometer() {
  const { thermometer } = equipmentLayout()
  const [x, y, z] = thermometer
  const tube = useMemo(() => clearPartMaterial(), [])
  const card = useMemo(() => solidMaterial('#f1efe6', 0.6), [])
  const spirit = useMemo(() => solidMaterial('#c9302a', 0.4), [])
  const cup = useMemo(() => solidMaterial('#2a2c2e', 0.35), [])
  const order = RENDER_ORDER.inTank

  return (
    <group position={[x, y, z]}>
      <mesh material={card}>
        <boxGeometry args={[0.08, LENGTH - 1.6, 0.46]} />
      </mesh>
      {/* The red spirit column, showing through the card's window. */}
      <mesh material={spirit} position={[-0.06, -1.6, 0]}>
        <boxGeometry args={[0.05, LENGTH - 5.4, 0.12]} />
      </mesh>
      <mesh material={spirit} position={[-0.02, -LENGTH / 2 + 0.75, 0]}>
        <sphereGeometry args={[0.26, 16, 12]} />
      </mesh>
      <mesh material={tube} renderOrder={order}>
        <capsuleGeometry args={[RADIUS, LENGTH - 2 * RADIUS, 8, 20]} />
      </mesh>
      {/* Suction cup between the tube and the glass. */}
      <mesh
        material={cup}
        position={[(INNER.xMax - x) / 2 + RADIUS / 2, LENGTH / 2 - 2.2, 0]}
        rotation-z={-Math.PI / 2}
      >
        <cylinderGeometry args={[1.05, 0.5, INNER.xMax - x - RADIUS, 24]} />
      </mesh>
    </group>
  )
}
