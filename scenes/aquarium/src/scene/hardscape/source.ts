// The hardscape, worked out from its meshes: where each stone, pebble and piece of wood
// ends up, where plants may attach to the wood, and the obstacle field of all of it.
//
// It runs in the browser and under Node. The meshes come through `HardscapeSource`, a
// small interface with a GLTFLoader implementation for the browser (`browser.ts`) and a
// glTF Transform one for the tests (`tests/support/nodeHardscape.ts`). three's core only.

import { Box3, Euler, Matrix4, Quaternion, Vector3, type BufferGeometry } from 'three'
import {
  PEBBLE_PLACEMENTS,
  STONE_PLACEMENTS,
  WOOD_PLACEMENTS,
  type Placement,
} from '../../data/placements'
import { ObstacleField } from '../../sim/obstacles'
import { substrateTop } from '../substrate/heightfield'

export interface HardscapeSource {
  /** The triangles of a named mesh node, in the asset's own space (cm). */
  geometry(node: string): BufferGeometry
  /** The transforms of a wood node's `attach_*` empties, in that node's space, in name order. */
  attachFrames(woodNode: string): Matrix4[]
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
  wood: Placed[]
  /** Leaf attach frames in the tank, by wood node. +y is the surface normal. */
  attach: Record<string, Matrix4[]>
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
 * The transform that sets a piece in place: turned and leaned as the placement says,
 * with the centre of its footprint over `position` and its lowest point `sink` cm below it.
 */
export function placementMatrix(placement: Placement, geometry: BufferGeometry): Matrix4 {
  const [tiltX, tiltZ] = placement.tilt
  const turned = new Matrix4().compose(
    new Vector3(),
    // Lean about the piece's own x then z, then turn the leaning piece about the vertical.
    new Quaternion().setFromEuler(new Euler(tiltX, placement.rotationY, tiltZ, 'YXZ')),
    new Vector3(...(placement.scale ?? [1, 1, 1])),
  )
  const box = boundsOf(geometry, turned)
  const [x, y, z] = placement.position
  return new Matrix4()
    .makeTranslation(
      x - (box.min.x + box.max.x) / 2,
      y - placement.sink - box.min.y,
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
  const wood = placeAll(source, WOOD_PLACEMENTS)
  const attach: Record<string, Matrix4[]> = {}
  for (const piece of wood) {
    attach[piece.placement.node] = source
      .attachFrames(piece.placement.node)
      .map((frame) => piece.matrix.clone().multiply(frame))
  }
  return {
    stones: placeAll(source, STONE_PLACEMENTS),
    pebbles: placeAll(source, PEBBLE_PLACEMENTS),
    wood,
    attach,
  }
}

/** The obstacle field of the substrate and a resolved hardscape. */
export function obstacleFieldOf(hardscape: Hardscape): ObstacleField {
  const field = new ObstacleField()
  field.addHeightfield(substrateTop)
  for (const piece of [...hardscape.stones, ...hardscape.pebbles, ...hardscape.wood]) {
    field.addMesh(piece.geometry, piece.matrix)
  }
  return field
}

/**
 * The obstacle field of everything solid on the tank floor: substrate, stones, pebbles
 * and wood, using the caller’s mesh loader.
 */
export async function buildObstacleField(
  load: () => Promise<HardscapeSource>,
): Promise<ObstacleField> {
  const source = await load()
  return obstacleFieldOf(resolveHardscape(source))
}
