// Where every creature is at any moment.
//
// `creatureState` is a pure function of absolute time: nothing is stepped or remembered
// from frame to frame. So the tank looks the same from every camera, scrubbing the day
// never makes anything jump, and time can run for as long as it likes.

import { SPECIES, type SpeciesId } from '../../data/build'
import type { Look } from '../../render/timeOfDay'
import type { ObstacleField } from '../obstacles'
import { AMANO, KUHLI, amanoPose, groundOf, kuhliPose } from './ground'
import { SwimFloor, leafVerticesFor } from './habitat'
import { TAU, clamp, seedOf, wander, wrap } from './paths'
import { CEILING, swimHeading, swimTarget, type Swimmer } from './school'
import { ClearWater, type Edges } from './water'

export interface CreatureState {
  /** The middle of the body, in the tank (cm). */
  position: [number, number, number]
  /** Turn about the vertical, in radians: the head points along +x at 0 and along -z at a quarter turn. */
  yaw: number
  /** Nose up (positive) or down, in radians. */
  pitch: number
  /** Phase of the tail beat (or of a shrimp's legs), in [0, 2π). */
  swimPhase: number
  /** How much of the body is dug into the substrate, 0 to 0.6. Only kuhlis dig in. */
  buried: number
  /**
   * Whether the creature is to be seen. False only for a kuhli by day that is tucked
   * away under the stones and wood, which is most of them most of the time. This build
   * has no caves to show it in, so it is simply not drawn.
   */
  visible: boolean
  /**
   * How much of it is there to see, 0 to 1. 1 for everything but a kuhli coming out of
   * hiding or going back, which is drawn rising out of the substrate or sinking into it.
   */
  presence: number
  /** How fast it is moving, in cm/s. The swimming motion is drawn in proportion. */
  speed: number
  /**
   * How fast it is turning about the vertical, in radians a second: positive to the left.
   * Only a kuhli reports it, because only its body is bent to follow its path; 0 for the rest.
   */
  turn: number
}

/**
 * Body sizes, in cm.
 * `allowance`: how far from its centre a creature must be clear of anything solid, in
 * every direction. At least half its thickness.
 * `reach`: how far sideways the water under it is kept clear: about half its length,
 * since it may be pointing any way.
 */
export const BODY: Record<
  SpeciesId,
  { allowance: number; reach: number; beat: number; radius: number; stand: number }
> = {
  blackNeon: { allowance: 1.0, reach: 2.0, beat: 13, radius: 0, stand: 0 },
  blackEmperor: { allowance: 1.3, reach: 2.5, beat: 10.5, radius: 0, stand: 0 },
  midnightMedaka: { allowance: 0.8, reach: 1.9, beat: 15, radius: 0, stand: 0 },
  kuhli: { allowance: 0.4, reach: KUHLI.reach, beat: 7, radius: KUHLI.radius, stand: 0 },
  amano: { allowance: 0.8, reach: AMANO.reach, beat: 9, radius: 0, stand: AMANO.stand },
}

/** The steepest a swimmer follows the bottom up or down: cm up per cm along. */
const SWIM_SLOPE = 2

const SWIMMERS: readonly Swimmer[] = ['blackNeon', 'blackEmperor', 'midnightMedaka']
const isSwimmer = (species: SpeciesId): species is Swimmer => (SWIMMERS as readonly string[]).includes(species)

/** The order of the species, for seeds: a number each that does not depend on anything else. */
const SPECIES_INDEX: Record<SpeciesId, number> = Object.fromEntries(
  (Object.keys(SPECIES) as SpeciesId[]).map((id, i) => [id, i]),
) as Record<SpeciesId, number>

/** Leaves sway; a swimmer keeps this much farther from them than from anything solid (cm). */
const LEAF_SWAY = 0.5

/** What a field's swimmers have to keep to: built once for each field. */
interface Swimming {
  floors: Map<Swimmer, SwimFloor>
  water?: ClearWater
  edges: Map<Swimmer, Edges>
}

const swimming = new WeakMap<ObstacleField, Swimming>()

function swimmingOf(field: ObstacleField): Swimming {
  let known = swimming.get(field)
  if (!known) {
    known = { floors: new Map(), edges: new Map() }
    swimming.set(field, known)
  }
  return known
}

