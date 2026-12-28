import { useMemo } from 'react'
import { DoubleSide, PlaneGeometry } from 'three'
import { float, frontFacing, select, smoothstep, uv } from 'three/tsl'
import { TANK } from '../../data/build'
import { lightingUniforms } from '../../render/lightingUniforms'
import { liveLook } from '../../render/timeOfDay'
import { lookUniforms } from '../../render/lookUniforms'
import { solidMaterial } from '../../../../../src/shared/render/materials/equipment'

/**
 * The film: matte white vinyl, a hair off pure white so it doesn't clip under the tank light.
 * `bounce`: the tank light that reaches it second-hand, off the sand and through the
 * water, as a share of the light's output. The bar lights point down and graze a
 * vertical sheet, so on their own they leave it grey; a real white back under a tank
 * light is the brightest thing in the tank after the sand. `floor`: how much of that
 * reaches the bottom of the sheet, behind the plants. `dusk`: how much of it is kept in
 * the Midnight look, where the room's light is gone: the film stays white, a soft
 * panel the scape stands out against.
 */
const FILM = { color: '#eeeeea', roughness: 0.94, gap: 0.03, bounce: 0.34, floor: 0.6, dusk: 0.6 }

/**
 * The background film on the outside of the back glass: opaque matte white static-cling
 * vinyl, cut to the pane (90 × 36 cm). It hides the hoses and pipes behind the tank and
 * gives the scape a plain white back, by day a catalog backdrop and at dusk a soft panel
 * the stones and plants stand out against.
 *
 * It is an ordinary opaque surface: it is drawn with the stones, writes depth, takes the
 * tank light and the shadows of what stands in front of it, and is seen through the back
 * pane like anything else behind glass.
 */
export function BackFilm() {
  const geometry = useMemo(() => new PlaneGeometry(TANK.outer.w, TANK.outer.h), [])
  const material = useMemo(() => {
    const film = solidMaterial(FILM.color, FILM.roughness)
    // Seen from behind as well, where it hides the tank.
    film.side = DoubleSide
    const { tankLightIntensity, tankLightColor } = lightingUniforms(liveLook)
    const { midnight } = lookUniforms(liveLook)
    const height = smoothstep(0.05, 0.85, uv().y).mul(1 - FILM.floor).add(FILM.floor)
    const share = midnight.mul(FILM.dusk - 1).add(1).mul(FILM.bounce)
    // Only on the side that faces the tank. The sheet is opaque: its back, seen from
    // behind the tank, gets none of the tank's light and is as dark as the room.
    const tankSide = select(frontFacing, float(1), float(0))
    film.emissiveNode = tankLightColor.mul(tankLightIntensity).mul(height).mul(share).mul(tankSide)
    return film
  }, [])
  return (
    <mesh
      geometry={geometry}
      material={material}
      position={[0, TANK.outer.h / 2, -TANK.outer.d / 2 - FILM.gap]}
      receiveShadow
    />
  )
}
