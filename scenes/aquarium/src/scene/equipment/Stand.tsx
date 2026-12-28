import { useMemo } from 'react'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { lights } from 'three/tsl'
import { STAND } from '../../data/build'
import { barLights, roomLight } from '../../render/lights/rig'
import { solidMaterial } from '../../../../../src/shared/render/materials/equipment'

const TOP_THICKNESS = 1.8
const DOOR_THICKNESS = 1.8
/** The shadow gap around and between the two doors. */
const SEAM = 0.3
const EDGE_RADIUS = 0.18

/**
 * The cabinet: 90 × 50 × 80 cm, matte black, with a top panel and two flat
 * push-to-open doors separated by thin seams. Its top is at y = 0.
 */
export function Stand() {
  const { w, d, h } = STAND
  const material = useMemo(() => {
    const cabinet = solidMaterial(STAND.color, 0.74)
    // Not lit by the caustic projector. Nothing in the tank shadows the cabinet from it
    // (the substrate casts no shadow), so its net showed on the cabinet top through the
    // base glass: a speckled strip along the bottom of the tank at dusk.
    cabinet.lightsNode = lights([...barLights, roomLight])
    return cabinet
  }, [])
  // The carcass is a touch darker and set back, so the seams read as shadow lines.
  const recess = useMemo(() => solidMaterial('#060607', 0.9), [])

  const doorW = (w - 3 * SEAM) / 2
  const doorH = h - TOP_THICKNESS - 2 * SEAM
  const geometry = useMemo(
    () => ({
      top: new RoundedBoxGeometry(w, TOP_THICKNESS, d, 3, EDGE_RADIUS),
      carcass: new RoundedBoxGeometry(w, h - TOP_THICKNESS, d - DOOR_THICKNESS, 3, EDGE_RADIUS),
      door: new RoundedBoxGeometry(doorW, doorH, DOOR_THICKNESS, 3, EDGE_RADIUS),
    }),
    [w, d, h, doorW, doorH],
  )

  const bodyY = -TOP_THICKNESS - (h - TOP_THICKNESS) / 2
  return (
    <group>
      <mesh geometry={geometry.top} material={material} position={[0, -TOP_THICKNESS / 2, 0]} />
      <mesh
        geometry={geometry.carcass}
        material={recess}
        position={[0, bodyY, -DOOR_THICKNESS / 2]}
      />
      {[-1, 1].map((side) => (
        <mesh
          key={side}
          geometry={geometry.door}
          material={material}
          position={[side * (doorW + SEAM) * 0.5, bodyY, d / 2 - DOOR_THICKNESS / 2]}
        />
      ))}
    </group>
  )
}
