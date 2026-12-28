import {
  attribute,
  cameraPosition,
  float,
  mix,
  normalView,
  positionGeometry,
  positionLocal,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  texture,
  uv,
  vec3,
} from 'three/tsl'
import {
  DoubleSide,
  MeshPhysicalNodeMaterial,
  MeshStandardNodeMaterial,
  type MeshStandardMaterial,
  type Node,
} from 'three/webgpu'
import type { SpeciesId } from '../../data/build'
import { RENDER_ORDER } from '../layers'
import { lightingUniforms } from '../lightingUniforms'
import { liveLook } from '../timeOfDay'
import { SUBMERGED_SPECULAR } from './substrate'

/**
 * How each fish swims.
 * `wave`: how many waves run along the body at once.
 * `stiffness`: how much of the motion is kept to the tail. Higher is a stiffer front.
 * `sweep`: how far the tail tip swings at cruising speed, in cm.
 * `cruise`: the speed (cm/s) at which it swings that far.
 * The tail-beat rate is not here: it is the creature's `swimPhase`, from the simulation.
 */
export const SWIM: Record<Exclude<SpeciesId, 'amano'>, { wave: number; stiffness: number; sweep: number; cruise: number }> = {
  blackNeon: { wave: 0.85, stiffness: 1.7, sweep: 0.42, cruise: 3 },
  blackEmperor: { wave: 0.75, stiffness: 1.8, sweep: 0.5, cruise: 2.5 },
  midnightMedaka: { wave: 0.95, stiffness: 1.6, sweep: 0.36, cruise: 2.5 },
  // A loach swims with its whole body, like an eel.
  kuhli: { wave: 1.6, stiffness: 0.75, sweep: 0.62, cruise: 2 },
}

/** How far along x (cm) a species' body runs, head first, from the fauna GLB. */
interface BodySpan {
  head: number
  tail: number
}

/**
 * The swimming motion: each slice of the body is carried sideways by a wave that runs
 * from head to tail and grows toward the tail.
 *
 * The mesh must be instanced, with two more values per fish:
 * `side` (vec3): the direction of the fish's left-right axis in the tank;
 * `swim` (vec3): the phase of the tail beat, how far the tail swings in cm, and how
 * many waves run along the body. The last is the species' `wave` for everything but a
 * resting loach (see `src/sim/fauna/bend.ts`, which is the same formula on the CPU).
 * Body and fins use the same node, so the fins stay on the body.
 */
function swimNode(species: Exclude<SpeciesId, 'amano'>, span: BodySpan): Node<'vec3'> {
  const { stiffness } = SWIM[species]
  const side = attribute('side', 'vec3')
  const swim = attribute('swim', 'vec3')
  // 0 at the snout, 1 at the tip of the tail, taken from the fish's own shape.
  const along = float(span.head).sub(positionGeometry.x).div(span.head - span.tail).clamp(0, 1)
  const reach = along.pow(stiffness).add(0.06)
  const sway = sin(swim.x.sub(along.mul(swim.z).mul(Math.PI * 2))).mul(reach).mul(swim.y)
  return positionLocal.add(side.mul(sway))
}

function copyMaps(material: MeshStandardNodeMaterial, source: MeshStandardMaterial) {
  material.map = source.map
  material.normalMap = source.normalMap
  material.normalScale.copy(source.normalScale)
  material.roughnessMap = source.roughnessMap
  material.metalnessMap = source.metalnessMap
  material.roughness = source.roughness
  material.metalness = source.metalness
  material.color.copy(source.color)
}

/**
 * The body of a fish: its painted textures from the GLB, and the swimming motion.
 * `source` is the body's material as loaded from the GLB.
 */
export function fishMaterial(
  species: Exclude<SpeciesId, 'amano'>,
  source: MeshStandardMaterial,
  span: BodySpan,
): MeshStandardNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  copyMaps(material, source)
  material.positionNode = swimNode(species, span)
  wetSheen(material, source)
  return material
}

/**
 * The under-water reflection rule for a creature: in the bright studio it mirrors a
 * quarter of what it would in air, and in the dark all of it, for the tank light.
 * Bodies, fins and shrimp all follow it.
 */
