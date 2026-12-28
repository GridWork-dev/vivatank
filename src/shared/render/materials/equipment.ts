import {
  abs,
  dot,
  float,
  interleavedGradientNoise,
  mix,
  normalView,
  positionViewDirection,
  screenCoordinate,
} from 'three/tsl'
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial, type Node } from 'three/webgpu'
import { overheadFade } from '../overheadFade'

/**
 * Makes a material fade out as the camera comes to look straight down into the tank.
 * It thins out by a dither pattern instead of blending, so the object stays in the
 * opaque pass and the glass still shows it.
 */
export function fadeFromOverhead<T extends MeshStandardNodeMaterial>(material: T): T {
  material.opacityNode = overheadFade
  // Pixels whose dither value is above the fade are dropped. At full fade none are.
  material.alphaTestNode = interleavedGradientNoise(screenCoordinate.xy).mul(0.999)
  return material
}

/** A matte or satin opaque surface. */
export function solidMaterial(color: string, roughness: number, metalness = 0) {
  const material = new MeshStandardNodeMaterial()
  material.color.set(color)
  material.roughness = roughness
  material.metalness = metalness
  return material
}

/**
 * Clear glass or acrylic for thin parts: lily pipes, lid clips, the thermometer tube.
 *
 * Blended, not refracting. These parts sit behind the tank glass, which refracts a copy
 * of the frame and so can only show what was drawn before it. A thin tube in water is
 * mostly seen by its outline and highlights anyway: it is nearly clear face-on and
 * solid toward its silhouette.
 */
export function clearPartMaterial(tint = '#d9efe9', holes?: Node<'float'>) {
  const material = new MeshPhysicalNodeMaterial()
  material.color.set(tint)
  material.roughness = 0.06
  material.metalness = 0
  material.ior = 1.5
  const facing = abs(dot(normalView, positionViewDirection)).clamp(0, 1)
  const glass = mix(float(0.86), float(0.2), facing.pow(0.7))
  // `holes` is 1 where the part is cut away, e.g. the slots of the intake strainer.
  material.opacityNode = holes ? mix(glass, float(0.03), holes) : glass
  material.transparent = true
  material.depthWrite = false
  return material
}
