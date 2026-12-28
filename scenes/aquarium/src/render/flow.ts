// The filter's flow through the tank, as far as the plants feel it.
// Pure maths: used by the plant layout and its tests.

import { INNER } from '../data/build'
import { equipmentLayout } from '../scene/equipment/layout'

const [OUTFLOW_X, , OUTFLOW_Z] = equipmentLayout().outflow

/** How far the outflow's own push reaches, and how wide the stream along the back glass is. */
const REACH = { outflow: 20, backGlass: 10 }

/**
 * How strongly the water moves at a point, from 0 (still) to 1.
 *
 * The lily pipe at the back-right pours along the back glass toward the left. So the
 * flow is strongest at the outflow, runs along the back glass weakening as it goes, and
 * is nearly still at the front-left.
 */
export function flowStrength(x: number, z: number): number {
  const fromOutflow = Math.hypot(x - OUTFLOW_X, z - OUTFLOW_Z)
  const push = Math.exp(-((fromOutflow / REACH.outflow) ** 2))
  const offBackGlass = (z - INNER.zMin) / REACH.backGlass
  // Along the back glass the stream has lost a little over half its strength by the far end.
  const along = 0.45 + 0.55 * ((x - INNER.xMin) / (INNER.xMax - INNER.xMin))
  const stream = Math.exp(-(offBackGlass ** 2)) * along
  return Math.min(1, Math.max(0, 0.08 + 0.6 * stream + 0.45 * push))
}
