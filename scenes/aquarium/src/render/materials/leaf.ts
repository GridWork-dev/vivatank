import {
  attribute,
  cross,
  dFdx,
  dFdy,
  dot,
  faceDirection,
  frontFacing,
  length,
  mix,
  normalViewGeometry,
  normalWorld,
  positionLocal,
  positionView,
  positionWorld,
  select,
  sin,
  smoothstep,
  uv,
  vec3,
} from 'three/tsl'
import { Color, DoubleSide, MeshPhysicalNodeMaterial, type Node } from 'three/webgpu'
import type { PlantId } from '../../data/build'
import { lightingUniforms } from '../lightingUniforms'
import { liveLook } from '../timeOfDay'
import { wrappedPhase } from '../phase'
import { leafVeins } from '../../scene/plants/leafTexture'
import { SWAY } from '../../scene/plants/sway'
import { PLANT_COLORS } from '../../scene/plants/types'
import { SUBMERGED_SPECULAR } from './substrate'

/** A hex colour as a linear RGB node. */
function rgb(hex: string) {
  return vec3(...new Color(hex).toArray())
}

// One slow sway with the flow and a quicker, smaller one across it. Shared by every leaf
// and stem, so each uniform updates once a frame.
const WITH_FLOW = { direction: vec3(0.94, 0, 0.33), rate: wrappedPhase(1.9) }
const ACROSS = { direction: vec3(-0.33, 0, 0.94), rate: wrappedPhase(2.9), share: 0.45 }

/**
 * How far a point of a plant is carried by the flow, in cm.
 *
 * It is a function of where the point is in the tank and of its plant's root, phase and
 * flow strength, and of nothing else. So a leaf and the stem it sits on, which are
 * separate meshes, move by the same amount where they meet.
 *
 * The mesh needs `anchor` (vec3: the plant's root) and `sway` (vec4: phase, flow
 * strength, colour variation, height up the stem), per instance or per vertex.
 */
function swayOffset(kind: PlantId) {
  const { reach, span } = SWAY[kind]
  const anchor = attribute('anchor', 'vec3')
  const sway = attribute('sway', 'vec4')
  const fromRoot = length(positionLocal.sub(anchor))
  // Nothing at the root, the full reach a `span` away, in proportion to the flow there.
  const gain = fromRoot.div(span).clamp(0, 1).pow(1.5).mul(sway.y).mul(reach / (1 + ACROSS.share))
  // The sway runs up the plant as a wave: the tips lag the base.
  const lag = fromRoot.mul(0.2)
  const along = sin(WITH_FLOW.rate.add(sway.x).sub(lag))
  const across = sin(ACROSS.rate.add(sway.x.mul(1.7)).sub(lag.mul(0.6))).mul(ACROSS.share)
  return WITH_FLOW.direction.mul(along).add(ACROSS.direction.mul(across)).mul(gain)
}

/** Glossy leathery leaves, against thin soft ones. */
const GLOSSY: ReadonlySet<PlantId> = new Set(['anubiasNana', 'anubiasPetite', 'buce'])

function plantMaterial(kind: PlantId): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  material.positionNode = positionLocal.add(swayOffset(kind))
  material.metalness = 0
  material.roughness = GLOSSY.has(kind) ? 0.32 : 0.5
  // Leaves are waxy, so they keep a little more shine under water than stone does.
  material.specularIntensity = SUBMERGED_SPECULAR * (GLOSSY.has(kind) ? 2.4 : 1.6)
  return material
}

/**
 * What keeps a leaf from looking like cut paper.
 * `cup`: how far the blade rises from the midrib to the margin, in cm at the margin of a
 * leaf one UV wide; the light then falls off across it. `glow`: how much of the tank
 * light comes through a leaf seen from its shaded side. `glowTint`: light through a leaf
 * is yellower than light off it. `glowFrom`: the heights in the tank (cm) between which
 * that light comes in: none at the foot of the plants, all of it above them.
 */
const LEAF = { cup: 0.55, glow: 0.3, glowTint: vec3(1.25, 1.2, 0.6), glowFrom: [5, 14] as const }

