import {
  abs,
  cameraFar,
  cameraNear,
  cameraPosition,
  dot,
  exp,
  float,
  frontFacing,
  length,
  max,
  min,
  mix,
  normalize,
  perspectiveDepthToViewZ,
  positionView,
  positionWorld,
  select,
  sin,
  smoothstep,
  transformNormalToView,
  vec2,
  vec3,
  viewportDepthTexture,
} from 'three/tsl'
import {
  BackSide,
  DoubleSide,
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  type Node,
  type NodeMaterial,
} from 'three/webgpu'
import { equipmentLayout } from '../../scene/equipment/layout'
import { studioOnly } from '../../../../../src/shared/render/lights/studioOnly'
import { liveLook } from '../timeOfDay'
import { TAU, wrappedPhase } from '../phase'
import { lightingUniforms } from '../lightingUniforms'
import { lookUniforms } from '../lookUniforms'
import type { Look } from '../timeOfDay'

const LAYOUT = equipmentLayout()
const WATER_MIN = vec3(...LAYOUT.water.min)
const WATER_MAX = vec3(...LAYOUT.water.max)
const WATER_DEPTH = LAYOUT.water.max[1] - LAYOUT.water.min[1]

/** The ray from the camera through the pixel being shaded: its direction and how far the pixel is. */
function viewRay() {
  const toFragment = positionWorld.sub(cameraPosition)
  const distance = length(toFragment)
  return { direction: toFragment.div(distance), distance }
}

/**
 * The stretch of a view ray that runs through the water, cut off at `tEnd` cm from the
 * camera. Returns (where it starts, how long it is). Works with the camera in or out of
 * the water.
 */
export function waterStretch(direction: Node<'vec3'>, tEnd: Node<'float'>) {
  // The tiny offset keeps an axis-aligned ray from dividing by zero.
  const inverse = vec3(1).div(direction.add(1e-6))
  const a = WATER_MIN.sub(cameraPosition).mul(inverse)
  const b = WATER_MAX.sub(cameraPosition).mul(inverse)
  const near = min(a, b)
  const far = max(a, b)
  const enter = max(max(near.x, near.y), max(near.z, 0))
  const exit = min(min(far.x, far.y), min(far.z, tEnd))
  return vec2(enter, max(exit.sub(enter), 0))
}

/**
 * The water's haze for a look: the colour it scatters, how thick it is per cm, and how
 * far the tank light brightens it. All three come from `lightingParams`, which also
 * sets the light shafts, so the haze and the shafts never count the same light twice.
 */
function haze(look: Look) {
  const { hazeColor, hazeDensity, hazeLit } = lightingUniforms(look)
  return { color: hazeColor, density: hazeDensity, lit: hazeLit }
}

/**
 * The body of water: a faint haze that deepens with the distance looked through it,
 * blue-green by day and teal at dusk.
 *
 * Put it on a box that fills the water, drawn from its back faces without a depth
 * test. Each pixel works out how far its view ray runs through the water before it
 * reaches whatever opaque thing is there (from the scene depth), and hazes by that.
 * So it needs no cooperation from the materials of the things in the water.
 */
export function waterVolumeMaterial(look: Look): NodeMaterial {
  const { color, density, lit: tankLight } = haze(look)
  const ray = viewRay()

  // Distance along this ray to the opaque scene behind the pixel. The fragment and the
  // scene point are on one ray, so their distances are in the ratio of their view depths.
  const sceneViewZ = perspectiveDepthToViewZ(viewportDepthTexture(), cameraNear, cameraFar)
  const sceneDistance = ray.distance.mul(sceneViewZ.div(positionView.z))
  const stretch = waterStretch(ray.direction, min(ray.distance, sceneDistance))

  // The tank light comes from above, so the haze is brighter near the surface. Judge it
  // at the middle of the stretch.
  const middle = cameraPosition.add(ray.direction.mul(stretch.x.add(stretch.y.mul(0.5))))
  const height = middle.y.sub(WATER_MIN.y).div(WATER_DEPTH).clamp(0, 1)
  const lit = mix(float(1), mix(float(0.62), float(1.12), height), tankLight)

  const material = new MeshBasicNodeMaterial()
  material.colorNode = color.mul(lit)
  material.opacityNode = exp(density.mul(stretch.y).negate()).oneMinus()
  material.transparent = true
  material.side = BackSide
  material.depthTest = false
  material.depthWrite = false
  material.fog = false
  return material
}

// Ripples: travelling waves, each (heading in degrees, wavelength cm, speed rad/s,
// steepness). Each wave's crests are bent by a slower cross-wave, so they meander instead
// of running straight. The headings and wavelengths share no common factor, so the
// pattern doesn't visibly repeat.
/**
 * The underside of the surface in the Midnight look: how far its colour is taken toward
 * grey, and how bright it is against the haze colour.
 */
const UNDERSIDE = { dusk: { grey: 0.55, level: 0.5 } }

