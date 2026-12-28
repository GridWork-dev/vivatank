// The swimmers: black neons, black emperors and midnight medaka.
//
// Neons and emperors swim in schools. A school has a centre that goes round a circuit
// through the clear water of the tank (`water.ts`): out of the open front-centre, up the
// sand river between the banks, and back. Each fish follows that centre a moment behind,
// holds a loose place in the group, and drifts about it. Where the water is narrow the
// group draws in, so no fish ever leaves the clear water. Medaka are not a school: each
// wanders the top of the water on its own.

import { createRng } from '../../../../../src/shared/lib/rng'
import { TAU, mix, seedOf, smoothstep, softClip, wander, wrap } from './paths'
import { reach, type Edges } from './water'

export type Swimmer = 'blackNeon' | 'blackEmperor' | 'midnightMedaka'
type Schooler = Exclude<Swimmer, 'midnightMedaka'>

type Vec3 = [number, number, number]
type Range = readonly [number, number]

/** How one school behaves by day or by night. */
interface Circuit {
  /**
   * Where the centre of the group goes, in order and back to the first (cm). A smooth
   * curve is drawn through them. Each must have clear water all round it.
   */
  via: readonly Vec3[]
  /** Seconds for the centre to go once round. Its pace wanders, but never falls below half. */
  lap: number
  /** How far the centre strays off the curve, per axis (cm) and how slowly (seconds). */
  stray: readonly [number, number, number]
  strayPeriod: number
  /** Each fish's own drift about its place: size (cm, per axis) and period (seconds). */
  drift: readonly [number, number, number]
  driftPeriod: number
  /**
   * The size of the group: fish hold places within this far of the centre (cm), along the
   * way the group is going, up, and across.
   */
  spread: readonly [number, number, number]
  /** The last fish follows the centre this many seconds behind the first. */
  lag: number
}

// The clear water at the heights the schools swim at, from the front glass to the back
// (cm; x runs left to right, z from the back glass to the front). `tests/fauna.test.ts`
// measures the room along each curve and sets the limits below.
//
// - The open front-centre, in front of the stones and the wood, is wide at every height.
// - The sand river runs from it up the middle to the back, between the left-bank plants
//   and the java fern on its wood. It is the only clear water at the back of the tank,
//   and a school going up it narrows to the room it has.
// - Right of the fern, between it and the right-bank stones, is a pocket of clear water.
const SCHOOLS: Record<Schooler, { hub: Vec3; day: Circuit; night: Circuit }> = {
  // A tight school, high in the water by day; loose and slow between the left-bank
  // plants and the fern at night.
  blackNeon: {
    hub: [4, 20, 18],
    day: {
      via: [
        [17.5, 19.8, 19.8],
        [-1.1, 17.5, 20.4],
        [-8.7, 20.2, 20],
        [-12.2, 16.2, 13.7],
        [-23, 20.2, 2.5],
        [-17, 19.4, -3],
        [-10.2, 16.2, 0.1],
        [-6, 19.2, 6.5],
        [5.1, 20.2, 9.7],
        [17, 16.2, 12.3],
      ],
      lap: 70,
      stray: [3, 1, 2.4],
      strayPeriod: 19,
      drift: [0.6, 0.4, 0.4],
      driftPeriod: 8,
      spread: [5.2, 1.9, 2.4],
      lag: 1.6,
    },
    // At the mouth of the sand river, between the left-bank plants and the fern. Not in
    // the front-left corner, where the Inside camera is: a school hanging still 10 cm
    // from the lens filled that view (tests/fauna.test.ts keeps every fish 20 cm off).
    night: {
      via: [
        [-11.5, 15, 3.5],
        [-6, 15.6, 4.5],
        [-2.5, 15, 9],
        [-5, 14.6, 13.5],
        [-9, 15.2, 9],
      ],
      lap: 220,
      stray: [1.5, 1, 1.5],
      strayPeriod: 41,
      drift: [0.9, 0.5, 0.6],
      driftPeriod: 30,
      spread: [6, 2, 3],
      lag: 2.5,
    },
  },
  // A looser group, a little lower, by day; low among the right-bank stones at night.
  blackEmperor: {
    hub: [-4, 17, 18],
    day: {
      via: [
        [18.1, 18.8, 19.5],
        [-2.6, 16.3, 19.5],
        [-21.7, 18.8, 11.6],
        [-20.5, 16.9, 5.6],
        [-4.7, 18.1, 5.6],
        [3.9, 16, 6.3],
        [9.4, 18.8, 10.9],
        [19.4, 16, 13.6],
      ],
      lap: 80,
      stray: [3, 1.2, 2.4],
      strayPeriod: 23,
      drift: [1.4, 0.6, 0.6],
      driftPeriod: 12,
      spread: [7.5, 1.6, 2.6],
      lag: 2.4,
    },
    night: {
      via: [
        [18, 10.4, 18.4],
        [15.5, 10.2, 20.2],
        [12, 10.6, 18],
        [13.5, 10.4, 15.5],
        [17.5, 10.4, 15.2],
      ],
      lap: 400,
      stray: [3, 0.8, 2],
      strayPeriod: 47,
      drift: [0.6, 0.3, 0.4],
      driftPeriod: 40,
      spread: [7.5, 1.2, 3],
      lag: 3,
    },
  },
}

