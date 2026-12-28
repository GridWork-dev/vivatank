// Camera presets, orbit limits and the eased move between presets.
// Plain data and maths only: no three.js or DOM here, so it runs in the node tests.

import { INNER, LIGHT, TANK } from '../../data/build'

export type CameraPreset = '3q' | 'front' | 'top' | 'inside'

type Vec3 = [number, number, number]

/** Where the camera is, what it looks at, and its vertical field of view in degrees. */
export interface CameraPose {
  position: Vec3
  target: Vec3
  fov: number
}

/** A pose that is only read, e.g. the live camera's. */
export interface ReadonlyCameraPose {
  readonly position: readonly [number, number, number]
  readonly target: readonly [number, number, number]
  readonly fov: number
}

const TANK_MID_Y = TANK.outer.h / 2

export const CAMERA_PRESETS: Record<CameraPreset, CameraPose> = {
  // Front-left, slightly above. The default view.
  '3q': { position: [-104, 55, 195], target: [0, 12, 0], fov: 30 },
  // Eye level with the middle of the tank.
  front: { position: [0, TANK_MID_Y, 180], target: [0, TANK_MID_Y, 0], fov: 30 },
  // Straight down through the water surface. The camera sits a hair in front of its
  // target, which keeps the view from being degenerate and puts the back glass at the top
  // of the screen, as in the layout map. Both sit 5 cm in front of the tank centre, so
  // the tank clears the control bar.
  top: { position: [0, 190, 5.4], target: [0, 16, 5], fov: 30 },
  // Underwater at fish height near the front-left, looking across the riverbed toward
  // the right bank. Wider, like a diver's mask. The schools circle the open water ahead
  // and up the river on the left along diagonals that cross the line of sight, so they
  // pass side-on or three-quarter, not head-on (about a quarter of the time head-on,
  // where it was three quarters along the front lane), and never through the camera.
  inside: { position: [-33, 13, 19.6], target: [18, 15, -6], fov: 55 },
}

/**
 * Free-orbit limits. Distances are from the orbit target, in cm. `minY` is the lowest
 * the camera may go: just under the tank floor, never under the room floor or into the stand.
 */
export const ORBIT_LIMITS = { minDistance: 45, maxDistance: 320, minY: -20 } as const

/** The point a free orbit given in the URL hash turns about: the middle of the tank. */
export const ORBIT_CENTRE = [0, 16, 0] as const

/** Distance and lens of a free orbit when the URL hash doesn't give them. */
export const DEFAULT_ORBIT_DISTANCE = 220
const ORBIT_FOV = 30

/**
 * A pose on the orbit sphere around the tank: azimuth in degrees from the front toward
 * the right, elevation in degrees up from level, distance in cm. Brought inside
 * `ORBIT_LIMITS` if it asks for more.
 */
export function orbitPose(azimuthDeg: number, elevationDeg: number, distance: number): CameraPose {
  const [cx, cy, cz] = ORBIT_CENTRE
  const d = Math.min(ORBIT_LIMITS.maxDistance, Math.max(ORBIT_LIMITS.minDistance, distance))
  const elevation = (Math.min(89.9, Math.max(-89.9, elevationDeg)) * Math.PI) / 180
  // Not below the floor limit: raise the elevation if this distance would dip under it.
  const up = Math.max(Math.sin(elevation), (ORBIT_LIMITS.minY - cy) / d)
  const ring = d * Math.sqrt(1 - up * up)
  const azimuth = (azimuthDeg * Math.PI) / 180
  return {
    position: [cx + ring * Math.sin(azimuth), cy + d * up, cz + ring * Math.cos(azimuth)],
    target: [cx, cy, cz],
    fov: ORBIT_FOV,
  }
}

/**
 * The Inside view is a diver holding still: dragging turns the head and the wheel zooms
 * the lens, and neither moves the camera out of the water. The view turns about a pivot
 * `pivot` cm in front of the camera, so the camera never travels more than twice that.
 */
export const INSIDE_LOOK = {
  pivot: 0.35,
  minFov: 28,
  maxFov: 75,
  /** Keeps the view this far (radians) from straight up and straight down. */
  polarMargin: 0.3,
  /** Lens change per wheel unit, as an exponent. */
  wheelRate: 0.0012,
} as const

/** The point the Inside view turns about: just in front of the camera, toward its target. */
export function insidePivot(pose: ReadonlyCameraPose): Vec3 {
  const dx = pose.target[0] - pose.position[0]
  const dy = pose.target[1] - pose.position[1]
  const dz = pose.target[2] - pose.position[2]
  const k = INSIDE_LOOK.pivot / (Math.hypot(dx, dy, dz) || 1)
  return [pose.position[0] + dx * k, pose.position[1] + dy * k, pose.position[2] + dz * k]
}

/** The Inside view's lens after a wheel movement: wheel up narrows it, within limits. */
export function zoomFov(fov: number, wheelDeltaY: number): number {
  const zoomed = fov * Math.exp(wheelDeltaY * INSIDE_LOOK.wheelRate)
  return Math.min(INSIDE_LOOK.maxFov, Math.max(INSIDE_LOOK.minFov, zoomed))
}

/** How far the Inside camera keeps from the glass, and the heights it stays between. */
const INSIDE_BOUNDS = { glassMargin: 2, minY: 6, maxY: 31 } as const

/** The nearest point that is in the water, clear of the glass, the substrate and the surface. */
export function clampInsideWater(p: readonly [number, number, number]): Vec3 {
  const { glassMargin, minY, maxY } = INSIDE_BOUNDS
  return [
    Math.min(INNER.xMax - glassMargin, Math.max(INNER.xMin + glassMargin, p[0])),
    Math.min(maxY, Math.max(minY, p[1])),
    Math.min(INNER.zMax - glassMargin, Math.max(INNER.zMin + glassMargin, p[2])),
  ]
}

