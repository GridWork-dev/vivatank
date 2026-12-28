// Draw order of everything see-through.
//
// three.js sorts transparent objects by `renderOrder` first and by distance second, so
// these numbers fix the order between layers whatever the camera angle.

export const RENDER_ORDER = {
  /** See-through things in or on the tank that the glass must show: pipes, silicone. */
  inTank: 10,
  /** The water's haze, laid over everything opaque in the water. */
  waterVolume: 20,
  /** Light shafts in the water, added over the haze. */
  shafts: 25,
  /** The water surface. */
  waterSurface: 30,
  /** Refracting glass: tank panes and lid. Drawn last, over a copy of all of the above. */
  glass: 40,
} as const

/**
 * Camera layers. Everything is on the default layer except the shaft volume, which the
 * post chain draws in a pass of its own (see `ShaftPassNode`); the view camera never
 * sees it directly.
 */
export const LAYER = { scene: 0, shafts: 1 } as const
