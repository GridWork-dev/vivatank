import { Vector3 } from 'three'
import { beforeAll, describe, expect, it } from 'vitest'
import { INNER, STONE_BUDGET_L, STONE_TOP_MAX, TANK } from '../src/data/build'
import { cellToWorld } from '../src/data/layout'
import {
  PEBBLE_PLACEMENTS,
  STONE_PLACEMENTS,
  WOOD_PLACEMENTS,
  type Placement,
} from '../src/data/placements'
import { CAMERA_PRESETS } from '../src/scene/camera/presets'
import {
  buildObstacleField,
  resolveHardscape,
  type Hardscape,
  type Placed,
} from '../src/scene/hardscape/source'
import { sandWeight, substrateTop } from '../src/scene/substrate/heightfield'
import type { ObstacleField } from '../src/sim/obstacles'
import { glbNodeVolumeL } from '../../../tools/glb-volume.mjs'
import { STONES_GLB, loadNodeHardscape } from './support/nodeHardscape'
import { overlapCm } from './support/overlap'

let hardscape: Hardscape
let field: ObstacleField

beforeAll(async () => {
  hardscape = resolveHardscape(await loadNodeHardscape())
  field = await buildObstacleField(loadNodeHardscape)
})

const cellOf = (x: number, z: number) => ({
  row: Math.floor((z + 25) / 10),
  col: Math.floor((x + 45) / 10),
})

const centre = (piece: Placed) => piece.bounds.getCenter(new Vector3())

function lowestPoint(piece: Placed): number {
  return piece.bounds.min.y
}

const scaleOf = (placement: Placement) =>
  (placement.scale ?? [1, 1, 1]).reduce((product, s) => product * s, 1)

describe('placements', () => {
  it('place all 11 main stones, all 25 pebbles and both pieces of wood, each once', () => {
    const stones = STONE_PLACEMENTS.map((p) => p.node).sort()
    expect(stones).toEqual(
      [
        ...[1, 2, 3].map((i) => `stone_tall_${i}`),
        ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => `stone_mid_${i}`),
      ].sort(),
    )
    const pebbles = PEBBLE_PLACEMENTS.map((p) => p.node).sort()
    expect(pebbles).toEqual(
      Array.from({ length: 25 }, (_, i) => `pebble_${String(i + 1).padStart(2, '0')}`),
    )
    expect(WOOD_PLACEMENTS.map((p) => p.node).sort()).toEqual(['wood_anubias', 'wood_fern'])
  })

  it('total 6.0 L of stone within 10%, with any stretch applied', async () => {
    let litres = 0
    for (const placement of [...STONE_PLACEMENTS, ...PEBBLE_PLACEMENTS]) {
      litres += (await glbNodeVolumeL(STONES_GLB, placement.node)) * scaleOf(placement)
    }
    // The placed stones stay within the modeled volume budget.
    expect(Math.abs(litres - STONE_BUDGET_L)).toBeLessThan(0.15)
    expect(litres).toBeGreaterThanOrEqual(STONE_BUDGET_L * 0.9)
    expect(litres).toBeLessThanOrEqual(STONE_BUDGET_L * 1.1)
    expect(STONE_BUDGET_L * 0.9).toBeCloseTo(5.4)
    expect(STONE_BUDGET_L * 1.1).toBeCloseTo(6.6)
  })

  it('keep every stretch small', () => {
    for (const placement of [...STONE_PLACEMENTS, ...PEBBLE_PLACEMENTS, ...WOOD_PLACEMENTS]) {
      for (const s of placement.scale ?? [1, 1, 1]) {
        expect(s).toBeGreaterThanOrEqual(0.82)
        expect(s).toBeLessThanOrEqual(1.18)
      }
    }
  })

  it('give `position` as the point on the substrate under the piece', () => {
    for (const { position } of [...STONE_PLACEMENTS, ...PEBBLE_PLACEMENTS, ...WOOD_PLACEMENTS]) {
      expect(position[1]).toBe(substrateTop(position[0], position[2]))
    }
  })
})

