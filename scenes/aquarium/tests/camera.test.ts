import { describe, expect, it } from 'vitest'
import { INNER, TANK } from '../src/data/build'
import {
  CAMERA_PRESETS,
  CameraTransition,
  clampInsideWater,
  INSIDE_LOOK,
  insidePivot,
  isUnderwater,
  maxPolarAngle,
  ORBIT_CENTRE,
  ORBIT_LIMITS,
  orbitPose,
  overheadFadeFor,
  zoomFov,
  TRANSITION_MS,
  type CameraPreset,
} from '../src/scene/camera/presets'

const PRESETS = Object.keys(CAMERA_PRESETS) as CameraPreset[]

function distance(a: readonly number[], b: readonly number[]): number {
  return Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
}

describe('CAMERA_PRESETS', () => {
  it('has the four presets', () => {
    expect(PRESETS.sort()).toEqual(['3q', 'front', 'inside', 'top'])
  })

  it('puts the Inside camera in the water, between the substrate and the surface', () => {
    const [x, y, z] = CAMERA_PRESETS.inside.position
    expect(x).toBeGreaterThan(INNER.xMin)
    expect(x).toBeLessThan(INNER.xMax)
    expect(z).toBeGreaterThan(INNER.zMin)
    expect(z).toBeLessThan(INNER.zMax)
    expect(y).toBeGreaterThan(6)
    expect(y).toBeLessThan(31.5)
  })

  it('starts the Inside camera near the front-left, looking toward the back-right', () => {
    const { position, target } = CAMERA_PRESETS.inside
    expect(position[0]).toBeLessThan(0)
    expect(position[2]).toBeGreaterThan(0)
    expect(target[0]).toBeGreaterThan(0)
    expect(target[2]).toBeLessThan(0)
  })

  it('aims Inside at water, at fish height, across the tank and not along the front glass', () => {
    const { position, target } = CAMERA_PRESETS.inside
    expect(isUnderwater(target)).toBe(true)
    expect(target[1]).toBeGreaterThan(8)
    expect(target[1]).toBeLessThan(25)
    // Looking across the riverbed: sideways more than toward the back, and not along the
    // front glass, where the schools used to swim straight at the camera.
    const across = target[0] - position[0]
    const back = position[2] - target[2]
    expect(across).toBeGreaterThan(back)
    expect(back).toBeGreaterThan(10)
  })

  it('aims every preset at a point inside the tank box', () => {
    for (const preset of PRESETS) {
      const [x, y, z] = CAMERA_PRESETS[preset].target
      expect(Math.abs(x)).toBeLessThanOrEqual(TANK.outer.w / 2)
      expect(Math.abs(z)).toBeLessThanOrEqual(TANK.outer.d / 2)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(TANK.outer.h)
    }
  })

  it('keeps every preset within the orbit limits, so the controls never push it away', () => {
    for (const preset of PRESETS) {
      const { position, target } = CAMERA_PRESETS[preset]
      const d = distance(position, target)
      expect(d).toBeGreaterThanOrEqual(ORBIT_LIMITS.minDistance)
      expect(d).toBeLessThanOrEqual(ORBIT_LIMITS.maxDistance)
      expect(position[1]).toBeGreaterThanOrEqual(ORBIT_LIMITS.minY)
    }
  })

  it('puts Front at eye level with the middle of the tank', () => {
    const { position, target } = CAMERA_PRESETS.front
    expect(position[0]).toBe(0)
    expect(position[1]).toBe(TANK.outer.h / 2)
    expect(target[1]).toBe(TANK.outer.h / 2)
    expect(position[2]).toBeGreaterThan(TANK.outer.d / 2)
  })

  it('puts 3/4 at the front-left, slightly above', () => {
    const { position, target } = CAMERA_PRESETS['3q']
    expect(position[0]).toBeLessThan(-TANK.outer.w / 2)
    expect(position[2]).toBeGreaterThan(TANK.outer.d / 2)
    expect(position[1]).toBeGreaterThan(TANK.outer.h)
    const elevation = Math.asin((position[1] - target[1]) / distance(position, target))
    expect(elevation).toBeLessThan((25 * Math.PI) / 180)
  })

  it('points Top straight down, with the front glass at the bottom of the screen', () => {
    const { position, target } = CAMERA_PRESETS.top
    const horizontal = Math.hypot(position[0] - target[0], position[2] - target[2])
    const tilt = Math.atan2(horizontal, position[1] - target[1])
    expect(tilt).toBeLessThan((1 * Math.PI) / 180)
    // A small +z offset keeps "up" on screen pointing at the back glass.
    expect(position[2]).toBeGreaterThan(target[2])
    expect(position[0]).toBe(target[0])
  })
})