function floorFor(field: ObstacleField, species: Swimmer): SwimFloor {
  const { floors } = swimmingOf(field)
  let floor = floors.get(species)
  if (!floor) {
    floor = new SwimFloor(field, BODY[species].reach, SWIM_SLOPE)
    floors.set(species, floor)
  }
  return floor
}

/**
 * The clear water of a field's tank for the schools. Worked out for the largest of them,
 * the emperors: the smaller neons have a little more room than they need.
 */
export function clearWaterOf(field: ObstacleField): ClearWater {
  const known = swimmingOf(field)
  known.water ??= new ClearWater(
    leafVerticesFor(field),
    floorFor(field, 'blackEmperor'),
    BODY.blackEmperor.allowance,
    BODY.blackEmperor.allowance + LEAF_SWAY,
  )
  return known.water
}

/** What a species of swimmer keeps to in a field: the clear water, the glass and the surface. */
export function edgesFor(field: ObstacleField, species: Swimmer): Edges {
  const { edges } = swimmingOf(field)
  let found = edges.get(species)
  if (!found) {
    // A centre is kept clear of the glass by its body allowance, and at least a centimetre.
    found = { water: clearWaterOf(field), glass: Math.max(1, BODY[species].allowance) + 0.05, ceiling: CEILING[species] }
    edges.set(species, found)
  }
  return found
}

/**
 * The slow steps of working out everything about a field that creatures need and would
 * otherwise build the first time one is asked for: the floors they swim over, the clear
 * water of the schools and the bottom-dwellers' routes. Each is a few tens of
 * milliseconds; run them while the scene loads, with a breath between, so that no frame
 * has to wait for them. They change nothing a creature does.
 */
export function creatureSteps(field: ObstacleField): (() => void)[] {
  return [
    // The emperors' floor and the clear water built on it.
    () => void edgesFor(field, 'blackEmperor'),
    () => {
      for (const species of SWIMMERS) {
        floorFor(field, species)
        edgesFor(field, species)
      }
    },
    // The routes of the loaches and the shrimp.
    () => void groundOf(field, SPECIES.kuhli.count, SPECIES.amano.count),
  ]
}

/** All of `creatureSteps` at once. */
export function prepareCreatures(field: ObstacleField): void {
  for (const step of creatureSteps(field)) step()
}

/** Where a swimmer is: where it wants to be, lifted clear of whatever is under it. */
function swimPosition(
  species: Swimmer,
  index: number,
  t: number,
  night: number,
  field: ObstacleField,
): [number, number, number] {
  const [x, y, z] = swimTarget(species, index, t, night, edgesFor(field, species))
  const clear = floorFor(field, species).at(x, z) + BODY[species].allowance
  return [x, Math.min(CEILING[species], Math.max(y, clear)), z]
}

/** Time either side of now over which a creature's speed is measured, in seconds. */
const LOOK_AHEAD = 0.05
/** A loach's slope is read from this long behind it to this long ahead, in seconds. */
const KUHLI_SLOPE_SPAN = 0.1
/** The heading of a fish that is keeping still counts as this much speed, in cm/s. */
const IDLE_HEADING = 0.4
const MAX_PITCH = 0.6

/** The steepest each kind of creature is ever tipped, in radians (its clamp). */
export const PITCH_LIMIT: Record<SpeciesId, number> = {
  blackNeon: MAX_PITCH,
  blackEmperor: MAX_PITCH,
  midnightMedaka: MAX_PITCH,
  kuhli: 0.5,
  amano: 0.7,
}

const headings = new Map<string, (t: number) => number>()

function idleHeading(species: SpeciesId, index: number, t: number): number {
  const key = `${species}${index}`
  let heading = headings.get(key)
  if (!heading) {
    const drift = wander(seedOf(97, SPECIES_INDEX[species], index), 45)
    const base = (seedOf(98, SPECIES_INDEX[species], index) / 4294967296) * TAU
    heading = (time) => base + 1.1 * drift(time)
    headings.set(key, heading)
  }
  return heading(t)
}

