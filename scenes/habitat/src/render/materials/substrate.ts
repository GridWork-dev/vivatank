import { float, fract, mix, normalMap, positionWorld, sin, smoothstep, texture, vec2, vec3 } from 'three/tsl'
import { MeshPhysicalNodeMaterial, type Node } from 'three/webgpu'
import { BURROWS, PLATFORM_SECTION } from '../../data/crabitat'
import type { TextureSet } from '../textures'

export function substrateMaterial(sand: TextureSet, face: 'top' | 'front' | 'side' | 'back' | 'burrow') {
  const p = positionWorld
  const coords = face === 'top' ? p.xz : face === 'side' ? p.zy : p.xy
  const tile = coords.div(9.5)
  const grain = texture(sand.diff, tile).rgb
  const arm = texture(sand.arm, tile)
  const freckles = fract(sin(coords.mul(vec2(13, 49)).floor().dot(vec2(17.61, 41.37))).mul(14325))
  const coco = smoothstep(0.76, 0.94, freckles)
  const layer = sin(p.y.mul(1.51).add(sin(coords.x.mul(0.21)).mul(0.48))).mul(0.083).add(0.87)
  const depth = face === 'burrow'
    ? smoothstep(17, 24, p.z).mul(0.28).add(0.24)
    : face === 'top' ? float(1) : layer.mul(smoothstep(1, 18, p.y).mul(0.3).add(0.67))

  const material = new MeshPhysicalNodeMaterial()
  material.colorNode = mix(grain.mul(vec3(1.51, 1.26, 0.9)), grain.mul(vec3(0.52, 0.38, 0.26)), coco).mul(depth)
  material.normalNode = normalMap(texture(sand.nor, tile).rgb, vec2(0.68))
  material.roughnessNode = arm.g.mul(0.20).add(0.77)
  material.aoNode = arm.r
  material.specularIntensity = 0.25
  if (face === 'front') {
    let opacity: Node<'float'> = float(1)
    for (const burrow of [...BURROWS, PLATFORM_SECTION]) {
      const ellipse = vec2(p.x.sub(burrow.x).div(burrow.width), p.y.sub(burrow.y).div(burrow.height))
      const outline = burrow === PLATFORM_SECTION
        ? ellipse.abs().pow(4).dot(vec2(1)).pow(0.25)
        : ellipse.length()
      opacity = opacity.mul(smoothstep(0.99, 1.01, outline))
    }
    material.opacityNode = opacity
    material.alphaTest = 0.5
  }
  return material
}