/** The medaka's water by day and by night: boxes, since the top of the tank is clear. */
interface Roam {
  x: Range
  y: Range
  z: Range
  /** The centre circles its box: how much of the box the circuit covers (0 to 1), its lap (seconds) and which way. */
  centre: number
  lap: number
  way: 1 | -1
  drift: readonly [number, number, number]
  driftPeriod: number
  spread: readonly [number, number, number]
  /** Stay put: each fish keeps to one spot in the box, hardly moving. */
  still?: boolean
}

const MEDAKA: { day: Roam; night: Roam } = {
  // Each on its own under the surface by day; nearly still at night.
  day: {
    x: [-22, 32],
    y: [29.4, 32.1],
    z: [-12, 20.5],
    centre: 0.5,
    lap: 25,
    way: 1,
    drift: [0, 0.25, 0],
    driftPeriod: 9,
    spread: [0.42, 0.5, 0.42],
  },
  night: {
    x: [-22, 32],
    y: [30.6, 32.1],
    z: [-12, 20.5],
    centre: 0,
    lap: 1,
    way: 1,
    drift: [0.3, 0.05, 0.3],
    driftPeriod: 40,
    spread: [0.86, 0.5, 0.86],
    still: true,
  },
}

const SPECIES_SEED: Record<Swimmer, number> = { blackNeon: 11, blackEmperor: 23, midnightMedaka: 37 }

/** Medaka dart now and then: this often (seconds), covering this much of their path at once. */
const DART = { every: 19, takes: 0.5, skips: 0.8 }

/**
 * Two emperor males now and then flare and circle each other: this often and for this
 * long (seconds), this far apart (cm), turning this fast (radians a second). Slower
 * than the group swims, so they weave round each other without ever going backward.
 */
const FLARE = { every: 47, lasts: 8, radius: 1.4, turns: 1.2 }

/** How far a fish's own clock runs ahead of and behind the group's, in seconds. */
const PACE = 0.2

interface Fish {
  /** Its place in the group, in units of the group's spread: within the unit ball. */
  place: readonly [number, number, number]
  lag: number
  /** Its own pace: a slow speeding-up and slowing-down against the group. */
  paceRate: number
  pacePhase: number
  dartOffset: number
}

interface Path {
  /** Where the fish wants to be, kept to the clear water. */
  at(t: number, edges: Edges): Vec3
  /** The way its group is going, as a velocity along x and z (cm/s). Zero for a fish keeping still. */
  going(t: number): [number, number]
  /** For a school's fish: the middle of its group, clear all round to its room, and its place from there. */
  centre?(t: number, edges: Edges): Vec3
  place?(t: number): Vec3
}

