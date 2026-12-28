import {
  cameraViewMatrix,
  float,
  mix,
  modelRadius,
  normalMap,
  normalWorldGeometry,
  positionWorld,
  smoothstep,
  texture,
  triplanarTexture,
  userData,
  uv,
  vec3,
} from 'three/tsl'
import { MeshPhysicalNodeMaterial, type Node, type Texture } from 'three/webgpu'
import type { TextureSet } from '../textures'
import { SUBMERGED_SPECULAR } from './substrate'

/** The maps baked into a hardscape GLB: one atlas for all of its pieces. */
export interface BakedMaps {
  color: Texture
  normal: Texture
  ao: Texture
}

/**
 * River stone's colour, as linear RGB: a dark blue-green-grey. The baked albedo is a
 * neutral grey with lighter mineral veins; this turns it into the stone.
 */
const STONES_GLB = [0.2, 0.275, 0.29] as const

/** One repeat of the rock photograph covers this many cm of stone. */
const DETAIL_TILE_CM = 13

/** Roughness of the wet stone surface. */
const WET_ROUGHNESS = 0.35

/**
 * One repeat of the rock photograph's normal map covers this many cm: the pits and grain
 * the baked atlas can't hold, because 36 pieces share its 2048 texels.
 */
export const MICRO_TILE_CM = 5

/**
 * How strongly the micro-normal tilts the surface, as a multiple of the photograph's own
 * relief. The photograph is a fine, shallow grain, so the stones need it boosted to show
 * under water; the pebbles, a few cm across and a few pixels wide, need it more.
 */
export const MICRO_STRENGTH = { stone: 1.6, pebble: 3.0 } as const

/**
 * The bounding-sphere radius, in cm, below which a piece counts as a pebble and above
 * which it counts as a stone. The pebbles' radii run 1.2 to 2.7 cm, the stones' 5.8 to
 * 9.7, so the band between them splits the two.
 */
export const PEBBLE_RADIUS_CM = { pebble: 3.2, stone: 4.8 } as const

/** The micro-relief (slope) range that takes the roughness from smooth to pitted. */
const RELIEF_ROUGH = [0.04, 0.24] as const

/**
 * The baked albedo's brightness (linear) at which the veins start and reach full strength:
 * the flat grey is about 0.21, the veins run 0.26 to 0.34.
 */
const VEIN_BAND = [0.235, 0.3] as const

/**
 * The most a vein is lifted. The atlas's thick veins hit the full mask where the thin ones
 * are softened by filtering, so without a cap the thick ones read as painted ribbons.
 */
const VEIN_CAP = 0.34

/** How much brighter a vein is than the stone around it, as a fraction of its colour. */
const VEIN_GAIN = 0.22

/** Neutral grey (linear) added to a vein's colour, so it reads pale rather than teal. */
const VEIN_PALE = 0.014

/** The mean of `rock_01_nor_gl`'s red and green: its slope is centred here, not on 0.5. */
const NOR_CENTRE = 0.466

/** Detail normal and the roughness cue taken from its three triplanar samples. */
interface MicroRelief {
  /** The surface normal in view space, with the detail laid over `baseView`. */
  normal: Node<'vec3'>
  /** How much the detail tilts the surface here, about 0 to 0.5. */
  relief: Node<'float'>
}

/**
 * Lays a triplanar micro-normal over a view-space normal.
 *
 * The rock photograph's normal map is projected along the three world axes, so it needs
 * no UVs and doesn't stretch across the stones' curves. Each projection is whiteout-
 * blended with the base normal (the baked atlas's, in world space), then the three are
 * weighted by the smooth surface normal and renormalised. Three texture samples.
 */
