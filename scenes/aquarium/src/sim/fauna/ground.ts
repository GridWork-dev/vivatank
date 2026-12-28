// The creatures that live on the bottom: kuhli loaches and Amano shrimp.
//
// Both keep to routes worked out once from the habitat: places where there is room for
// them, joined by straight runs that are clear all the way. A loach lies up against a
// stone by day, mostly dug into the substrate, and at night works its way round a loop
// of open sand. A shrimp picks over a handful of perches on the stones, the wood and the
// ground, walking or swimming a short way between them.

import { createRng } from '../../../../../src/shared/lib/rng'
import { INNER } from '../../data/build'
import { CAMERA_PRESETS } from '../../scene/camera/presets'
import { substrateTop } from '../../scene/substrate/heightfield'
import type { ObstacleField } from '../obstacles'
import { SwimFloor, canopyFor } from './habitat'
import { clamp, mix, seedOf, smootherstep, smoothstep, wrap } from './paths'

/** Sizes in cm. `reach` is how far from its centre a creature needs clear to move about. */
export const KUHLI = { radius: 0.42, reach: 1.0, halfLength: 4.5 }
export const AMANO = { stand: 0.88, reach: 1.3 }

/**
 * A loach lying still rides this much above the substrate (cm), at least, and more where
 * the ground rises across the width of its body, up to `REST_LIFT_MAX`. Nothing may stand
 * more than `REST_SLACK` above the substrate in the cells to either side of it.
 */
const REST_LIFT = 0.1
const REST_LIFT_MAX = 0.4
const REST_SLACK = 0.1

/** Bottom-dwellers keep this far, sideways, from the Inside camera (cm). */
const EYE_ROOM = 4

/** The room a shrimp keeps from leaves: under and over its body's middle, and to the side (cm). */
const LEAF_ROOM = { below: 1.2, above: 1.4, beside: 1.6 }

/**
 * How far one loach's loop keeps from another's, cm: tried in turn, widest first. 5.5 is
 * half a body past the end of a run plus a body's thickness, so two loaches on such
 * loops can't touch. 0 is no rule at all.
 */
const LOOP_GAPS = [5.5, 4, 2.5, 1, 0]

/** The steepest either climbs: cm up per cm along. */
const SLOPE = 2.5

interface Stop {
  x: number
  z: number
}

/** One leg of a route: wait at `from`, turning to face the way ahead, then go to `to`. */
interface Leg {
  from: Stop
  to: Stop
  heading: number
  wait: number
  travel: number
  /** How high the creature lifts off the bottom mid-way, in cm. */
  hop: number
  startsAt: number
}

interface Route {
  legs: Leg[]
  length: number
  offset: number
}

/** Where a ground creature is on its route. */
interface GroundPose {
  x: number
  z: number
  yaw: number
  /** Height above the walking surface. */
  lift: number
}

function headingOf(from: Stop, to: Stop): number {
  // Yaw turns the body's +x (its head) about the vertical: toward +x at 0, toward -z at a quarter turn.
  return Math.atan2(-(to.z - from.z), to.x - from.x)
}

function turnToward(from: number, to: number, s: number): number {
  const delta = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  return from + delta * s
}

/**
 * A heading part-way between two that both keep changing. The two are blended as
 * directions, not as angles, so the result never jumps when one of them swings past
 * the other's opposite. The small sideways nudge keeps the blend from ever cancelling out.
 */
function blendHeading(from: number, to: number, s: number): number {
  if (s <= 0) return from
  if (s >= 1) return to
  const nudge = 0.25 * s * (1 - s)
  const x = (1 - s) * Math.cos(from) + s * Math.cos(to) - nudge * Math.sin(from)
  const z = (1 - s) * Math.sin(from) + s * Math.sin(to) + nudge * Math.cos(from)
  return Math.atan2(z, x)
}

function routeOf(stops: Stop[], timing: (distance: number, leg: number) => Omit<Leg, 'from' | 'to' | 'heading' | 'startsAt'>, offset: number): Route {
  const legs: Leg[] = []
  let clock = 0
  stops.forEach((from, i) => {
    const to = stops[(i + 1) % stops.length]!
    const leg = { from, to, heading: headingOf(from, to), startsAt: clock, ...timing(Math.hypot(to.x - from.x, to.z - from.z), i) }
    clock += leg.wait + leg.travel
    legs.push(leg)
  })
  return { legs, length: clock, offset }
}

