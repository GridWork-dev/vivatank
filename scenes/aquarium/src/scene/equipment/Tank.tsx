import { useMemo } from 'react'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { lights } from 'three/tsl'
import { RENDER_ORDER } from '../../render/layers'
import { barLights, roomLight } from '../../render/lights/rig'
import { clearPartMaterial } from '../../../../../src/shared/render/materials/equipment'
import { glassMaterial } from '../../render/materials/glass'
import { equipmentLayout, type Box } from './layout'

/** Radius of the polished edge of the glass. */
const EDGE_RADIUS = 0.12

type Turn = [number, number, number]

/**
 * One pane of glass filling `box`. The glass material needs the thin axis along local z,
 * so the pane is built lying in the x-y plane and turned into place.
 */
export function GlassPane({
  box,
  thin,
  lid = false,
}: {
  box: Box
  thin: 'x' | 'y' | 'z'
  lid?: boolean
}) {
  const size = [0, 1, 2].map((i) => box.max[i]! - box.min[i]!) as [number, number, number]
  const centre = [0, 1, 2].map((i) => (box.max[i]! + box.min[i]!) / 2) as [number, number, number]
  const [w, h, d] = size

  // Local (x, y, z) sizes and the turn that stands the pane in its box.
  const [local, turn]: [[number, number, number], Turn] =
    thin === 'z'
      ? [[w, h, d], [0, 0, 0]]
      : thin === 'x'
        ? [[d, h, w], [0, Math.PI / 2, 0]]
        : [[w, d, h], [-Math.PI / 2, 0, 0]]

  const geometry = useMemo(
    () => new RoundedBoxGeometry(local[0], local[1], local[2], 3, EDGE_RADIUS),
    [local[0], local[1], local[2]],
  )
  const material = useGlass(lid)
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={centre}
      rotation={turn}
      renderOrder={RENDER_ORDER.glass}
    />
  )
}

/**
 * The lid against the tank's panes: it mirrors the room less, and its thin panels show
 * far less green at their edges. At the panes' edge thickness the seam between the two
 * lid panels drew a saturated green line across the water surface seen from below.
 */
const LID_GLASS = { reflectivity: 0.4, edgeThickness: 5 }

const sharedGlass: { pane?: ReturnType<typeof glassMaterial>; lid?: ReturnType<typeof glassMaterial> } = {}

/** Every pane shares one glass material, and the lid panels another. */
function useGlass(lid = false) {
  return useMemo(
    () =>
      lid
        ? (sharedGlass.lid ??= glassMaterial(LID_GLASS))
        : (sharedGlass.pane ??= glassMaterial()),
    [lid],
  )
}

/** Width of a silicone bead along an inside corner. */
const BEAD = 0.42

/**
 * Clear silicone along the inside corners: four upright seams and the four along the
 * floor. Each bead is a square bar turned 45° into its corner, so what shows is a
 * narrow slanted fillet.
 */
function Silicone() {
  const { water, tankOuter } = equipmentLayout()
  const material = useMemo(() => {
    const silicone = clearPartMaterial('#e9efee')
    silicone.roughness = 0.45
    // Lit by the bar and the room, not by the caustic projector: its net on the beads
    // drew a speckled strip along the bottom of the tank at dusk.
    silicone.lightsNode = lights([...barLights, roomLight])
    return silicone
  }, [])
  const [x0, floor, z0] = water.min
  const [x1, , z1] = water.max
  const top = tankOuter.max[1]
  const order = RENDER_ORDER.inTank
  return (
    <group>
      {[x0, x1].flatMap((x) =>
        [z0, z1].map((z) => (
          <mesh
            key={`up${x}${z}`}
            material={material}
            position={[x, (floor + top) / 2, z]}
            rotation-y={Math.PI / 4}
            renderOrder={order}
          >
            <boxGeometry args={[BEAD, top - floor - 0.3, BEAD]} />
          </mesh>
        )),
      )}
      {[z0, z1].map((z) => (
        <mesh
          key={`along${z}`}
          material={material}
          position={[0, floor, z]}
          rotation-x={Math.PI / 4}
          renderOrder={order}
        >
          <boxGeometry args={[x1 - x0, BEAD, BEAD]} />
        </mesh>
      ))}
      {[x0, x1].map((x) => (
        <mesh
          key={`across${x}`}
          material={material}
          position={[x, floor, 0]}
          rotation-z={Math.PI / 4}
          renderOrder={order}
        >
          <boxGeometry args={[BEAD, BEAD, z1 - z0]} />
        </mesh>
      ))}
    </group>
  )
}

/** The 90 cm rimless tank: five panes of 10 mm ultra-clear glass, rimless, siliconed at the seams. */
export function Tank() {
  const { panes } = equipmentLayout()
  return (
    <>
      <GlassPane box={panes.front} thin="z" />
      <GlassPane box={panes.back} thin="z" />
      <GlassPane box={panes.left} thin="x" />
      <GlassPane box={panes.right} thin="x" />
      <GlassPane box={panes.base} thin="y" />
      <Silicone />
    </>
  )
}