function microNormal(nor: Texture, baseView: Node<'vec3'>): MicroRelief {
  const base = baseView.transformNormalByInverseViewMatrix(cameraViewMatrix)
  const weights = normalWorldGeometry.abs().pow(4)
  const w = weights.div(weights.x.add(weights.y).add(weights.z))

  // Pebbles are small, so give them the stronger detail: a size test on the mesh itself.
  const strength = mix(
    float(MICRO_STRENGTH.pebble),
    float(MICRO_STRENGTH.stone),
    smoothstep(PEBBLE_RADIUS_CM.pebble, PEBBLE_RADIUS_CM.stone, modelRadius),
  )

  const p = positionWorld.div(MICRO_TILE_CM)
  const slope = (plane: Node<'vec2'>) => texture(nor, plane).xy.sub(NOR_CENTRE).mul(2)
  const sx = slope(p.zy)
  const sy = slope(p.xz)
  const sz = slope(p.xy)
  const lift = (s: Node<'vec2'>) => vec3(s.mul(strength), float(1))

  // Whiteout: add the detail slope to the base normal's two in-plane components and
  // scale its out-of-plane one, then swizzle back to world axes.
  const tx = lift(sx)
  const ty = lift(sy)
  const tz = lift(sz)
  const nx = vec3(tx.xy.add(base.zy), tx.z.mul(base.x))
  const ny = vec3(ty.xy.add(base.xz), ty.z.mul(base.y))
  const nz = vec3(tz.xy.add(base.xy), tz.z.mul(base.z))
  const world = nx.zyx.mul(w.x).add(ny.xzy.mul(w.y)).add(nz.xyz.mul(w.z)).normalize()

  const relief = sx.length().mul(w.x).add(sy.length().mul(w.y)).add(sz.length().mul(w.z))
  return { normal: world.transformNormalByViewMatrix(cameraViewMatrix), relief }
}

/**
 * River-worn stone, under water.
 *
 * The shape's coarse relief (pits, pores) and its veins come from the maps baked in
 * Blender. A rock photograph, laid on from three sides so it needs no UVs, adds grain and
 * patchiness to the colour and the roughness, so the stones don't look like painted clay,
 * and its normal map adds the fine grain the shared atlas has no texels for (see
 * `microNormal`). Each mesh may carry `userData.tint`, a linear RGB multiplier that makes
 * one stone a shade apart from the next.
 *
 * Texture samples per pixel: 3 baked (colour, normal, AO) + 3 rock colour + 3 rock ARM
 * + 3 rock normal = 12.
 */
export function stoneMaterial(baked: BakedMaps, rock: TextureSet): MeshPhysicalNodeMaterial {
  const scale = float(1 / DETAIL_TILE_CM)
  const grain = triplanarTexture(texture(rock.diff), null, null, scale).rgb
  const grainArm = triplanarTexture(texture(rock.arm), null, null, scale)
  // The photograph's brightness, centred on 1, so it varies the colour without shifting it.
  const patch = grain.dot(vec3(0.3, 0.5, 0.2)).mul(2.6).clamp(0.55, 1.5)

  // `userData` reads the value from whichever mesh is being drawn.
  const tint = userData('tint', 'vec3') as unknown as Node<'vec3'>

  const material = new MeshPhysicalNodeMaterial()
  // The atlas paints thin, pale mineral veins on a flat grey. Lifted out of that grey, they
  // survive the dark River stone tint, as faint lighter lines rather than bands.
  const bakedColor = texture(baked.color, uv()).rgb
  const veins = smoothstep(VEIN_BAND[0], VEIN_BAND[1], bakedColor.dot(vec3(0.3, 0.5, 0.2))).min(
    VEIN_CAP,
  )
  material.colorNode = bakedColor
    .mul(vec3(...STONES_GLB))
    .mul(patch)
    .mul(tint)
    .mul(veins.mul(VEIN_GAIN).add(1))
    // A little neutral grey too: calcite is paler than the stone's own blue-green.
    .add(veins.mul(VEIN_PALE))
  const micro = microNormal(
    rock.nor,
    normalMap(texture(baked.normal, uv())) as unknown as Node<'vec3'>,
  )
  material.normalNode = micro.normal
  material.aoNode = texture(baked.ao, uv()).r.mul(grainArm.r.mul(0.5).add(0.5))
  // Wet, but stone: the sheen is broken up by the grain, and weak, as it is under water.
  // Pits and grain scatter the sheen more than the smooth faces between them do.
  const pitting = smoothstep(RELIEF_ROUGH[0], RELIEF_ROUGH[1], micro.relief)
  material.roughnessNode = float(WET_ROUGHNESS)
    .mul(grainArm.g.mul(0.9).add(0.55))
    // Never mirror-smooth: a smooth patch a pixel wide flickers as the view moves.
    .mul(mix(float(1.05), float(1.5), pitting))
  material.metalness = 0
  material.specularIntensity = SUBMERGED_SPECULAR
  return material
}

/** Waterlogged driftwood: the baked bark, darkened and matte. */
export function woodMaterial(baked: BakedMaps): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  material.colorNode = texture(baked.color, uv()).rgb.mul(vec3(0.62, 0.55, 0.5))
  material.normalNode = normalMap(texture(baked.normal, uv()))
  material.aoNode = texture(baked.ao, uv()).r
  material.roughness = 0.7
  material.metalness = 0
  material.specularIntensity = SUBMERGED_SPECULAR
  return material
}