function poseOn(route: Route, t: number): GroundPose {
  const at = wrap(t + route.offset, route.length)
  let index = route.legs.length - 1
  for (let i = 0; i < route.legs.length; i++) {
    if (at < route.legs[i]!.startsAt + route.legs[i]!.wait + route.legs[i]!.travel) {
      index = i
      break
    }
  }
  const leg = route.legs[index]!
  const before = route.legs[(index + route.legs.length - 1) % route.legs.length]!
  const into = at - leg.startsAt
  if (into < leg.wait) {
    // Waiting: turn from the way it came to the way it will go, in the last part of the wait.
    const turned = smoothstep((into / leg.wait - 0.55) / 0.45)
    return { x: leg.from.x, z: leg.from.z, yaw: turnToward(before.heading, leg.heading, turned), lift: 0 }
  }
  const s = smootherstep((into - leg.wait) / leg.travel)
  return {
    x: mix(leg.from.x, leg.to.x, s),
    z: mix(leg.from.z, leg.to.z, s),
    yaw: leg.heading,
    lift: leg.hop * Math.sin(Math.PI * s),
  }
}

/** Everything about the bottom-dwellers that is worked out once from a habitat. */
interface Ground {
  kuhliFloor: SwimFloor
  amanoFloor: SwimFloor
  kuhli: { rest: Stop & { yaw: number; lift: number }; route: Route }[]
  amano: Route[]
}

const cache = new WeakMap<ObstacleField, Ground>()

export function groundOf(field: ObstacleField, kuhlis: number, amanos: number): Ground {
  let ground = cache.get(field)
  if (!ground) {
    ground = buildGround(field, kuhlis, amanos)
    cache.set(field, ground)
  }
  return ground
}

