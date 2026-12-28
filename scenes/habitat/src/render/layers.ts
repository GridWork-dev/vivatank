// Draw order of everything see-through.
//
// three.js sorts transparent objects by `renderOrder` first and by distance second, so
// these numbers fix the order between layers whatever the camera angle.

export const RENDER_ORDER = {
  /** See-through things in or on the tank that the glass must show: condensation, silicone. */
  inTank: 10,
  /** Local pool surfaces. */
  pool: 15,
  condensation: 30,
  /** Refracting glass: tank panes and lid. Drawn last, over a copy of all of the above. */
  glass: 40,
} as const
