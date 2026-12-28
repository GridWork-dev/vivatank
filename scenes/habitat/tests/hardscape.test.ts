import { Mesh, MeshBasicMaterial, DoubleSide, Raycaster, Vector3 } from 'three'
import { sandTop } from '../src/data/crabitat'
import { beforeAll, expect, it } from 'vitest'
import { STONE_BUDGET_L, STONE_TOP_MAX, INNER, TANK } from '../src/data/build'
import { glbNodeVolumeL } from '../../../tools/glb-volume.mjs'
import { resolveHardscape, type Hardscape } from '../src/scene/hardscape/source'
import { STONES_GLB, loadNodeHardscape } from './support/nodeHardscape'

let scape: Hardscape
beforeAll(async () => { scape = resolveHardscape(await loadNodeHardscape()) })

it('uses the placement-adjusted stone volume budget', async () => {
  expect(scape.stones.filter(({ bounds, placement }) => bounds.max.y > sandTop(placement.position[0], placement.position[2]) + 0.8)).toHaveLength(9)
  expect(scape.pebbles).toHaveLength(25)
  const pieces = [...scape.stones, ...scape.pebbles]
  const volumes = await Promise.all(pieces.map(async ({ placement, matrix }) =>
    await glbNodeVolumeL(STONES_GLB, placement.node) * matrix.determinant(),
  ))
  const total = volumes.reduce((a, b) => a + b)
  expect(total).toBeGreaterThanOrEqual(STONE_BUDGET_L * 0.9)
  expect(total).toBeLessThanOrEqual(STONE_BUDGET_L * 1.1)
})

it('keeps all stone within the glass and below the 28 cm ceiling', () => {
  for (const { bounds, placement } of [...scape.stones, ...scape.pebbles]) {
    expect(bounds.min.y, placement.node).toBeGreaterThanOrEqual(TANK.glass - 0.00001)
    expect(bounds.max.y, placement.node).toBeLessThanOrEqual(STONE_TOP_MAX)
    expect(bounds.min.x, placement.node).toBeGreaterThanOrEqual(INNER.xMin)
    expect(bounds.max.x, placement.node).toBeLessThanOrEqual(INNER.xMax)
    expect(bounds.min.z, placement.node).toBeGreaterThanOrEqual(INNER.zMin)
    expect(bounds.max.z, placement.node).toBeLessThanOrEqual(INNER.zMax)
  }
})

it('places stone foundations directly on the glass', () => {
  for (const piece of scape.stones.filter(({ placement }) => placement.position[1] === TANK.glass)) {
    expect(piece.bounds.min.y).toBeCloseTo(TANK.glass)
  }
})

it('raises the arch at least 8 cm above sand on flat 6–8 cm platforms', () => {
  const cap = scape.stones.find(({ placement }) => placement.node === 'stone_tall_3')!
  expect(cap.bounds.max.y - sandTop(0, -6.5)).toBeGreaterThanOrEqual(8)
  for (const piece of scape.stones.filter(({ placement }) => placement.height && placement.position[1] === TANK.glass)) {
    expect(piece.bounds.max.y - piece.bounds.min.y).toBeGreaterThanOrEqual(6)
    expect(piece.bounds.max.y - piece.bounds.min.y).toBeLessThanOrEqual(8)
  }
})

it('has a clear 7 by 5 cm arch opening at the front of the cave', () => {
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const stones = scape.stones.map(({ geometry, matrix, placement }) => {
    const mesh = new Mesh(geometry, material)
    mesh.name = placement.node
    mesh.matrixWorld.copy(matrix)
    return mesh
  })
  const origin = new Vector3()
  const ray = new Raycaster(origin, new Vector3(0, 0, -1), 0.001, 10.5)
  const floor = sandTop(0, -2)
  for (let x = -3.5; x <= 3.5; x += 0.5) {
    for (let y = floor + 0.05; y <= floor + 5; y += 0.35) {
      origin.set(x, y, 2)
      const hits = ray.intersectObjects(stones)
      expect(hits.map(({ object }) => object.name), `opening at ${x}, ${y}`).toEqual([])
    }
  }
})
