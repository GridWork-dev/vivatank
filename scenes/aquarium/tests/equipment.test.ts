import { describe, expect, it } from 'vitest'
import { INNER, LID, TANK } from '../src/data/build'
import { equipmentLayout, FLOOR_Y, type Box } from '../src/scene/equipment/layout'

const layout = equipmentLayout()

function inside(inner: Box, outer: Box): boolean {
  return [0, 1, 2].every((i) => inner.min[i]! >= outer.min[i]! && inner.max[i]! <= outer.max[i]!)
}

function overlap(a: Box, b: Box): boolean {
  return [0, 1, 2].every((i) => a.min[i]! < b.max[i]! && a.max[i]! > b.min[i]!)
}

describe('equipmentLayout', () => {
  it('puts the light bar 12 cm above the rim', () => {
    expect(layout.lightBarY).toBe(36 + 12)
    expect(layout.lightBar.min[1]).toBe(layout.lightBarY)
  })

  it('puts the water surface at 33.5', () => {
    expect(layout.waterTop).toBe(33.5)
    expect(layout.water.max[1]).toBe(33.5)
  })

  it('has the tank outer box of the 90 cm rimless tank', () => {
    expect(layout.tankOuter).toEqual({ min: [-45, 0, -25], max: [45, 36, 25] })
  })

  it('fills the water from the glass floor to the surface, between the inner glass faces', () => {
    expect(FLOOR_Y).toBe(TANK.glass)
    expect(layout.water).toEqual({
      min: [INNER.xMin, FLOOR_Y, INNER.zMin],
      max: [INNER.xMax, 33.5, INNER.zMax],
    })
  })

  it('builds the tank from five panes of 1 cm glass that do not overlap', () => {
    const panes = Object.values(layout.panes)
    expect(panes).toHaveLength(5)
    for (const pane of panes) {
      expect(inside(pane, layout.tankOuter)).toBe(true)
      const thinnest = Math.min(...[0, 1, 2].map((i) => pane.max[i]! - pane.min[i]!))
      expect(thinnest).toBeCloseTo(TANK.glass)
      expect(overlap(pane, layout.water)).toBe(false)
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

  it('lays the lid panels just below the rim, above the water, inside the glass', () => {
    const [left, right] = layout.lidPanels
    for (const panel of layout.lidPanels) {
      expect(panel.max[1]).toBeLessThan(TANK.outer.h)
      expect(panel.max[1]).toBeGreaterThan(TANK.outer.h - 1.5)
      expect(panel.min[1]).toBeGreaterThan(layout.waterTop)
      expect(panel.min[0]).toBeGreaterThan(INNER.xMin)
      expect(panel.max[0]).toBeLessThan(INNER.xMax)
      expect(panel.max[2]).toBeLessThan(INNER.zMax)
    }
    expect(overlap(left!, right!)).toBe(false)
  })

  it('puts the intake at the back-left and the outflow at the back-right, in the water', () => {
    expect(layout.intake[0]).toBeLessThan(-38)
    expect(layout.outflow[0]).toBeGreaterThan(38)
    for (const pipe of [layout.intake, layout.outflow]) {
      expect(pipe[2]).toBeLessThan(-20)
      expect(pipe[0]).toBeGreaterThan(INNER.xMin)
      expect(pipe[0]).toBeLessThan(INNER.xMax)
      expect(pipe[2]).toBeGreaterThan(INNER.zMin)
      expect(pipe[1]).toBeGreaterThan(FLOOR_Y)
      expect(pipe[1]).toBeLessThan(layout.waterTop)
    }
  })

  it('keeps the skimmer cup and the lily mouth clear of the glass, under the lid', () => {
    const lidBottom = layout.lidPanels[0]!.min[1]
    for (const [centre, radius] of [
      [layout.skimmer, layout.skimmerRadius],
      [layout.outflow, layout.lilyMouthRadius],
    ] as const) {
      expect(centre[2] - radius).toBeGreaterThan(INNER.zMin)
      expect(centre[0] - radius).toBeGreaterThan(INNER.xMin)
      expect(centre[0] + radius).toBeLessThan(INNER.xMax)
    }
    // The cup's rim sits at the surface; the lily's mouth is just under it.
    expect(layout.skimmer[1]).toBeGreaterThanOrEqual(layout.waterTop)
    expect(layout.skimmer[1]).toBeLessThan(lidBottom)
    expect(layout.outflow[1] + layout.lilyMouthRadius).toBeLessThanOrEqual(layout.waterTop)
  })

  it('brings both pipes down through the gap behind the lid', () => {
    const gapFront = layout.lidPanels[0]!.min[2]
    for (const z of [layout.pipeDropZ - layout.pipeRadius, layout.pipeDropZ + layout.pipeRadius]) {
      expect(z).toBeGreaterThan(INNER.zMin)
      expect(z).toBeLessThan(gapFront)
    }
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

  it('sits the feeder on the lid near the back centre, under the light bar', () => {
    const { feeder } = layout
    const lidTop = layout.lidPanels[0]!.max[1]
    expect(feeder.min[1]).toBeCloseTo(lidTop)
    expect(Math.abs((feeder.min[0] + feeder.max[0]) / 2)).toBeLessThan(10)
    expect((feeder.min[2] + feeder.max[2]) / 2).toBeLessThan(-10)
    expect(feeder.max[1]).toBeLessThan(layout.lightBarY)
    expect(overlap(feeder, layout.lightBar)).toBe(false)
    // Its drum hangs over the gap behind the lid, so the food falls into the water.
    expect(feeder.min[2]).toBeLessThan(layout.lidPanels[0]!.min[2])
    expect(feeder.min[2]).toBeGreaterThan(-25)
  })

  it('hangs the thermometer on the inside of the right glass, under water', () => {
    const [x, y, z] = layout.thermometer
    expect(x).toBeGreaterThan(40)
    expect(x).toBeLessThan(INNER.xMax)
    expect(y).toBeGreaterThan(FLOOR_Y)
    expect(y).toBeLessThan(layout.waterTop)
    expect(Math.abs(z)).toBeLessThan(INNER.zMax)
  })
})