const fishCache = new Map<string, Fish>()
const pathCache = new Map<string, Path>()

/** How many places are laid out in a group. More than any species has fish. */
const PLACES = 16
const placeCache = new Map<Swimmer, [number, number, number][]>()

function spreadOf(species: Swimmer): readonly [number, number, number] {
  return species === 'midnightMedaka' ? MEDAKA.day.spread : SCHOOLS[species].day.spread
}

/**
 * Places in the group, in units of its spread, well apart from each other: each new
 * place is the best of a handful of random ones, the one farthest from those already set.
 */
function placesOf(species: Swimmer): [number, number, number][] {
  let places = placeCache.get(species)
  if (!places) {
    const rng = createRng(seedOf(SPECIES_SEED[species], 4))
    const [sx, sy, sz] = spreadOf(species).map((s) => s || 1) as [number, number, number]
    places = []
    while (places.length < PLACES) {
      let best: [number, number, number] = [0, 0, 0]
      let bestGap = -1
      for (let attempt = 0; attempt < 40; attempt++) {
        const candidate: [number, number, number] = [rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1]
        if (Math.hypot(...candidate) > 1) continue
        const gap = Math.min(
          99,
          ...places.map((p) =>
            Math.hypot((p[0] - candidate[0]) * sx, (p[1] - candidate[1]) * sy, (p[2] - candidate[2]) * sz),
          ),
        )
        if (gap > bestGap) {
          bestGap = gap
          best = candidate
        }
      }
      places.push(best)
    }
    placeCache.set(species, places)
  }
  return places
}

function fishOf(species: Swimmer, index: number): Fish {
  const key = `${species}${index}`
  let fish = fishCache.get(key)
  if (!fish) {
    const rng = createRng(seedOf(SPECIES_SEED[species], index, 5))
    const place = placesOf(species)[index % PLACES]!
    fish = {
      place,
      // Fish toward the back of the group follow later.
      lag: 0.5 - 0.5 * place[0],
      paceRate: 0.17 + 0.09 * rng(),
      pacePhase: rng() * TAU,
      dartOffset: rng() * DART.every,
    }
    fishCache.set(key, fish)
  }
  return fish
}

/**
 * A circuit of a box: a point that goes round and round without ever stopping, in
 * units of the box (-1 to 1 on each of two axes). Its radius, its pace and its middle
 * wander, so it never retraces a lap, but its pace round never falls below 0.45 of the
 * average. A fish following it always has somewhere to be going, so its heading is
 * always well defined.
 */
function circuit(seed: number, lap: number, way: 1 | -1): (t: number) => [number, number] {
  const rate = (TAU / lap) * way
  const rng = createRng(seed)
  const start = rng() * TAU
  // The pace wander is slow enough, and small enough, that the angle always advances.
  const pace = wander(seedOf(seed, 1), lap * 1.7)
  const radius = wander(seedOf(seed, 2), lap * 0.83)
  const middleX = wander(seedOf(seed, 3), lap * 2.3)
  const middleZ = wander(seedOf(seed, 4), lap * 2.9)
  return (t) => {
    const angle = start + rate * t + 0.55 * pace(t)
    const r = 0.62 + 0.22 * radius(t)
    return [0.14 * middleX(t) + r * Math.cos(angle), 0.14 * middleZ(t) + r * Math.sin(angle)]
  }
}

/**
 * How far round a circuit of `stops` the centre has got at time `t`, in stops: it only
 * ever goes forward, and its pace wanders but never falls below half the average.
 */
function lapsOf(seed: number, lap: number, stops: number): (t: number) => number {
  const rate = TAU / lap
  const start = createRng(seed)() * TAU
  const pace = wander(seedOf(seed, 1), lap * 1.7)
  return (t) => ((start + rate * t + 0.55 * pace(t)) * stops) / TAU
}

