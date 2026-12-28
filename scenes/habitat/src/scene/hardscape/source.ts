import { Box3, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import {
  PEBBLE_PLACEMENTS,
  STONE_PLACEMENTS,
  type Placement,
} from '../../data/placements'

export interface HardscapeSource {
  /** The triangles of a named mesh node, in the asset's own space (cm). */
  geometry(node: string): BufferGeometry
}

/** A piece set in place. */
export interface Placed {
  placement: Placement
  geometry: BufferGeometry
  /** Takes the piece's own space to the tank. */
  matrix: Matrix4
  /** Its bounds in the tank. */
  bounds: Box3
}

export interface Hardscape {
  stones: Placed[]
  pebbles: Placed[]
}

const vertex = new Vector3()

/** Bounds of a geometry's vertices after `matrix`. */
function boundsOf(geometry: BufferGeometry, matrix: Matrix4): Box3 {
  const position = geometry.getAttribute('position')
  const box = new Box3()
  for (let i = 0; i < position.count; i++) {
    box.expandByPoint(vertex.fromBufferAttribute(position, i).applyMatrix4(matrix))
  }
  return box
}

/**
 * Turns and leans the piece, then seats it at the specified bottom height.
 */
function placementMatrix(placement: Placement, geometry: BufferGeometry): Matrix4 {
  const [tiltX, tiltZ] = placement.tilt
  const turned = new Matrix4().compose(
    new Vector3(),
    // Lean about the piece's own x then z, then turn the leaning piece about the vertical.
    new Quaternion().setFromEuler(new Euler(tiltX, placement.rotationY, tiltZ, 'YXZ')),
    new Vector3(...(placement.scale ?? [1, 1, 1])),
  )
  if (placement.height !== undefined || placement.depth !== undefined) {
    const natural = boundsOf(geometry, turned)
    const height = natural.max.y - natural.min.y
    const depth = natural.max.z - natural.min.z
    turned.premultiply(new Matrix4().makeScale(1, (placement.height ?? height) / height, (placement.depth ?? depth) / depth))
  }
  const box = boundsOf(geometry, turned)
  const [x, y, z] = placement.position
  return new Matrix4()
    .makeTranslation(
      x - (box.min.x + box.max.x) / 2,
      y - box.min.y,
      z - (box.min.z + box.max.z) / 2,
    )
    .multiply(turned)
}

function placeAll(source: HardscapeSource, placements: readonly Placement[]): Placed[] {
  return placements.map((placement) => {
    const geometry = source.geometry(placement.node)
    const matrix = placementMatrix(placement, geometry)
    return { placement, geometry, matrix, bounds: boundsOf(geometry, matrix) }
  })
}

/** Sets every piece in place. */
export function resolveHardscape(source: HardscapeSource): Hardscape {
  return { stones: placeAll(source, STONE_PLACEMENTS), pebbles: placeAll(source, PEBBLE_PLACEMENTS) }
}
