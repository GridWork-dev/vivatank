import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { INNER, PLANTS, type PlantId } from '../src/data/build'
import { flowStrength } from '../src/render/flow'
import { CAMERA_PRESETS } from '../src/scene/camera/presets'
import {
  obstacleFieldOf,
  resolveHardscape,
  type Hardscape,
} from '../src/scene/hardscape/source'
import {
  buildPlantInstances,
  buildPlants,
  SWAY_REACH_CM,
  type PlantScene,
  type PlantSet,
} from '../src/scene/plants/layout'
import { substrateTop } from '../src/scene/substrate/heightfield'
import { addEquipmentKeepOut } from '../src/scene/equipment/keepOut'
import { ObstacleField } from '../src/sim/obstacles'
import { loadNodeHardscape } from './support/nodeHardscape'

let hardscape: Hardscape
let field: ObstacleField
let scene: PlantScene
let set: PlantSet

beforeAll(async () => {
  hardscape = resolveHardscape(await loadNodeHardscape())
  field = obstacleFieldOf(hardscape)
  scene = buildPlants(hardscape)
  set = buildPlantInstances(hardscape)
})

const IDS = Object.keys(PLANTS) as PlantId[]
const SOIL: PlantId[] = ['crypt', 'hygrophila', 'rotala']

const cellOf = (x: number, z: number) => `r${Math.floor((z + 25) / 10)}c${Math.floor((x + 45) / 10)}`

/** Every vertex of every leaf of a species, in the tank. */
function leafVertices(id: PlantId): Vector3[] {
  const points: Vector3[] = []
  for (const batch of scene.leaves.filter((b) => b.id === id)) {
    const position = batch.geometry.getAttribute('position')
    for (let i = 0; i < batch.count; i++) {
      const matrix = batch.matrixAt(i)
      for (let v = 0; v < position.count; v++) {
        points.push(new Vector3().fromBufferAttribute(position, v).applyMatrix4(matrix))
      }
    }
  }
  return points
}

/** Length of every placed leaf of a species: the geometry's extent along the leaf times its scale. */
function leafLengths(id: PlantId): number[] {
  const lengths: number[] = []
  for (const batch of scene.leaves.filter((b) => b.id === id)) {
    batch.geometry.computeBoundingBox()
    const extent = batch.geometry.boundingBox!.max.y - batch.geometry.boundingBox!.min.y
    for (let i = 0; i < batch.count; i++) {
      const e = batch.matrixAt(i).elements
      lengths.push(extent * Math.hypot(e[4]!, e[5]!, e[6]!))
    }
  }
  return lengths
}