/**
 * The point `at` stops along a smooth closed curve through `via`: a Catmull-Rom spline,
 * so the curve passes through every stop and has no corners.
 */
function curveAt(via: readonly Vec3[], at: number): Vec3 {
  const n = via.length
  const wrapped = wrap(at, n)
  const i = Math.floor(wrapped)
  const u = wrapped - i
  const p0 = via[(i + n - 1) % n]!
  const p1 = via[i % n]!
  const p2 = via[(i + 1) % n]!
  const p3 = via[(i + 2) % n]!
  const out: Vec3 = [0, 0, 0]
  for (let axis = 0; axis < 3; axis++) {
    const a = p0[axis]!
    const b = p1[axis]!
    const c = p2[axis]!
    const d = p3[axis]!
    out[axis] =
      0.5 *
      (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u)
  }
  return out
}

const STEP = 0.1
/** How far each way along a circuit, in stops, a school's heading is read from. */
const HEADING_SPAN = 0.4

/** The path of one fish of a school under one behaviour, built once. */
function schoolPath(species: Schooler, index: number, night: boolean): Path {
  const circuit = SCHOOLS[species][night ? 'night' : 'day']
  const fish = fishOf(species, index)
  const mode = night ? 2 : 1
  const seed = SPECIES_SEED[species]
  const laps = lapsOf(seedOf(seed, 1000, 9, mode), circuit.lap, circuit.via.length)
  const stray = [0, 1, 2].map((axis) =>
    wander(seedOf(seed, 1000, 3 + axis, mode), circuit.strayPeriod * (axis === 1 ? 0.8 : 1)),
  )
  const drift = [0, 1, 2].map((axis) =>
    wander(seedOf(seed, index, axis, mode), circuit.driftPeriod * (axis === 1 ? 0.8 : 1)),
  )

  // Its own clock: behind the leader, and running a little fast and slow in turn.
  const clock = (t: number) => t - fish.lag * circuit.lag + PACE * Math.sin(fish.paceRate * t + fish.pacePhase)
  /** The curve at the moment this fish's clock reads. */
  const curve = (t: number) => curveAt(circuit.via, laps(clock(t)))
  const going = (t: number): [number, number] => {
    // How fast, from a moment either side of now.
    const ahead = curve(t + STEP)
    const behind = curve(t - STEP)
    const vx = (ahead[0] - behind[0]) / (2 * STEP)
    const vz = (ahead[2] - behind[2]) / (2 * STEP)
    // Which way, from the curve a stretch of it either side, so that a tight turn in the
    // curve, where the school hardly moves, turns the group smoothly, not in a flick.
    const at = laps(clock(t))
    const before = curveAt(circuit.via, at - HEADING_SPAN)
    const after = curveAt(circuit.via, at + HEADING_SPAN)
    const dx = after[0] - before[0]
    const dz = after[2] - before[2]
    const length = Math.hypot(dx, dz)
    if (length < 1e-9) return [vx, vz]
    const speed = Math.hypot(vx, vz)
    return [(dx / length) * speed, (dz / length) * speed]
  }
  /** The middle of the group as this fish follows it: the curve, strayed from. Clear of everything. */
  const centre = (t: number, edges: Edges): Vec3 => {
    const own = clock(t)
    const on = curveAt(circuit.via, laps(own))
    const off: Vec3 = [
      on[0] + stray[0]!(own) * circuit.stray[0],
      on[1] + stray[1]!(own) * circuit.stray[1],
      on[2] + stray[2]!(own) * circuit.stray[2],
    ]
    // Half of the room at most: the rest is left for the group to spread in.
    return reach(edges, on, off, 0.35)
  }

  /** Its place in the group: along the way the group goes, up and across, turned to the tank's axes. */
  const place = (t: number): Vec3 => {
    const [gx, gz] = going(t)
    const turn = Math.atan2(gz, gx)
    const cos = Math.cos(turn)
    const sin = Math.sin(turn)
    const along = fish.place[0] * circuit.spread[0] + drift[0]!(t) * circuit.drift[0]
    const up = fish.place[1] * circuit.spread[1] + drift[1]!(t) * circuit.drift[1]
    const across = fish.place[2] * circuit.spread[2] + drift[2]!(t) * circuit.drift[2]
    return [along * cos - across * sin, up, along * sin + across * cos]
  }

  return {
    at(t, edges) {
      const c = centre(t, edges)
      const [x, y, z] = place(t)
      return reach(edges, c, [c[0] + x, c[1] + y, c[2] + z], 1)
    },
    // The group's circuit never stops, so this is never zero. A fish's own small drift is
    // left out: it faces the way the group is going.
    going,
    centre,
    place,
  }
}