/**
 * The normal of a surface with a height laid over it, toward the viewer on either face.
 * `dhdx`, `dhdy`: how fast the height (cm) changes across the screen, per pixel.
 *
 * Give it slopes worked out from the formula of the height, times the screen derivative
 * of the UV, not `dFdx(height)`: the GPU takes derivatives once per 2×2 pixels, and for
 * anything that isn't a straight ramp that showed as a stipple of dots over every leaf.
 */
function relief(dhdx: Node<'float'>, dhdy: Node<'float'>): Node<'vec3'> {
  const flat = normalViewGeometry.mul(faceDirection).normalize()
  const dpdx = dFdx(positionView)
  const dpdy = dFdy(positionView)
  const r1 = cross(dpdy, flat)
  const r2 = cross(flat, dpdx)
  const det = dot(dpdx, r1)
  const slope = det.sign().mul(dhdx.mul(r1).add(dhdy.mul(r2)))
  return det.abs().mul(flat).sub(slope).normalize()
}

/**
 * A leaf of one species: its colour from base to tip (for the stem plant, from the foot
 * of the stem to its top), a different underside, veins, and the sway.
 *
 * Opaque and double-sided: the outline is real geometry, so leaves write depth and
 * need no transparency.
 */
export function leafMaterial(kind: PlantId): MeshPhysicalNodeMaterial {
  const colors = PLANT_COLORS[kind]
  const sway = attribute('sway', 'vec4')
  const u = uv().x
  const v = uv().y

  // Rotala reddens up the stem, not along each small leaf.
  const along = select(sway.w.greaterThanEqual(0), sway.w, v)
  const top = mix(rgb(colors.base), rgb(colors.tip), smoothstep(0.1, 0.95, along))
  const under = colors.underside ? rgb(colors.underside) : top.mul(0.82)
  const veins = leafVeins(kind, u, v)
  // Veins are paler above and darker, in relief, below.
  const face = select(frontFacing, top.mul(veins.mul(0.9).add(1)), under.mul(veins.mul(-0.35).add(1)))

  const material = plantMaterial(kind)
  material.colorNode = face.mul(sway.z.mul(0.14).add(1))
  material.side = DoubleSide

  // Thickness: the blade is cupped along its midrib, rising toward both margins, so the
  // light falls off across it. Height = cup × (u - 0.5)² / 0.25, on whichever face is seen.
  const slope = u.sub(0.5).mul((2 * LEAF.cup) / 0.25).mul(faceDirection)
  material.normalNode = relief(slope.mul(dFdx(u)), slope.mul(dFdy(u)))

  // Translucency: a leaf seen from its shaded side, with the tank light behind it, glows
  // with the light that comes through. The light is overhead, so that is a face turned down.
  const { tankLightIntensity, tankLightColor } = lightingUniforms(liveLook)
  const shaded = smoothstep(0.05, 0.75, normalWorld.y.negate())
  // Less of it low down, under the rest of the plant and beside the stones, where
  // little light gets through to come out again.
  const reached = smoothstep(LEAF.glowFrom[0], LEAF.glowFrom[1], positionWorld.y)
  material.emissiveNode = top
    .mul(LEAF.glowTint)
    .mul(tankLightColor)
    .mul(tankLightIntensity)
    .mul(shaded)
    .mul(reached)
    .mul(LEAF.glow)
  return material
}

/** A stem or rhizome of one species. Upright stems sway with their leaves. */
export function stemMaterial(kind: PlantId): MeshPhysicalNodeMaterial {
  const colors = PLANT_COLORS[kind]
  const sway = attribute('sway', 'vec4')
  const material = plantMaterial(kind)
  material.colorNode = select(
    sway.w.greaterThanEqual(0),
    // Rotala stems: green at the foot, reddening toward the top like the leaves.
    mix(rgb(colors.base).mul(0.7), rgb(colors.tip).mul(0.75), smoothstep(0.2, 1, sway.w)),
    // Rhizomes: a darker, browner version of the leaf.
    rgb(colors.base).mul(vec3(0.75, 0.6, 0.45)),
  )
  material.roughness = 0.6
  return material
}
