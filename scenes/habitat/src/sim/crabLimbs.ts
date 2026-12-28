import { Euler, Quaternion, Vector3 } from 'three'
import { POOLS, corkWallZ, poolRadius, poolRim, sandTop } from '../data/crabitat'
import { crabSurface, type CrabPose } from './crabs'

export const CRAB_SCALE = [0.96, 1.04, 1.10, 0.84] as const
export const LEG_RADII = [0.173, 0.136, 0.088] as const
const wallRotation = new Quaternion()
const undoWallRotation = new Quaternion()
const wallEuler = new Euler()
const wallPoint = new Vector3()
const hips = [[-0.55, 0.79, 0.44], [-0.56, 0.82, 0.07], [0.55, 0.79, 0.44], [0.56, 0.82, 0.07]] as const
export const LEG_COUNT = hips.length

export function createCrabLegs() {
  return hips.map(() => ({ hip: new Vector3(), knee: new Vector3(), ankle: new Vector3(), foot: new Vector3() }))
}

export function crabMotion(id: number, seconds: number, pose: CrabPose) {
  const gait = seconds * (5.9 + id * 0.68)
  const startled = id === 3 ? 0.78 : Math.max(0, Math.cos((seconds + id * 17) * 0.031)) ** 190
  const dipping = pose.action === 'dip' ? pose.actionWeight : 0
  return { gait, startled, dipping }
}

function floorAt(pose: CrabPose, x: number, z: number) {
  for (const pool of POOLS) {
    const radius = poolRadius(pool, x, z)
    // A stepping leg clears the entire lip. A foot inside the bowl follows the ramp.
    if (radius >= 0.79 && radius <= 1.13) return Math.max(sandTop(x, z), poolRim(pool) + 0.36)
    if (radius < 0.79) return crabSurface(pool.id, x, z)
  }
  return pose.surface === 'wall' ? pose.y : crabSurface(pose.surface, x, z)
}

export function solveCrabLegs(
  legs: ReturnType<typeof createCrabLegs>, id: number, seconds: number, pose: CrabPose,
) {
  const size = CRAB_SCALE[id]!
  const { gait, startled, dipping } = crabMotion(id, seconds, pose)
  const cos = Math.cos(pose.yaw)
  const sin = Math.sin(pose.yaw)
  const upright = Math.abs(pose.pitch) > 1.25
  const narrow = pose.surface === 'salt' || pose.surface === 'fresh' ? 0.82 : 1
  const nearWall = pose.z < -17.1 && id !== 3
  if (nearWall) {
    wallRotation.setFromEuler(wallEuler.set(pose.pitch, pose.yaw, 0, 'YXZ'))
    undoWallRotation.copy(wallRotation).invert()
  }
  function clearWall(joint: Vector3, radius: number) {
    wallPoint.copy(joint).applyQuaternion(wallRotation).multiplyScalar(size)
    const x = pose.x + wallPoint.x
    const y = pose.y + 0.04 + wallPoint.y
    const surfaceZ = Math.max(corkWallZ(x, y), corkWallZ(x - 0.24, y), corkWallZ(x + 0.24, y),
      corkWallZ(x, y - 0.24), corkWallZ(x, y + 0.24))
    const clearance = surfaceZ + radius * size + 0.23 - pose.z
    if (wallPoint.z < clearance) {
      wallPoint.z = clearance
      joint.copy(wallPoint).multiplyScalar(1 / size).applyQuaternion(undoWallRotation)
    }
  }
  hips.forEach(([hx, hy, hz], i) => {
    const side = i < 2 ? -1 : 1
    const row = i % 2
    const phase = gait + (row + (side > 0 ? 1 : 0)) * Math.PI
    const kick = Math.cos(phase) * 0.32 * pose.moving
    const lift = Math.max(0, Math.sin(phase)) * 0.24 * pose.moving
    const tx = side * (row ? 1.22 : 1.42) * (1 - 0.57 * startled) * narrow
    const tz = (row ? -0.38 : 1.02) + kick - 0.54 * startled
    const x = pose.x + size * (tx * cos + tz * sin)
    const z = pose.z + size * (tz * cos - tx * sin)
    const contact = upright ? corkWallZ(x, pose.y + tz * size) - pose.z + 0.08
      : floorAt(pose, x, z) - pose.y
    const floor = id === 3 ? 0.13 : contact / size
    const { hip, knee, ankle, foot } = legs[i]!
    hip.set(hx, hy, hz - 0.39 * startled)
    knee.set(side * (0.91 - 0.15 * startled) * narrow, 1.06 - dipping * 0.18 + Math.max(0, floor * 0.35),
      hz + 0.1 + kick * 0.4)
    ankle.set(tx * 1.03, 0.39 + lift + (floor > 0 ? floor : floor * 0.72), tz - 0.19)
    foot.set(tx, 0.105 + lift + floor, tz)
    if (nearWall) {
      clearWall(hip, LEG_RADII[0])
      clearWall(knee, LEG_RADII[1])
      clearWall(ankle, LEG_RADII[1])
      clearWall(foot, LEG_RADII[2])
    }
  })
}

export const PINCERS = [
  { position: [0.52, 0.71, 0.91], scale: 0.88 },
  { position: [-0.54, 0.63, 0.98], scale: 0.49 },
] as const

export function pincerMotion(id: number, seconds: number, pose: CrabPose) {
  const { startled, dipping } = crabMotion(id, seconds, pose)
  const reaching = pose.actionWeight * Number(pose.action === 'feed' || pose.action === 'inspect')
  const transition = Math.min(1, Math.max(0, (-pose.z - 17.8) / 2.2))
    * Math.cos(pose.pitch) ** 2
  return {
    retract: -0.65 * startled - 0.86 * transition,
    bow: -0.18 * dipping,
    pitch: -0.16 - 0.58 * reaching * (0.5 + 0.5 * Math.sin(seconds * 4.2)) + dipping * 0.37,
    yaw: 0.22 - 0.67 * startled,
  }
}
