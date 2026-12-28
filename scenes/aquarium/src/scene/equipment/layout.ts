// Where the tank, its water and every piece of equipment sit, as measured boxes and
// points (cm, world space). Pure data: the equipment components draw from it, the tests
// share the same dimensions with the scene and simulation.

import { INNER, LID, LIGHT, TANK } from '../../data/build'

export type Vec3 = readonly [number, number, number]

/** An axis-aligned box. */
export interface Box {
  min: Vec3
  max: Vec3
}

/** Top of the base pane: the floor the substrate and the water rest on. */
export const FLOOR_Y = TANK.glass

/** Glass lily pipes for 17 mm hose, and the 16/22 mm hose that slips over them. */
const PIPE_RADIUS = 0.85
const HOSE_RADIUS = 1.1

/** The surface skimmer's cup and the mouth of the lily outflow. */
const SKIMMER_RADIUS = 1.5
const LILY_MOUTH_RADIUS = 2.6

/** Lid glass thickness, and how far its top sits below the rim. */
const LID_THICKNESS = 0.4
const LID_BELOW_RIM = 0.6
/** Gap between the lid and the glass around it, and between its two panels. */
const LID_SIDE_GAP = 0.4
const LID_SEAM = 0.3

/** Tank light bar cross-section, from the product photos: slim and flat. */
const LIGHT_BAR = { depth: 5.4, thickness: 1.3 }
const LIGHT_LEG = { thickness: 0.3, depth: 2.4 }

interface EquipmentLayout {
  tankOuter: Box
  /** The five glass panes. The base sits inside the four walls. */
  panes: { front: Box; back: Box; left: Box; right: Box; base: Box }
  /** The body of water, from the glass floor to the surface. */
  water: Box
  waterTop: number
  /** Underside of the light bar, where the LED strip is. */
  lightBarY: number
  lightBar: Box
  lightLegs: Box[]
  lidPanels: Box[]
  /** Centre of the intake strainer. */
  intake: Vec3
  /** Centre of the lily pipe's mouth. The flow runs from here along the back glass. */
  outflow: Vec3
  /** Centre of the rim of the surface skimmer cup beside the intake. */
  skimmer: Vec3
  skimmerRadius: number
  /** Radius of the lily pipe's mouth, which is centred on `outflow`. */
  lilyMouthRadius: number
  /** z at which both glass pipes drop into the tank, in the gap behind the lid. */
  pipeDropZ: number
  /** z of the pipes and hoses on the outside of the back glass. */
  pipeOutsideZ: number
  pipeRadius: number
  hoseRadius: number
  /** Bounds of the feeder: body and drum together. */
  feeder: Box
  /** Middle of the thermometer stick. */
  thermometer: Vec3
}

export function equipmentLayout(): EquipmentLayout {
  const halfW = TANK.outer.w / 2
  const halfD = TANK.outer.d / 2
  const top = TANK.outer.h
  const g = TANK.glass

  const lightBarY = top + LIGHT.heightAboveRim
  const lidTop = top - LID_BELOW_RIM
  const lidBottom = lidTop - LID_THICKNESS
  const lidBack = INNER.zMin + LID.backGap
  const lidFront = INNER.zMax - LID_SIDE_GAP
  const lidLeft = INNER.xMin + LID_SIDE_GAP
  const lidRight = INNER.xMax - LID_SIDE_GAP

  // Both pipes come over the back rim and drop through the middle of the gap behind the lid.
  const pipeDropZ = INNER.zMin + LID.backGap / 2
  const pipeOutsideZ = -halfD - PIPE_RADIUS - 0.5

  return {
    tankOuter: { min: [-halfW, 0, -halfD], max: [halfW, top, halfD] },
    panes: {
      front: { min: [-halfW, 0, halfD - g], max: [halfW, top, halfD] },
      back: { min: [-halfW, 0, -halfD], max: [halfW, top, -halfD + g] },
      left: { min: [-halfW, 0, INNER.zMin], max: [INNER.xMin, top, INNER.zMax] },
      right: { min: [INNER.xMax, 0, INNER.zMin], max: [halfW, top, INNER.zMax] },
      base: { min: [INNER.xMin, 0, INNER.zMin], max: [INNER.xMax, FLOOR_Y, INNER.zMax] },
    },
    water: {
      min: [INNER.xMin, FLOOR_Y, INNER.zMin],
      max: [INNER.xMax, TANK.waterTop, INNER.zMax],
    },
    waterTop: TANK.waterTop,
    lightBarY,
    lightBar: {
      min: [-LIGHT.length / 2, lightBarY, -LIGHT_BAR.depth / 2],
      max: [LIGHT.length / 2, lightBarY + LIGHT_BAR.thickness, LIGHT_BAR.depth / 2],
    },
    // Each leg stands on the rim of a side pane, on its outer half, clear of the lid.
    lightLegs: [-1, 1].map((side) => {
      const outer = side * halfW
      const inner = side * (halfW - LIGHT_LEG.thickness)
      return {
        min: [Math.min(outer, inner), top, -LIGHT_LEG.depth / 2],
        max: [Math.max(outer, inner), lightBarY, LIGHT_LEG.depth / 2],
      }
    }),
    lidPanels: [
      { min: [lidLeft, lidBottom, lidBack], max: [-LID_SEAM / 2, lidTop, lidFront] },
      { min: [LID_SEAM / 2, lidBottom, lidBack], max: [lidRight, lidTop, lidFront] },
    ],
    intake: [-41.6, 12, pipeDropZ],
    outflow: [38.4, 30.4, -21.2],
    // The cup is wider than the gap behind the lid, so it sits a little forward of the pipes.
    skimmer: [-38.2, TANK.waterTop + 0.2, INNER.zMin + SKIMMER_RADIUS + 0.3],
    skimmerRadius: SKIMMER_RADIUS,
    lilyMouthRadius: LILY_MOUTH_RADIUS,
    pipeDropZ,
    pipeOutsideZ,
    pipeRadius: PIPE_RADIUS,
    hoseRadius: HOSE_RADIUS,
    // Drum feeder, lengthwise front to back: the body rests on the lid and the
    // food drum at its back end hangs over the gap.
    feeder: { min: [-3.4, lidTop, -24], max: [3.4, lidTop + 6.4, -10.5] },
    thermometer: [43.2, 21, 9],
  }
}