function buildGround(field: ObstacleField, kuhlis: number, amanos: number): Ground {
  const kuhliFloor = new SwimFloor(field, KUHLI.reach, SLOPE)
  const cellOf = (x: number, z: number) => ({
    col: Math.min(field.cols - 1, Math.max(0, Math.floor((x - INNER.xMin) / field.cellCm))),
    row: Math.min(field.rows - 1, Math.max(0, Math.floor((z - INNER.zMin) / field.cellCm))),
  })
  const amanoFloor = new SwimFloor(field, AMANO.reach, SLOPE)
  // Room for a loach to stop and turn: nothing standing within most of its length.
  const turningRoom = new SwimFloor(field, 3, SLOPE)

  // Nothing on the bottom stops or passes right under the Inside camera.
  const [eyeX, , eyeZ] = CAMERA_PRESETS.inside.position
  const nearEye = (x: number, z: number) => Math.hypot(x - eyeX, z - eyeZ) < EYE_ROOM
  const bare = (floor: SwimFloor, x: number, z: number, slack: number) =>
    !nearEye(x, z) && floor.at(x, z) - substrateTop(x, z) <= slack
  /** True when a loach can go straight from a to b along the bottom. */
  const clearRun = (a: Stop, b: Stop) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)
    for (let i = 0; i <= steps; i++) {
      const s = i / steps
      if (!bare(kuhliFloor, mix(a.x, b.x, s), mix(a.z, b.z, s), 0.4)) return false
    }
    return true
  }

  // --- Kuhli loaches -------------------------------------------------------------------
  const open: Stop[] = []
  for (let x = INNER.xMin + 6; x <= INNER.xMax - 6; x += 1.5) {
    for (let z = INNER.zMin + 6; z <= INNER.zMax - 6; z += 1.5) {
      // The slack allows for the slope of the sand and soil across a loach's length.
      if (bare(turningRoom, x, z, 0.7)) open.push({ x, z })
    }
  }
  /** Distance and direction to the nearest thing standing 3 cm or more above the substrate. */
  const nearestStone = (p: Stop) => {
    let best = { distance: Infinity, dx: 1, dz: 0 }
    for (let dx = -12; dx <= 12; dx += 1) {
      for (let dz = -12; dz <= 12; dz += 1) {
        const x = p.x + dx
        const z = p.z + dz
        if (x < INNER.xMin || x > INNER.xMax || z < INNER.zMin || z > INNER.zMax) continue
        const distance = Math.hypot(dx, dz)
        if (distance < best.distance && field.topAt(x, z) - substrateTop(x, z) > 3) {
          best = { distance, dx, dz }
        }
      }
    }
    return best
  }

  // Resting places: tucked against the foot of a stone, lying along it, and well apart from each other. Closeness comes first: a
  // spot right at the foot of a stone beats any in open sand, and a little behind the
  // stone, in its shadow as seen from the front, beats one beside it. A loach lying still
  // rests on the substrate under it, so it can lie right against a stone: all a place
  // needs is a strip the length of the loach with no stone against its width and no leaf.
  // Worked out once for every cell of the raster: can a loach lie with its middle in it?
  // It lies a little above the substrate there, no more than `REST_LIFT_MAX`, so the cell may
  // stand that much above the substrate wherever in it the loach lies; the
  // cells to either side, where its body lies, must be bare ground; and no leaf may be near.
  const leafy = canopyFor(field)
  const lieGrid = new Uint8Array(field.cols * field.rows)
  for (let row = 0; row < field.rows; row++) {
    for (let col = 0; col < field.cols; col++) {
      const cx = field.xOf(col)
      const cz = field.zOf(row)
      const ground = substrateTop(cx, cz)
      // The lowest the substrate is anywhere in the cell: where a loach could lie in it.
      const half = field.cellCm / 2
      const lowest = Math.min(
        ground,
        substrateTop(cx - half, cz - half),
        substrateTop(cx + half, cz - half),
        substrateTop(cx - half, cz + half),
        substrateTop(cx + half, cz + half),
      )
      let ok = field.cellTop(col, row) <= lowest + REST_LIFT_MAX + 0.02
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const c = col + dc
        const r = row + dr
        if (!ok) break
        if (c < 0 || c >= field.cols || r < 0 || r >= field.rows) ok = false
        else ok = field.cellTop(c, r) - substrateTop(field.xOf(c), field.zOf(r)) <= REST_SLACK
      }
      if (ok && leafy?.near(field.xOf(col), field.zOf(row), ground - 0.3, ground + 1.6, 1.1)) ok = false
      lieGrid[row * field.cols + col] = ok ? 1 : 0
    }
  }
  /** True when a loach lying with its middle at (x, z) has bare substrate under and beside it, and no leaf near. */
  const roomToLie = (x: number, z: number) => {
    const { col, row } = cellOf(x, z)
    return !nearEye(x, z) && lieGrid[row * field.cols + col] === 1
  }
  const candidates: { stop: Stop & { yaw: number; lift: number }; score: number }[] = []
  for (let x = INNER.xMin + 6; x <= INNER.xMax - 6; x += 1) {
    for (let z = INNER.zMin + 6; z <= INNER.zMax - 6; z += 1) {
      const stone = nearestStone({ x, z })
      if (stone.distance < 0.6 || stone.distance > 6) continue
      // Along the stone's foot, not pointing at it.
      const yaw = Math.atan2(-stone.dx, -stone.dz)
      const along = { x: Math.cos(yaw), z: -Math.sin(yaw) }
      // Every tenth of a centimetre: its creep when it peeks takes it along the strip, and
      // every spot of that, every cell it passes through, must be one it can lie in.
      const strip = Array.from({ length: 106 }, (_, k) => -4.5 + k * 0.1).every((d) =>
        roomToLie(x + along.x * d, z + along.z * d),
      )
      if (!strip) continue
      // It lies as high above the substrate as the highest cell its creep takes it into
      // needs, so that it is never in the ground there: the same all along its strip.
      let lift = REST_LIFT
      for (let d = 0; d <= 1.55; d += 0.05) {
        const px = x + along.x * d
        const pz = z + along.z * d
        // The cells either side of an edge it is on to within a hair.
        for (const [ex, ez] of [[-0.01, -0.01], [0.01, -0.01], [-0.01, 0.01], [0.01, 0.01]] as const) {
          const { col, row } = cellOf(px + ex, pz + ez)
          // A margin for the slope of the ground between one sample and the next.
          lift = Math.max(lift, field.cellTop(col, row) - 0.03 - substrateTop(px, pz) + 0.06)
        }
      }
      if (lift > REST_LIFT_MAX) continue
      const behind = Math.max(0, Math.min(stone.dz, 6))
      candidates.push({ stop: { x, z, yaw, lift }, score: stone.distance - 0.3 * behind })
    }
  }
  candidates.sort((a, b) => a.score - b.score)

  /** The highest a loach would be lifted going straight from a to b: over a stone, say. */
  const liftedTo = (a: Stop, b: Stop) => {
    let highest = -Infinity
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)
    for (let i = 0; i <= steps; i++) {
      const s = i / steps
      highest = Math.max(highest, kuhliFloor.at(mix(a.x, b.x, s), mix(a.z, b.z, s)))
    }
    return highest
  }

  /** True when a loach can lie, or lie down again, anywhere on the straight way from a to b. */
  const bareWay = (a: Stop, b: Stop) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)
    for (let i = 0; i <= steps; i++) {
      if (!roomToLie(mix(a.x, b.x, i / steps), mix(a.z, b.z, i / steps))) return false
    }
    return true
  }
  /**
   * A loop of open ground for a loach that rests at `rest` to roam at night: a few stops
   * with a clear run from each to the next and from the last back to the first. The
   * resting place is not on the loop. Between the two, at dusk and at dawn, the loach
   * goes straight, so nothing as tall as the plants or the pipes may stand in between.
   */
  const loopNear = (rest: Stop, seed: number, others: Stop[][], gap: number): Stop[] => {
    // How near a run from a to b comes to any run of the loops other loaches already have.
    const clearOfOthers = (a: Stop, b: Stop) =>
      gap <= 0 ||
      others.every((loop) =>
        loop.every((from, i) => {
          const to = loop[(i + 1) % loop.length]!
          return (
            lineDistance({ ax: a.x, az: a.z, bx: b.x, bz: b.z }, { ax: from.x, az: from.z, bx: to.x, bz: to.z }) >= gap
          )
        }),
      )
    const rng = createRng(seed)
    const near = open.filter((stop) => {
      const d = Math.hypot(stop.x - rest.x, stop.z - rest.z)
      return d > 4 && d < 30 && liftedTo(rest, stop) < 26
    })
    const stops: Stop[] = []
    for (let attempt = 0; attempt < 600 && stops.length < 6 && near.length > 0; attempt++) {
      const next = near[Math.floor(rng() * near.length)]!
      // Every stop is in plain sight of the resting place, over bare ground: the way home
      // at dawn is a straight line, and it must not cross a stone.
      if (!bareWay(rest, next)) continue
      if (!clearOfOthers(next, next)) continue
      const last = stops[stops.length - 1]
      if (last) {
        const run = Math.hypot(next.x - last.x, next.z - last.z)
        if (run < 6 || run > 30 || !clearRun(last, next)) continue
        if (!clearOfOthers(last, next)) continue
        if (stops.some((s) => Math.hypot(s.x - next.x, s.z - next.z) < 5)) continue
        // Half-way along the run is in reach of the resting place too.
        const half = { x: (last.x + next.x) / 2, z: (last.z + next.z) / 2 }
        if (liftedTo(rest, half) >= 26) continue
      }
      stops.push(next)
    }
    // Drop stops from the end until the last one leads back to the first.
    const closes = () =>
      clearRun(stops[stops.length - 1]!, stops[0]!) && clearOfOthers(stops[stops.length - 1]!, stops[0]!)
    while (stops.length >= 3 && !closes()) stops.pop()
    return stops
  }

  /**
   * True when a loach on `stops`' route can go straight home to `rest` from wherever it is on
   * it, as it does at dawn, and its first leg out is bare too. From the foot of a stone
   * it must not have to cross the stone to get there.
   */
  const homeFromEverywhere = (rest: Stop, stops: Stop[]) => {
    for (let i = 0; i < stops.length; i++) {
      const from = stops[i]!
      const to = stops[(i + 1) % stops.length]!
      const legs = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / 1.5)
      for (let k = 0; k <= legs; k++) {
        if (!bareWay(rest, { x: mix(from.x, to.x, k / legs), z: mix(from.z, to.z, k / legs) })) return false
      }
    }
    return true
  }

  const kuhli: Ground['kuhli'] = []
  const loops: Stop[][] = []
  // Well apart if there is room; closer together if that is what it takes to fit them all.
  for (const apart of [7, 5.5, 4.5]) {
    for (const { stop: rest } of candidates) {
      if (kuhli.length >= kuhlis) break
      if (kuhli.some((k) => Math.hypot(k.rest.x - rest.x, k.rest.z - rest.z) < apart)) continue
      const index = kuhli.length
      // A loop of its own if the sand has room: clear of every other loach's loop by a
      // body's reach, so two loaches on their rounds never meet. Where it hasn't, the
      // loops come closer, and loaches that do meet lie one over the other (`kuhliPose`).
      let stops: Stop[] = []
      for (const gap of LOOP_GAPS) {
        const found = loopNear(rest, seedOf(71, index), loops, gap)
        // A resting place is only any use if there is somewhere to roam from it, a good
        // way round, and a way back that does not cross a stone.
        if (found.length < 3) continue
        if (Math.max(...found.flatMap((a) => found.map((b) => Math.hypot(a.x - b.x, a.z - b.z)))) < 12) continue
        if (!homeFromEverywhere(rest, found)) continue
        stops = found
        break
      }
      if (stops.length < 3) continue
      loops.push(stops)
      const rng = createRng(seedOf(72, index))
      kuhli.push({
        rest,
        route: routeOf(
          stops,
          (distance) => ({
            wait: 1.5 + 3.5 * rng(),
            travel: distance / (1.7 + 1.2 * rng()),
            hop: 0,
          }),
          rng() * 200,
        ),
      })
    }
  }
  if (kuhli.length < kuhlis) throw new Error(`room for only ${kuhli.length} of ${kuhlis} kuhlis`)

  // --- Amano shrimp --------------------------------------------------------------------
  const canopy = canopyFor(field)
  /** True when a shrimp with its body at height y over (x, z) would be among leaves. */
  const inLeaves = (x: number, z: number, y: number) =>
    canopy?.near(x, z, y - LEAF_ROOM.below, y + LEAF_ROOM.above, LEAF_ROOM.beside) ?? false
  // Perches: spots with nothing higher within a shrimp's reach, on a stone, the wood or
  // the ground, low enough to be well under the surface.
  const perches: (Stop & { raised: boolean })[] = []
  for (let x = INNER.xMin + 3; x <= INNER.xMax - 3; x += 1.25) {
    for (let z = INNER.zMin + 3; z <= INNER.zMax - 3; z += 1.25) {
      const top = field.topAt(x, z)
      if (top > 26 || nearEye(x, z) || amanoFloor.at(x, z) - top > 0.3) continue
      // Not where it would stand in a leaf.
      if (inLeaves(x, z, top + AMANO.stand)) continue
      perches.push({ x, z, raised: top - substrateTop(x, z) > 2.5 })
    }
  }
  /** Highest a shrimp gets going straight from a to b with a given hop. Infinite if the way passes the camera or a leaf. */
  const peak = (a: Stop, b: Stop, hop: number) => {
    let highest = -Infinity
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.5)
    for (let i = 0; i <= steps; i++) {
      const s = i / steps
      const x = mix(a.x, b.x, s)
      const z = mix(a.z, b.z, s)
      const y = amanoFloor.at(x, z) + AMANO.stand + hop * Math.sin(Math.PI * s)
      if (nearEye(x, z) || inLeaves(x, z, y)) return Infinity
      highest = Math.max(highest, y)
    }
    return highest
  }
  const hopFor = (distance: number) => (distance < 4 ? 0.25 : 0.8 + 0.14 * distance)

  /** A round of nearby perches for a shrimp whose home is `home`, starting and ending there. */
  const roundFrom = (home: Stop, seed: number): Stop[] => {
    const rng = createRng(seed)
    const near = perches.filter((p) => {
      const d = Math.hypot(p.x - home.x, p.z - home.z)
      return d > 2 && d < 11
    })
    const stops: Stop[] = [home]
    for (let attempt = 0; attempt < 400 && stops.length < 5 && near.length > 0; attempt++) {
      const next = near[Math.floor(rng() * near.length)]!
      const last = stops[stops.length - 1]!
      const run = Math.hypot(next.x - last.x, next.z - last.z)
      if (run < 2.2 || stops.some((s) => Math.hypot(s.x - next.x, s.z - next.z) < 2)) continue
      // Not over anything so tall that the swim would take it near the surface, and not through leaves.
      if (peak(last, next, hopFor(run)) > 29) continue
      stops.push(next)
    }
    // Drop stops from the end until the last one leads back home.
    const back = (from: Stop) => peak(from, home, hopFor(Math.hypot(from.x - home.x, from.z - home.z)))
    while (stops.length >= 2 && back(stops[stops.length - 1]!) > 29) stops.pop()
    return stops
  }

  // Homes, spread out: most on stones and wood, the rest on the ground. A perch is a
  // home only if there is a round to make from it.
  const amano: Route[] = []
  const homes: Stop[] = []
  const settle = (pool: typeof perches, count: number) => {
    const left = [...pool]
    for (let n = 0; n < count && left.length > 0; ) {
      let best = 0
      let bestScore = -Infinity
      left.forEach((candidate, i) => {
        const gap = Math.min(40, ...homes.map((h) => Math.hypot(h.x - candidate.x, h.z - candidate.z)))
        // Spread out, and a little toward the front where they can be seen.
        const score = gap + candidate.z * 0.05
        if (score > bestScore) {
          bestScore = score
          best = i
        }
      })
      const [home] = left.splice(best, 1)
      const index = amano.length
      const stops = roundFrom(home!, seedOf(83, index))
      if (stops.length < 2) continue
      const rng = createRng(seedOf(84, index))
      homes.push(home!)
      amano.push(
        routeOf(
          stops,
          (distance) => ({
            wait: 5 + 9 * rng(),
            travel: Math.max(1.6, distance / (distance < 4 ? 1.3 : 2.4)),
            hop: hopFor(distance),
          }),
          rng() * 300,
        ),
      )
      n++
    }
  }
  const onStone = Math.round(amanos * 0.6)
  settle(perches.filter((p) => p.raised), onStone)
  settle(perches.filter((p) => !p.raised), amanos - amano.length)
  if (amano.length < amanos) throw new Error(`perches for only ${amano.length} of ${amanos} shrimp`)

  return { kuhliFloor, amanoFloor, kuhli, amano }
}

