import { describe, expect, it } from 'vitest'
import { INNER, LAYOUT } from '../src/data/build'
import { cellsOf, cellToWorld } from '../src/data/layout'
import { FLOOR_Y } from '../src/scene/equipment/layout'
import {
  buildSubstrateGeometry,
  MOUND_CELLS,
  sandTop,
  sandWeight,
  soilTop,
  substrateTop,
} from '../src/scene/substrate/heightfield'

const isSand = (type: string) => type === 'Sand' || type === 'SandPebbles'

describe('soilTop', () => {
  it('is about 8 cm at the back-left', () => {
    expect(soilTop(-40, -22)).toBeGreaterThanOrEqual(7.5)
    expect(soilTop(-40, -22)).toBeLessThanOrEqual(8.5)
  })

  it('is about 4 cm at the front-left', () => {
    expect(soilTop(-40, 22)).toBeGreaterThanOrEqual(3.5)
    expect(soilTop(-40, 22)).toBeLessThanOrEqual(4.5)
  })

  it('rises to the 10–12 cm mound at the back-right', () => {
    expect(soilTop(38, -20)).toBeGreaterThanOrEqual(10)
    expect(soilTop(38, -20)).toBeLessThanOrEqual(12)
  })

  it('holds 10–12 cm across all five mound cells (r1c7–c9, r2c8–c9)', () => {
    expect(MOUND_CELLS).toEqual([
      [0, 6],
      [0, 7],
      [0, 8],
      [1, 7],
      [1, 8],
    ])
    for (const [row, col] of MOUND_CELLS) {
      expect(LAYOUT[row]![col]).toMatch(/Stone/)
      const { x, z } = cellToWorld(row, col)
      expect(soilTop(x, z)).toBeGreaterThanOrEqual(10)
      expect(soilTop(x, z)).toBeLessThanOrEqual(12)
    }
  })

  it('slopes from back to front away from the mound', () => {
    for (const x of [-40, -20, 0]) {
      expect(soilTop(x, -22)).toBeGreaterThan(soilTop(x, 0) + 1)
      expect(soilTop(x, 0)).toBeGreaterThan(soilTop(x, 22) + 1)
    }
  })

  it('never exceeds the 12 cm mound or drops below 3.5 cm anywhere', () => {
    for (let x = INNER.xMin; x <= INNER.xMax; x += 1) {
      for (let z = INNER.zMin; z <= INNER.zMax; z += 1) {
        expect(soilTop(x, z)).toBeLessThanOrEqual(12)
        expect(soilTop(x, z)).toBeGreaterThanOrEqual(3.5)
      }
    }
  })
})

describe('sandTop', () => {
  const sandCells = cellsOf(isSand)

  it('covers the 18 sand cells of the layout map, pebbled ones included', () => {
    expect(sandCells).toHaveLength(18)
    expect(sandCells.filter((cell) => cell.type === 'SandPebbles')).toHaveLength(3)
  })

  it('is 3–5 cm at every sand cell centre, and is the substrate top there', () => {
    for (const { row, col } of sandCells) {
      const { x, z } = cellToWorld(row, col)
      const sand = sandTop(x, z)
      expect(sand).not.toBeNull()
      expect(sand!).toBeGreaterThanOrEqual(3)
      expect(sand!).toBeLessThanOrEqual(5)
      expect(substrateTop(x, z)).toBe(sand)
      expect(sandWeight(x, z)).toBe(1)
    }
  })

  it('is null at the centre of every cell that is not sand, and soil is the top there', () => {
    for (const { row, col } of cellsOf((type) => !isSand(type))) {
      const { x, z } = cellToWorld(row, col)
      expect(sandTop(x, z)).toBeNull()
      expect(substrateTop(x, z)).toBe(soilTop(x, z))
      expect(sandWeight(x, z)).toBe(0)
    }
  })

  it('stays 3–5 cm wherever there is sand', () => {
    for (let x = INNER.xMin; x <= INNER.xMax; x += 1) {
      for (let z = INNER.zMin; z <= INNER.zMax; z += 1) {
        const sand = sandTop(x, z)
        if (sand === null) continue
        expect(sand).toBeGreaterThanOrEqual(3)
        expect(sand).toBeLessThanOrEqual(5)
      }
    }
  })

  it('narrows at the back and widens across the front, like the river on the map', () => {
    const width = (z: number) => {
      let count = 0
      for (let x = INNER.xMin; x <= INNER.xMax; x += 0.5) if (sandTop(x, z) !== null) count++
      return count / 2
    }
    expect(width(-20)).toBeLessThan(15)
    expect(width(20)).toBeGreaterThan(55)
    expect(width(0)).toBeGreaterThan(width(-20))
    expect(width(20)).toBeGreaterThan(width(0))
  })
})

