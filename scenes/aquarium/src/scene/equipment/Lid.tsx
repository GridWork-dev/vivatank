import { useMemo } from 'react'
import { INNER, TANK } from '../../data/build'
import { RENDER_ORDER } from '../../render/layers'
import { clearPartMaterial } from '../../../../../src/shared/render/materials/equipment'
import { equipmentLayout } from './layout'
import { GlassPane } from './Tank'

/** A clip is a strip of clear acrylic this wide and this thick. */
const CLIP = { width: 1.4, thickness: 0.2, ledge: 1.1 }

/**
 * One acrylic lid clip, drawn for the front glass: a hook over the rim, a drop down the
 * inside face, and a ledge the lid rests on. `turn` swings it round to another wall.
 */
function Clip({ position, turn }: { position: [number, number, number]; turn: number }) {
  const material = useMemo(() => clearPartMaterial('#eef6f5'), [])
  const { lidPanels } = equipmentLayout()
  const rim = TANK.outer.h
  const ledgeY = lidPanels[0]!.min[1] - CLIP.thickness / 2
  const drop = rim - ledgeY + CLIP.thickness
  const order = RENDER_ORDER.inTank
  return (
    <group position={position} rotation-y={turn}>
      {/* Over the rim: the glass is from z = 0 (inner face) to z = +1. */}
      <mesh material={material} position={[0, rim + CLIP.thickness / 2, 0.45]} renderOrder={order}>
        <boxGeometry args={[CLIP.width, CLIP.thickness, 1.5]} />
      </mesh>
      <mesh material={material} position={[0, rim - 0.35, 1.1]} renderOrder={order}>
        <boxGeometry args={[CLIP.width, 0.9, CLIP.thickness]} />
      </mesh>
      <mesh
        material={material}
        position={[0, rim + CLIP.thickness - drop / 2, -CLIP.thickness / 2]}
        renderOrder={order}
      >
        <boxGeometry args={[CLIP.width, drop, CLIP.thickness]} />
      </mesh>
      <mesh material={material} position={[0, ledgeY, -CLIP.ledge / 2]} renderOrder={order}>
        <boxGeometry args={[CLIP.width, CLIP.thickness, CLIP.ledge]} />
      </mesh>
    </group>
  )
}

/**
 * The lid: two thin clear glass panels resting on acrylic clips just below the rim.
 * They stop short of the back glass, leaving a gap for the pipes and the feeder.
 */
export function Lid() {
  const { lidPanels } = equipmentLayout()
  return (
    <group>
      {lidPanels.map((panel, i) => (
        <GlassPane key={i} box={panel} thin="y" lid />
      ))}
      {[-31, -13, 13, 31].map((x) => (
        <Clip key={`front${x}`} position={[x, 0, INNER.zMax]} turn={0} />
      ))}
      {[-14, 12].map((z) => (
        <group key={`side${z}`}>
          <Clip position={[INNER.xMin, 0, z]} turn={-Math.PI / 2} />
          <Clip position={[INNER.xMax, 0, z]} turn={Math.PI / 2} />
        </group>
      ))}
    </group>
  )
}