describe('buildPlantInstances', () => {
  it('has every plant of the build', () => {
    expect(Object.keys(set).sort()).toEqual([...IDS].sort())
  })

  it('plants the expected counts', () => {
    expect(set.crypt.plants).toBe(4)
    expect(set.crypt.leafCount).toBeGreaterThanOrEqual(24)
    expect(set.crypt.leafCount).toBeLessThanOrEqual(40)

    expect(set.buce.plants).toBe(3)
    expect(set.buce.leafCount).toBeGreaterThanOrEqual(18)
    expect(set.buce.leafCount).toBeLessThanOrEqual(30)

    expect(set.anubiasPetite.plants).toBe(2)
    expect(set.anubiasPetite.leafCount).toBeGreaterThanOrEqual(24)
    expect(set.anubiasPetite.leafCount).toBeLessThanOrEqual(36)

    expect(set.hygrophila.plants).toBe(2)

    expect(set.rotala.stems).toBeGreaterThanOrEqual(25)
    expect(set.rotala.stems).toBeLessThanOrEqual(35)

    expect(set.javaFern.leafCount).toBeGreaterThanOrEqual(12)
    expect(set.javaFern.leafCount).toBeLessThanOrEqual(16)

    expect(set.anubiasNana.leafCount).toBeGreaterThanOrEqual(8)
    expect(set.anubiasNana.leafCount).toBeLessThanOrEqual(10)
  })

  it('agrees with the leaves that are drawn', () => {
    for (const id of IDS) {
      const drawn = scene.leaves.filter((b) => b.id === id).reduce((n, b) => n + b.count, 0)
      expect(drawn, id).toBe(set[id].leafCount)
    }
  })

  it('keeps every plant inside the glass and under the surface, with room to sway', () => {
    for (const id of IDS) {
      const { bounds } = set[id]
      const reach = SWAY_REACH_CM[id]
      expect(bounds.min.x - reach, id).toBeGreaterThanOrEqual(INNER.xMin)
      expect(bounds.max.x + reach, id).toBeLessThanOrEqual(INNER.xMax)
      expect(bounds.min.z - reach, id).toBeGreaterThanOrEqual(INNER.zMin)
      expect(bounds.max.z + reach, id).toBeLessThanOrEqual(INNER.zMax)
      expect(bounds.max.y, id).toBeLessThanOrEqual(33)
      // The bounds are the true extent of the drawn leaves, not a loose box.
      const points = leafVertices(id)
      expect(Math.max(...points.map((p) => p.y)), id).toBeLessThanOrEqual(bounds.max.y + 1e-3)
      expect(Math.min(...points.map((p) => p.x)), id).toBeGreaterThanOrEqual(bounds.min.x - 1e-3)
    }
  })

  it('roots the soil plants in the substrate, not under a stone', () => {
    for (const id of SOIL) {
      for (const [x, y, z] of set[id].anchors) {
        expect(Math.abs(y - substrateTop(x, z)), id).toBeLessThanOrEqual(0.6)
        expect(field.topAt(x, z) - substrateTop(x, z), `${id} at ${x},${z}`).toBeLessThan(0.5)
      }
    }
  })

  it('glues bucephalandra and anubias petite onto the stones', () => {
    const surface: Vector3[] = []
    for (const stone of hardscape.stones) {
      const position = stone.geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        surface.push(new Vector3().fromBufferAttribute(position, i).applyMatrix4(stone.matrix))
      }
    }
    for (const id of ['buce', 'anubiasPetite'] as const) {
      for (const [x, y, z] of set[id].anchors) {
        const anchor = new Vector3(x, y, z)
        const nearest = Math.min(...surface.map((p) => p.distanceTo(anchor)))
        expect(nearest, id).toBeLessThanOrEqual(0.6)
        // Up on the stone, in the water, not down at the soil line.
        expect(y - substrateTop(x, z), id).toBeGreaterThan(2)
      }
    }
  })

  it('grows java fern and anubias nana from the attach points on their driftwood', () => {
    for (const [id, wood] of [
      ['javaFern', 'wood_fern'],
      ['anubiasNana', 'wood_anubias'],
    ] as const) {
      const frames = hardscape.attach[wood]!.map((m) => new Vector3().setFromMatrixPosition(m))
      expect(set[id].anchors).toHaveLength(set[id].leafCount)
      for (const [x, y, z] of set[id].anchors) {
        const nearest = Math.min(...frames.map((f) => f.distanceTo(new Vector3(x, y, z))))
        expect(nearest, id).toBeLessThanOrEqual(0.6)
      }
    }
  })

  it('puts each plant in its cells of the layout map', () => {
    const cells = (id: PlantId) => set[id].anchors.map(([x, , z]) => cellOf(x, z)).sort()
    expect(cells('buce')).toEqual(['r1c2', 'r1c6', 'r2c7'])
    expect(cells('anubiasPetite')).toEqual(['r2c2', 'r3c7'])
    expect(cells('crypt')).toEqual(['r1c1', 'r2c0', 'r2c8', 'r3c0'])
    expect(cells('hygrophila')).toEqual(['r0c2', 'r1c0'])
    for (const cell of cells('rotala')) expect(['r0c0', 'r0c1']).toContain(cell)
    // The wood is longer than a cell, so its plants are checked against the cell's middle:
    // java fern on wood at r1c5, anubias on wood at r2c1.
    for (const [x, , z] of set.javaFern.anchors) expect(Math.hypot(x - 10, z + 10)).toBeLessThan(12)
    for (const [x, , z] of set.anubiasNana.anchors) expect(Math.hypot(x + 30, z)).toBeLessThan(7)
    expect(cells('javaFern')).toContain('r1c5')
    expect(cells('anubiasNana')).toContain('r2c1')
  })

  it('keeps every leaf at its species size', () => {
    // Leaf length includes the petiole.
    const ranges: Partial<Record<PlantId, [number, number]>> = {
      crypt: [10, 15],
      buce: [2, 3],
      anubiasPetite: [1, 1.5],
      hygrophila: [12, 18],
      javaFern: [15, 20],
      anubiasNana: [4, 6],
    }
    for (const [id, [min, max]] of Object.entries(ranges) as [PlantId, [number, number]][]) {
      for (const length of leafLengths(id)) {
        expect(length, id).toBeGreaterThanOrEqual(min - 1e-6)
        expect(length, id).toBeLessThanOrEqual(max + 1e-6)
      }
    }
  })

  it('lets the rotala reach near the surface', () => {
    expect(set.rotala.bounds.max.y).toBeGreaterThan(29)
    expect(set.rotala.plants).toBe(3)
  })

  it('keeps leaves out of the stones, the wood and the substrate', () => {
    for (const id of IDS) {
      const points = leafVertices(id)
      // A leaf's base sits on the surface it grows from, so its first few vertices are
      // level with that surface. What counts is a vertex well inside something: more
      // than 0.8 cm under the top of the stone, wood or substrate there.
      const deep = points.filter((p) => field.topAt(p.x, p.z) - p.y > 0.8).length
      expect(deep / points.length, id).toBeLessThan(0.012)
    }
  })

  it('keeps every plant clear of the pipes, the skimmer and the thermometer', () => {
    const equipment = new ObstacleField()
    addEquipmentKeepOut(equipment)
    for (const id of IDS) {
      const inTheWay = leafVertices(id).filter((p) => equipment.isInside(p, SWAY_REACH_CM[id])).length
      expect(inTheWay, id).toBe(0)
    }
    for (const batch of scene.stems) {
      const position = batch.geometry.getAttribute('position')
      for (let i = 0; i < position.count; i++) {
        const p = new Vector3().fromBufferAttribute(position, i)
        expect(equipment.isInside(p), batch.id).toBe(false)
      }
    }
  })

  it('leaves the top of the open water to the medaka: nothing on the wood stands above 28.4 cm', () => {
    expect(set.javaFern.bounds.max.y).toBeLessThanOrEqual(28.4)
    expect(set.anubiasNana.bounds.max.y).toBeLessThanOrEqual(28.4)
  })

  it('keeps leaves away from the Inside camera', () => {
    const eye = new Vector3(...CAMERA_PRESETS.inside.position)
    for (const id of IDS) {
      const nearest = Math.min(...leafVertices(id).map((p) => p.distanceTo(eye)))
      expect(nearest, id).toBeGreaterThan(5)
    }
  })

  it('is the same every time', () => {
    const again = buildPlantInstances(hardscape)
    for (const id of IDS) {
      expect(again[id].leafCount).toBe(set[id].leafCount)
      expect(again[id].anchors).toEqual(set[id].anchors)
      expect(again[id].bounds.max.toArray()).toEqual(set[id].bounds.max.toArray())
    }
  })
})

describe('flowStrength', () => {
  it('is strongest at the outflow and weakest at the front-left', () => {
    expect(flowStrength(40, -22)).toBeGreaterThan(0.8)
    expect(flowStrength(-40, 22)).toBeLessThan(0.2)
  })

  it('stays in [0, 1] and runs along the back glass', () => {
    for (let x = INNER.xMin; x <= INNER.xMax; x += 2) {
      for (let z = INNER.zMin; z <= INNER.zMax; z += 2) {
        expect(flowStrength(x, z)).toBeGreaterThanOrEqual(0)
        expect(flowStrength(x, z)).toBeLessThanOrEqual(1)
      }
      expect(flowStrength(x, -22)).toBeGreaterThan(flowStrength(x, 20))
    }
    // It weakens along the back glass with distance from the outflow.
    expect(flowStrength(30, -22)).toBeGreaterThan(flowStrength(-30, -22))
  })

  it('gives every plant a flow at its anchor', () => {
    for (const batch of scene.leaves) {
      for (let i = 0; i < batch.count; i++) {
        const flow = batch.sway[i * 4 + 1]!
        expect(flow).toBeGreaterThanOrEqual(0)
        expect(flow).toBeLessThanOrEqual(1)
      }
    }
  })
})
