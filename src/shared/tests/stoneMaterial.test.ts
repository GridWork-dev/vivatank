import { Texture } from 'three'
import { describe, expect, it } from 'vitest'
import * as aquaticStone from '../../../scenes/aquarium/src/render/materials/stone'
import * as landStone from '../../../scenes/habitat/src/render/materials/stone'
import { type Placed, resolveHardscape as resolveAquarium } from '../../../scenes/aquarium/src/scene/hardscape/source'
import { resolveHardscape as resolveHabitat } from '../../../scenes/habitat/src/scene/hardscape/source'
import { loadNodeHardscape as loadAquarium } from '../../../scenes/aquarium/tests/support/nodeHardscape'
import { loadNodeHardscape as loadHabitat } from '../../../scenes/habitat/tests/support/nodeHardscape'

const baked = { color: new Texture(), normal: new Texture(), ao: new Texture() }
const rock = { diff: new Texture(), nor: new Texture(), arm: new Texture() }

/**
 * What `modelRadius` gives the shader: the geometry's bounding-sphere radius, taken in the
 * piece's own space, times the largest scale of the matrix that places it.
 */
function radiusOf(piece: Pick<Placed, 'geometry' | 'matrix'>): number {
  piece.geometry.computeBoundingSphere()
  return piece.geometry.boundingSphere!.radius * piece.matrix.getMaxScaleOnAxis()
}

describe.each([
  ['planted tank', aquaticStone, async () => resolveAquarium(await loadAquarium())],
  ['crab habitat', landStone, async () => resolveHabitat(await loadHabitat())],
] as const)('%s stone material', (_scene, material, load) => {
  const { MICRO_STRENGTH, MICRO_TILE_CM, PEBBLE_RADIUS_CM, stoneMaterial } = material
  it('lays a triplanar micro-normal over the baked one', () => {
    const material = stoneMaterial(baked, rock)
    expect(material.normalNode).toBeTruthy()
    expect(material.roughnessNode).toBeTruthy()
    expect(material.colorNode).toBeTruthy()
  })

  it('tiles the micro-normal at 4 to 6 cm, so its grain is stone grain', () => {
    expect(MICRO_TILE_CM).toBeGreaterThanOrEqual(4)
    expect(MICRO_TILE_CM).toBeLessThanOrEqual(6)
  })

  it('makes the detail stronger on pebbles, and keeps it a tilt rather than a flip', () => {
    expect(MICRO_STRENGTH.pebble).toBeGreaterThan(MICRO_STRENGTH.stone)
    expect(MICRO_STRENGTH.stone).toBeGreaterThan(0)
    expect(MICRO_STRENGTH.pebble).toBeLessThanOrEqual(6)
  })

  it('tells pebbles from stones by size: every pebble is under the band, every stone over it', async () => {
    const { stones, pebbles } = await load()
    expect(PEBBLE_RADIUS_CM.pebble).toBeLessThan(PEBBLE_RADIUS_CM.stone)
    for (const piece of pebbles) {
      expect(radiusOf(piece), piece.placement.node).toBeLessThanOrEqual(PEBBLE_RADIUS_CM.pebble)
    }
    for (const piece of stones) {
      expect(radiusOf(piece), piece.placement.node).toBeGreaterThanOrEqual(PEBBLE_RADIUS_CM.stone)
    }
  })
})