/**
 * The state of one creature at one moment.
 *
 * @param tSeconds  absolute time in seconds. It is never wrapped or reduced; pass the
 *                  running clock as it is.
 * @param look      the look for the time of day. Only `lightsOut` matters: it moves
 *                  every species from its day to its night behaviour.
 * @param field     what to keep clear of: the obstacle field of the hardscape, or
 *                  better the habitat field, which adds plants and equipment.
 */
export function creatureState(
  species: SpeciesId,
  index: number,
  tSeconds: number,
  look: Look,
  field: ObstacleField,
): CreatureState {
  const night = clamp(look.lightsOut, 0, 1)
  const swimPhase = wrap(BODY[species].beat * tSeconds + index * 2.399963, TAU)

  if (isSwimmer(species)) {
    const at = (time: number) => swimPosition(species, index, time, night, field)
    const position = at(tSeconds)
    const velocity = (window: number) => {
      const ahead = at(tSeconds + window)
      const behind = at(tSeconds - window)
      return [0, 1, 2].map((axis) => (ahead[axis]! - behind[axis]!) / (2 * window))
    }
    const speed = Math.hypot(...velocity(LOOK_AHEAD))
    // A fish faces the way its group is going, which never stops, so it never spins.
    // One that is keeping still has a slowly drifting heading of its own instead.
    const [gx, gz] = swimHeading(species, index, tSeconds, night)
    const idle = idleHeading(species, index, tSeconds)
    const still = IDLE_HEADING * (species === 'midnightMedaka' ? night : 0)
    const hx = gx + still * Math.cos(idle)
    const hz = gz - still * Math.sin(idle)
    const vy = velocity(LOOK_AHEAD * 4)[1]!
    return {
      position,
      yaw: Math.atan2(-hz, hx),
      pitch: clamp(Math.atan2(vy, Math.hypot(hx, hz) + 0.8), -MAX_PITCH, MAX_PITCH),
      swimPhase,
      buried: 0,
      visible: true,
      presence: 1,
      speed,
      turn: 0,
    }
  }

  const ground = groundOf(field, SPECIES.kuhli.count, SPECIES.amano.count)
  if (species === 'kuhli') {
    const pose = kuhliPose(ground, index, tSeconds, night)
    const next = kuhliPose(ground, index, tSeconds + LOOK_AHEAD, night)
    const speed = Math.hypot(next.x - pose.x, next.y - pose.y, next.z - pose.z) / LOOK_AHEAD
    const ahead = kuhliPose(ground, index, tSeconds + KUHLI_SLOPE_SPAN, night)
    const behind = kuhliPose(ground, index, tSeconds - KUHLI_SLOPE_SPAN, night)
    return {
      position: [pose.x, pose.y, pose.z],
      yaw: pose.yaw,
      // Nose along the ground under it: the slope from a little behind to a little ahead,
      // which is steadier over a step in the floor than the slope just ahead. Rising to
      // lie over another loach doesn't tip it: that may happen while it is lying still.
      pitch: clamp(
        Math.atan2(
          ahead.y - ahead.lift - (behind.y - behind.lift),
          Math.hypot(ahead.x - behind.x, ahead.z - behind.z) + 0.3,
        ),
        -PITCH_LIMIT.kuhli,
        PITCH_LIMIT.kuhli,
      ),
      swimPhase,
      buried: pose.buried,
      visible: pose.presence > 0,
      presence: pose.presence,
      speed,
      turn: Math.atan2(Math.sin(next.yaw - pose.yaw), Math.cos(next.yaw - pose.yaw)) / LOOK_AHEAD,
    }
  }

  const pose = amanoPose(ground, index, tSeconds)
  const next = amanoPose(ground, index, tSeconds + LOOK_AHEAD)
  const speed = Math.hypot(next.x - pose.x, next.y - pose.y, next.z - pose.z) / LOOK_AHEAD
  return {
    position: [pose.x, pose.y, pose.z],
    yaw: pose.yaw,
    pitch: clamp(
      Math.atan2(next.y - pose.y, Math.hypot(next.x - pose.x, next.z - pose.z) + 0.3),
      -PITCH_LIMIT.amano,
      PITCH_LIMIT.amano,
    ),
    swimPhase,
    buried: 0,
    visible: true,
    presence: 1,
    speed,
    turn: 0,
  }
}
