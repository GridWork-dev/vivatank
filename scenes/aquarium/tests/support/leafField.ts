// Where the leaves are, for asking whether a point is close to one.
// Every vertex of every drawn leaf at rest, in buckets of 1 cm.

import { Vector3 } from 'three'
import type { PlantId } from '../../src/data/build'
import type { PlantScene } from '../../src/scene/plants/layout'

export interface LeafField {
  /** The plant whose leaf has a vertex within `reach` cm of the point, if any. */
  near(point: readonly [number, number, number], reach: number): PlantId | undefined
}

export function leafFieldOf(scene: PlantScene): LeafField {
  const buckets = new Map<string, { id: PlantId; p: [number, number, number] }[]>()
  const key = (x: number, y: number, z: number) => `${Math.floor(x)},${Math.floor(y)},${Math.floor(z)}`
  const v = new Vector3()
  for (const batch of scene.leaves) {
    const position = batch.geometry.getAttribute('position')
    for (let i = 0; i < batch.count; i++) {
      const matrix = batch.matrixAt(i)
      for (let k = 0; k < position.count; k++) {
        v.fromBufferAttribute(position, k).applyMatrix4(matrix)
        const list = buckets.get(key(v.x, v.y, v.z)) ?? []
        list.push({ id: batch.id, p: [v.x, v.y, v.z] })
        buckets.set(key(v.x, v.y, v.z), list)
      }
    }
  }
  return {
    near([x, y, z], reach) {
      const span = Math.ceil(reach)
      for (let dx = -span; dx <= span; dx++) {
        for (let dy = -span; dy <= span; dy++) {
          for (let dz = -span; dz <= span; dz++) {
            for (const { id, p } of buckets.get(key(x + dx, y + dy, z + dz)) ?? []) {
              if (Math.hypot(p[0] - x, p[1] - y, p[2] - z) <= reach) return id
            }
          }
        }
      }
      return undefined
    },
  }
}