/** By day two loaches at a time take turns to peek out: each turn lasts this long (seconds). */
const PEEK = { turn: 26, depth: 0.5, creep: 1.5 }

/**
 * A kuhli loach: where it is, how it is turned and how much of it is dug in.
 * `night` is how far the lights-out behaviour has taken over, 0 to 1.
 */
export function kuhliPose(ground: Ground, index: number, t: number, night: number) {
  const pose = kuhliAlone(ground, index, t, night)
  // Loaches share the sand and their ways cross. Where two bodies would meet, the one
  // with the higher number lies over the other, as loaches do, and a third over both.
  const heights: number[] = []
  const lines: Line[] = []
  const self = index % ground.kuhli.length
  for (let i = 0; i <= self; i++) {
    const other = i === self ? pose : kuhliAlone(ground, i, t, night)
    const line = lineOf(other)
    // A loach still under the substrate is not there to lie on, nor to be lifted.
    const there = smoothstep(other.presence / PILE.present)
    let lift = 0
    for (let j = 0; j < i; j++) {
      const rise = Math.max(0, heights[j]! + PILE.clear - other.y)
      lift = Math.max(lift, rise * nearness(line, lines[j]!))
    }
    heights.push(other.y + lift * there)
    lines.push({ ...line, weight: there })
  }
  // `lift` is how much of `y` is the lying-over: the body stays level as it rises.
  return { ...pose, y: heights[self]!, lift: heights[self]! - pose.y }
}

