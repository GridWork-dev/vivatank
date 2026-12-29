import { describe, expect, it } from 'vitest'
import { sandTop } from '../src/data/crabitat'
import { INNER, TANK } from '../src/data/build'
import {
  CAMERA_PRESETS,
  CameraTransition,
  CRAB_LOOK,
  crabPivot,
  lookRotateSpeed,
  maxPolarAngle,
  ORBIT_LIMITS,
  ORBIT_CENTRE,
  orbitPose,
  overheadFadeFor,
  presetZoom,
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
    expect(PRESETS.sort()).toEqual(['3q', 'crab', 'front', 'top'])
  })

  it('puts Crab’s-eye inside the glass above the sand', () => {
    const [x, y, z] = CAMERA_PRESETS.crab.position
    expect(x).toBeGreaterThan(INNER.xMin)
    expect(x).toBeLessThan(INNER.xMax)
    expect(z).toBeGreaterThan(INNER.zMin)
    expect(z).toBeLessThan(INNER.zMax)
    expect(y - sandTop(x, z)).toBeGreaterThan(1)
    expect(y).toBeLessThan(31.5)
  })

  it('starts the Crab’s-eye camera near the front-left, looking toward the back-right', () => {
    const { position, target } = CAMERA_PRESETS.crab
    expect(position[0]).toBeLessThan(0)
    expect(position[2]).toBeGreaterThan(0)
    expect(target[0]).toBeGreaterThan(0)
    expect(target[2]).toBeLessThan(position[2])
  })

  it('aims Crab’s-eye across the beach', () => {
    const { position, target } = CAMERA_PRESETS.crab
    expect(target[1]).toBeGreaterThan(8)
    expect(target[1]).toBeLessThan(25)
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

describe('presetZoom', () => {
  it('keeps both ends of the front glass in the Front view at every window shape', () => {
    const { position, fov } = CAMERA_PRESETS.front
    const toGlass = position[2] - TANK.outer.d / 2
    // 390 x 844, 761 x 1000, 820 x 1180, 1024 x 768, 1100 x 800, 1440 x 900, 1920 x 1080.
    for (const aspect of [390 / 844, 761 / 1000, 820 / 1180, 1024 / 768, 1100 / 800, 1440 / 900, 1920 / 1080]) {
      const halfHeight = (toGlass * Math.tan((fov * Math.PI) / 360)) / presetZoom('front', aspect)
      expect(halfHeight * aspect, `aspect ${aspect}`).toBeGreaterThan(TANK.outer.w / 2)
    }
  })

  it('leaves the lens alone in a wide window, and in the Top and Crab’s-eye views', () => {
    expect(presetZoom('front', 1920 / 1080)).toBe(1)
    expect(presetZoom('3q', 1024 / 768)).toBe(1)
    expect(presetZoom('top', 0.5)).toBe(1)
    expect(presetZoom('crab', 0.5)).toBe(1)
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
      expect(distance(position, target)).toBeGreaterThan(ORBIT_LIMITS.minDistance)
    }
    expect(transition.sample(1000 + TRANSITION_MS).position).toEqual(CAMERA_PRESETS.front.position)
  })

  it('settles on the last of many rapid requests', () => {
    const transition = new CameraTransition('3q')
    const clicks: CameraPreset[] = ['front', 'top', 'crab', '3q', 'top', 'crab']
    clicks.forEach((preset, i) => transition.request(preset, i * 40))
    const sample = transition.sample(clicks.length * 40 + TRANSITION_MS)
    expect(sample.done).toBe(true)
    expect(sample.position).toEqual(CAMERA_PRESETS.crab.position)
    expect(sample.target).toEqual(CAMERA_PRESETS.crab.target)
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

describe('the Crab’s-eye view', () => {
  const pose = CAMERA_PRESETS.crab

  it('turns about a pivot just in front of the camera, on the line to its target', () => {
    const pivot = crabPivot(pose)
    expect(distance(pivot, pose.position)).toBeCloseTo(CRAB_LOOK.pivot)
    const whole = distance(pose.target, pose.position)
    for (let axis = 0; axis < 3; axis++) {
      const along = (pose.target[axis]! - pose.position[axis]!) / whole
      expect(pivot[axis]! - pose.position[axis]!).toBeCloseTo(along * CRAB_LOOK.pivot)
    }
  })

  it('stays above the sand and clear of glass', () => {
    // The camera stays within one pivot length of the pivot, so within two of the preset.
    const reach = 2 * CRAB_LOOK.pivot
    const [x, y, z] = pose.position
    expect(x - reach).toBeGreaterThan(INNER.xMin + 2)
    expect(x + reach).toBeLessThan(INNER.xMax - 2)
    expect(z - reach).toBeGreaterThan(INNER.zMin + 2)
    expect(z + reach).toBeLessThan(INNER.zMax - 2)
    expect(y - reach).toBeGreaterThan(6)
    expect(y + reach).toBeLessThan(31)
  })

  it('zooms by narrowing the lens, within limits', () => {
    expect(zoomFov(55, 0)).toBe(55)
    expect(zoomFov(55, -100)).toBeLessThan(55)
    expect(zoomFov(55, 100)).toBeGreaterThan(55)
    expect(zoomFov(55, -1e6)).toBe(CRAB_LOOK.minFov)
    expect(zoomFov(55, 1e6)).toBe(CRAB_LOOK.maxFov)
    expect(CRAB_LOOK.minFov).toBeLessThan(pose.fov)
    expect(CRAB_LOOK.maxFov).toBeGreaterThan(pose.fov)
  })

  it('scales look-around drag speed with zoom and drags the scene with the pointer', () => {
    expect(lookRotateSpeed(pose.fov)).toBeCloseTo(-pose.fov / 360)
    expect(lookRotateSpeed(pose.fov)).toBeLessThan(0)
    expect(Math.abs(lookRotateSpeed(CRAB_LOOK.minFov))).toBeLessThan(
      Math.abs(lookRotateSpeed(CRAB_LOOK.maxFov)),
    )
  })
})

describe('overheadFadeFor', () => {
  const down = (preset: CameraPreset) => {
    const { position, target } = CAMERA_PRESETS[preset]
    return (position[1] - target[1]) / distance(position, target)
  }

  it('hides what hangs over the tank in the Top view, and shows it in every other preset', () => {
    expect(overheadFadeFor(CAMERA_PRESETS.top.position[1], down('top'))).toBe(0)
    for (const preset of ['3q', 'front', 'crab'] as const) {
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