describe('maxPolarAngle', () => {
  it('is the polar angle at which the camera reaches ORBIT_LIMITS.minY', () => {
    const targetY = 16
    for (const d of [45, 120, 320]) {
      const cameraY = targetY + d * Math.cos(maxPolarAngle(targetY, d))
      expect(cameraY).toBeCloseTo(ORBIT_LIMITS.minY)
    }
  })

  it('allows the whole sphere when the camera cannot reach minY', () => {
    expect(maxPolarAngle(16, 20)).toBeCloseTo(Math.PI)
  })
})

describe('CameraTransition', () => {
  it('rests at its starting preset until asked to move', () => {
    const transition = new CameraTransition('3q')
    const sample = transition.sample(5000)
    expect(sample.done).toBe(true)
    expect(sample.position).toEqual(CAMERA_PRESETS['3q'].position)
    expect(sample.target).toEqual(CAMERA_PRESETS['3q'].target)
    expect(sample.fov).toBe(CAMERA_PRESETS['3q'].fov)
  })

  it('ends on the last request when interrupted mid-transition', () => {
    const transition = new CameraTransition('3q')
    transition.request('top', 0)
    transition.request('front', 300)
    const sample = transition.sample(1300)
    expect(sample.done).toBe(true)
    expect(sample.position).toEqual(CAMERA_PRESETS.front.position)
    expect(sample.target).toEqual(CAMERA_PRESETS.front.target)
    expect(sample.fov).toBe(CAMERA_PRESETS.front.fov)
  })

  it(`takes ${TRANSITION_MS} ms from the latest request`, () => {
    expect(TRANSITION_MS).toBe(900)
    const transition = new CameraTransition('3q')
    transition.request('top', 0)
    transition.request('front', 300)
    expect(transition.sample(300 + TRANSITION_MS - 1).done).toBe(false)
    expect(transition.sample(300 + TRANSITION_MS).done).toBe(true)
  })

  it('does not jump when a new request interrupts: it carries on from the pose in flight', () => {
    const transition = new CameraTransition('3q')
    transition.request('top', 0)
    const before = transition.sample(300)
    expect(before.done).toBe(false)
    transition.request('front', 300)
    const after = transition.sample(300)
    for (let axis = 0; axis < 3; axis++) {
      expect(after.position[axis]).toBeCloseTo(before.position[axis]!, 6)
      expect(after.target[axis]).toBeCloseTo(before.target[axis]!, 6)
    }
    expect(after.fov).toBeCloseTo(before.fov, 6)
  })

  it('moves smoothly: no sample-to-sample jump anywhere along a transition', () => {
    for (const from of PRESETS) {
      for (const to of PRESETS) {
        const transition = new CameraTransition(from)
        transition.request(to, 0)
        const whole = Math.max(
          1,
          distance(CAMERA_PRESETS[from].position, CAMERA_PRESETS[to].position),
        )
        let previous = transition.sample(0)
        for (let ms = 10; ms <= TRANSITION_MS; ms += 10) {
          const sample = transition.sample(ms)
          // An eased 900 ms move covers at most a few percent of its path per 10 ms.
          expect(distance(sample.position, previous.position)).toBeLessThan(whole * 0.06 + 1)
          previous = sample
        }
      }
    }
  })

  it('eases from a given pose, for a preset chosen after orbiting freely', () => {
    const transition = new CameraTransition('3q')
    const orbited = { position: [60, 40, -150], target: [0, 16, 0], fov: 30 } as const
    transition.request('front', 1000, orbited)
    const start = transition.sample(1000)
    for (let axis = 0; axis < 3; axis++) {
      expect(start.position[axis]).toBeCloseTo(orbited.position[axis]!, 6)
    }
    // From behind the tank the camera swings round it, not through it.
    for (let ms = 1000; ms <= 1000 + TRANSITION_MS; ms += 10) {
      const { position, target } = transition.sample(ms)
      expect(distance(position, target)).toBeGreaterThan(140)
    }
    expect(transition.sample(1000 + TRANSITION_MS).position).toEqual(CAMERA_PRESETS.front.position)
  })

  it('settles on the last of many rapid requests', () => {
    const transition = new CameraTransition('3q')
    const clicks: CameraPreset[] = ['front', 'top', 'inside', '3q', 'top', 'inside']
    clicks.forEach((preset, i) => transition.request(preset, i * 40))
    const sample = transition.sample(clicks.length * 40 + TRANSITION_MS)
    expect(sample.done).toBe(true)
    expect(sample.position).toEqual(CAMERA_PRESETS.inside.position)
    expect(sample.target).toEqual(CAMERA_PRESETS.inside.target)
  })

  it('hands out copies, so a caller cannot alter a preset', () => {
    const transition = new CameraTransition('front')
    transition.sample(0).position[0] = 999
    expect(transition.sample(0).position).toEqual(CAMERA_PRESETS.front.position)
    expect(CAMERA_PRESETS.front.position[0]).toBe(0)
  })
})