/** How one loach lies over another. All in cm. */
const PILE = {
  /** How far the upper one's middle is above the lower one's: a body's thickness and a hair. */
  clear: 2 * KUHLI.radius + 0.06,
  /** Bodies whose lines are closer than this, seen from above, are one over the other. */
  over: 2 * KUHLI.radius + 0.35,
  /**
   * Further apart than this the upper one is back on the sand. A long way, so it climbs
   * on and off gently however fast the two are closing.
   */
  free: 2 * KUHLI.radius + 4,
  /** A loach counts as there once this much of it has come out of the substrate. */
  present: 0.5,
}

/** A loach's body seen from above: a straight line through its middle, and how much it counts. */
interface Line {
  ax: number
  az: number
  bx: number
  bz: number
  weight?: number
}

function lineOf(pose: { x: number; z: number; yaw: number }): Line {
  const hx = Math.cos(pose.yaw) * KUHLI.halfLength
  const hz = -Math.sin(pose.yaw) * KUHLI.halfLength
  return { ax: pose.x - hx, az: pose.z - hz, bx: pose.x + hx, bz: pose.z + hz }
}

/** 1 where two bodies overlap seen from above, falling smoothly to 0 as they part. */
function nearness(a: Line, b: Line): number {
  const d = lineDistance(a, b)
  return smoothstep((PILE.free - d) / (PILE.free - PILE.over)) * (b.weight ?? 1)
}

