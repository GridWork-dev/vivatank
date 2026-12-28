import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { INNER, SPECIES, type SpeciesId } from '../src/data/build'
import { evaluateLook, type Look } from '../src/render/timeOfDay'
import { CAMERA_PRESETS } from '../src/scene/camera/presets'
import {
  obstacleFieldOf,
  resolveHardscape,
  buildObstacleField,
  type Hardscape,
} from '../src/scene/hardscape/source'
import { substrateTop } from '../src/scene/substrate/heightfield'
import { bendAt, curvePhase, loachSwing, REST_SWING, type SwimShape } from '../src/sim/fauna/bend'
import {
  BODY,
  PITCH_LIMIT,
  clearWaterOf,
  creatureState,
  edgesFor,
  prepareCreatures,
  type CreatureState,
} from '../src/sim/fauna/behaviour'
import { buildHabitatField } from '../src/sim/fauna/habitat'
import { roomAt } from '../src/sim/fauna/water'
import type { ObstacleField } from '../src/sim/obstacles'
import { buildPlants } from '../src/scene/plants/layout'
import { leafFieldOf, type LeafField } from './support/leafField'
import { loadNodeHardscape } from './support/nodeHardscape'
import { bodyAxis, segmentDistance } from './support/segments'
import { KUHLI } from '../src/sim/fauna/ground'

/** The hardscape alone, as `buildObstacleField` gives it. */
let hardscape: ObstacleField
/** The hardscape plus the plants' solid parts and the equipment: what creatures keep clear of. */
let habitat: ObstacleField

/** How far every school fish stays from the Inside camera at night, in cm. */
const NIGHT_EYE_ROOM = 20

/** A fish this close to a leaf is "near the plants", in cm. */
const NEAR_PLANTS_CM = 8

const DAY = evaluateLook(15)
const NIGHT = evaluateLook(22)
const IDS = Object.keys(SPECIES) as SpeciesId[]

/** Every leaf, at rest. Leaves are not solid, so they are not in either field. */
let leaves: LeafField
/** The placed stones, pebbles and wood. */
let placed: Hardscape

beforeAll(async () => {
  hardscape = await buildObstacleField(loadNodeHardscape)
  placed = resolveHardscape(await loadNodeHardscape())
  habitat = buildHabitatField(placed)
  leaves = leafFieldOf(buildPlants(placed))
})

const stateOf = (species: SpeciesId, index: number, t: number, look: Look) =>
  creatureState(species, index, t, look, habitat)

function everyone(t: number, look: Look): { species: SpeciesId; index: number; state: CreatureState }[] {
  return IDS.flatMap((species) =>
    Array.from({ length: SPECIES[species].count }, (_, index) => ({
      species,
      index,
      state: stateOf(species, index, t, look),
    })),
  )
}

const distance = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)

/**
 * How far a point is from the nearest stone, pebble or piece of wood standing more than
 * `min` cm above the substrate: to the edge of its footprint, or, over it, to its top.
 */
function stoneDistance(field: ObstacleField, p: readonly number[], min = 3): number {
  let best = Infinity
  for (let dx = -16; dx <= 16; dx += 0.5) {
    for (let dz = -16; dz <= 16; dz += 0.5) {
      const x = p[0]! + dx
      const z = p[2]! + dz
      if (x < INNER.xMin || x > INNER.xMax || z < INNER.zMin || z > INNER.zMax) continue
      const top = field.topAt(x, z)
      if (top - substrateTop(x, z) <= min) continue
      best = Math.min(best, Math.hypot(dx, dz, Math.max(0, p[1]! - top)))
    }
  }
  return best
}

/** How far across the ground a spot is from the foot of the nearest stone. */
const footDistance = (field: ObstacleField, x: number, z: number) => stoneDistance(field, [x, 0, z])

/**
 * The share of a school's time its fish are heading toward or away from `eye`: their
 * body axis within 30 degrees of the line of sight.
 */
