// What the labels say and where they point. Pure: no DOM, no renderer.

import { Vector3 } from 'three'
import { PLANTS, SPECIES, TANK, type PlantId, type SpeciesId } from '../../data/build'
import { evaluateLook, PRESET_TIMES, type Look } from '../../render/timeOfDay'
import { creatureState } from '../../sim/fauna/behaviour'
import type { ObstacleField } from '../../sim/obstacles'
import type { Hardscape } from '../hardscape/source'
import { buildPlantInstances } from '../plants/layout'

export interface LabelEntry {
  /** `species:<id>`, `plant:<id>` or `stone`. Stable, for keys. */
  id: string
  text: string
  /** The point the tag is tied to, in the tank (cm). */
  position: [number, number, number]
  /** True when there is nothing in view for the tag to point at just now: don't draw it. */
  hidden?: boolean
}

/** How far above the thing a tag's point sits, in cm. */
const LIFT = { creature: 1.6, plant: 1.2, stone: 1 }

/** How far up a plant its tag points, as a share of the species' height above the root. */
const PLANT_HEIGHT_SHARE = 0.7

/** Tags stay this far inside the glass and under the rim. */
const MARGIN = 0.5

const DAY = evaluateLook(PRESET_TIMES.midday)

function inTank(x: number, y: number, z: number): [number, number, number] {
  const halfW = TANK.outer.w / 2 - TANK.glass - MARGIN
  const halfD = TANK.outer.d / 2 - TANK.glass - MARGIN
  return [
    Math.min(halfW, Math.max(-halfW, x)),
    Math.min(TANK.outer.h - MARGIN, Math.max(MARGIN, y)),
    Math.min(halfD, Math.max(-halfD, z)),
  ]
}

/** Enough of the animal is out of the substrate to point at. */
const inView = (state: { visible: boolean; presence: number }) => state.visible && state.presence > 0.5

const centre = new Vector3()

/**
 * Makes `labelEntries(t, look)` for a tank: one tag per species, one per plant and one
 * for the stone. `t` is the creatures' clock in seconds; `look` only matters for where
 * they are (day or night).
 *
 * A species tag follows one animal, the first of its kind that is in view, so it points
 * at a fish and not at the empty middle of a group. The rest never move, and are worked
 * out once here.
 *
 * `field` is the habitat the creatures live in. Without it (their model failed to load)
 * there are no species tags.
 */
export function createLabeller(
  hardscape: Hardscape,
  field: ObstacleField | null,
): (t: number, look?: Look) => LabelEntry[] {
  const plants = buildPlantInstances(hardscape)
  const still: LabelEntry[] = (Object.keys(PLANTS) as PlantId[]).map((id) => {
    const { bounds, anchors } = plants[id]
    // A species may grow in several clumps, and the middle of them all is often open
    // water. So the tag goes on one plant: the one rooted nearest the middle.
    bounds.getCenter(centre)
    let root: [number, number, number] = [centre.x, bounds.min.y, centre.z]
    let nearest = Infinity
    for (const anchor of anchors) {
      const distance = Math.hypot(anchor[0] - centre.x, anchor[2] - centre.z)
      if (distance < nearest) {
        nearest = distance
        root = anchor
      }
    }
    // Part-way up it: the top of the species' bounds may belong to another clump.
    const y = root[1] + PLANT_HEIGHT_SHARE * Math.max(0, bounds.max.y - root[1])
    return {
      id: `plant:${id}`,
      text: PLANTS[id].label,
      position: inTank(root[0], y + LIFT.plant, root[2]),
    }
  })

  // The stone tag goes on the tallest stone, which is the one the eye finds first.
  const tallest = hardscape.stones.reduce((a, b) => (b.bounds.max.y > a.bounds.max.y ? b : a))
  tallest.bounds.getCenter(centre)
  still.push({
    id: 'stone',
    text: 'River stone',
    position: inTank(centre.x, tallest.bounds.max.y + LIFT.stone, centre.z),
  })

  const species = Object.keys(SPECIES) as SpeciesId[]

  return (t, look = DAY) => {
    if (!field) return still
    const moving: LabelEntry[] = species.map((id) => {
      // The first animal that is plainly in view; failing that, the one most nearly so.
      let state = creatureState(id, 0, t, look, field)
      for (let i = 1; i < SPECIES[id].count && !inView(state); i++) {
        const next = creatureState(id, i, t, look, field)
        if (inView(next) || next.presence > state.presence) state = next
      }
      const [x, y, z] = state.position
      const entry: LabelEntry = {
        id: `species:${id}`,
        text: `${SPECIES[id].label} ×${SPECIES[id].count}`,
        position: inTank(x, y + LIFT.creature, z),
      }
      // Kuhlis spend the day dug in. With none out, the tag would point at bare sand.
      if (!inView(state)) entry.hidden = true
      return entry
    })
    return [...moving, ...still]
  }
}
