import { abs, float, mix, normalLocal, smoothstep } from 'three/tsl'
import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { studioOnly } from '../../../../../src/shared/render/lights/studioOnly'
import { cameraUnderwater } from '../viewUniforms'

/**
 * How much glass a ray is treated as crossing: 1 cm through the face of a pane, and far
 * more where it enters through a narrow edge and runs along the sheet.
 */
const FACE_THICKNESS = 1
const EDGE_THICKNESS = 26

interface GlassOptions {
  reflectivity?: number
  edgeThickness?: number
}

/**
 * Ultra-clear 10 mm low-iron glass: real refraction, no visible tint through the face
 * and a faint blue-white seen edge-on.
 *
 * The tint comes from attenuation, as in real glass. three.js attenuates by
 * the material's `thickness`, not by the true path through the mesh, so the thickness
 * is raised on a pane's narrow edge faces. For that the pane's geometry must have its
 * thin axis along local z; rotate the mesh to stand it up or lay it flat.
 *
 * Keep it `FrontSide`. `DoubleSide` would make three.js draw every pane twice.
 *
 * `reflectivity` scales how strongly the glass mirrors the room. The lid uses less than
 * 1: it lies flat under the studio's softboxes, and at full strength their reflection
 * veils the scape from the sides.
 *
 * `edgeThickness` is how much glass a ray entering through a narrow edge is treated as
 * crossing, which sets how tinted the edge is. The lid's thin panels use far less than
 * the tank's panes.
 */
export function glassMaterial({
  reflectivity = 1,
  edgeThickness = EDGE_THICKNESS,
}: GlassOptions = {}): MeshPhysicalNodeMaterial {
  const material = new MeshPhysicalNodeMaterial()
  // The glass draws last and nothing draws after it, so it need not write depth. Leaving
  // the depth buffer alone keeps it the depth of the scape, which is what every
  // depth-based effect after the scene pass needs to see (not a flat pane).
  material.depthWrite = false
  material.color.set('#ffffff')
  material.metalness = 0
  material.transmission = 1
  material.ior = 1.5
  material.thickness = FACE_THICKNESS
  material.attenuationColor.set('#cfe6ee')
  material.attenuationDistance = 14

  // 1 on the narrow edge faces, 0 on the two large faces.
  const edge = smoothstep(0.3, 0.8, abs(normalLocal.z)).oneMinus()
  material.thicknessNode = mix(float(FACE_THICKNESS), float(edgeThickness), edge)
  // The faces are perfectly smooth, so what is behind them stays sharp. A polished edge
  // scatters what is behind it into a soft glow instead of an image.
  material.roughnessNode = mix(float(0), float(0.32), edge)
  // Seen from under water, the walls don't mirror the studio: the glass is wet on that
  // side, and past a glancing angle it would mirror the tank, not the room.
  material.specularIntensityNode = mix(float(reflectivity), float(0.1), cameraUnderwater)
  // Glass mirrors the studio only, not the rig's spot lights, which would show in the
  // lid as hot spots where the real light is one long strip.
  material.lightsNode = studioOnly()
  return material
}
