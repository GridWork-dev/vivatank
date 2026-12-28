import { lights } from 'three/tsl'
import { AmbientLight } from 'three/webgpu'

/** A light that gives no light. */
const dark = new AmbientLight('#000000', 0)

/**
 * A light list for surfaces that should mirror the studio and nothing else: the glass
 * and the water surface. The rig's spot lights stand in for one long strip of LEDs;
 * mirrored in a pane they would show as separate hot spots.
 *
 * The list holds one light of zero strength, not no lights. With an empty list and no
 * studio image loaded yet, three skips the lighting step altogether and the glass draws
 * as solid black: the tank would flash black on every load, and stay black if the
 * studio image failed to load.
 */
export function studioOnly() {
  return lights([dark])
}