function headOnShare(species: 'blackNeon' | 'blackEmperor', eye: readonly number[], look: Look): number {
  let head = 0
  let count = 0
  for (let t = 0; t < 600; t += 1) {
    for (let i = 0; i < SPECIES[species].count; i++) {
      const { position, yaw, pitch } = stateOf(species, i, t, look)
      const to = [position[0] - eye[0]!, position[1] - eye[1]!, position[2] - eye[2]!]
      const axis = [Math.cos(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.sin(yaw) * Math.cos(pitch)]
      const cos = Math.abs((to[0]! * axis[0]! + to[1]! * axis[1]! + to[2]! * axis[2]!) / Math.hypot(...to))
      if (cos > Math.cos((30 * Math.PI) / 180)) head++
      count++
    }
  }
  return head / count
}

/**
 * Whether a creature is in something solid. A kuhli may lie up to 60% in the substrate
 * It is judged where it would be if it lay on top, so only the substrate it
 * has dug into is excused, never a stone.
 */
function clips(field: ObstacleField, species: SpeciesId, state: CreatureState): boolean {
  const [x, y, z] = state.position
  const lift = species === 'kuhli' ? state.buried * 2 * BODY.kuhli.radius : 0
  return field.isInside({ x, y: y + lift, z }, BODY[species].allowance)
}

describe('creatureState', () => {
  it('has a body size for each species, no smaller than half its real thickness', () => {
    // Thickness (cm) of each body from the fauna GLB: the smaller of height and width.
    const half = { blackNeon: 0.4, blackEmperor: 0.5, midnightMedaka: 0.4, kuhli: 0.4, amano: 0.7 }
    for (const species of IDS) {
      expect(BODY[species].allowance, species).toBeGreaterThanOrEqual(half[species])
    }
  })

  it('keeps every creature clear of everything solid for five minutes, by day and by night', () => {
    for (const [name, look] of [
      ['day', DAY],
      ['night', NIGHT],
    ] as const) {
      const hits: string[] = []
      for (let step = 0; step <= 1200; step++) {
        const t = step * 0.25
        for (const { species, index, state } of everyone(t, look)) {
          if (species === 'kuhli') expect(state.buried).toBeLessThanOrEqual(0.6)
          else expect(state.buried).toBe(0)
          if (clips(hardscape, species, state) || clips(habitat, species, state)) {
            hits.push(`${name} ${species} ${index} at t=${t}`)
          }
        }
      }
      expect(hits).toEqual([])
    }
  }, 30_000)

  it('keeps every creature out of the leaves, by day, at night and through dusk', () => {
    // Fish stay clear of the leaves. A creature's middle stays its body
    // allowance plus half a centimetre (for the leaves' sway) from every leaf at rest.
    const moments: [string, Look][] = [
      ['day', DAY],
      ['night', NIGHT],
      ...[19.05, 19.15, 19.25, 19.35, 19.45, 6.6, 6.9, 7.2].map(
        (hour): [string, Look] => [`at ${hour}`, evaluateLook(hour)],
      ),
    ]
    for (const [name, look] of moments) {
      const hits: Record<string, number> = {}
      for (let t = 0; t <= 300; t += 0.25) {
        for (const { species, state } of everyone(t, look)) {
          if (!state.visible) continue
          const plant = leaves.near(state.position, BODY[species].allowance + 0.5)
          if (plant) hits[`${species} in ${plant}`] = (hits[`${species} in ${plant}`] ?? 0) + 1
        }
      }
      expect(hits, name).toEqual({})
    }
  }, 120_000)

  it('keeps the two flaring emperors clear every time they circle, over a whole day', () => {
    // The flare happens for 8 s in every 47. Five minutes sees only a few; a day sees 1,800.
    const hits: string[] = []
    for (let flare = 0; flare < 1840; flare++) {
      for (let into = 0; into <= 8; into += 0.25) {
        const t = flare * 47 + into
        for (const index of [0, 1]) {
          const { position } = stateOf('blackEmperor', index, t, DAY)
          const [x, y, z] = position
          const bad =
            habitat.isInside({ x, y, z }, BODY.blackEmperor.allowance) ||
            leaves.near(position, BODY.blackEmperor.allowance + 0.5) !== undefined ||
            z > INNER.zMax - 1 ||
            y >= 33
          if (bad && hits.length < 5) hits.push(`emperor ${index} at t=${t}`)
        }
      }
    }
    expect(hits).toEqual([])
  }, 60_000)

  it('has no leaf in the allowed water of the schools, wherever in it a fish may be', () => {
    // Not a sample of where fish happened to go: every point of the water the schools may
    // use, on a 1 cm grid, from near the floor to above the highest a school goes. A
    // point is in it when it has room to spare (`roomAt` is 0 or more).
    for (const species of ['blackNeon', 'blackEmperor'] as const) {
      const edges = edgesFor(habitat, species)
      const reach = BODY[species].allowance + 0.5
      let near = 0
      let allowed = 0
      for (let x = INNER.xMin + 1; x <= INNER.xMax - 1; x += 1) {
        for (let y = 4; y <= 24; y += 1) {
          for (let z = INNER.zMin + 1; z <= INNER.zMax - 1; z += 1) {
            if (roomAt(edges, [x, y, z]) < 0) continue
            allowed++
            if (leaves.near([x, y, z], reach)) near++
          }
        }
      }
      expect(near, species).toBe(0)
      // And it is a lot of water: over 15 litres between y 4 and 24, where the old front lane held two.
      expect(allowed, species).toBeGreaterThan(15_000)
    }
  })

  it('keeps every school fish where the allowed water has room for it, by day, at night and in between', () => {
    const edges = {
      blackNeon: edgesFor(habitat, 'blackNeon'),
      blackEmperor: edgesFor(habitat, 'blackEmperor'),
    }
    for (const look of [DAY, NIGHT, evaluateLook(19.25), evaluateLook(6.9)]) {
      for (let t = 0; t <= 300; t += 0.5) {
        for (const species of ['blackNeon', 'blackEmperor'] as const) {
          for (let i = 0; i < SPECIES[species].count; i++) {
            const { position } = stateOf(species, i, t, look)
            expect(roomAt(edges[species], position), `${species} ${i} at t=${t}`).toBeGreaterThanOrEqual(-1e-6)
          }
        }
      }
    }
  })

  it('is built once for a field: the same allowed water every time it is asked for', () => {
    expect(clearWaterOf(habitat)).toBe(clearWaterOf(habitat))
    expect(edgesFor(habitat, 'blackNeon')).toBe(edgesFor(habitat, 'blackNeon'))
  })

  it('keeps every creature inside the glass by 1 cm and under y = 33', () => {
    for (const look of [DAY, NIGHT]) {
      for (let t = 0; t <= 300; t += 0.25) {
        for (const { species, state } of everyone(t, look)) {
          const [x, y, z] = state.position
          expect(x, species).toBeGreaterThanOrEqual(INNER.xMin + 1)
          expect(x, species).toBeLessThanOrEqual(INNER.xMax - 1)
          expect(z, species).toBeGreaterThanOrEqual(INNER.zMin + 1)
          expect(z, species).toBeLessThanOrEqual(INNER.zMax - 1)
          expect(y, species).toBeLessThan(33)
        }
      }
    }
  }, 30_000)

  it('by day: neons mid-water (8 to 22 cm up), medaka under the surface, kuhlis mostly hidden', () => {
    for (let t = 0; t <= 300; t += 0.25) {
      for (let i = 0; i < SPECIES.blackNeon.count; i++) {
        const y = stateOf('blackNeon', i, t, DAY).position[1]
        expect(y).toBeGreaterThanOrEqual(8)
        expect(y).toBeLessThanOrEqual(22)
      }
      for (let i = 0; i < SPECIES.midnightMedaka.count; i++) {
        const y = stateOf('midnightMedaka', i, t, DAY).position[1]
        expect(y).toBeGreaterThanOrEqual(28.5)
        expect(y).toBeLessThanOrEqual(33)
      }
      const kuhlis = Array.from({ length: SPECIES.kuhli.count }, (_, i) => stateOf('kuhli', i, t, DAY))
      expect(kuhlis.filter((k) => k.visible && k.buried < 0.6).length).toBeLessThanOrEqual(2)
      // Most are out of sight altogether, and one is never both hidden and out of the sand.
      expect(kuhlis.filter((k) => !k.visible).length).toBeGreaterThanOrEqual(4)
      for (const k of kuhlis) {
        expect(k.visible).toBe(k.presence > 0)
        if (!k.visible) expect(k.buried).toBeCloseTo(0.6)
      }
    }
  })

  it('by day: neons swim higher than emperors on average, and their heights overlap', () => {
    const heights = (species: 'blackNeon' | 'blackEmperor') => {
      const ys: number[] = []
      for (let t = 0; t < 600; t += 2) {
        for (let i = 0; i < SPECIES[species].count; i++) ys.push(stateOf(species, i, t, DAY).position[1])
      }
      return ys
    }
    const neons = heights('blackNeon')
    const emperors = heights('blackEmperor')
    const mean = (ys: number[]) => ys.reduce((a, b) => a + b, 0) / ys.length
    expect(mean(neons)).toBeGreaterThan(mean(emperors) + 1)
    // The bands overlap: a good share of the emperors is as high as the lowest neons go,
    // and a good share of the neons is as low as the highest emperors go.
    const lowestNeons = [...neons].sort((a, b) => a - b)[Math.floor(neons.length * 0.1)]!
    const highestEmperors = [...emperors].sort((a, b) => a - b)[Math.floor(emperors.length * 0.9)]!
    expect(emperors.filter((y) => y > lowestNeons).length / emperors.length).toBeGreaterThan(0.25)
    expect(neons.filter((y) => y < highestEmperors).length / neons.length).toBeGreaterThan(0.25)
  })

  it('by day: the neons range from the open front-centre back up the sand river channel', () => {
    let backInChannel = 0
    let front = 0
    let count = 0
    let xs = [Infinity, -Infinity]
    for (let t = 0; t < 600; t += 1) {
      for (let i = 0; i < SPECIES.blackNeon.count; i++) {
        const [x, , z] = stateOf('blackNeon', i, t, DAY).position
        if (z < 2 && x > -26 && x < -6) backInChannel++
        if (z > 16 && x > -8 && x < 12) front++
        xs = [Math.min(xs[0]!, x), Math.max(xs[1]!, x)]
        count++
      }
    }
    expect(front / count).toBeGreaterThan(0.05)
    expect(backInChannel / count).toBeGreaterThan(0.05)
    expect(xs[1]! - xs[0]!).toBeGreaterThan(38)
  })

  it('by day: the schools swim across the Inside camera, not toward or away from it', () => {
    const eye = CAMERA_PRESETS.inside.position
    // They once did so for 75% to 78% of the time, along the lane in front of the camera.
    for (const species of ['blackNeon', 'blackEmperor'] as const) {
      expect(headOnShare(species, eye, DAY), species).toBeLessThan(0.4)
    }
  })

  it('shows every creature but a hidden kuhli, and brings a kuhli into view gradually', () => {
    for (const look of [DAY, NIGHT]) {
      for (const { species, state } of everyone(77, look)) {
        if (species !== 'kuhli' || look === NIGHT) {
          expect(state.visible, species).toBe(true)
          expect(state.presence, species).toBe(1)
        }
      }
    }
    for (let i = 0; i < SPECIES.kuhli.count; i++) {
      let previous = stateOf('kuhli', i, 500, DAY).presence
      for (let step = 1; step <= 3000; step++) {
        const presence = stateOf('kuhli', i, 500 + step * 0.02, DAY).presence
        // Under a second and a half from nothing to all there: no popping in or out.
        expect(Math.abs(presence - previous), `kuhli ${i}`).toBeLessThan(0.04)
        previous = presence
      }
    }
  })

  it('by day, a kuhli does peek out now and then', () => {
    let peeks = 0
    for (let t = 0; t <= 300; t += 1) {
      for (let i = 0; i < SPECIES.kuhli.count; i++) {
        if (stateOf('kuhli', i, t, DAY).buried < 0.3) peeks++
      }
    }
    expect(peeks).toBeGreaterThan(20)
  })

  it('at night: at least five kuhlis are out on the sand, and moving', () => {
    for (let t = 0; t <= 300; t += 5) {
      const kuhlis = Array.from({ length: SPECIES.kuhli.count }, (_, i) => stateOf('kuhli', i, t, NIGHT))
      expect(kuhlis.filter((k) => k.visible && k.buried < 0.05).length).toBeGreaterThanOrEqual(5)
    }
    for (let i = 0; i < SPECIES.kuhli.count; i++) {
      const travelled = distance(
        stateOf('kuhli', i, 0, NIGHT).position,
        stateOf('kuhli', i, 60, NIGHT).position,
      )
      const roamed = Array.from({ length: 60 }, (_, s) => stateOf('kuhli', i, s * 5, NIGHT).position)
      const spread = Math.max(...roamed.map((p) => distance(p, roamed[0]!)))
      expect(Math.max(travelled, spread), `kuhli ${i}`).toBeGreaterThan(8)
    }
  })

  it('keeps kuhlis and shrimp on the ground, not floating', () => {
    for (const look of [DAY, NIGHT]) {
      for (let t = 0; t <= 300; t += 0.5) {
        for (let i = 0; i < SPECIES.kuhli.count; i++) {
          const { position, buried } = stateOf('kuhli', i, t, look)
          const [x, y, z] = position
          const lying = substrateTop(x, z) + BODY.kuhli.radius * (1 - 2 * buried)
          expect(y - lying, `kuhli ${i} at t=${t}`).toBeGreaterThan(-0.05)
          if (y - lying < 0.6) continue
          // Higher than that it is lying over another loach: one is right beside or under
          // it, and it is no higher than over two others.
          const mine = bodyAxis([x, 0, z], stateOf('kuhli', i, t, look).yaw, 9)
          const beside = Array.from({ length: SPECIES.kuhli.count }, (_, k) => k).some((k) => {
            if (k === i) return false
            const other = stateOf('kuhli', k, t, look)
            const [ox, , oz] = other.position
            return other.visible && segmentDistance(...mine, ...bodyAxis([ox, 0, oz], other.yaw, 9)) < 5
          })
          expect(beside, `kuhli ${i} at t=${t} is ${(y - lying).toFixed(2)} cm up with no loach under it`).toBe(true)
          expect(y - lying, `kuhli ${i} at t=${t}`).toBeLessThan(2.8)
        }
      }
    }
    // A shrimp at rest stands on a surface: its feet are within a few mm of what is under it.
    let standing = 0
    for (let t = 0; t <= 300; t += 2) {
      for (let i = 0; i < SPECIES.amano.count; i++) {
        const state = stateOf('amano', i, t, DAY)
        if (state.speed > 0.01) continue
        const [x, y, z] = state.position
        expect(y - BODY.amano.stand - habitat.topAt(x, z), `amano ${i} at t=${t}`).toBeLessThan(0.5)
        standing++
      }
    }
    expect(standing).toBeGreaterThan(300)
  })

  it('never jumps: positions 0.01 s apart are under 0.5 cm apart, even after a very long time', () => {
    for (const look of [DAY, NIGHT]) {
      for (const t of [3599.99, 86399.99, 1e6]) {
        const before = everyone(t, look)
        const after = everyone(t + 0.01, look)
        before.forEach((creature, i) => {
          expect(
            distance(creature.state.position, after[i]!.state.position),
            `${creature.species} ${creature.index} at t=${t}`,
          ).toBeLessThan(0.5)
        })
      }
    }
  })

  it('never jumps or spins at any moment of a minute, by day, by night and in between', () => {
    const dusk = evaluateLook(19.25)
    for (const look of [DAY, NIGHT, dusk]) {
      let previous = everyone(1000, look)
      for (let step = 1; step <= 3000; step++) {
        const now = everyone(1000 + step * 0.02, look)
        now.forEach((creature, i) => {
          const was = previous[i]!.state
          const label = `${creature.species} ${creature.index} at t=${(1000 + step * 0.02).toFixed(2)}`
          // Under 25 cm/s: a dart, never a jump.
          expect(distance(creature.state.position, was.position), label).toBeLessThan(0.5)
          const turn = Math.abs(Math.atan2(Math.sin(creature.state.yaw - was.yaw), Math.cos(creature.state.yaw - was.yaw)))
          // Under 15 rad/s: a quick turn, never a flip.
          expect(turn, label).toBeLessThan(0.3)
          // Never tipped past its own limit, and never tipped quickly: under 5 rad/s.
          expect(Math.abs(creature.state.pitch), label).toBeLessThanOrEqual(PITCH_LIMIT[creature.species] + 1e-9)
          if (creature.species !== 'amano') {
            expect(Math.abs(creature.state.pitch - was.pitch), label).toBeLessThan(0.1)
          }
        })
        previous = now
      }
    }
  }, 60_000)

  it('stays clear through dusk, when the day and night behaviours blend', () => {
    const hits: string[] = []
    for (const hour of [19.05, 19.15, 19.25, 19.35, 19.45, 6.6, 6.9, 7.2]) {
      const look = evaluateLook(hour)
      for (let t = 0; t <= 120; t += 0.5) {
        for (const { species, index, state } of everyone(t, look)) {
          if (clips(habitat, species, state)) hits.push(`${hour} ${species} ${index} at t=${t}`)
          expect(state.position[1]).toBeLessThan(33)
        }
      }
    }
    expect(hits).toEqual([])
  })

  it('keeps every creature out of the Inside camera', () => {
    const eye = CAMERA_PRESETS.inside.position
    for (const look of [DAY, NIGHT, evaluateLook(19.25)]) {
      for (let t = 0; t <= 300; t += 0.5) {
        for (const { species, index, state } of everyone(t, look)) {
          // Clear of the camera by the creature's length, so none fills or cuts the view.
          expect(distance(state.position, eye), `${species} ${index} at t=${t}`).toBeGreaterThan(
            SPECIES[species].lengthCm / 2 + 1.5,
          )
        }
      }
    }
  })

  it('at night keeps the schools well back from the Inside camera', () => {
    // By night a school hangs almost still, so one stationed at the lens stays there:
    // twelve neons within 15 cm filled the view as dark shapes and hid the fern. By day
    // the schools pass the camera side-on and move on, so the limit is for the night.
    const eye = CAMERA_PRESETS.inside.position
    let nearest = Infinity
    for (let t = 0; t <= 1800; t += 0.5) {
      for (const species of ['blackNeon', 'blackEmperor'] as const) {
        for (let i = 0; i < SPECIES[species].count; i++) {
          nearest = Math.min(nearest, distance(stateOf(species, i, t, NIGHT).position, eye))
        }
      }
    }
    expect(nearest).toBeGreaterThan(NIGHT_EYE_ROOM)
  })

  it('by day rests each kuhli dug in against the foot of a stone, a pebble or the wood', () => {
    const distances: number[] = []
    for (let i = 0; i < SPECIES.kuhli.count; i++) {
      // Find a moment when it is not this one's turn to peek.
      const resting = [13, 39, 65].map((t) => stateOf('kuhli', i, t, DAY)).find((k) => k.buried >= 0.6)
      expect(resting, `kuhli ${i}`).toBeDefined()
      const [x, y, z] = resting!.position
      // Only the top of its back shows: under 7.5 mm above the substrate under its middle (it
      // lies a little higher where the ground rises beside it, and the rise hides the rest).
      expect(y + BODY.kuhli.radius - substrateTop(x, z), `kuhli ${i}`).toBeLessThan(0.75)
      distances.push(footDistance(hardscape, x, z))
    }
    // The nearest stone, pebble or wood 3 cm or more tall is within 3.5 cm of each kuhli's
    // middle (the loach itself is under a centimetre wide), and within 2.5 cm of most.
    for (const d of distances) expect(d).toBeLessThanOrEqual(3.5)
    expect(distances.filter((d) => d <= 2.5).length).toBeGreaterThanOrEqual(3)
  })

  it('is pure: the same question always has the same answer', () => {
    for (const { species, index, state } of everyone(123.456, DAY)) {
      everyone(999, NIGHT)
      expect(stateOf(species, index, 123.456, DAY)).toEqual(state)
    }
  })

  it('keeps a school together and alive: neons stay close, lead and lag, and do not loop in a minute', () => {
    const at = (t: number) =>
      Array.from({ length: SPECIES.blackNeon.count }, (_, i) => stateOf('blackNeon', i, t, DAY).position)
    for (let t = 0; t <= 300; t += 5) {
      const fish = at(t)
      const centre = [0, 1, 2].map((axis) => fish.reduce((sum, p) => sum + p[axis]!, 0) / fish.length)
      for (const p of fish) expect(distance(p, centre)).toBeLessThan(14)
      // No two on the same spot (the school draws together where the water narrows).
      for (let i = 0; i < fish.length; i++) {
        for (let j = i + 1; j < fish.length; j++) expect(distance(fish[i]!, fish[j]!)).toBeGreaterThan(0.5)
      }
    }
    // The school is somewhere else a minute later, and not back where it was.
    for (const t of [0, 40, 110, 200]) {
      const a = at(t)[0]!
      for (const later of [60, 120]) expect(distance(a, at(t + later)[0]!)).toBeGreaterThan(1)
    }
    // Speeds differ between fish and over time.
    const speeds = Array.from({ length: 40 }, (_, k) => stateOf('blackNeon', k % 12, k * 7.3, DAY).speed)
    expect(Math.max(...speeds) / Math.min(...speeds)).toBeGreaterThan(1.5)
  })

  it('slows the schools down at night and rests the medaka', () => {
    const meanSpeed = (species: SpeciesId, look: Look) => {
      let total = 0
      let n = 0
      for (let t = 0; t < 300; t += 3) {
        for (let i = 0; i < SPECIES[species].count; i++) {
          total += stateOf(species, i, t, look).speed
          n++
        }
      }
      return total / n
    }
    expect(meanSpeed('blackNeon', NIGHT)).toBeLessThan(meanSpeed('blackNeon', DAY) * 0.6)
    expect(meanSpeed('midnightMedaka', NIGHT)).toBeLessThan(0.5)
    expect(meanSpeed('midnightMedaka', DAY)).toBeGreaterThan(1.5)
  })

  it('at night: emperors stay under 13 cm and within 14 cm of a stone at least 3 cm tall', () => {
    let low = 0
    let near = 0
    let count = 0
    for (let t = 0; t < 300; t += 5) {
      for (let i = 0; i < SPECIES.blackEmperor.count; i++) {
        const { position } = stateOf('blackEmperor', i, t, NIGHT)
        if (position[1] < 13) low++
        if (stoneDistance(hardscape, position) <= 14) near++
        count++
      }
    }
    expect(low / count).toBeGreaterThan(0.95)
    expect(near / count).toBeGreaterThan(0.85)
  })

  it('at night: neons hang near the plants at the mouth of the sand river, lower than by day', () => {
    // These fish swim close to the plants. Their water is between the left-bank
    // plants and the fern; every fish is within reach of a leaf most of the time.
    let total = 0
    let count = 0
    let byLeaf = 0
    for (let t = 0; t < 300; t += 5) {
      for (let i = 0; i < SPECIES.blackNeon.count; i++) {
        const position = stateOf('blackNeon', i, t, NIGHT).position
        const [x, y, z] = position
        expect(x).toBeGreaterThan(-22)
        expect(x).toBeLessThan(8)
        expect(z).toBeGreaterThan(-3)
        expect(z).toBeLessThan(19)
        if (leaves.near(position, NEAR_PLANTS_CM)) byLeaf++
        total += y
        count++
      }
    }
    expect(total / count).toBeLessThan(17)
    expect(byLeaf / count).toBeGreaterThan(0.6)
  })

  it('wraps the swim phase and reports a speed', () => {
    for (const { state } of [...everyone(5, DAY), ...everyone(1e6, NIGHT)]) {
      expect(state.swimPhase).toBeGreaterThanOrEqual(0)
      expect(state.swimPhase).toBeLessThan(Math.PI * 2)
      expect(state.speed).toBeGreaterThanOrEqual(0)
      expect(state.speed).toBeLessThan(30)
      expect(state.presence).toBeGreaterThanOrEqual(0)
      expect(state.presence).toBeLessThanOrEqual(1)
    }
  })

  it("builds the swimmers' floors, the clear water and the bottom-dwellers' routes before the first frame", () => {
    const firstFrame = (field: ObstacleField) => {
      const start = performance.now()
      for (const id of IDS) {
        for (let index = 0; index < SPECIES[id].count; index++) creatureState(id, index, 5, DAY, field)
      }
      return performance.now() - start
    }
    const prepared = obstacleFieldOf(placed).clone()
    prepareCreatures(prepared)
    const warm = firstFrame(prepared)
    const unprepared = obstacleFieldOf(placed).clone()
    const cold = firstFrame(unprepared)
    expect(cold).toBeGreaterThan(200)
    expect(warm).toBeLessThan(cold / 3)
    // And it changes nothing about where anyone is.
    for (const id of IDS) {
      expect(creatureState(id, 0, 99, DAY, unprepared).position).toEqual(creatureState(id, 0, 99, DAY, prepared).position)
    }
  })

  it('works from the hardscape field alone', () => {
    const plain = obstacleFieldOf(resolveHardscape(lastSource!))
    const state = creatureState('blackNeon', 0, 10, DAY, plain)
    expect(plain.isInside({ x: state.position[0], y: state.position[1], z: state.position[2] }, BODY.blackNeon.allowance)).toBe(false)
  })
})

describe('the kuhli body', () => {
  // The swim wave of a loach, as `SWIM.kuhli` in the fish material has it.
  const SHAPE: SwimShape = { wave: 1.6, stiffness: 0.75, sweep: 0.62, cruise: 2 }
  const profile = (index: number, speed: number, turn: number, beat = 0) =>
    Array.from({ length: 21 }, (_, k) => bendAt(SHAPE, loachSwing(SHAPE, index, speed, turn, beat), k / 20))

  it('uses the swim wave of the fish material', () => {
    const source = readFileSync(resolve(import.meta.dirname, '../src/render/materials/fish.ts'), 'utf8')
    expect(source).toContain('kuhli: { wave: 1.6, stiffness: 0.75, sweep: 0.62, cruise: 2 }')
  })

  it('lies in an S when it rests, a different one for each loach', () => {
    const phases: number[] = []
    for (let index = 0; index < SPECIES.kuhli.count; index++) {
      const shape = profile(index, 0, 0)
      // Both sides of the line of its head, by a clear margin: an S, not a bow.
      expect(Math.max(...shape), `kuhli ${index}`).toBeGreaterThan(0.2)
      expect(Math.min(...shape), `kuhli ${index}`).toBeLessThan(-0.2)
      // And no more than a gentle one.
      expect(Math.max(...shape.map(Math.abs)), `kuhli ${index}`).toBeLessThanOrEqual(REST_SWING * 1.07 + 1e-9)
      phases.push(loachSwing(SHAPE, index, 0, 0, 3).phase)
    }
    phases.sort((a, b) => a - b)
    for (let i = 1; i < phases.length; i++) expect(phases[i]! - phases[i - 1]!).toBeGreaterThan(0.3)
    // Resting, it ignores the tail beat.
    expect(profile(2, 0, 0, 0)).toEqual(profile(2, 0, 0, 4))
  })

  it('lies in one S, not a wriggle: its body crosses the line of its head once', () => {
    for (let index = 0; index < SPECIES.kuhli.count; index++) {
      const swing = loachSwing(SHAPE, index, 0, 0, 0)
      // Finely, and leaving out the head, which hardly moves.
      const shape = Array.from({ length: 91 }, (_, k) => bendAt(SHAPE, swing, 0.1 + k / 100))
        // A sample that lands on the crossing itself is on neither side.
        .filter((value) => Math.abs(value) > 1e-9)
      const crossings = shape.filter((value, k) => k > 0 && Math.sign(value) !== Math.sign(shape[k - 1]!)).length
      expect(crossings, `kuhli ${index}`).toBe(1)
      // Fewer waves along the body than when it swims.
      expect(swing.wave, `kuhli ${index}`).toBeLessThan(1)
    }
    // Swimming, it has the eel's full wave again.
    expect(loachSwing(SHAPE, 0, 2, 0, 0).wave).toBeCloseTo(SHAPE.wave, 2)
  })

  it('lies in an S whenever it is seen resting or peeking, by day and by night', () => {
    let seen = 0
    for (const look of [DAY, NIGHT]) {
      for (let t = 0; t <= 300; t += 1) {
        for (let index = 0; index < SPECIES.kuhli.count; index++) {
          const state = stateOf('kuhli', index, t, look)
          if (!state.visible || state.speed > 0.1 || Math.abs(state.turn) > 0.1) continue
          const shape = loachSwing(SHAPE, index, state.speed, state.turn, state.swimPhase)
          expect(shape.swing, `kuhli ${index} at t=${t}`).toBeGreaterThan(0.6)
          seen++
        }
      }
    }
    expect(seen).toBeGreaterThan(50)
  })

  it('bends its body to follow a turn: to the left for a left turn, to the right for a right one', () => {
    // The tip of the tail, as the average of how far the last fifth of the body lies to the
    // right of the line of its head. A turn swings it toward the inside of the turn from
    // wherever the loach's rest S had it.
    const tip = (index: number, turn: number) => {
      const shape = profile(index, 0, turn)
      return shape.slice(16).reduce((a, b) => a + b, 0) / 5
    }
    for (let index = 0; index < SPECIES.kuhli.count; index++) {
      expect(tip(index, 2.2) - tip(index, 0), `kuhli ${index}`).toBeLessThan(-0.5)
      expect(tip(index, -2.2) - tip(index, 0), `kuhli ${index}`).toBeGreaterThan(0.5)
    }
    // The curve phase puts the tail to the right.
    expect(bendAt(SHAPE, { phase: curvePhase(SHAPE), swing: 1, wave: SHAPE.wave }, 1)).toBeGreaterThan(0.3)
  })

  it('changes its bend smoothly from resting to swimming and into and out of a turn', () => {
    const arrow = (speed: number, turn: number) => {
      const { phase, swing } = loachSwing(SHAPE, 3, speed, turn, 1.2)
      return [swing * Math.cos(phase), swing * Math.sin(phase)]
    }
    for (const along of ['speed', 'turn'] as const) {
      let previous = arrow(0, along === 'turn' ? -3 : 0)
      for (let step = 1; step <= 300; step++) {
        const now = along === 'speed' ? arrow(step * 0.01, 0) : arrow(0, -3 + step * 0.02)
        expect(Math.hypot(now[0]! - previous[0]!, now[1]! - previous[1]!), along).toBeLessThan(0.06)
        previous = now
      }
    }
  })

  it('swims with the wave of its tail beat once it is moving', () => {
    const swimming = loachSwing(SHAPE, 1, 2, 0, 1.7)
    expect(swimming.phase).toBeCloseTo(1.7, 1)
    expect(swimming.swing).toBeCloseTo(SHAPE.sweep, 1)
  })
})

describe('creature against creature', () => {
  /** The share of sampled moments at which some pair of `species` has body axes within `gap` cm. */
  const touching = (species: SpeciesId, look: Look, axisCm: number, gap: number, seconds: number) => {
    let moments = 0
    let hit = 0
    for (let t = 0; t <= seconds; t += 1) {
      const bodies = Array.from({ length: SPECIES[species].count }, (_, i) => stateOf(species, i, t, look))
        // In view: not a kuhli that is still mostly under the substrate.
        .filter((state) => state.visible && state.presence >= 0.5)
        .map((state) => bodyAxis(state.position, state.yaw, axisCm))
      moments++
      let any = false
      for (let a = 0; a < bodies.length && !any; a++) {
        for (let b = a + 1; b < bodies.length && !any; b++) {
          if (segmentDistance(...bodies[a]!, ...bodies[b]!) < gap) any = true
        }
      }
      if (any) hit++
    }
    return hit / moments
  }

  it('never puts one kuhli through another at night: where two cross, one lies over the other', () => {
    // Each loach as a straight 8 cm line along its heading (the body is 9 cm and bends).
    // Two bodies 0.84 cm thick are clear of each other when those lines are that far
    // apart, sideways or one above the other.
    expect(touching('kuhli', NIGHT, 8, 2 * KUHLI.radius - 0.02, 1800)).toBe(0)
    expect(touching('kuhli', evaluateLook(19.3), 8, 2 * KUHLI.radius - 0.02, 600)).toBe(0)
  })

  it('keeps the loaches mostly on the sand at night: lying over another is the exception', () => {
    // Each loach has a loop of its own where the sand has room, so most of the time
    // each is on the sand. Measured over 30 minutes: on the sand 71.7% of loach-moments,
    // partly or wholly over one other 26.2%, over two 2.1%, higher 0.1%; never more than
    // 2.65 cm up. A loach lifts as a whole, level, so when only its head crosses another
    // its tail is off the sand too.
    const share = [0, 0, 0]
    let highest = 0
    let n = 0
    for (let t = 0; t <= 1800; t += 1) {
      for (let i = 0; i < SPECIES.kuhli.count; i++) {
        const { position, buried } = stateOf('kuhli', i, t, NIGHT)
        const rise = position[1] - (substrateTop(position[0], position[2]) + BODY.kuhli.radius * (1 - 2 * buried))
        highest = Math.max(highest, rise)
        share[rise < 0.6 ? 0 : rise < 1.5 ? 1 : 2]!++
        n++
      }
    }
    expect(share[0]! / n).toBeGreaterThan(0.7)
    expect(share[2]! / n).toBeLessThan(0.03)
    expect(highest).toBeLessThan(2.8)
  })

  it('by day no two kuhlis in view touch either', () => {
    expect(touching('kuhli', DAY, 8, 2 * KUHLI.radius - 0.02, 900)).toBe(0)
  })

  it('keeps the schools from meeting body to body more often than they do today', () => {
    // A measure, not a guarantee. Each fish is a straight line three-quarters of its
    // length; two lines within 0.35 cm (neons) or 0.4 cm (emperors) are bodies passing
    // through each other. Measured over 30 minutes: neons 14.5% of moments by day and
    // 11.7% at night, emperors 10.4% and 15.2%.
    //
    // It is not zero because a school's places are drawn together wherever its water
    // narrows (`reach` in sim/fauna/water.ts), with no rule keeping two fish apart; at
    // preset distance it doesn't show. A fix means giving each fish room in that
    // clamp. Until then this keeps it from getting worse.
    // The sample is the same every run, so each limit sits just above what was measured.
    expect(touching('blackNeon', DAY, 3, 0.35, 1800)).toBeLessThan(0.15)
    expect(touching('blackNeon', NIGHT, 3, 0.35, 1800)).toBeLessThan(0.125)
    expect(touching('blackEmperor', DAY, 3.6, 0.4, 1800)).toBeLessThan(0.11)
    expect(touching('blackEmperor', NIGHT, 3.6, 0.4, 1800)).toBeLessThan(0.16)
  })
})

let lastSource: Awaited<ReturnType<typeof loadNodeHardscape>> | undefined
beforeAll(async () => {
  lastSource = await loadNodeHardscape()
})
