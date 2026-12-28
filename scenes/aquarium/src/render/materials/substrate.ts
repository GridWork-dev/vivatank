import { attribute, float, mix, normalMap, smoothstep, texture, uv, vec3 } from 'three/tsl'
import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import type { TextureSet } from '../textures'

/**
 * How many cm one repeat of each texture covers. Small, so the photographed chips and
 * grains come out at the size of aqua soil granules and of fine sand.
 */
const TILE_CM = { soil: 10, sand: 11 }

/**
 * Strength of the surface reflection of a solid under water, against the same solid in
 * air. Physically it is under a tenth; a little more keeps some life in the surface.
 */
export const SUBMERGED_SPECULAR = 0.25

/**
 * Tints, as linear RGB multipliers on the photographed albedo.
 * Soil: Dark aquasoil, near-black with a brown cast. The photo is a cool grey
 * gravel, so it is pulled dark and warm.
 * Sand: Golden sand, golden to light brown. The photo is a duller tan.
 */
const TINT = { soil: [0.42, 0.36, 0.31], sand: [1.5, 1.2, 0.74] } as const

/**
 * The substrate: dark granular soil and golden fine sand, blended by the mesh's `sand`
 * attribute. The mesh's `uv` is in cm (see `buildSubstrateGeometry`), so the textures
 * tile at true scale on the top and on the cross-section alike.
 */
export function substrateMaterial(soil: TextureSet, sand: TextureSet): MeshPhysicalNodeMaterial {
  const soilUv = uv().div(TILE_CM.soil)
  const sandUv = uv().div(TILE_CM.sand)
  // A second, larger and turned copy of the soil hides the repeat of the small tile.
  const soilUvWide = uv().mul(1 / (TILE_CM.soil * 2.7)).add(0.37).yx

  const soilAlbedo = texture(soil.diff, soilUv).rgb.mul(texture(soil.diff, soilUvWide).rgb).mul(4.2)
  const sandAlbedo = texture(sand.diff, sandUv).rgb
  const soilArm = texture(soil.arm, soilUv)
  const sandArm = texture(sand.arm, sandUv)

  // Where sand meets soil the edge follows the soil's grain: sand settles into the
  // gaps between granules first, instead of ending along a smooth line.
  const weight = attribute('sand', 'float')
  const grain = soilArm.r.sub(0.5).mul(0.5)
  const blend = smoothstep(0.38, 0.62, weight.add(grain.mul(weight.mul(weight.oneMinus()).mul(4))))

  const material = new MeshPhysicalNodeMaterial()
  material.colorNode = mix(soilAlbedo.mul(vec3(...TINT.soil)), sandAlbedo.mul(vec3(...TINT.sand)), blend)
  material.normalNode = normalMap(
    mix(texture(soil.nor, soilUv).rgb, texture(sand.nor, sandUv).rgb, blend),
    mix(float(1.5), float(0.7), blend).mul(vec3(1, 1, 1)).xy,
  )
  // Under water both are a little glossier than the dry photographs.
  material.roughnessNode = mix(soilArm.g.mul(0.78), sandArm.g.mul(0.9), blend)
  material.aoNode = mix(soilArm.r, sandArm.r, blend)
  material.metalness = 0
  // Under water a mineral surface reflects far less than in air, because water's
  // refractive index is close to its own. Without this the black soil shines grey.
  material.specularIntensity = SUBMERGED_SPECULAR
  return material
}