describe('ORBIT_LIMITS', () => {
  it('keeps the reference camera values', () => {
    expect(ORBIT_LIMITS).toEqual({ minDistance: 45, maxDistance: 320, minY: -20 })
  })
})

describe('orbitPose', () => {
  it('looks at the middle of the tank', () => {
    expect(orbitPose(0, 0, 200).target).toEqual([...ORBIT_CENTRE])
    const [x, y, z] = ORBIT_CENTRE
    expect(Math.abs(x)).toBeLessThanOrEqual(TANK.outer.w / 2)
    expect(Math.abs(z)).toBeLessThanOrEqual(TANK.outer.d / 2)
    expect(y).toBeGreaterThan(0)
    expect(y).toBeLessThan(TANK.outer.h)
  })

  it('measures azimuth from the front, toward the right, and elevation up from level', () => {
    const [cx, cy, cz] = ORBIT_CENTRE
    const front = orbitPose(0, 0, 200).position
    expect(front[0]).toBeCloseTo(cx)
    expect(front[1]).toBeCloseTo(cy)
    expect(front[2]).toBeCloseTo(cz + 200)
    const right = orbitPose(90, 0, 200).position
    expect(right[0]).toBeCloseTo(cx + 200)
    expect(right[2]).toBeCloseTo(cz)
    const back = orbitPose(180, 0, 200).position
    expect(back[2]).toBeCloseTo(cz - 200)
    const raised = orbitPose(0, 30, 200).position
    expect(raised[1]).toBeCloseTo(cy + 100)
    expect(raised[2]).toBeCloseTo(cz + 200 * Math.cos(Math.PI / 6))
  })

  it('stays within the orbit limits whatever is asked for', () => {
    for (const [az, el, dist] of [
      [0, 0, 5],
      [45, -80, 100],
      [-135, 89.9, 9999],
      [720, 10, 320],
      [30, -5, 150],
    ] as const) {
      const { position, target } = orbitPose(az, el, dist)
      const d = distance(position, target)
      expect(d).toBeGreaterThanOrEqual(ORBIT_LIMITS.minDistance - 1e-9)
      expect(d).toBeLessThanOrEqual(ORBIT_LIMITS.maxDistance + 1e-9)
      expect(position[1]).toBeGreaterThanOrEqual(ORBIT_LIMITS.minY - 1e-9)
    }
  })

  it('can look up from below the rim line', () => {
    const { position } = orbitPose(0, -5, 150)
    expect(position[1]).toBeLessThan(TANK.outer.h)
    expect(position[1]).toBeCloseTo(ORBIT_CENTRE[1] + 150 * Math.sin((-5 * Math.PI) / 180))
  })
})

