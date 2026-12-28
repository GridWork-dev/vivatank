// The room the in-water equipment takes up, for the plants and the creatures to keep out of.

import { INNER, TANK } from '../../data/build'
import type { ObstacleField } from '../../sim/obstacles'
import { equipmentLayout } from './layout'

/** Room left around each piece, in cm. */
const ROOM = 0.6

/**
 * Adds the equipment that stands in the water to an obstacle field, as upright boxes
 * from the floor to above the surface: the intake and its strainer, the skimmer cup,
 * the lily pipe and its drop, and the thermometer. `extra` widens every box by that much.
 */
export function addEquipmentKeepOut(field: ObstacleField, extra = 0): void {
  const PAD = ROOM + extra
  const layout = equipmentLayout()
  const aboveWater = TANK.outer.h
  const [ix, , iz] = layout.intake
  field.addBox(ix - 1.4 - PAD, ix + 1.4 + PAD, INNER.zMin, iz + 1.4 + PAD, aboveWater)
  const [sx, , sz] = layout.skimmer
  const sr = layout.skimmerRadius + PAD
  field.addBox(ix, sx + sr, INNER.zMin, sz + sr, aboveWater)
  const [ox, , oz] = layout.outflow
  const lr = layout.lilyMouthRadius + PAD
  field.addBox(ox - lr, INNER.xMax, INNER.zMin, oz + lr, aboveWater)
  const [tx, ty, tz] = layout.thermometer
  field.addBox(tx - 1.2 - PAD, INNER.xMax, tz - 1.2 - PAD, tz + 1.2 + PAD, ty + 6.5)
}
