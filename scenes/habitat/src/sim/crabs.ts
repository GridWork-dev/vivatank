import { INNER, SCHEDULE_HOURS } from '../data/build'
import { BACK_CORK, CORK_LEDGE, DECOR, POOLS, RAMP, corkWallZ, poolRim, rampHeight, sandTop, type Pool } from '../data/crabitat'
import { wrapHours } from '../render/timeOfDay'

type Action = 'inspect' | 'feed' | 'dip' | 'hide' | 'walk'
type Footing = 'sand' | 'cork' | 'ledge' | 'salt' | 'fresh' | 'wall' | 'cork-ledge'
type Stop = readonly [x: number, z: number, hold: number, surface?: Footing, action?: Action, height?: number]
const SALT: readonly Stop[] = [
  [-23, 6, 4], [-19, 1, 9], [-21, -6.2, 17, 'sand', 'inspect'], [-24.0, -3.7, 5],
  [-24.8, -11.9, 4], [-24.4, -14.2, 3], [-27, -13.05, 3, 'salt'], [-28.95, -13.05, 27, 'salt', 'dip'],
  [-27, -13.05, 2, 'salt'], [-24.4, -14.2, 2], [-23.7, -6, 6], [-16, 3.8, 8], [-19, 10.4, 9],
]
const FORAGE: readonly Stop[] = [
  [15, 15, 10, 'sand', 'hide'], [6.8, 15, 3], [5, 10, 2],
  [-2.6, 8.9, 28, 'sand', 'feed'], [-4.5, 6.5, 6], [-4.4, 1.8, 6],
  [-0.8, -2.9, 11], [0, -5.8, 16], [0.6, -14, 3], [1.4, -18.4, 3],
  [2.25, -19.45, 1, 'wall', 'walk', 20.4],
  [2.55, -19.45, 1, 'wall', 'walk', 23.1],
  [3.5, -19.5, 2, 'wall', 'walk', 24.65],
  [5.5, -18.5, 3, 'cork-ledge'], [13.8, -18.6, 15, 'cork-ledge'],
  [5.5, -18.5, 3, 'cork-ledge'], [3.5, -19.5, 2, 'wall', 'walk', 24.65],
  [2.55, -19.45, 1, 'wall', 'walk', 23.1], [2.25, -19.45, 1, 'wall', 'walk', 20.4],
  [1.4, -18.4, 2], [0.6, -14, 3], [0, -3.8, 6], [-0.9, 1.3, 6], [-0.5, 7.1, 3],
  [-3, 8.4, 10, 'sand', 'feed'], [2, 8.6, 3], [6.8, 13.5, 3],
]
const CLIMB: readonly Stop[] = [
  [36.1, 13.25, 9, 'sand', 'hide'], [36.1, 16.2, 1], [36, 21.8, 2], [42, 21.7, 5], [42, 9, 1],
  [41.5, -4.2, 2], [24.1, -6, 4], [23.4, -14.2, 1],
  [26, -14.2, 1, 'fresh'], [28.1, -14.2, 10, 'fresh', 'dip'], [26, -14.2, 1, 'fresh'], [23.8, -14.2, 2],
  [24.1, -6, 2], [41.5, -4.2, 2], [42, 9, 1], [42, 21.8, 2], [6.5, 21.8, 3], [3.9, 16, 2], [4.5, 7.9, 2], [7.5, 4.7, 2],
  [12.3, 4.3, 2, 'cork'], [20.8, 2.0, 23, 'cork'], [26.5, 1.5, 4, 'cork'],
  [33.1, -0.6, 16, 'ledge'], [26.5, 1.5, 2, 'cork'], [21, 2.6, 1, 'cork'],
  [10, 4.0, 2, 'cork'], [7.4, 4.6, 2], [4.5, 8, 3], [4.2, 16.7, 3], [6.5, 21.8, 1], [36, 21.8, 2], [36.1, 16.2, 1],
]

function smooth(x: number) {
  const u = Math.min(1, Math.max(0, x))
  return u * u * (3 - 2 * u)
}

export function outdoorWeight(hours: number) {
  const h = wrapHours(hours)
  const { dawn, on, sunset, off } = SCHEDULE_HOURS
  return 1 - smooth((h - dawn) / (on - dawn)) * (1 - smooth((h - sunset) / (off - sunset)))
}

export function crabSurface(surface: Footing, x: number, z: number): number {
  if (surface === 'cork-ledge') return CORK_LEDGE.y + 0.06
  if (surface === 'cork') return rampHeight(x) + 0.25
  if (surface === 'ledge') return RAMP.top + 0.12
  if (surface === 'salt' || surface === 'fresh') {
    const pool = surface === 'salt' ? POOLS[0] : POOLS[1]
    const descent = pool.id === 'salt' ? 0.35 : 0.65
    return poolRim(pool) - 0.35 - Math.max(0, 5.8 - Math.abs(x - pool.x)) * descent
  }
  return sandTop(x, z)
}

