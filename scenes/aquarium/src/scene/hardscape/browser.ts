import { assetGeometry, modelMesh } from '../../../../../src/shared/render/modelGeometry'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import type { Material, Texture } from 'three'
import type { BakedMaps } from '../../render/materials/stone'
import { resolveHardscape, type Hardscape, type HardscapeSource } from './source'

const ASSETS = `${import.meta.env.BASE_URL}assets`

export interface LoadedHardscape {
  hardscape: Hardscape
  stoneMaps: BakedMaps
  woodMaps: BakedMaps
}

function namedNode(gltf: GLTF, name: string) {
  const object = gltf.scene.getObjectByName(name)
  if (!object) throw new Error(`No node "${name}" in the GLB`)
  return object
}

function bakedMaps(gltf: GLTF, anyMesh: string): BakedMaps {
  const material = modelMesh(namedNode(gltf, anyMesh)).material as Material & {
    map: Texture
    normalMap: Texture
    aoMap: Texture
  }
  return { color: material.map, normal: material.normalMap, ao: material.aoMap }
}

let loading: Promise<LoadedHardscape> | undefined

/** Loads both hardscape GLBs once and sets every piece in place. */
export function loadHardscape(): Promise<LoadedHardscape> {
  loading ??= (async () => {
    const loader = new GLTFLoader()
    const [stones, driftwood] = await Promise.all([
      loader.loadAsync(`${ASSETS}/stones.glb`),
      loader.loadAsync(`${ASSETS}/driftwood.glb`),
    ])
    const fileOf = (node: string) => (node.startsWith('wood') ? driftwood : stones)
    const source: HardscapeSource = {
      geometry: (node) => assetGeometry(namedNode(fileOf(node), node)),
      attachFrames: (woodNode) =>
        namedNode(driftwood, woodNode)
          .children.filter((child) => child.name.startsWith('attach_'))
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((child) => {
            child.updateWorldMatrix(true, false)
            return child.matrixWorld.clone()
          }),
    }
    return {
      hardscape: resolveHardscape(source),
      stoneMaps: bakedMaps(stones, 'stone_tall_1'),
      woodMaps: bakedMaps(driftwood, 'wood_fern'),
    }
  })()
  // A failed load stays cached on purpose. `use()` needs the same promise on every
  // render; a fresh one each time would retry forever and never reach the error
  // boundary. The notice tells the viewer to reload.
  return loading
}