/** True when a point is in the water: between the glass, above the base pane, below the surface. */
export function isUnderwater(p: readonly [number, number, number]): boolean {
  return (
    p[0] > INNER.xMin &&
    p[0] < INNER.xMax &&
    p[2] > INNER.zMin &&
    p[2] < INNER.zMax &&
    p[1] > TANK.glass &&
    p[1] < TANK.waterTop
  )
}

/** The view starts to lose the light bar at this downward tilt, and has lost it by the next. */
const OVERHEAD = { from: 0.8, to: 0.94 } as const

/**
 * How visible the things that hang over the tank are (the light bar and the feeder):
 * 1 normally, 0 looking straight down from above them, so the Top view shows the whole
 * scape. `downness` is how far the view points down: 0 level, 1 straight down.
 */
export function overheadFadeFor(cameraY: number, downness: number): number {
  if (cameraY <= TANK.outer.h + LIGHT.heightAboveRim) return 1
  const x = Math.min(1, Math.max(0, (downness - OVERHEAD.from) / (OVERHEAD.to - OVERHEAD.from)))
  return 1 - x * x * (3 - 2 * x)
}

/** How long a move between presets takes. */
export const TRANSITION_MS = 900

/**
 * The largest polar angle (measured from straight up) that keeps the camera at or above
 * `ORBIT_LIMITS.minY` when it orbits `distance` away from a target at height `targetY`.
 */
export function maxPolarAngle(targetY: number, distance: number): number {
  const cos = (ORBIT_LIMITS.minY - targetY) / distance
  return Math.acos(Math.min(1, Math.max(-1, cos)))
}

function copyPose(pose: ReadonlyCameraPose): CameraPose {
  return { position: [...pose.position], target: [...pose.target], fov: pose.fov }
}

function mix(a: number, b: number, s: number): number {
  return a + (b - a) * s
}

function easeInOutCubic(x: number): number {
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2
}

interface Orbit {
  radius: number
  /** Polar angle from +y. */
  phi: number
  /** Azimuth around +y, 0 toward +z. */
  theta: number
}

function orbitOf(pose: ReadonlyCameraPose): Orbit {
  const x = pose.position[0] - pose.target[0]
  const y = pose.position[1] - pose.target[1]
  const z = pose.position[2] - pose.target[2]
  const radius = Math.hypot(x, y, z)
  return {
    radius,
    phi: radius === 0 ? 0 : Math.acos(Math.min(1, Math.max(-1, y / radius))),
    theta: Math.atan2(x, z),
  }
}

/**
 * A pose part-way from `a` to `b`. The target moves in a straight line while the camera
 * swings around it (radius and both angles are blended, the azimuth the short way round),
 * so a move from behind the tank goes around it instead of through it.
 */
function mixPose(a: ReadonlyCameraPose, b: ReadonlyCameraPose, s: number): CameraPose {
  const from = orbitOf(a)
  const to = orbitOf(b)
  let turn = (to.theta - from.theta) % (2 * Math.PI)
  if (turn > Math.PI) turn -= 2 * Math.PI
  if (turn < -Math.PI) turn += 2 * Math.PI

  const radius = mix(from.radius, to.radius, s)
  const phi = mix(from.phi, to.phi, s)
  const theta = from.theta + turn * s
  const target: Vec3 = [
    mix(a.target[0], b.target[0], s),
    mix(a.target[1], b.target[1], s),
    mix(a.target[2], b.target[2], s),
  ]
  const ring = radius * Math.sin(phi)
  return {
    position: [
      target[0] + ring * Math.sin(theta),
      target[1] + radius * Math.cos(phi),
      target[2] + ring * Math.cos(theta),
    ],
    target,
    fov: mix(a.fov, b.fov, s),
  }
}

/**
 * The eased move to a camera preset. Time is passed in, so the same calls always give
 * the same poses. A request made mid-move starts from the pose in flight, so rapid
 * clicks never jump and always end on the last preset asked for.
 */
export class CameraTransition {
  private from: CameraPose
  private to: CameraPose
  private startMs = Number.NEGATIVE_INFINITY

  constructor(initial: CameraPreset = '3q') {
    this.from = copyPose(CAMERA_PRESETS[initial])
    this.to = copyPose(CAMERA_PRESETS[initial])
  }

  /**
   * Starts a move to `to`. It begins at `from` when given (the live camera, after the
   * viewer has orbited freely), otherwise at wherever this transition is at `nowMs`.
   */
  request(to: CameraPreset, nowMs: number, from?: ReadonlyCameraPose): void {
    this.from = from ? copyPose(from) : this.poseAt(nowMs)
    this.to = copyPose(CAMERA_PRESETS[to])
    this.startMs = nowMs
  }

  /** The pose at `nowMs`. `done` is true once the camera rests exactly on the preset. */
  sample(nowMs: number): CameraPose & { done: boolean } {
    return { ...this.poseAt(nowMs), done: this.progress(nowMs) >= 1 }
  }

  private progress(nowMs: number): number {
    return Math.min(1, Math.max(0, (nowMs - this.startMs) / TRANSITION_MS))
  }

  private poseAt(nowMs: number): CameraPose {
    const progress = this.progress(nowMs)
    // At rest, return the preset itself: blending would leave rounding error in it.
    if (progress >= 1) return copyPose(this.to)
    return mixPose(this.from, this.to, easeInOutCubic(progress))
  }
}