function submergedSpecular() {
  const studio = lightingUniforms(liveLook).roomIntensity.clamp(0, 1)
  return mix(float(1), float(SUBMERGED_SPECULAR), studio)
}

/** In the studio a fish's skin is at least this rough. */
const STUDIO_ROUGHNESS_FLOOR = 0.55
/**
 * The light through a fish's thin edges: how strong, how tightly it keeps to the edge,
 * and how steeply up the eye must be looking at the fish for it to count as back-lit
 * (the upward part of the unit view direction: none below the first, all above the second).
 */
const RIM = { strength: 0.9, falloff: 2.5, backLit: [0.38, 0.62] as const }

/**
 * How a fish's skin reflects, under the same rule as everything else under water: in the
 * bright studio it mirrors far less than its painted shininess says, or a fish seen
 * head-on turns silver-white with the softboxes. As the room goes dark the sheen comes
 * back in full, so at dusk the stripes and backs catch the tank light.
 */
function wetSheen(material: MeshPhysicalNodeMaterial, source: MeshStandardMaterial): void {
  const studio = lightingUniforms(liveLook).roomIntensity.clamp(0, 1)
  material.specularIntensityNode = submergedSpecular()
  if (source.roughnessMap) {
    // Painted skin is smooth enough to show a softbox as one hard highlight along the
    // flank, which reads as moulded plastic. In the studio the skin is never smoother
    // than a wet matte; in the dark the painted smoothness is back for the tank light.
    const painted = texture(source.roughnessMap, uv()).g.mul(source.roughness)
    material.roughnessNode = mix(painted, painted.max(STUDIO_ROUGHNESS_FLOOR), studio)
  }
  // Light coming through the thin edges of the body, where it turns away from the eye:
  // a fish is not opaque at its margins. Only when it is back-lit: the tank light is
  // overhead, so that is a fish seen from below, against the bright surface. Without it
  // such a fish is a flat dark shape with no form. Seen from the side or from above
  // there is none, or it draws a pale outline round every fish, like a cartoon's.
  const { tankLightIntensity } = lightingUniforms(liveLook)
  const facing = normalView.dot(positionViewDirection).abs()
  const edge = facing.oneMinus().pow(RIM.falloff)
  const fromBelow = positionWorld.sub(cameraPosition).normalize().y
  const backLit = smoothstep(RIM.backLit[0], RIM.backLit[1], fromBelow)
  const skin = source.map ? texture(source.map, uv()).rgb : vec3(0.3)
  material.emissiveNode = skin.mul(edge).mul(backLit).mul(tankLightIntensity).mul(RIM.strength)
  if (source.metalnessMap) {
    // The painted map has metalness in blue. In the studio most of it is taken away.
    const painted = texture(source.metalnessMap, uv()).b.mul(source.metalness)
    material.metalnessNode = painted.mul(mix(float(1), float(0.3), studio))
  }
}

/** The fins of a fish: thin, see-through, drawn from both sides, moving with the body. */
export function finMaterial(
  species: Exclude<SpeciesId, 'amano'>,
  source: MeshStandardMaterial,
  span: BodySpan,
): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  copyMaps(material, source)
  material.positionNode = swimNode(species, span)
  material.specularIntensityNode = submergedSpecular()
  material.transparent = true
  material.depthWrite = false
  material.side = DoubleSide
  return material
}

/** The Amano shrimp: translucent, body and limbs alike. It is moved by its limbs, not bent. */
export function shrimpMaterial(source: MeshStandardMaterial): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  copyMaps(material, source)
  material.specularIntensityNode = submergedSpecular()
  material.transparent = true
  material.side = DoubleSide
  // Glassy grey-blue, not white: the painted texture is pale, and under the tank light
  // it would stand out against dark stone like a ghost.
  material.color.set('#a9b6ba')
  material.alphaTest = 0.02
  return material
}

/** Fins and shrimp are see-through and inside the tank: they draw before the water and the glass. */
export const FAUNA_RENDER_ORDER = RENDER_ORDER.inTank
