import { describe, expect, it } from 'vitest'
import { LAYOUT } from '../src/data/build'
import { cellsOf, cellToWorld } from '../src/data/layout'

describe('LAYOUT', () => {
  it('has 5 rows of 9 cells', () => {
    expect(LAYOUT).toHaveLength(5)
    for (const row of LAYOUT) expect(row).toHaveLength(9)
  })

  it('has the expected back row', () => {
    expect(LAYOUT[0]).toEqual([
      'Rotala',
      'Rotala',
      'Hygrophila',
      'Stone',
      'Sand',
      'Stone',
      'TallStone',
      'TallStone',
      'TallStone',
    ])
  })

  it('has pebbles in the front row, fourth column', () => {
    expect(LAYOUT[4]?.[3]).toBe('SandPebbles')
  })
})

describe('cellToWorld', () => {
  it('maps the back-left cell to its centre', () => {
    expect(cellToWorld(0, 0)).toEqual({ x: -40, z: -20 })
  })

  it('maps the front-right cell to its centre', () => {
    expect(cellToWorld(4, 8)).toEqual({ x: 40, z: 20 })
  })
})

describe('cellsOf', () => {
  it('finds the 4 tall-stone cells', () => {
    expect(cellsOf((t) => t === 'TallStone')).toHaveLength(4)
  })

  it('finds the 18 sand cells', () => {
    expect(cellsOf((t) => t === 'Sand' || t === 'SandPebbles')).toHaveLength(18)
  })

  it('returns each cell with its row, column and type', () => {
    expect(cellsOf((t) => t === 'JavaFernOnWood')).toEqual([
      { row: 1, col: 5, type: 'JavaFernOnWood' },
    ])
  })
})