describe('placed stones', () => {
  it('keep every top at least 4 cm under the water', () => {
    expect(STONE_TOP_MAX).toBe(TANK.waterTop - 4)
    for (const piece of [...hardscape.stones, ...hardscape.pebbles, ...hardscape.wood]) {
      expect(piece.bounds.max.y).toBeLessThanOrEqual(STONE_TOP_MAX)
    }
  })

  it('lie inside the glass', () => {
    for (const piece of [...hardscape.stones, ...hardscape.pebbles, ...hardscape.wood]) {
      expect(piece.bounds.min.x).toBeGreaterThanOrEqual(INNER.xMin)
      expect(piece.bounds.max.x).toBeLessThanOrEqual(INNER.xMax)
      expect(piece.bounds.min.z).toBeGreaterThanOrEqual(INNER.zMin)
      expect(piece.bounds.max.z).toBeLessThanOrEqual(INNER.zMax)
    }
  })

  it('are centred where their placement says', () => {
    for (const piece of [...hardscape.stones, ...hardscape.pebbles, ...hardscape.wood]) {
      const middle = centre(piece)
      expect(middle.x).toBeCloseTo(piece.placement.position[0], 3)
      expect(middle.z).toBeCloseTo(piece.placement.position[2], 3)
    }
  })

  it('put the three tall stones on the back-right mound (r0c6–8 or r1c7–8)', () => {
    const tall = hardscape.stones.filter((s) => s.placement.node.startsWith('stone_tall'))
    expect(tall).toHaveLength(3)
    for (const stone of tall) {
      const { row, col } = cellOf(stone.placement.position[0], stone.placement.position[2])
      const onMound = (row === 0 && col >= 6 && col <= 8) || (row === 1 && col >= 7 && col <= 8)
      expect(onMound, `${stone.placement.node} is in r${row}c${col}`).toBe(true)
      // Set into the 10–12 cm mound, the tops land well above the other stones.
      expect(stone.bounds.max.y).toBeGreaterThan(20)
    }
  })

  it('are set at least 1.5 cm into the substrate, not resting on it', () => {
    for (const stone of hardscape.stones) {
      const [x, , z] = stone.placement.position
      expect(stone.placement.sink).toBeGreaterThanOrEqual(1.5)
      // The sink is measured on the placed mesh: its lowest vertex, leaned and stretched.
      expect(substrateTop(x, z) - lowestPoint(stone)).toBeCloseTo(stone.placement.sink, 3)
    }
  })

  it('do not run into each other by more than 1 cm', () => {
    const solids = [...hardscape.stones, ...hardscape.wood]
    const worst: string[] = []
    for (let i = 0; i < solids.length; i++) {
      for (let j = i + 1; j < solids.length; j++) {
        const depth = overlapCm(solids[i]!, solids[j]!)
        if (depth > 1) {
          worst.push(`${solids[i]!.placement.node} / ${solids[j]!.placement.node}: ${depth.toFixed(2)} cm`)
        }
      }
    }
    expect(worst).toEqual([])
  })

  it('read as varied: no two main stones share a turn, a lean or a burial depth', () => {
    const stones = STONE_PLACEMENTS
    for (let i = 0; i < stones.length; i++) {
      for (let j = i + 1; j < stones.length; j++) {
        const a = stones[i]!
        const b = stones[j]!
        const turn = Math.abs(((a.rotationY - b.rotationY) * 180) / Math.PI) % 180
        expect(Math.min(turn, 180 - turn), `${a.node} / ${b.node} turn`).toBeGreaterThan(4)
        expect(a.tilt, `${a.node} / ${b.node} lean`).not.toEqual(b.tilt)
        expect(a.sink, `${a.node} / ${b.node} sink`).not.toBe(b.sink)
      }
    }
    const leaning = stones.filter((s) => Math.hypot(...s.tilt) > (4 * Math.PI) / 180)
    expect(leaning.length).toBeGreaterThanOrEqual(8)
  })

  it('keep the right bank high and the left bank low', () => {
    const tops = (side: 1 | -1) =>
      hardscape.stones
        .filter((s) => Math.sign(s.placement.position[0]) === side)
        .map((s) => s.bounds.max.y)
    expect(Math.max(...tops(-1))).toBeLessThan(15)
    expect(Math.max(...tops(1))).toBeGreaterThan(22)
    expect(tops(1).length).toBeGreaterThan(tops(-1).length)
  })

  it('leave the front-centre open, and stand on the banks, not in the river', () => {
    for (const stone of hardscape.stones) {
      const [x, , z] = stone.placement.position
      const frontCentre = Math.abs(x) < 15 && z > 2
      expect(frontCentre, stone.placement.node).toBe(false)
      expect(sandWeight(x, z), stone.placement.node).toBeLessThan(0.5)
    }
  })

  it('put a stone in each cell that carries a plant on a stone', () => {
    // Bucephalandra at r1c2, r1c6, r2c7; Anubias petite at r2c2, r3c7 (rows from the back).
    for (const [row, col] of [
      [1, 2],
      [1, 6],
      [2, 7],
      [2, 2],
      [3, 7],
    ] as const) {
      const { x, z } = cellToWorld(row, col)
      const here = hardscape.stones.filter((s) => {
        const cell = cellOf(centre(s).x, centre(s).z)
        return cell.row === row && cell.col === col
      })
      expect(here, `r${row}c${col}`).toHaveLength(1)
      // Near the middle of its cell, so the top of the stone is inside the cell.
      expect(Math.hypot(centre(here[0]!).x - x, centre(here[0]!).z - z)).toBeLessThan(2)
    }
  })

  it('keep the Inside camera clear', () => {
    const [x, y, z] = CAMERA_PRESETS.inside.position
    // Nothing solid within 2.5 cm of the camera in any direction: the sand under it, the
    // glass in front of it, or a stone.
    expect(field.isInside({ x, y, z }, 2.5)).toBe(false)
    // And the first 30 cm of its line of sight to its target is open water.
    const [tx, ty, tz] = CAMERA_PRESETS.inside.target
    const reach = Math.hypot(tx - x, ty - y, tz - z)
    for (let d = 0; d <= 30; d += 0.5) {
      const s = d / reach
      const point = { x: x + (tx - x) * s, y: y + (ty - y) * s, z: z + (tz - z) * s }
      expect(field.isInside(point, 1), `${d} cm along the view`).toBe(false)
    }
  })
})

