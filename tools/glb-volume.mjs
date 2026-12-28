// Enclosed volume of one named mesh node in a GLB, in litres.
//
// Signed-tetrahedron sum (origin-apex tetrahedra over every triangle), with the node's
// world transform applied. Assets are authored at 1 unit = 1 cm, so cm^3 / 1000 = L.
//
// The mesh must be closed and consistently wound. The sum uses normalized vertex
// values and the node transform when positions are quantized.
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'

/**
 * @param {string} path  Path to a .glb file.
 * @param {string} node  Node name, e.g. "stone_tall_1".
 * @returns {Promise<number>} Volume in litres.
 */
export async function glbNodeVolumeL(path, node) {
  const document = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(path)
  const target = document
    .getRoot()
    .listNodes()
    .find((n) => n.getName() === node)
  if (!target) throw new Error(`glbNodeVolumeL: node "${node}" not found in ${path}`)
  const mesh = target.getMesh()
  if (!mesh) throw new Error(`glbNodeVolumeL: node "${node}" has no mesh`)

  const m = target.getWorldMatrix() // column-major 4x4
  // A mirrored transform flips the winding, so the sign of the determinant fixes the sign of the sum.
  const det =
    m[0] * (m[5] * m[10] - m[6] * m[9]) - m[4] * (m[1] * m[10] - m[2] * m[9]) + m[8] * (m[1] * m[6] - m[2] * m[5])
  const sign = det < 0 ? -1 : 1

  let cm3 = 0
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue // TRIANGLES only
    const pos = prim.getAttribute('POSITION')
    if (!pos) continue
    const point = [0, 0, 0]
    const world = new Float64Array(pos.getCount() * 3)
    for (let i = 0; i < pos.getCount(); i++) {
      const [x, y, z] = pos.getElement(i, point)
      world[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12]
      world[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]
      world[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14]
    }
    const idx = prim.getIndices()
    const tris = idx ? idx.getCount() / 3 : pos.getCount() / 3
    for (let t = 0; t < tris; t++) {
      const i0 = idx ? idx.getScalar(t * 3) : t * 3
      const i1 = idx ? idx.getScalar(t * 3 + 1) : t * 3 + 1
      const i2 = idx ? idx.getScalar(t * 3 + 2) : t * 3 + 2
      const ax = world[i0 * 3]
      const ay = world[i0 * 3 + 1]
      const az = world[i0 * 3 + 2]
      const bx = world[i1 * 3]
      const by = world[i1 * 3 + 1]
      const bz = world[i1 * 3 + 2]
      const cx = world[i2 * 3]
      const cy = world[i2 * 3 + 1]
      const cz = world[i2 * 3 + 2]
      cm3 += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6
    }
  }
  return Math.abs(sign * cm3) / 1000
}
