import { describe, expect, it } from 'vitest'
import { blurAt, dofShows, focusDistanceFrom, DOF } from '../src/render/depthOfField'
import { pipelineParams } from '../src/render/pipeline'
import { evaluateLook, PRESET_TIMES } from '../src/render/timeOfDay'
import { CAMERA_PRESETS, orbitPose } from '../src/scene/camera/presets'

type Vec3 = readonly [number, number, number]
const forwardOf = (pose: { position: Vec3; target: Vec3 }): Vec3 => {
  const d = [0, 1, 2].map((i) => pose.target[i]! - pose.position[i]!)
  const length = Math.hypot(...d)
  return [d[0]! / length, d[1]! / length, d[2]! / length]
}
const amountAt = (hours: number) => pipelineParams(evaluateLook(hours), 'high').dofAmount
const shows = (pose: { position: Vec3; target: Vec3 }, hours: number) =>
  dofShows(pose.position, forwardOf(pose), amountAt(hours))

describe('depth of field', () => {
  it('blurs nothing inside the sharp zone and more the further out of focus', () => {
    const amount = amountAt(PRESET_TIMES.midday)
    expect(blurAt(100, 100, amount)).toBe(0)
    // Defocus is the distance from the focal plane over the distance from the lens plus `soften`.
    const edge = (100 + DOF.sharp * DOF.soften) / (1 - DOF.sharp)
    expect(blurAt(edge - 1, 100, amount)).toBe(0)
    expect(blurAt(edge + 20, 100, amount)).toBeGreaterThan(0)
    expect(blurAt(edge + 80, 100, amount)).toBeGreaterThan(blurAt(edge + 20, 100, amount))
    expect(blurAt(8, 30, amount)).toBeGreaterThan(0)
    expect(blurAt(8, 30, amount)).toBeLessThanOrEqual(1)
    // With no amount there is none.
    expect(blurAt(8, 30, 0)).toBe(0)
    // The backdrop is left alone.
    expect(blurAt(DOF.backdrop + 1, 30, amount)).toBe(0)
  })

  it('focuses on the middle of the tank, never closer than the lens can', () => {
    const { position } = CAMERA_PRESETS.front
    expect(focusDistanceFrom(position, forwardOf(CAMERA_PRESETS.front))).toBeCloseTo(position[2], 0)
    expect(focusDistanceFrom([0, 16, 2], [0, 0, -1])).toBe(DOF.nearest)
  })

  it('has nothing to show from the three outside presets, at any time of day: the pass is skipped', () => {
    for (const hours of [9, 15, 18.5, 22]) {
      for (const cam of ['3q', 'front', 'top'] as const) {
        expect(shows(CAMERA_PRESETS[cam], hours), `${cam} at ${hours}`).toBe(false)
      }
    }
  })

  it('shows from Inside, and from close outside', () => {
    for (const hours of [9, 15, 18.5, 22]) expect(shows(CAMERA_PRESETS.inside, hours)).toBe(true)
    expect(shows(orbitPose(20, 8, 75), 15)).toBe(true)
  })

  it('is off when the look asks for none', () => {
    expect(dofShows(CAMERA_PRESETS.inside.position, forwardOf(CAMERA_PRESETS.inside), 0)).toBe(false)
  })
})