describe('substrateTop', () => {
  it('has no step over 2 cm between neighbours on a 1 cm grid, sand banks included', () => {
    // The stones hide steps of up to 5 cm at the sand and soil boundary.
    // The banks are sloped instead, so the 2 cm limit holds everywhere.
    let steepest = 0
    let pairs = 0
    for (let x = INNER.xMin; x <= INNER.xMax; x += 1) {
      for (let z = INNER.zMin; z <= INNER.zMax; z += 1) {
        const here = substrateTop(x, z)
        for (const [dx, dz] of [
          [1, 0],
          [0, 1],
        ] as const) {
          if (x + dx > INNER.xMax || z + dz > INNER.zMax) continue
          steepest = Math.max(steepest, Math.abs(substrateTop(x + dx, z + dz) - here))
          pairs++
        }
      }
    }
    expect(pairs).toBe(89 * 48 + 88 * 49)
    expect(steepest).toBeLessThanOrEqual(2)
  })

  it('lies between the sand and the soil where the two meet', () => {
    for (let x = INNER.xMin; x <= INNER.xMax; x += 0.5) {
      for (let z = INNER.zMin; z <= INNER.zMax; z += 0.5) {
        const weight = sandWeight(x, z)
        expect(weight).toBeGreaterThanOrEqual(0)
        expect(weight).toBeLessThanOrEqual(1)
        const top = substrateTop(x, z)
        expect(top).toBeGreaterThan(FLOOR_Y + 2)
        expect(top).toBeLessThanOrEqual(12)
      }
    }
  })

  it('is deterministic', () => {
    expect(substrateTop(12.3, -7.7)).toBe(substrateTop(12.3, -7.7))
    expect(substrateTop(12.3, -7.7)).toMatchInlineSnapshot(`6.6654326958386`)
  })
})

describe('buildSubstrateGeometry', () => {
  const geometry = buildSubstrateGeometry()
  const position = geometry.getAttribute('position')

  it('stays inside the glass, on the tank floor, under the mound height', () => {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox!
    expect(box.min.x).toBeGreaterThanOrEqual(INNER.xMin)
    expect(box.max.x).toBeLessThanOrEqual(INNER.xMax)
    expect(box.min.z).toBeGreaterThanOrEqual(INNER.zMin)
    expect(box.max.z).toBeLessThanOrEqual(INNER.zMax)
    expect(box.min.y).toBeCloseTo(FLOOR_Y)
    expect(box.max.y).toBeLessThanOrEqual(12)
  })

  it('follows the heightfield on top', () => {
    let checked = 0
    for (let i = 0; i < position.count; i += 97) {
      const x = position.getX(i)
      const z = position.getZ(i)
      const y = position.getY(i)
      if (y <= FLOOR_Y + 1e-6) continue
      expect(y).toBeCloseTo(substrateTop(x, z), 4)
      checked++
    }
    expect(checked).toBeGreaterThan(100)
  })

  it('faces its top up and each cross-section wall out toward its glass', () => {
    const normal = geometry.getAttribute('normal')
    const walls = { left: 0, right: 0, front: 0, back: 0, top: 0 }
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i)
      const y = position.getY(i)
      const z = position.getZ(i)
      if (y > FLOOR_Y + 1e-6) continue
      // A floor vertex belongs to exactly one wall, except at the four corners.
      const onX = Math.abs(Math.abs(x) - INNER.xMax) < 0.1
      const onZ = Math.abs(Math.abs(z) - INNER.zMax) < 0.1
      if (onX === onZ) continue
      if (onX) {
        expect(normal.getX(i) * Math.sign(x)).toBeGreaterThan(0.9)
        walls[x < 0 ? 'left' : 'right']++
      } else {
        expect(normal.getZ(i) * Math.sign(z)).toBeGreaterThan(0.9)
        walls[z < 0 ? 'back' : 'front']++
      }
    }
    for (let i = 0; i < position.count; i += 53) {
      const interior =
        Math.abs(position.getX(i)) < INNER.xMax - 1 && Math.abs(position.getZ(i)) < INNER.zMax - 1
      if (!interior) continue
      expect(normal.getY(i)).toBeGreaterThan(0.5)
      walls.top++
    }
    expect(walls.left).toBeGreaterThan(50)
    expect(walls.right).toBeGreaterThan(50)
    expect(walls.front).toBeGreaterThan(100)
    expect(walls.back).toBeGreaterThan(100)
    expect(walls.top).toBeGreaterThan(100)
  })

  it('carries a sand weight, uv in cm and normals for every vertex', () => {
    for (const name of ['sand', 'uv', 'normal']) {
      expect(geometry.getAttribute(name).count).toBe(position.count)
    }
    const sand = geometry.getAttribute('sand')
    let min = 1
    let max = 0
    for (let i = 0; i < sand.count; i++) {
      min = Math.min(min, sand.getX(i))
      max = Math.max(max, sand.getX(i))
    }
    expect(min).toBe(0)
    expect(max).toBe(1)
  })
})