/** The path of one medaka under one behaviour, built once. */
function medakaPath(index: number, night: boolean): Path {
  const roam = MEDAKA[night ? 'night' : 'day']
  const fish = fishOf('midnightMedaka', index)
  const mode = night ? 2 : 1
  const seed = SPECIES_SEED.midnightMedaka
  // Each fish has its own circuit, at its own pace.
  const lap = roam.lap * (0.8 + 0.5 * fish.lag)
  const way = index % 3 === 0 ? (-roam.way as 1 | -1) : roam.way
  const round = circuit(seedOf(seed, index, 9, mode), lap, way)
  const rise = wander(seedOf(seed, index, 1, mode), lap * 0.7)
  const drift = [0, 1, 2].map((axis) =>
    wander(seedOf(seed, index, axis, mode), roam.driftPeriod * (axis === 1 ? 0.8 : 1)),
  )
  const ranges = [roam.x, roam.y, roam.z]
  const middle = ranges.map(([min, max]) => (min + max) / 2)
  const half = ranges.map(([min, max]) => (max - min) / 2)

  const clock = (t: number) => {
    let own = t + PACE * Math.sin(fish.paceRate * t + fish.pacePhase)
    if (!roam.still) {
      // A dart: a stretch of path covered in a fraction of the usual time.
      const since = wrap(t + fish.dartOffset, DART.every)
      const darts = Math.floor((t + fish.dartOffset) / DART.every)
      own += DART.skips * (darts + smoothstep(since / DART.takes))
    }
    return own
  }
  const lead = (t: number): [number, number, number] => {
    if (roam.still) return [0, 0, 0]
    const own = clock(t)
    const [cx, cz] = round(own)
    return [cx * roam.centre, rise(own) * roam.centre * 0.45, cz * roam.centre]
  }

  return {
    at(t) {
      const centre = lead(t)
      const out: Vec3 = [0, 0, 0]
      for (let axis = 0; axis < 3; axis++) {
        const h = half[axis]!
        // Each medaka keeps to a place given as a share of the box, and drifts about it.
        const place = fish.place[axis]! * roam.spread[axis]!
        out[axis] = middle[axis]! + h * softClip(centre[axis]! + place + (drift[axis]!(t) * roam.drift[axis]!) / h)
      }
      return out
    },
    going(t) {
      if (roam.still) return [0, 0]
      const ahead = lead(t + STEP)
      const behind = lead(t - STEP)
      return [
        ((ahead[0] - behind[0]) * half[0]!) / (2 * STEP),
        ((ahead[2] - behind[2]) * half[2]!) / (2 * STEP),
      ]
    },
  }
}

function pathOf(species: Swimmer, index: number, night: boolean): Path {
  const key = `${species}${index}${night ? 'n' : 'd'}`
  let path = pathCache.get(key)
  if (!path) {
    path = species === 'midnightMedaka' ? medakaPath(index, night) : schoolPath(species, index, night)
    pathCache.set(key, path)
  }
  return path
}

/** The two flaring emperors' circle at time `t`: how far it has taken over, and its angle. */
function flare(species: Swimmer, index: number, t: number, blend: number) {
  if (species !== 'blackEmperor' || index >= 2 || blend >= 1) return undefined
  const since = wrap(t, FLARE.every)
  if (since >= FLARE.lasts) return undefined
  return {
    strength: Math.sin((Math.PI * since) / FLARE.lasts) ** 2 * (1 - blend),
    angle: FLARE.turns * since + index * Math.PI,
  }
}

