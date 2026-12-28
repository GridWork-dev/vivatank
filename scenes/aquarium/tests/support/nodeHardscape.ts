import { floatAttribute, meshNode } from '../../../../src/shared/tests/modelGeometry'
// The hardscape meshes for tests: read from the GLBs with glTF Transform, which needs no
// browser. The app reads the same files with GLTFLoader (src/scene/hardscape/browser.ts).

import { resolve } from 'node:path'
import { NodeIO, type Document, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { BufferAttribute, BufferGeometry, Matrix4 } from 'three'
import type { HardscapeSource } from '../../src/scene/hardscape/source'

export const ASSETS = resolve(import.meta.dirname, '../../../../public/assets')
export const STONES_GLB = resolve(ASSETS, 'stones.glb')
export const DRIFTWOOD = resolve(ASSETS, 'driftwood.glb')

function geometryOf(node: Node): BufferGeometry {
  const mesh = meshNode(node)
  const primitive = mesh.getMesh()?.listPrimitives()[0]
  const position = primitive?.getAttribute('POSITION')
  if (!primitive || !position) throw new Error(`${node.getName()} has no mesh`)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', floatAttribute(position))
  const normal = primitive.getAttribute('NORMAL')
  if (normal) geometry.setAttribute('normal', floatAttribute(normal))
  const index = primitive.getIndices()
  if (index) geometry.setIndex(new BufferAttribute(new Uint32Array(index.getArray()!), 1))
  // Bake the node's own transform, so the geometry is in the asset's space.
  return geometry.applyMatrix4(new Matrix4().fromArray(mesh.getWorldMatrix()))
}

let cached: Promise<HardscapeSource> | undefined

/** Loads `HardscapeSource` from the committed GLBs. Loaded once per test run. */
export function loadNodeHardscape(): Promise<HardscapeSource> {
  cached ??= (async () => {
    const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    const documents: Document[] = [await io.read(STONES_GLB), await io.read(DRIFTWOOD)]
    const nodes = new Map<string, Node>()
    for (const document of documents) {
      for (const node of document.getRoot().listNodes()) nodes.set(node.getName(), node)
    }
    const geometries = new Map<string, BufferGeometry>()
    const find = (name: string) => {
      const node = nodes.get(name)
      if (!node) throw new Error(`no node "${name}" in the hardscape GLBs`)
      return node
    }
    return {
      geometry(name) {
        let geometry = geometries.get(name)
        if (!geometry) {
          geometry = geometryOf(find(name))
          geometries.set(name, geometry)
        }
        return geometry
      },
      attachFrames(woodNode) {
        return find(woodNode)
          .listChildren()
          .filter((child) => child.getName().startsWith('attach_'))
          .sort((a, b) => a.getName().localeCompare(b.getName()))
          .map((child) => new Matrix4().fromArray(child.getWorldMatrix()))
      },
    }
  })()
  return cached
}
