import { Float32BufferAttribute, Mesh, type Object3D } from 'three'

/** A quantized asset can put its mesh under the named attachment node. */
export function modelMesh(node: Object3D): Mesh {
  const mesh = node instanceof Mesh ? node : node.children.find((child) => child instanceof Mesh)
  if (!mesh) throw new Error(`No mesh for ${node.name}`)
  return mesh
}

/** Put quantized vertices back into asset centimetres for placement and collisions. */
export function assetGeometry(node: Object3D) {
  const mesh = modelMesh(node)
  mesh.updateWorldMatrix(true, false)
  const geometry = mesh.geometry.clone()
  const position = geometry.getAttribute('position')
  const coordinates = new Float32Array(position.count * 3)
  for (let i = 0; i < position.count; i++) {
    coordinates[3 * i] = position.getX(i)
    coordinates[3 * i + 1] = position.getY(i)
    coordinates[3 * i + 2] = position.getZ(i)
  }
  geometry.setAttribute('position', new Float32BufferAttribute(coordinates, 3))
  return geometry.applyMatrix4(mesh.matrixWorld)
}