describe('the Inside view', () => {
  const pose = CAMERA_PRESETS.inside

  it('turns about a pivot just in front of the camera, on the line to its target', () => {
    const pivot = insidePivot(pose)
    expect(distance(pivot, pose.position)).toBeCloseTo(INSIDE_LOOK.pivot)
    const whole = distance(pose.target, pose.position)
    for (let axis = 0; axis < 3; axis++) {
      const along = (pose.target[axis]! - pose.position[axis]!) / whole
      expect(pivot[axis]! - pose.position[axis]!).toBeCloseTo(along * INSIDE_LOOK.pivot)
    }
  })

  it('cannot leave the water however the view is turned', () => {
    // The camera stays within one pivot length of the pivot, so within two of the preset.
    const reach = 2 * INSIDE_LOOK.pivot
    const [x, y, z] = pose.position
    expect(x - reach).toBeGreaterThan(INNER.xMin + 2)
    expect(x + reach).toBeLessThan(INNER.xMax - 2)
    expect(z - reach).toBeGreaterThan(INNER.zMin + 2)
    expect(z + reach).toBeLessThan(INNER.zMax - 2)
    expect(y - reach).toBeGreaterThan(6)
    expect(y + reach).toBeLessThan(31)
  })

  it('clamps any point into the water, 2 cm clear of the glass, between y 6 and 31', () => {
    expect(clampInsideWater([0, 15, 0])).toEqual([0, 15, 0])
    expect(clampInsideWater([-200, -50, 300])).toEqual([INNER.xMin + 2, 6, INNER.zMax - 2])
    expect(clampInsideWater([200, 80, -300])).toEqual([INNER.xMax - 2, 31, INNER.zMin + 2])
  })

  it('zooms by narrowing the lens, within limits', () => {
    expect(zoomFov(55, 0)).toBe(55)
    expect(zoomFov(55, -100)).toBeLessThan(55)
    expect(zoomFov(55, 100)).toBeGreaterThan(55)
    expect(zoomFov(55, -1e6)).toBe(INSIDE_LOOK.minFov)
    expect(zoomFov(55, 1e6)).toBe(INSIDE_LOOK.maxFov)
    expect(INSIDE_LOOK.minFov).toBeLessThan(pose.fov)
    expect(INSIDE_LOOK.maxFov).toBeGreaterThan(pose.fov)
  })
})

describe('overheadFadeFor', () => {
  const down = (preset: CameraPreset) => {
    const { position, target } = CAMERA_PRESETS[preset]
    return (position[1] - target[1]) / distance(position, target)
  }

  it('hides what hangs over the tank in the Top view, and shows it in every other preset', () => {
    expect(overheadFadeFor(CAMERA_PRESETS.top.position[1], down('top'))).toBe(0)
    for (const preset of ['3q', 'front', 'inside'] as const) {
      expect(overheadFadeFor(CAMERA_PRESETS[preset].position[1], down(preset))).toBe(1)
    }
  })

  it('fades smoothly as the camera tips over the top, and never from below the light', () => {
    let previous = overheadFadeFor(200, 0)
    for (let i = 1; i <= 100; i++) {
      const fade = overheadFadeFor(200, i / 100)
      expect(fade).toBeLessThanOrEqual(previous)
      expect(previous - fade).toBeLessThan(0.2)
      previous = fade
    }
    expect(overheadFadeFor(30, 1)).toBe(1)
    expect(overheadFadeFor(orbitPose(0, 35, 220).position[1], Math.sin((35 * Math.PI) / 180))).toBe(1)
  })
})

describe('isUnderwater', () => {
  it('is true inside the water and false outside it', () => {
    expect(isUnderwater(CAMERA_PRESETS.inside.position)).toBe(true)
    for (const preset of ['3q', 'front', 'top'] as const) {
      expect(isUnderwater(CAMERA_PRESETS[preset].position)).toBe(false)
    }
    expect(isUnderwater([0, TANK.waterTop + 0.5, 0])).toBe(false)
    expect(isUnderwater([0, TANK.waterTop - 0.5, 0])).toBe(true)
    expect(isUnderwater([INNER.xMax + 0.5, 15, 0])).toBe(false)
  })
})