describe('placed pebbles', () => {
  it('lie on the substrate, a little settled, clear of the main stones', () => {
    for (const pebble of hardscape.pebbles) {
      const [x, , z] = pebble.placement.position
      expect(pebble.placement.sink).toBeGreaterThanOrEqual(0.3)
      expect(pebble.placement.sink).toBeLessThanOrEqual(0.9)
      expect(substrateTop(x, z) - lowestPoint(pebble)).toBeCloseTo(pebble.placement.sink, 3)
      expect(pebble.bounds.max.y).toBeGreaterThan(substrateTop(x, z) + 0.4)
      for (const stone of hardscape.stones) {
        const inside =
          x > stone.bounds.min.x &&
          x < stone.bounds.max.x &&
          z > stone.bounds.min.z &&
          z < stone.bounds.max.z
        expect(inside, `${pebble.placement.node} under ${stone.placement.node}`).toBe(false)
      }
    }
  })

  it('keep apart from each other', () => {
    const pebbles = hardscape.pebbles
    for (let i = 0; i < pebbles.length; i++) {
      for (let j = i + 1; j < pebbles.length; j++) {
        const a = pebbles[i]!.placement.position
        const b = pebbles[j]!.placement.position
        expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThan(2.5)
      }
    }
  })

  it('cluster in the three pebbled sand cells of the layout map', () => {
    for (const [row, col] of [
      [3, 4],
      [4, 3],
      [4, 6],
    ] as const) {
      const { x, z } = cellToWorld(row, col)
      const near = hardscape.pebbles.filter(
        (p) => Math.hypot(p.placement.position[0] - x, p.placement.position[2] - z) < 7,
      )
      expect(near.length, `r${row}c${col}`).toBeGreaterThanOrEqual(4)
    }
  })
})

describe('driftwood', () => {
  it('sits in its layout cells: java fern wood at r1c5, anubias wood at r2c1', () => {
    const cells = Object.fromEntries(
      hardscape.wood.map((w) => [w.placement.node, cellOf(centre(w).x, centre(w).z)]),
    )
    expect(cells.wood_fern).toEqual({ row: 1, col: 5 })
    expect(cells.wood_anubias).toEqual({ row: 2, col: 1 })
  })

  it('offers 16 and 10 leaf attach frames, on the wood, inside the glass', () => {
    expect(hardscape.attach.wood_fern).toHaveLength(16)
    expect(hardscape.attach.wood_anubias).toHaveLength(10)
    const point = new Vector3()
    for (const [node, frames] of Object.entries(hardscape.attach)) {
      const wood = hardscape.wood.find((w) => w.placement.node === node)!
      for (const frame of frames) {
        point.setFromMatrixPosition(frame)
        expect(wood.bounds.clone().expandByScalar(0.2).containsPoint(point)).toBe(true)
        expect(point.x).toBeGreaterThan(INNER.xMin)
        expect(point.x).toBeLessThan(INNER.xMax)
        expect(point.z).toBeGreaterThan(INNER.zMin)
        expect(point.z).toBeLessThan(INNER.zMax)
      }
    }
  })
})

describe('buildObstacleField', () => {
  it('holds the substrate where nothing stands on it', () => {
    for (const [x, z] of [
      [0, 2],
      [-6, -3],
      [-40, -5],
    ] as const) {
      expect(field.topAt(x, z)).toBeCloseTo(substrateTop(x, z), 1)
    }
  })

  it('holds every stone, pebble and piece of wood', () => {
    for (const piece of [...hardscape.stones, ...hardscape.pebbles, ...hardscape.wood]) {
      const [x, , z] = piece.placement.position
      const { min, max } = piece.bounds
      // Somewhere over its footprint the field reaches the top of the piece.
      let highest = -Infinity
      for (let sx = min.x; sx <= max.x; sx += 0.5) {
        for (let sz = min.z; sz <= max.z; sz += 0.5) highest = Math.max(highest, field.topAt(sx, sz))
      }
      // Wood ends in twigs thinner than a raster cell, which the field may miss.
      const slack = piece.placement.node.startsWith('wood') ? 2 : 0.6
      expect(highest, piece.placement.node).toBeGreaterThan(max.y - slack)
      expect(field.topAt(x, z), piece.placement.node).toBeGreaterThan(substrateTop(x, z))
    }
  })
})