function floorAt(stop: Stop) {
  return stop[5] ?? crabSurface(stop[3] ?? 'sand', stop[0], stop[1])
}

function itinerary(stops: readonly Stop[], speed: number) {
  let total = 0
  const segments = stops.map((a, i) => {
    const b = stops[(i + 1) % stops.length]!
    const prev = stops[(i + stops.length - 1) % stops.length]!
    const duration = Math.hypot(a[0] - b[0], a[1] - b[1], floorAt(a) - floorAt(b)) / speed
    const segment = { a, b, prev, start: total, duration, yaw: Math.atan2(b[0] - a[0], b[1] - a[1]) }
    total += duration + a[2]
    return segment
  })
  return { segments, total }
}
const routes = [SALT, FORAGE, CLIMB].map((stops, i) => itinerary(stops, 0.63 + i * 0.065))

const nightStops = [7, 3, CLIMB.findIndex(([x]) => x === 20.8)]
const nightPhases = routes.map((route, i) => {
  const { start, a } = route.segments[nightStops[i]!]!
  return Math.acos(1 - 2 * (start + a[2] * 0.34) / route.total) / (2 * Math.PI)
})

function mix(a: number, b: number, u: number) { return a + (b - a) * u }
function angle(a: number, b: number, u: number) {
  return a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * u
}

export function crabPose(index: number, seconds: number, hours: number) {
  const weight = outdoorWeight(hours)
  const route = routes[index]!
  // Reversible excursions. At daylight the two shelter residents rest at phase zero;
  // the west explorer still walks the first section of its route. During transitions
  // the reachable distance changes continuously along the same walking surfaces.
  const cycle = route.total * 2.87
  const offset = nightPhases[index]!
  const wave = (1 - Math.cos((seconds / cycle + offset) * 2 * Math.PI)) * 0.5
  const daytime = index === 0 ? route.segments[1]!.start + 1 : 0
  const t = wave * mix(daytime, route.total - 0.00001, weight)
  let segment = route.segments.length - 1
  while (route.segments[segment]!.start > t) segment--
  const { a, b, prev, duration, start, yaw } = route.segments[segment]!
  const hold = a[2]
  const elapsed = t - start
  const progress = smooth((elapsed - hold) / duration)
  const x = mix(a[0], b[0], progress)
  const groundZ = mix(a[1], b[1], progress)
  const from = a[3] ?? 'sand'
  const to = b[3] ?? 'sand'
  const surface = from === to || progress < 0.5 ? from : to
  const wall = mix(Number(from === 'wall'), Number(to === 'wall'), progress)
  const y = from === to && from !== 'wall' ? crabSurface(surface, x, groundZ)
    : mix(a[5] ?? crabSurface(from, x, groundZ), b[5] ?? crabSurface(to, x, groundZ), progress)
  const z = mix(groundZ, corkWallZ(x, Math.min(y, BACK_CORK.maxClimb)) + 0.62, wall)
  const action = elapsed < hold ? (a[4] ?? 'walk') : 'walk'
  const actionWeight = smooth(elapsed / 1.3) * smooth((hold - elapsed) / 1.3)
  const previousYaw = Math.atan2(a[0] - prev[0], a[1] - prev[1])
  const targetYaw = action === 'inspect' ? Math.atan2(-22 - x, -10 - z)
    : action === 'feed' ? Math.atan2(DECOR.food[0] - x, DECOR.food[1] - z) - 0.39
    : action === 'dip' ? 0.37 : previousYaw
  const facing = elapsed < hold
    ? angle(angle(previousYaw, targetYaw, actionWeight), yaw, smooth((elapsed - hold + 2) / 2)) : yaw
  const moving = elapsed >= hold ? Math.max(0, Math.sin(Math.PI * ((elapsed - hold) / duration))) ** 0.47 : 0
  return { x, y, z, yaw: angle(facing, Math.PI, smooth(wall * 1.45)), pitch: -Math.PI / 2 * wall, moving, action, actionWeight, surface }
}

export type CrabPose = ReturnType<typeof crabPose>

export function poolContact(pool: Pool, seconds: number, hours: number) {
  const pose = crabPose(pool.id === 'salt' ? 0 : 2, seconds, hours)
  return pose.action === 'dip' && pose.surface === pool.id ? pose.actionWeight : 0
}

export function insideCrabBounds(x: number, z: number) {
  return x > INNER.xMin + 1.8 && x < INNER.xMax - 1.8 && z > INNER.zMin + 1.8 && z < INNER.zMax - 1.8
}