const RIPPLES: readonly [number, number, number, number][] = [
  [23, 11.3, 1.7, 1.0],
  [118, 7.9, 2.3, 0.85],
  [251, 5.3, 3.1, 0.7],
  [67, 3.7, 4.3, 0.5],
  [305, 2.6, 5.6, 0.34],
  [171, 1.9, 7.1, 0.22],
]

/** Height of the rippled surface at a point, in units of steepness. */
function rippleHeight(xz: Node<'vec2'>) {
  let height: Node<'float'> = float(0)
  RIPPLES.forEach(([heading, wavelength, speed, steepness], i) => {
    const angle = (heading * Math.PI) / 180
    const k = TAU / wavelength
    const along = xz.x.mul(Math.cos(angle) * k).add(xz.y.mul(Math.sin(angle) * k))
    // The cross-wave: slower, longer, and running nearly along the crests.
    const cross = xz.x
      .mul(-Math.sin(angle + 0.4) * k * 0.37)
      .add(xz.y.mul(Math.cos(angle + 0.4) * k * 0.37))
    const bend = sin(cross.add(wrappedPhase(speed * 0.31, i * 1.9))).mul(1.7)
    const wave = sin(along.add(bend).sub(wrappedPhase(speed, i * 2.4)))
    // Dividing by k makes `steepness` the wave's slope, whatever its length.
    height = height.add(wave.mul(steepness / k))
  })
  return height
}

/** Slope of the rippled surface at a point: (dh/dx, dh/dz). */
function rippleSlope(xz: Node<'vec2'>) {
  // Stronger where the lily pipe pours in at the back-right, calm at the front-left.
  const outflow = vec2(LAYOUT.outflow[0], LAYOUT.outflow[2])
  const away = length(xz.sub(outflow))
  const strength = float(0.018).add(float(0.05).mul(exp(away.div(26).pow(2).negate())))

  const step = 0.12
  const here = rippleHeight(xz)
  const dx = rippleHeight(xz.add(vec2(step, 0))).sub(here)
  const dz = rippleHeight(xz.add(vec2(0, step))).sub(here)
  return vec2(dx, dz).mul(strength.div(step))
}

/**
 * The water surface: a mirror for the room at glancing angles from above, and from below
 * the silvery sheen of total internal reflection outside the bright window overhead.
 *
 * Not transmissive, on purpose: the glass in front of it refracts a copy of the frame,
 * and only things drawn before the glass are in that copy.
 */
export function waterSurfaceMaterial(): NodeMaterial {
  const { color: hazeColor, density, lit: tankLight } = haze(liveLook)
  const ray = viewRay()

  const slope = rippleSlope(positionWorld.xz)
  const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()))
  const cosView = abs(dot(ray.direction, normal))

  // From above: Fresnel for air to water. Almost clear looking down, a mirror at a glance.
  const reflectAbove = float(0.02).add(float(0.98).mul(cosView.oneMinus().pow(5)))
  // From below: clear inside Snell's window (within about 49° of straight up), a full
  // mirror outside it.
  const mirrorBelow = smoothstep(0.72, 0.62, cosView)
  const reflectBelow = mix(float(0.03), float(1), mirrorBelow)

  // What the underside mirrors is the lit water and scape below it. Stand in for that
  // with the haze colour, brightened by the tank light and broken up by the ripples.
  const glint = smoothstep(0.0, 0.12, length(slope)).mul(0.5).add(0.75)
  // In the Midnight look the haze is a saturated teal, and at full strength the whole
  // underside was a flat bright cyan slab, the brightest thing in the picture after the
  // LED strip. There it is taken toward grey and dimmed, so the ripples carry it.
  const { midnight } = lookUniforms(liveLook)
  const grey = vec3(hazeColor.dot(vec3(0.3, 0.5, 0.2)))
  const mirrored = mix(hazeColor, mix(hazeColor, grey, UNDERSIDE.dusk.grey).mul(UNDERSIDE.dusk.level), midnight)
  const sheen = mirrored.mul(mix(float(1), float(1.5), tankLight)).mul(glint)
  // The underside is seen through water: haze it by the length of water looked through.
  const stretch = waterStretch(ray.direction, ray.distance)
  const veil = exp(density.mul(stretch.y).negate()).oneMinus()
  const under = mix(sheen, hazeColor, veil)

  const above = frontFacing
  const material = new MeshStandardNodeMaterial()
  // Above: a pure mirror of the room, shown in proportion to the Fresnel term.
  // Below: no room reflection at all, only the sheen.
  material.colorNode = select(above, vec3(1), vec3(0))
  material.metalnessNode = select(above, float(1), float(0))
  // A little roughness blurs the mirror image: ripples then glint softly, without speckle.
  material.roughnessNode = select(above, float(0.14), float(1))
  material.emissiveNode = select(above, vec3(0), under)
  material.opacityNode = select(above, reflectAbove, reflectBelow)
  material.normalNode = transformNormalToView(select(above, normal, normal.negate()))
  material.transparent = true
  material.side = DoubleSide
  material.depthWrite = false
  // It mirrors the studio only. The rig's spot lights stand in for a long strip of
  // LEDs; mirrored in the surface they would show as three hot spots.
  material.lightsNode = studioOnly()
  return material
}
