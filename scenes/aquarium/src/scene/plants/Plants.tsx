import { useMemo } from 'react'
import { InstancedBufferAttribute, InstancedMesh, Mesh } from 'three'
import { usePart } from '../../app/sceneReady'
import type { PlantId } from '../../data/build'
import { leafMaterial, stemMaterial } from '../../render/materials/leaf'
import { loadHardscape, type LoadedHardscape } from '../hardscape/browser'
import { buildPlants } from './layout'

/**
 * Every plant of the build: instanced leaves, one mesh per leaf shape, and the merged
 * stems of each species. They sway in the filter's flow.
 *
 * Suspends with the hardscape, which the plants grow on and around.
 */
export function Plants() {
  const loaded = usePart('hardscape', loadHardscape())
  return loaded ? <Planted hardscape={loaded.hardscape} /> : null
}

function Planted({ hardscape }: { hardscape: LoadedHardscape['hardscape'] }) {
  const meshes = useMemo(() => {
    const scene = buildPlants(hardscape)
    const leafMaterials = new Map<PlantId, ReturnType<typeof leafMaterial>>()
    const leaves = scene.leaves.map((batch) => {
      let material = leafMaterials.get(batch.id)
      if (!material) {
        material = leafMaterial(batch.id)
        leafMaterials.set(batch.id, material)
      }
      batch.geometry.setAttribute('anchor', new InstancedBufferAttribute(batch.anchor, 3))
      batch.geometry.setAttribute('sway', new InstancedBufferAttribute(batch.sway, 4))
      const mesh = new InstancedMesh(batch.geometry, material, batch.count)
      mesh.instanceMatrix.array.set(batch.matrices)
      mesh.instanceMatrix.needsUpdate = true
      // The leaves sway outside the bounds worked out from their rest pose.
      mesh.frustumCulled = false
      mesh.castShadow = true
      mesh.receiveShadow = true
      return mesh
    })
    const stems = scene.stems.map((batch) => {
      const mesh = new Mesh(batch.geometry, stemMaterial(batch.id))
      mesh.frustumCulled = false
      mesh.castShadow = true
      mesh.receiveShadow = true
      return mesh
    })
    return [...leaves, ...stems]
  }, [hardscape])

  return (
    <group>
      {meshes.map((mesh) => (
        <primitive key={mesh.uuid} object={mesh} />
      ))}
    </group>
  )
}
