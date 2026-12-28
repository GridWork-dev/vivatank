import { describe, expect, it } from 'vitest'
import { INNER, LID, TANK } from '../src/data/build'
import { equipmentLayout, type Box } from '../src/scene/equipment/layout'

const layout = equipmentLayout()

function inside(inner: Box, outer: Box): boolean {
  return [0, 1, 2].every((i) => inner.min[i]! >= outer.min[i]! && inner.max[i]! <= outer.max[i]!)
}

function overlap(a: Box, b: Box): boolean {
  return [0, 1, 2].every((i) => a.min[i]! < b.max[i]! && a.max[i]! > b.min[i]!)
}

describe('equipmentLayout', () => {
  it('puts the light bar 9 cm above the rim', () => {
    expect(layout.lightBarY).toBe(36 + 9)
    expect(layout.lightBar.min[1]).toBe(layout.lightBarY)
  })

  it('has the tank outer box of the 90 cm rimless tank', () => {
    expect(layout.tankOuter).toEqual({ min: [-45, 0, -25], max: [45, 36, 25] })
  })

  it('builds the tank from five panes of 1 cm glass that do not overlap', () => {
    const panes = Object.values(layout.panes)
    expect(panes).toHaveLength(5)
    for (const pane of panes) {
      expect(inside(pane, layout.tankOuter)).toBe(true)
      const thinnest = Math.min(...[0, 1, 2].map((i) => pane.max[i]! - pane.min[i]!))
      expect(thinnest).toBeCloseTo(TANK.glass)
    }
    panes.forEach((a, i) => panes.slice(i + 1).forEach((b) => expect(overlap(a, b)).toBe(false)))
  })

  it('stops each lid panel 2–3 cm short of the back glass', () => {
    expect(layout.lidPanels).toHaveLength(2)
    for (const panel of layout.lidPanels) {
      const backEdge = panel.min[2]
      expect(backEdge).toBeLessThanOrEqual(-25 + 1 + 3)
      expect(backEdge).toBeGreaterThanOrEqual(-25 + 1 + 2)
      expect(backEdge).toBeCloseTo(INNER.zMin + LID.backGap)
    }
  })

  it('lays the lid panels just below the rim, above the stone height limit, inside the glass', () => {
    const [left, right] = layout.lidPanels
    for (const panel of layout.lidPanels) {
      expect(panel.max[1]).toBeLessThan(TANK.outer.h)
      expect(panel.max[1]).toBeGreaterThan(TANK.outer.h - 1.5)
      expect(panel.min[1]).toBeGreaterThan(28)
      expect(panel.min[0]).toBeGreaterThan(INNER.xMin)
      expect(panel.max[0]).toBeLessThan(INNER.xMax)
      expect(panel.max[2]).toBeLessThan(INNER.zMax)
    }
    expect(overlap(left!, right!)).toBe(false)
  })

  it('stands the light on two legs on the side glass, clear of the lid', () => {
    expect(layout.lightLegs).toHaveLength(2)
    const [left, right] = layout.lightLegs
    expect(left!.max[0]).toBeLessThanOrEqual(INNER.xMin)
    expect(right!.min[0]).toBeGreaterThanOrEqual(INNER.xMax)
    for (const leg of layout.lightLegs) {
      expect(leg.min[1]).toBe(TANK.outer.h)
      expect(leg.max[1]).toBeGreaterThanOrEqual(layout.lightBarY)
      for (const panel of layout.lidPanels) expect(overlap(leg, panel)).toBe(false)
    }
  })


})
