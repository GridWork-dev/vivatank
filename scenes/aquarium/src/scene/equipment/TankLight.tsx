import { useMemo } from 'react'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { float, fract, mix, smoothstep, uv, vec2 } from 'three/tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { TANK } from '../../data/build'
import { liveLook } from '../../render/timeOfDay'
import { lightingUniforms } from '../../render/lightingUniforms'
import { fadeFromOverhead, solidMaterial } from '../../../../../src/shared/render/materials/equipment'
import { equipmentLayout } from './layout'

/** The LED strip on the underside: how much of the bar it covers. */
const STRIP = { length: 0.955, depth: 0.7 }
/** How bright the strip is at the light's full output, against a white surface in the studio. */
const STRIP_GLOW = 7
/** Rows of diodes across the strip, and diodes along it. */
const DIODES = { rows: 4, perRow: 150 }

/**
 * The strip's glow. Its colour and strength are the tank light's, from `lightingParams`:
 * warm-neutral white through the photoperiod, a faint blue in night mode, dark otherwise.
 */
function stripMaterial() {
  const { tankLightColor, tankLightIntensity, moonIntensity } = lightingUniforms(liveLook)
  // Each diode is a soft dot; the board between them glows much less.
  const cell = fract(uv().mul(vec2(DIODES.perRow, DIODES.rows))).sub(0.5).length()
  const diode = smoothstep(0.46, 0.18, cell)
  // On moonlight only a few diodes are lit: the strip glows far less than its output suggests.
  const glow = tankLightColor.mul(tankLightIntensity.add(moonIntensity.mul(0.3))).mul(STRIP_GLOW)
  const material = new MeshStandardNodeMaterial()
  material.color.set('#d9d9d6')
  material.roughness = 0.5
  material.emissiveNode = glow.mul(mix(float(0.3), float(1), diode))
  return fadeFromOverhead(material)
}

/**
 * Tank light: a slim black aluminium bar the length of the tank, held
 * 12 cm above the rim on two thin legs that clip over the side glass. The LED strip is
 * its underside. No branding.
 */
export function TankLight() {
  const { lightBar, lightLegs } = equipmentLayout()
  const black = useMemo(() => fadeFromOverhead(solidMaterial('#0d0d0e', 0.42, 0.55)), [])
  const strip = useMemo(stripMaterial, [])

  const length = lightBar.max[0] - lightBar.min[0]
  const thickness = lightBar.max[1] - lightBar.min[1]
  const depth = lightBar.max[2] - lightBar.min[2]
  const bar = useMemo(
    () => new RoundedBoxGeometry(length, thickness, depth, 3, 0.22),
    [length, thickness, depth],
  )

  const rim = TANK.outer.h
  const glass = TANK.glass
  return (
    <group>
      <mesh
        geometry={bar}
        material={black}
        position={[0, lightBar.min[1] + thickness / 2, 0]}
      />
      {/* The LED strip, facing down, a hair below the bar. */}
      <mesh
        material={strip}
        position={[0, lightBar.min[1] - 0.02, 0]}
        rotation-x={Math.PI / 2}
      >
        <planeGeometry args={[length * STRIP.length, depth * STRIP.depth]} />
      </mesh>
      {lightLegs.map((leg, i) => {
        const side = i === 0 ? -1 : 1
        const legT = leg.max[0] - leg.min[0]
        const legD = leg.max[2] - leg.min[2]
        const legH = leg.max[1] - leg.min[1]
        const legX = (leg.min[0] + leg.max[0]) / 2
        // The foot: a flat saddle on the rim with a short tab down each face of the glass.
        const glassX = side * (TANK.outer.w / 2 - glass / 2)
        return (
          <group key={side}>
            <mesh material={black} position={[legX, rim + legH / 2, 0]}>
              <boxGeometry args={[legT, legH, legD]} />
            </mesh>
            <mesh material={black} position={[glassX, rim + 0.1, 0]}>
              <boxGeometry args={[glass + 0.5, 0.2, legD]} />
            </mesh>
            {[-1, 1].map((face) => (
              <mesh
                key={face}
                material={black}
                position={[glassX + face * (glass / 2 + 0.15), rim - 0.7, 0]}
              >
                <boxGeometry args={[0.2, 1.8, legD]} />
              </mesh>
            ))}
          </group>
        )
      })}
    </group>
  )
}
