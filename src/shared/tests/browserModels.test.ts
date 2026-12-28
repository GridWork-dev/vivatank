import { resolve } from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import type { BufferGeometry, Matrix4 } from 'three'
import { describe, expect, it, vi } from 'vitest'
import { loadHardscape as browserAquarium } from '../../../scenes/aquarium/src/scene/hardscape/browser'
import { resolveHardscape as resolveAquarium } from '../../../scenes/aquarium/src/scene/hardscape/source'
import { loadNodeHardscape as nodeAquarium } from '../../../scenes/aquarium/tests/support/nodeHardscape'
import { loadHardscape as browserHabitat } from '../../../scenes/habitat/src/scene/hardscape/browser'
import { resolveHardscape as resolveHabitat } from '../../../scenes/habitat/src/scene/hardscape/source'
import { loadNodeHardscape as nodeHabitat } from '../../../scenes/habitat/tests/support/nodeHardscape'

// The app's own loading code, with three's own GLTFLoader. Only two things differ from a
// browser: the files come from the disk, and their images are left out, because node cannot
// decode them.
vi.mock('three/addons/loaders/GLTFLoader.js', async (importOriginal) => {
  const { GLTFLoader } = await importOriginal<typeof import('three/addons/loaders/GLTFLoader.js')>()
  return {
    GLTFLoader: class extends GLTFLoader {
      override async loadAsync(url: string) {
        const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
        const document = await io.read(resolve(import.meta.dirname, '../../../public', url.replace(/^\//, '')))
        for (const texture of document.getRoot().listTextures()) texture.dispose()
        const bytes = await io.writeBinary(document)
        return this.parseAsync(bytes.slice().buffer, '')
      }
    },
  }
})

interface Placed {
  placement: { node: string }
  geometry: BufferGeometry
  matrix: Matrix4
}

/** The largest difference between two lists of numbers of the same length. */
function gap(a: ArrayLike<number>, b: ArrayLike<number>): number {
  expect(a.length).toBe(b.length)
  let largest = 0
  for (let i = 0; i < a.length; i++) largest = Math.max(largest, Math.abs(a[i]! - b[i]!))
  return largest
}

function expectSame(browser: Placed[], node: Placed[]) {
  expect(browser.map((piece) => piece.placement.node)).toEqual(node.map((piece) => piece.placement.node))
  browser.forEach((piece, i) => {
    const values = (geometry: BufferGeometry, name: string) => geometry.getAttribute(name).array
    const name = piece.placement.node
    expect(gap(values(piece.geometry, 'position'), values(node[i]!.geometry, 'position')), `${name} position, cm`).toBeLessThan(0.001)
    expect(gap(piece.matrix.elements, node[i]!.matrix.elements), `${name} place, cm`).toBeLessThan(0.001)
  })
}

describe('the models as the browser reads them', () => {
  it('put every stone and piece of wood of the planted tank where the other tests see it', async () => {
    const source = await nodeAquarium()
    const [{ hardscape }, node] = [await browserAquarium(), resolveAquarium(source)]
    expectSame(hardscape.stones, node.stones)
    expectSame(hardscape.pebbles, node.pebbles)
    expectSame(hardscape.wood, node.wood)
    // The spots on the wood where plants are fixed.
    expect(Object.keys(hardscape.attach)).toEqual(['wood_fern', 'wood_anubias'])
    for (const [wood, frames] of Object.entries(hardscape.attach)) {
      const elements = (matrices: typeof frames) => matrices.flatMap((matrix) => matrix.elements)
      expect(gap(elements(frames), elements(node.attach[wood]!)), `${wood} plant spots, cm`).toBeLessThan(0.001)
    }
  })

  it('put every stone of the crab habitat where the other tests see it', async () => {
    const [{ hardscape }, node] = [await browserHabitat(), resolveHabitat(await nodeHabitat())]
    expectSame(hardscape.stones, node.stones)
    expectSame(hardscape.pebbles, node.pebbles)
  })
})
