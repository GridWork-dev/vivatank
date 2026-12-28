import { expect, it } from 'vitest'
import { INNER, STONE_BUDGET_L, SUBSTRATE, TANK } from '../src/data/build'
import { BURROWS, POOLS, POOL_SIZE, poolRim, sandTop, substrateTop } from '../src/data/crabitat'

it('measures 15 cm at the front, 18 cm at the back and 20 cm back-left', () => {
  expect(sandTop(0, INNER.zMax) - TANK.glass).toBeCloseTo(SUBSTRATE.front, 4)
  expect(sandTop(15, INNER.zMin) - TANK.glass).toBeCloseTo(SUBSTRATE.nominal, 0)
  expect(sandTop(-36, INNER.zMin) - TANK.glass).toBeCloseTo(SUBSTRATE.deep, 4)
  for (let x = INNER.xMin; x <= INNER.xMax; x += 0.5) {
    for (let z = INNER.zMin; z <= INNER.zMax; z += 0.5) {
      expect(sandTop(x, z) - TANK.glass).toBeGreaterThanOrEqual(SUBSTRATE.front)
    }
  }
})

it('has 55–68 litres net of the stone pack, pool cutouts and burrows', () => {
  let cc = 0
  const step = 0.25
  for (let x = INNER.xMin + step / 2; x < INNER.xMax; x += step) {
    for (let z = INNER.zMin + step / 2; z < INNER.zMax; z += step) {
      cc += (substrateTop(x, z) - TANK.glass) * step ** 2
    }
  }
  for (const { width, height, depth } of BURROWS) cc -= 2 / 3 * Math.PI * width * height * depth
  const liters = cc / 1000 - STONE_BUDGET_L
  expect(liters).toBeGreaterThanOrEqual(SUBSTRATE.volume[0])
  expect(liters).toBeLessThanOrEqual(SUBSTRATE.volume[1])
})

it.each(POOLS)('keeps the $id pool at sand level and within the inner glass', (pool) => {
  const { x, z } = pool
  expect(poolRim(pool)).toBe(sandTop(x, z))
  expect(poolRim(pool) - substrateTop(x, z)).toBeCloseTo(POOL_SIZE.depth)
  expect(x - POOL_SIZE.halfWidth * 1.07).toBeGreaterThan(INNER.xMin)
  expect(x + POOL_SIZE.halfWidth * 1.07).toBeLessThan(INNER.xMax)
  expect(z - POOL_SIZE.halfDepth * 1.07).toBeGreaterThan(INNER.zMin)
  expect(z + POOL_SIZE.halfDepth * 1.07).toBeLessThan(INNER.zMax)
  expect(POOL_SIZE.freeboard).toBe(1)
})
