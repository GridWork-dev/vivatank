// The depth of field's numbers, and whether it has anything to show from a view. Pure:
// `PostFX.tsx` builds the same blur in the shader and skips the pass when this says so.

import { STAND, TANK } from '../data/build'
import { equipmentLayout } from '../scene/equipment/layout'

type Vec3 = readonly [number, number, number]

/**
 * Depth of field. How far out of focus a point is, is its distance from the focal plane
 * as a share of its own distance from the lens (plus `soften` cm, which keeps the view
 * from inside the tank from turning into a macro shot). Up to `sharp` nothing blurs;
 * past it the blur grows by `gain` × the look's amount, to 1 at most.
 *
 * `sharp` is wide and `bokeh` (the widest blur, in pixels of the half-resolution blur)
 * small for one reason: three's node spreads bright colours over dark ones wherever
 * there is any blur at all, and dark stones a little out of focus against a bright back
 * got a dotted pale outline. With `sharp` at 0.18, from Inside everything from about
 * 25 cm to the back wall is sharp.
 *
 * `nearest`: the closest the lens will focus, cm. Anything further than `backdrop` cm is
 * the backdrop, which is left alone: it is a smooth gradient, and the glass edges and
 * the water surface seen against it have no depth of their own, so blurring it would
 * blur them.
 *
 * `shows`: a blur under this isn't worth drawing. At 0.04 the node blurs by a fifth of
 * a half-resolution pixel and blends a fifth of that in.
 */
export const DOF = {
  sharp: 0.18,
  soften: 60,
  gain: 3,
  bokeh: 2,
  nearest: 14,
  backdrop: 1000,
  shows: 0.04,
} as const

/** The point the lens focuses on: the middle of the tank. */
const FOCUS: Vec3 = [0, 16, 0]

/** The camera's near plane, cm (see `App.tsx`). Nothing nearer is drawn. */
const NEAR = 1

/** The distance of the focal plane: how far the middle of the tank is along the view. */
export function focusDistanceFrom(position: Vec3, forward: Vec3): number {
  const along =
    (FOCUS[0] - position[0]) * forward[0] +
    (FOCUS[1] - position[1]) * forward[1] +
    (FOCUS[2] - position[2]) * forward[2]
  return Math.max(DOF.nearest, along)
}

/** How blurred a point `distance` cm along the view is, 0 to 1, focused at `focus` cm. */
export function blurAt(distance: number, focus: number, amount: number): number {
  if (distance >= DOF.backdrop) return 0
  const defocus = Math.abs(distance - focus) / (distance + DOF.soften)
  return Math.min(1, Math.max(0, (defocus - DOF.sharp) * amount * DOF.gain))
}

interface Box {
  min: Vec3
  max: Vec3
}

const halfW = TANK.outer.w / 2
const halfD = TANK.outer.d / 2
const layout = equipmentLayout()
/** The tank and everything in it, with the film behind. */
const TANK_BOX: Box = { min: [-halfW, 0, -halfD - 0.1], max: [halfW, TANK.outer.h, halfD] }
/** The cabinet. It has the tank's footprint. */
const STAND_BOX: Box = { min: [-STAND.w / 2, -STAND.h, -STAND.d / 2], max: [STAND.w / 2, 0, STAND.d / 2] }
/** The light on its legs, and the feeder on the lid. */
const OVER_BOXES: Box[] = [
  {
    min: [-halfW - 1, TANK.outer.h, layout.lightBar.min[2] - 1],
    max: [halfW + 1, layout.lightBar.max[1] + 1, layout.lightBar.max[2] + 1],
  },
  layout.feeder,
]

/**
 * Whether the depth of field would blur anything in view by enough to see, from a camera
 * at `position` looking along `forward` (a unit vector), with the look's `amount`.
 *
 * It asks for the nearest and farthest that each solid thing can be along the view: the
 * blur is greatest at one end or the other. Glass, water and pipes aren't asked: they
 * write no depth. The answer errs toward "yes" (a box's corner may be empty air).
 */
export function dofShows(position: Vec3, forward: Vec3, amount: number): boolean {
  if (amount <= 0) return false
  const focus = focusDistanceFrom(position, forward)
  // From over the tank the cabinet is hidden under it, whatever its distance.
  const overTank =
    position[1] > TANK.outer.h && Math.abs(position[0]) < halfW && Math.abs(position[2]) < halfD
  const boxes = overTank ? [TANK_BOX, ...OVER_BOXES] : [TANK_BOX, STAND_BOX, ...OVER_BOXES]
  for (const box of boxes) {
    let nearest = Infinity
    let farthest = -Infinity
    for (let corner = 0; corner < 8; corner++) {
      const x = corner & 1 ? box.max[0] : box.min[0]
      const y = corner & 2 ? box.max[1] : box.min[1]
      const z = corner & 4 ? box.max[2] : box.min[2]
      const depth =
        (x - position[0]) * forward[0] + (y - position[1]) * forward[1] + (z - position[2]) * forward[2]
      nearest = Math.min(nearest, depth)
      farthest = Math.max(farthest, depth)
    }
    if (farthest < NEAR) continue
    if (blurAt(Math.max(NEAR, nearest), focus, amount) > DOF.shows) return true
    if (blurAt(farthest, focus, amount) > DOF.shows) return true
  }
  return false
}
