// The caustic net: the bright, shifting lines the rippled surface focuses onto everything
// below it. An animated pattern for the projector light of the rig.
//
// Two Voronoi nets of different cell size are laid over each other. The bright lines
// are the cell edges: where the nearest two cell centres are equally far. Each net is
// warped by slow sines so its cells stretch and merge, and drifts round a small circle.

import { cos, float, mx_worley_noise_vec2, sin, smoothstep, uv, vec2, vec3 } from 'three/tsl'
import type { Node } from 'three/webgpu'
import { loopTime, turnsPerLoop } from './phase'

interface CausticLayer {
  /** Cells across the projected image, along the tank's length and its depth. */
  cells: readonly [number, number]
  /** Width of a bright line, as a share of a cell. */
  width: number
  /** The average of this layer's lines over the net, for `width`. See `causticLineMean`. */
  mean: number
  /** How much this layer adds. */
  weight: number
  /** How far the cells are pushed about, in cells. */
  warp: number
  /**
   * Whole turns per loop of the clock, for the two warps and the drift. Whole numbers,
   * so the net is the same at the end of the loop as at the start and never jumps.
   */
  turns: readonly [number, number, number]
  /** Radius of the drift circle, in cells. */
  drift: number
}

export const CAUSTIC_LAYERS: readonly CausticLayer[] = [
  { cells: [19, 11], width: 0.16, mean: 0.1454, weight: 0.6, warp: 0.34, turns: [211, 157, 17], drift: 1.4 },
  { cells: [31, 18], width: 0.2, mean: 0.1786, weight: 0.4, warp: 0.28, turns: [-277, 193, -29], drift: 1.1 },
]

/** How much the two layers add where their lines cross. */
export const CAUSTIC_CROSSING = 1.2

/**
 * The brightness of a caustic line: 1 on a cell edge, falling to 0 a line-width away.
 * `edge` is how much farther the second-nearest cell centre is than the nearest.
 */
export function causticLine(edge: number, width: number): number {
  const t = Math.min(1, Math.max(0, edge / width))
  return (1 - t * t * (3 - 2 * t)) ** 2
}

/**
 * The average of the whole pattern before it is divided by this. Dividing makes the
 * pattern average 1, so caustics move light about without adding any: a vivid net at
 * dusk is not a brighter tank.
 */
export const CAUSTIC_MEAN =
  CAUSTIC_LAYERS.reduce((sum, layer) => sum + layer.weight * layer.mean, 0) +
  CAUSTIC_CROSSING * CAUSTIC_LAYERS.reduce((product, layer) => product * layer.mean, 1)

function layerNode(layer: CausticLayer, index: number, coord: Node<'vec2'>, time: Node<'float'>) {
  const [a, b, c] = layer.turns.map((turns) => time.mul(turnsPerLoop(turns)))
  const p = coord.mul(vec2(...layer.cells))
  // Warp: each axis is pushed by a sine of the other, so cells stretch and merge.
  const warped = p.add(
    vec2(sin(p.y.mul(1.3).add(a!).add(index * 1.9)), cos(p.x.mul(1.1).add(b!).add(index * 2.7))).mul(
      layer.warp,
    ),
  )
  // Drift: the whole net goes round a small circle, so no cell stays put.
  const moved = warped.add(vec2(cos(c!), sin(c!)).mul(layer.drift)).add(index * 17.3)
  // The squared distances to the nearest and second-nearest cell centres.
  const nearest = mx_worley_noise_vec2(moved, 1)
  const edge = nearest.y.sqrt().sub(nearest.x.sqrt())
  return smoothstep(0, layer.width, edge).oneMinus().pow(2)
}

/**
 * The caustic pattern as a brightness that averages 1: an animated, layered, warped
 * Voronoi net.
 *
 * `timeNode` must be `loopTime()` or another clock that wraps every `LOOP_SECONDS`.
 * Never pass a shader's raw time: it loses precision as it grows, and the net would
 * start to judder after an hour.
 *
 * `coordNode` is where in the projected image the pattern is read, 0 to 1 each way.
 */
export function causticsTextureNode(
  timeNode: Node<'float'> = loopTime(),
  coordNode: Node<'vec2'> = uv(),
): Node<'vec3'> {
  const [first, second] = CAUSTIC_LAYERS.map((layer, i) => layerNode(layer, i, coordNode, timeNode))
  const net = first!
    .mul(CAUSTIC_LAYERS[0]!.weight)
    .add(second!.mul(CAUSTIC_LAYERS[1]!.weight))
    .add(first!.mul(second!).mul(CAUSTIC_CROSSING))
  return vec3(net.div(float(CAUSTIC_MEAN)))
}
