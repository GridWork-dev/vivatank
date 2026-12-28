import { BoxGeometry, Matrix4 } from 'three'
import { describe, expect, it } from 'vitest'
import { INNER } from '../src/data/build'
import { FLOOR_Y } from '../src/scene/equipment/layout'
import { ObstacleField } from '../src/sim/obstacles'

/** A unit box scaled to 10 × 10 × 10 and centred at (x, 5, z): it stands on y = 0. */
function boxAt(x: number, z: number): [BoxGeometry, Matrix4] {
  const matrix = new Matrix4().makeTranslation(x, 5, z).multiply(new Matrix4().makeScale(10, 10, 10))
  return [new BoxGeometry(1, 1, 1), matrix]
}

describe('ObstacleField', () => {
  it('is the bare glass floor before anything is added', () => {
    const field = new ObstacleField()
    expect(field.topAt(0, 0)).toBe(FLOOR_Y)
    expect(field.isInside({ x: 0, y: FLOOR_Y + 0.5, z: 0 })).toBe(false)
    expect(field.isInside({ x: 0, y: FLOOR_Y - 0.5, z: 0 })).toBe(true)
  })

  it('treats everything under a heightfield as solid', () => {
    const field = new ObstacleField()
    field.addHeightfield(() => 5)
    expect(field.isInside({ x: 0, y: 4, z: 0 })).toBe(true)
    expect(field.isInside({ x: 0, y: 6, z: 0 })).toBe(false)
    expect(field.topAt(13.3, -7.1)).toBeCloseTo(5)
  })

  it('follows a sloping heightfield closely', () => {
    const field = new ObstacleField()
    const slope = (x: number, z: number) => 6 + x * 0.05 - z * 0.08
    field.addHeightfield(slope)
    for (const [x, z] of [
      [0, 0],
      [-30.3, 11.7],
      [41.2, -22.9],
      [INNER.xMin, INNER.zMax],
    ] as const) {
      expect(field.topAt(x, z)).toBeCloseTo(slope(x, z), 1)
    }
  })

  it('rasterises the top surface of a mesh', () => {
    const field = new ObstacleField()
    field.addMesh(...boxAt(0, 0))
    expect(field.topAt(0, 0)).toBeCloseTo(10)
    expect(field.topAt(3.5, -3.5)).toBeCloseTo(10)
    expect(field.topAt(8, 0)).toBe(FLOOR_Y)
    expect(field.isInside({ x: 0, y: 9, z: 0 })).toBe(true)
    expect(field.isInside({ x: 0, y: 10.5, z: 0 })).toBe(false)
    expect(field.isInside({ x: 8, y: 3, z: 0 })).toBe(false)
  })

  it('keeps the higher of a mesh and the ground under it', () => {
    const field = new ObstacleField()
    field.addHeightfield(() => 5)
    field.addMesh(...boxAt(10, 5))
    expect(field.topAt(10, 5)).toBeCloseTo(10)
    expect(field.topAt(-20, 5)).toBeCloseTo(5)
    // A mesh lower than the ground doesn't dig a hole.
    const low = new Matrix4().makeTranslation(-20, 1, 5).multiply(new Matrix4().makeScale(10, 2, 10))
    field.addMesh(new BoxGeometry(1, 1, 1), low)
    expect(field.topAt(-20, 5)).toBeCloseTo(5)
  })

  it('handles a rotated mesh and one without an index', () => {
    const field = new ObstacleField()
    const turned = new Matrix4()
      .makeTranslation(0, 5, 0)
      .multiply(new Matrix4().makeRotationY(Math.PI / 4))
      .multiply(new Matrix4().makeScale(10, 10, 10))
    field.addMesh(new BoxGeometry(1, 1, 1).toNonIndexed(), turned)
    expect(field.topAt(0, 0)).toBeCloseTo(10)
    // The corner of the turned box reaches about 7 cm out along x; the unturned one would stop at 5.
    expect(field.topAt(6, 0)).toBeCloseTo(10)
    expect(field.topAt(6, 6)).toBe(FLOOR_Y)
  })

  it('counts a point as inside when it is within the allowance of a solid', () => {
    const field = new ObstacleField()
    field.addMesh(...boxAt(0, 0))
    // 1 cm above the top: clear on its own, inside with a 1.5 cm allowance.
    expect(field.isInside({ x: 0, y: 11, z: 0 })).toBe(false)
    expect(field.isInside({ x: 0, y: 11, z: 0 }, 1.5)).toBe(true)
    // 1 cm beside the box, half-way up: the same.
    expect(field.isInside({ x: 6, y: 5, z: 0 })).toBe(false)
    expect(field.isInside({ x: 6, y: 5, z: 0 }, 1.5)).toBe(true)
    expect(field.isInside({ x: 9, y: 5, z: 0 }, 1.5)).toBe(false)
  })

  it('counts the glass and everything beyond it as solid', () => {
    const field = new ObstacleField()
    expect(field.isInside({ x: INNER.xMax + 0.1, y: 10, z: 0 })).toBe(true)
    expect(field.isInside({ x: 0, y: 10, z: INNER.zMin - 0.1 })).toBe(true)
    expect(field.isInside({ x: INNER.xMax - 0.5, y: 10, z: 0 })).toBe(false)
    expect(field.isInside({ x: INNER.xMax - 0.5, y: 10, z: 0 }, 1)).toBe(true)
    expect(field.topAt(INNER.xMax + 5, 0)).toBe(Infinity)
  })

  it('takes a cell size', () => {
    const coarse = new ObstacleField(2)
    coarse.addMesh(...boxAt(0, 0))
    expect(coarse.cellCm).toBe(2)
    expect(coarse.topAt(0, 0)).toBeCloseTo(10)
    expect(new ObstacleField().cellCm).toBe(0.5)
  })

  it('adds an upright box, and clones without sharing', () => {
    const field = new ObstacleField()
    const copy = field.clone()
    copy.addBox(-2, 2, -3, 3, 20)
    expect(copy.topAt(0, 0)).toBeCloseTo(20)
    expect(copy.topAt(5, 0)).toBe(FLOOR_Y)
    expect(copy.isInside({ x: 0, y: 19, z: 2.5 })).toBe(true)
    expect(field.topAt(0, 0)).toBe(FLOOR_Y)
    expect(copy.cellTop(Math.floor(44 / 0.5), Math.floor(24 / 0.5))).toBeCloseTo(20)
    expect(copy.cols * copy.cellCm).toBe(88)
    expect(copy.rows * copy.cellCm).toBe(48)
  })
})
