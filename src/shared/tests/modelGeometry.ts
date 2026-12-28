import type { Accessor, Node } from '@gltf-transform/core'
import { BufferAttribute } from 'three'

export function meshNode(node: Node): Node {
  const mesh = node.getMesh() ? node : node.listChildren().find((child) => child.getMesh())
  if (!mesh) throw new Error(`No mesh for ${node.getName()}`)
  return mesh
}

/** Read normalized integer accessors in the same units as float accessors. */
export function floatAttribute(accessor: Accessor): BufferAttribute {
  const size = accessor.getElementSize()
  const values = new Float32Array(accessor.getCount() * size)
  const element = new Array<number>(size)
  for (let i = 0; i < accessor.getCount(); i++) {
    values.set(accessor.getElement(i, element), i * size)
  }
  return new BufferAttribute(values, size)
}
