// Where the tank, and each piece of equipment sit, as measured boxes and
// points (cm, world space). Pure data: the equipment components draw from it, the tests
// share the same dimensions with the scene and simulation.

import { INNER, LID, LIGHT, TANK } from '../../data/build'

export type Vec3 = readonly [number, number, number]

/** An axis-aligned box. */
export interface Box {
  min: Vec3
  max: Vec3
}

/** Top of the base pane: the floor the substrate rests on. */
export const FLOOR_Y = TANK.glass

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
  /** Underside of the light bar, where the LED strip is. */
  lightBarY: number
  lightBar: Box
  lightLegs: Box[]
  lidPanels: Box[]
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

  return {
    tankOuter: { min: [-halfW, 0, -halfD], max: [halfW, top, halfD] },
    panes: {
      front: { min: [-halfW, 0, halfD - g], max: [halfW, top, halfD] },
      back: { min: [-halfW, 0, -halfD], max: [halfW, top, -halfD + g] },
      left: { min: [-halfW, 0, INNER.zMin], max: [INNER.xMin, top, INNER.zMax] },
      right: { min: [INNER.xMax, 0, INNER.zMin], max: [halfW, top, INNER.zMax] },
      base: { min: [INNER.xMin, 0, INNER.zMin], max: [INNER.xMax, FLOOR_Y, INNER.zMax] },
    },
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
  }
}