/**
 * Where a swimmer wants to be at time `t`, before it is kept clear of anything solid.
 * `night` is how far the lights-out behaviour has taken over, 0 to 1. `edges` is the
 * water it keeps to; medaka, which keep to the top of the tank, need none.
 */
export function swimTarget(
  species: Swimmer,
  index: number,
  t: number,
  night: number,
  edges: Edges,
): Vec3 {
  const blend = smoothstep(night)
  const dayPath = pathOf(species, index, false)
  const day = dayPath.at(t, edges)
  let at: Vec3
  if (blend <= 0) at = day
  else if (blend >= 1) at = pathOf(species, index, true).at(t, edges)
  else if (species === 'midnightMedaka') {
    at = pathOf(species, index, true)
      .at(t, edges)
      .map((n, axis) => mix(day[axis]!, n, blend)) as Vec3
  } else {
    // At dusk and dawn a school does not cut straight across from one water to the other,
    // which could be through a leaf: its centre goes by way of a point from which both
    // are clear. The fish keep the places they had, drawn together as the water narrows.
    const nightPath = pathOf(species, index, true)
    const from = dayPath.centre!(t, edges)
    const to = nightPath.centre!(t, edges)
    const hub = SCHOOLS[species as Schooler].hub
    const centre: Vec3 = [0, 0, 0]
    for (let axis = 0; axis < 3; axis++) {
      centre[axis] =
        blend < 0.5
          ? mix(from[axis]!, hub[axis]!, 2 * blend)
          : mix(hub[axis]!, to[axis]!, 2 * blend - 1)
    }
    const was = dayPath.place!(t)
    const will = nightPath.place!(t)
    at = reach(
      edges,
      centre,
      [
        centre[0] + mix(was[0], will[0], blend),
        centre[1] + mix(was[1], will[1], blend),
        centre[2] + mix(was[2], will[2], blend),
      ],
      1,
    )
  }

  // Emperor males flaring: the first two break off now and then and circle each other.
  const circling = flare(species, index, t, blend)
  if (!circling) return at
  const other = pathOf(species, 1 - index, false).at(t, edges)
  const circle = [
    (day[0] + other[0]) / 2 + Math.cos(circling.angle) * FLARE.radius,
    (day[1] + other[1]) / 2 + Math.sin(circling.angle * 0.5) * 0.4,
    (day[2] + other[2]) / 2 + Math.sin(circling.angle) * FLARE.radius,
  ]
  // The way toward the circle is taken only as far as the water allows, from where the
  // fish is: a flare never takes a fish into a leaf or the glass.
  const toward: Vec3 = [
    mix(at[0], circle[0]!, circling.strength),
    mix(at[1], circle[1]!, circling.strength),
    mix(at[2], circle[2]!, circling.strength),
  ]
  return reach(edges, at, toward, 1)
}

/**
 * The way a swimmer is heading at time `t`, as a velocity along x and z (cm/s): the way
 * its group is going. Zero for a fish keeping still. Flaring emperors keep the group's
 * heading too: they weave round each other as the group swims on.
 */
export function swimHeading(species: Swimmer, index: number, t: number, night: number): [number, number] {
  const blend = smoothstep(night)
  const day = pathOf(species, index, false).going(t)
  const dark = blend > 0 ? pathOf(species, index, true).going(t) : [0, 0]
  const going: [number, number] = [mix(day[0], dark[0]!, blend), mix(day[1], dark[1]!, blend)]
  return going
}

/** The highest a swimmer of each species goes: the top of the water it keeps to. */
export const CEILING: Record<Swimmer, number> = {
  blackNeon: 21.6,
  blackEmperor: 19.5,
  midnightMedaka: 32.4,
}