/** The shortest distance between two segments in the plane. */
function lineDistance(a: Line, b: Line): number {
  const cross = (ux: number, uz: number, vx: number, vz: number) => ux * vz - uz * vx
  const side = (l: Line, x: number, z: number) => cross(l.bx - l.ax, l.bz - l.az, x - l.ax, z - l.az)
  if (side(a, b.ax, b.az) * side(a, b.bx, b.bz) < 0 && side(b, a.ax, a.az) * side(b, a.bx, a.bz) < 0) {
    return 0
  }
  const toLine = (l: Line, x: number, z: number) => {
    const dx = l.bx - l.ax
    const dz = l.bz - l.az
    const u = clamp(((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz || 1), 0, 1)
    return Math.hypot(x - (l.ax + dx * u), z - (l.az + dz * u))
  }
  return Math.min(toLine(a, b.ax, b.az), toLine(a, b.bx, b.bz), toLine(b, a.ax, a.az), toLine(b, a.bx, a.bz))
}

/** A loach as it would lie with no other loach about. */
function kuhliAlone(ground: Ground, index: number, t: number, night: number) {
  const { rest, route } = ground.kuhli[index % ground.kuhli.length]!
  const count = ground.kuhli.length

  // By day: dug in at its resting place. The loaches are in two groups; in each, one
  // at a time comes part-way out, creeps forward a little and settles back.
  const group = index % 2
  const members = Math.ceil(count / 2)
  const clock = t + group * (PEEK.turn / 2)
  const itsTurn = Math.floor(clock / PEEK.turn) % members === Math.floor(index / 2) % members
  const out = itsTurn ? Math.sin(Math.PI * wrap(clock, PEEK.turn) / PEEK.turn) ** 2 : 0
  const day = {
    x: rest.x + Math.cos(rest.yaw) * PEEK.creep * out,
    z: rest.z - Math.sin(rest.yaw) * PEEK.creep * out,
    yaw: rest.yaw + 0.12 * out * Math.sin(t * 0.9 + index),
    buried: 0.6 - PEEK.depth * out,
  }

  const blend = smoothstep(night)
  const roam = blend > 0 ? poseOn(route, t) : undefined
  // At dusk it first works itself out of the substrate, then sets off.
  const away = roam ? smoothstep((blend - 0.35) / 0.65) : 0
  const x = roam ? mix(day.x, roam.x, away) : day.x
  const z = roam ? mix(day.z, roam.z, away) : day.z
  const buried = day.buried * (1 - smoothstep(blend / 0.45))
  // By day a loach that is not peeking is tucked away out of sight. It comes into view
  // as it starts to peek, and all of them do as the lights go out.
  const presence = Math.max(smoothstep(out / 0.18), smoothstep(blend / 0.3))
  // Lying still it settles right onto the substrate; on the move it rides a little
  // higher, over the surface its whole length has to clear.
  const surface = mix(substrateTop(x, z) + rest.lift, ground.kuhliFloor.at(x, z), away)
  return {
    x,
    z,
    y: surface + KUHLI.radius * (1 - 2 * buried),
    yaw: roam ? blendHeading(day.yaw, roam.yaw, away) : day.yaw,
    buried,
    presence,
  }
}

/** An Amano shrimp: where it stands or swims, and how it is turned. */
export function amanoPose(ground: Ground, index: number, t: number) {
  const pose = poseOn(ground.amano[index % ground.amano.length]!, t)
  return {
    x: pose.x,
    z: pose.z,
    y: ground.amanoFloor.at(pose.x, pose.z) + AMANO.stand + pose.lift,
    // While it stands and picks, it shifts about a little.
    yaw: pose.yaw + (pose.lift === 0 ? 0.18 * Math.sin(t * 0.7 + index * 1.3) : 0),
    lift: pose.lift,
  }
}
