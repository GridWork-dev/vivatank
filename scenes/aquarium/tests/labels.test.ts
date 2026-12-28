import { beforeAll, describe, expect, it } from 'vitest'
import { PLANTS, SPECIES, TANK, type PlantId, type SpeciesId } from '../src/data/build'
import { evaluateLook } from '../src/render/timeOfDay'
import { resolveHardscape } from '../src/scene/hardscape/source'
import { createLabeller, type LabelEntry } from '../src/scene/labels/entries'
import { creatureState, prepareCreatures } from '../src/sim/fauna/behaviour'
import type { ObstacleField } from '../src/sim/obstacles'
import { buildHabitatField } from '../src/sim/fauna/habitat'
import { loadNodeHardscape } from './support/nodeHardscape'

const DAY = evaluateLook(15)
const NIGHT = evaluateLook(22)

let labelEntries: (t: number, look?: typeof DAY) => LabelEntry[]
let withoutFauna: (t: number) => LabelEntry[]
let field: ObstacleField

beforeAll(async () => {
  const hardscape = resolveHardscape(await loadNodeHardscape())
  field = buildHabitatField(hardscape)
  prepareCreatures(field)
  labelEntries = createLabeller(hardscape, field)
  withoutFauna = createLabeller(hardscape, null)
})

const kind = (entries: LabelEntry[], prefix: string) => entries.filter((entry) => entry.id.startsWith(prefix))

describe('labelEntries', () => {
  it('has one entry per species, one per plant, and the stone', () => {
    const entries = labelEntries(0)
    expect(kind(entries, 'species:').length).toBe(5)
    expect(kind(entries, 'plant:').length).toBe(7)
    expect(entries.filter((entry) => entry.text === 'River stone').length).toBe(1)
    expect(entries.length).toBe(13)
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(13)
  })

  it('names each species with its head count', () => {
    const texts = labelEntries(0).map((entry) => entry.text)
    expect(texts).toContain('Black neon tetra ×12')
    expect(texts).toContain('Kuhli loach ×6')
    expect(texts).toContain('Amano shrimp ×10')
    for (const id of Object.keys(SPECIES) as SpeciesId[]) {
      expect(texts).toContain(`${SPECIES[id].label} ×${SPECIES[id].count}`)
    }
  })

  it('names each plant as the build sheet does', () => {
    const texts = labelEntries(0).map((entry) => entry.text)
    for (const id of Object.keys(PLANTS) as PlantId[]) expect(texts).toContain(PLANTS[id].label)
    expect(texts.some((text) => text.includes("'Blood Red'"))).toBe(true)
  })

  it('keeps every tag inside the tank, by day and by night, as the creatures move', () => {
    for (const look of [DAY, NIGHT]) {
      for (const t of [0, 7.3, 61, 333.3, 1800, 86399]) {
        for (const { id, position } of labelEntries(t, look)) {
          const [x, y, z] = position
          expect(Math.abs(x), `${id} x at ${t}`).toBeLessThanOrEqual(TANK.outer.w / 2 - TANK.glass)
          expect(Math.abs(z), `${id} z at ${t}`).toBeLessThanOrEqual(TANK.outer.d / 2 - TANK.glass)
          expect(y, `${id} y at ${t}`).toBeGreaterThanOrEqual(0)
          expect(y, `${id} y at ${t}`).toBeLessThanOrEqual(TANK.outer.h)
          for (const value of position) expect(Number.isFinite(value)).toBe(true)
        }
      }
    }
  })

  it('moves the species tags with the animals and leaves the rest where they are', () => {
    const a = labelEntries(10)
    const b = labelEntries(40)
    const at = (entries: LabelEntry[], id: string) => entries.find((entry) => entry.id === id)!.position
    expect(at(a, 'species:blackNeon')).not.toEqual(at(b, 'species:blackNeon'))
    expect(at(a, 'plant:rotala')).toEqual(at(b, 'plant:rotala'))
    expect(at(a, 'stone')).toEqual(at(b, 'stone'))
  })

  it('puts a plant tag over its plant and the stone tag on a stone', () => {
    const entries = labelEntries(0)
    const rotala = entries.find((entry) => entry.id === 'plant:rotala')!.position
    // The stem plant stands at the back left.
    expect(rotala[0]).toBeLessThan(-15)
    expect(rotala[2]).toBeLessThan(0)
    const stone = entries.find((entry) => entry.id === 'stone')!.position
    expect(stone[1]).toBeGreaterThan(8)
  })

  it('points the kuhli tag at a loach that is in view, and hides it when none is', () => {
    const kuhliAt = (t: number, look: typeof DAY) => labelEntries(t, look).find((entry) => entry.id === 'species:kuhli')!
    let shown = 0
    let hidden = 0
    for (let t = 0; t < 600; t += 1.5) {
      const tag = kuhliAt(t, DAY)
      const states = Array.from({ length: SPECIES.kuhli.count }, (_, i) => creatureState('kuhli', i, t, DAY, field))
      const best = states.reduce((a, b) => (b.presence > a.presence ? b : a))
      if (best.presence > 0.5) {
        // It points at a loach that is really out: within the tag's lift of one of them.
        expect(tag.hidden ?? false, `t=${t}`).toBe(false)
        const near = states.some(
          (state) =>
            state.presence > 0.5 &&
            Math.hypot(state.position[0] - tag.position[0], state.position[2] - tag.position[2]) < 0.01,
        )
        expect(near, `t=${t}`).toBe(true)
        shown++
      } else {
        // By day they are mostly dug in. A tag over bare sand would point at nothing.
        expect(tag.hidden, `t=${t}`).toBe(true)
        hidden++
      }
    }
    // By day the two groups take turns to peek, half a turn apart, so in practice there
    // is always one to point at and the hidden case is a safeguard this sample never meets.
    expect(shown).toBeGreaterThan(300)
    expect(shown + hidden).toBe(400)
    // At night they are all out.
    for (let t = 0; t < 120; t += 7) expect(kuhliAt(t, NIGHT).hidden ?? false).toBe(false)
    // Nothing else is ever hidden.
    for (const entry of labelEntries(33, DAY)) {
      if (entry.id !== 'species:kuhli') expect(entry.hidden ?? false).toBe(false)
    }
  })

  it('still labels the plants and the stone when the creatures failed to load', () => {
    const entries = withoutFauna(0)
    expect(kind(entries, 'species:').length).toBe(0)
    expect(kind(entries, 'plant:').length).toBe(7)
    expect(entries.length).toBe(8)
  })
})
