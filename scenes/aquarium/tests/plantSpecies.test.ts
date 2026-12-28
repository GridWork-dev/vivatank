import { describe, expect, it } from 'vitest'
import { BufferGeometry, Euler, Matrix4, Vector3 } from 'three'
import { createRng } from '../../../src/shared/lib/rng'
import type { PlantId } from '../src/data/build'
import { PLANT_COLORS, type PlantBuild } from '../src/scene/plants/types'
import { buildCryptClump } from '../src/scene/plants/species/crypt'
import { buildBuceRhizome } from '../src/scene/plants/species/buce'
import { buildAnubiasPetiteCluster } from '../src/scene/plants/species/anubias-petite'
import { buildHygrophilaClump } from '../src/scene/plants/species/hygrophila'
import { buildRotalaBunch } from '../src/scene/plants/species/rotala'
import { buildJavaFern } from '../src/scene/plants/species/javaFern'
import { buildAnubiasNana } from '../src/scene/plants/species/anubias-nana'

const SEEDS = Array.from({ length: 24 }, (_, i) => 1 + i * 7919)
const TAU = Math.PI * 2

/** Deterministic rotated + translated frames (identity would hide a wrong multiply order). */
function frames(n: number, seed: number): Matrix4[] {
  const rng = createRng(seed)
  const out: Matrix4[] = []
  for (let i = 0; i < n; i++) {
    const m = new Matrix4().makeRotationFromEuler(new Euler((rng() - 0.5) * 2.4, rng() * TAU, (rng() - 0.5) * 2.4))
    m.setPosition(new Vector3((rng() - 0.5) * 30, rng() * 12 - 2, (rng() - 0.5) * 20))
    out.push(m)
  }
  return out
}

interface Case {
  id: PlantId
  make: (seed: number) => PlantBuild
  count: [number, number] | ((seed: number) => [number, number])
  length: [number, number]
  /** Stems geometry must be present. */
  stems?: boolean
}

const CASES: Case[] = [
  { id: 'crypt', make: (s) => buildCryptClump(createRng(s)), count: [6, 10], length: [10, 15] },
  { id: 'buce', make: (s) => buildBuceRhizome(createRng(s)), count: [6, 10], length: [2, 3], stems: true },
  { id: 'anubiasPetite', make: (s) => buildAnubiasPetiteCluster(createRng(s)), count: [12, 18], length: [1, 1.5], stems: true },
  { id: 'hygrophila', make: (s) => buildHygrophilaClump(createRng(s)), count: [7, 11], length: [12, 18] },
  { id: 'rotala', make: (s) => buildRotalaBunch(createRng(s), 10), count: [200, 1000], length: [0.5, 1.9], stems: true },
  {
    id: 'javaFern',
    make: (s) => buildJavaFern(createRng(s), frames(12 + (s % 5), s)),
    count: (s) => [12 + (s % 5), 12 + (s % 5)],
    length: [15, 20],
  },
  {
    id: 'anubiasNana',
    make: (s) => buildAnubiasNana(createRng(s), frames(8 + (s % 3), s)),
    count: (s) => [8 + (s % 3), 8 + (s % 3)],
    length: [4, 6],
  },
]

const tmp = new Vector3()

function leafLength(build: PlantBuild, i: number): number {
  const leaf = build.leaves[i]!
  const g = build.leafGeometries[leaf.leaf]!
  g.computeBoundingBox()
  const extent = g.boundingBox!.max.y - g.boundingBox!.min.y
  return extent * tmp.setFromMatrixColumn(leaf.matrix, 1).length()
}

function positions(g: BufferGeometry): Vector3[] {
  const pos = g.getAttribute('position')
  const out: Vector3[] = []
  for (let i = 0; i < pos.count; i++) out.push(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)))
  return out
}

function flat(g: BufferGeometry | undefined): number[] {
  if (!g) return []
  const out: number[] = []
  for (const name of ['position', 'normal', 'uv', 'phase', 'stem']) {
    const a = g.getAttribute(name)
    if (!a) continue
    for (let i = 0; i < a.count; i++) {
      out.push(a.getX(i))
      if (a.itemSize > 1) out.push(a.getY(i))
      if (a.itemSize > 2) out.push(a.getZ(i))
    }
  }
  out.push(...Array.from(g.index?.array ?? []))
  return out
}

function signature(b: PlantBuild): unknown {
  return {
    id: b.id,
    leaves: b.leaves.map((l) => ({ m: l.matrix.toArray(), leaf: l.leaf, tint: l.tint, phase: l.phase })),
    geos: Object.keys(b.leafGeometries)
      .sort()
      .map((k) => [k, flat(b.leafGeometries[k])]),
    stems: flat(b.stems),
    bounds: [b.boundsLocal.min.toArray(), b.boundsLocal.max.toArray()],
  }
}

function triCount(g: BufferGeometry): number {
  return g.index ? g.index.count / 3 : g.getAttribute('position').count / 3
}

describe.each(CASES)('$id builder', (c) => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = signature(c.make(42))
    const b = signature(c.make(42))
    expect(b).toEqual(a)
    expect(signature(c.make(43))).not.toEqual(a)
  })

  it('leaf count, length, tint and phase are in range over many seeds', () => {
    for (const seed of SEEDS) {
      const build = c.make(seed)
      expect(build.id).toBe(c.id)
      const [lo, hi] = typeof c.count === 'function' ? c.count(seed) : c.count
      expect(build.leaves.length).toBeGreaterThanOrEqual(lo)
      expect(build.leaves.length).toBeLessThanOrEqual(hi)
      for (let i = 0; i < build.leaves.length; i++) {
        const leaf = build.leaves[i]!
        expect(build.leafGeometries[leaf.leaf]).toBeDefined()
        const len = leafLength(build, i)
        expect(len).toBeGreaterThanOrEqual(c.length[0])
        expect(len).toBeLessThanOrEqual(c.length[1])
        expect(leaf.tint).toBeGreaterThanOrEqual(-1)
        expect(leaf.tint).toBeLessThanOrEqual(1)
        expect(leaf.phase).toBeGreaterThanOrEqual(0)
        expect(leaf.phase).toBeLessThan(TAU)
        // right-handed: no mirrored instance
        expect(leaf.matrix.determinant()).toBeGreaterThan(0)
      }
    }
  })

  it('leaf geometry: UV in [0,1], finite, unit normals facing +z, base at the origin, tip at v = 1', () => {
    const build = c.make(7)
    expect(Object.keys(build.leafGeometries).length).toBeGreaterThanOrEqual(1)
    for (const g of Object.values(build.leafGeometries)) {
      const pos = g.getAttribute('position')
      const nor = g.getAttribute('normal')
      const uv = g.getAttribute('uv')
      expect(nor.count).toBe(pos.count)
      expect(uv.count).toBe(pos.count)
      let nz = 0
      let minV = Infinity
      let maxV = -Infinity
      let lowY = Infinity
      for (let i = 0; i < pos.count; i++) {
        for (const v of [pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i)]) {
          expect(Number.isFinite(v)).toBe(true)
        }
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0)
        expect(uv.getX(i)).toBeLessThanOrEqual(1)
        expect(uv.getY(i)).toBeGreaterThanOrEqual(0)
        expect(uv.getY(i)).toBeLessThanOrEqual(1)
        expect(Math.hypot(nor.getX(i), nor.getY(i), nor.getZ(i))).toBeCloseTo(1, 3)
        nz += nor.getZ(i)
        minV = Math.min(minV, uv.getY(i))
        maxV = Math.max(maxV, uv.getY(i))
        if (uv.getY(i) === 0) lowY = Math.min(lowY, pos.getY(i))
      }
      expect(nz / pos.count).toBeGreaterThan(0.5)
      expect(minV).toBe(0)
      expect(maxV).toBe(1)
      // v = 0 is the attachment point at the origin
      expect(Math.abs(lowY)).toBeLessThan(0.05)
      g.computeBoundingBox()
      // midrib column (u = 0.5) exists
      let mid = 0
      for (let i = 0; i < uv.count; i++) if (uv.getX(i) === 0.5) mid++
      expect(mid).toBeGreaterThan(2)
      // modest triangle count
      expect(triCount(g)).toBeLessThanOrEqual(600)
      // no leaf pokes below its own base more than a ruffle
      expect(g.boundingBox!.min.y).toBeGreaterThan(-0.5)
    }
  })

  it('boundsLocal contains every transformed leaf vertex and the stems', () => {
    for (const seed of [3, 99, 1234]) {
      const build = c.make(seed)
      const box = build.boundsLocal
      expect(box.isEmpty()).toBe(false)
      for (const leaf of build.leaves) {
        for (const p of positions(build.leafGeometries[leaf.leaf]!)) {
          expect(box.containsPoint(p.applyMatrix4(leaf.matrix))).toBe(true)
        }
      }
      if (build.stems) for (const p of positions(build.stems)) expect(box.containsPoint(p)).toBe(true)
    }
  })

  it('stems geometry is present exactly where expected and well formed', () => {
    const build = c.make(5)
    if (!c.stems) {
      expect(build.stems).toBeUndefined()
      return
    }
    const g = build.stems!
    expect(g).toBeDefined()
    for (const name of ['position', 'normal', 'uv', 'phase', 'stem']) expect(g.getAttribute(name)).toBeDefined()
    const uv = g.getAttribute('uv')
    const phase = g.getAttribute('phase')
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeGreaterThanOrEqual(0)
      expect(uv.getX(i)).toBeLessThanOrEqual(1)
      expect(uv.getY(i)).toBeGreaterThanOrEqual(0)
      expect(uv.getY(i)).toBeLessThanOrEqual(1)
      expect(phase.getX(i)).toBeGreaterThanOrEqual(0)
      expect(phase.getX(i)).toBeLessThan(TAU)
    }
    // outward-facing winding: signed volume of the closed-ish surface is positive-ish via normals
    const pos = g.getAttribute('position')
    const nor = g.getAttribute('normal')
    const idx = g.index!
    const a = new Vector3()
    const b = new Vector3()
    const cc = new Vector3()
    const face = new Vector3()
    const vn = new Vector3()
    let agree = 0
    for (let t = 0; t < idx.count; t += 3) {
      const [i0, i1, i2] = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)]
      a.fromBufferAttribute(pos, i0)
      b.fromBufferAttribute(pos, i1)
      cc.fromBufferAttribute(pos, i2)
      face.subVectors(b, a).cross(cc.sub(a))
      vn.fromBufferAttribute(nor, i0)
      if (face.dot(vn) > 0) agree++
    }
    expect(agree / (idx.count / 3)).toBeGreaterThan(0.95)
  })

  it('colours are defined', () => {
    expect(PLANT_COLORS[c.id].base).toMatch(/^#[0-9a-f]{6}$/i)
    expect(PLANT_COLORS[c.id].tip).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

describe('soil rosettes stay above the substrate and inside a sane footprint', () => {
  it.each([
    ['crypt', (s: number) => buildCryptClump(createRng(s)), 11],
    ['hygrophila', (s: number) => buildHygrophilaClump(createRng(s)), 15.5],
  ] as const)('%s', (_name, make, reach) => {
    for (const seed of SEEDS) {
      const build = make(seed)
      expect(build.boundsLocal.min.y).toBeGreaterThan(-0.5)
      const b = build.boundsLocal
      const rx = Math.max(Math.abs(b.min.x), Math.abs(b.max.x))
      const rz = Math.max(Math.abs(b.min.z), Math.abs(b.max.z))
      expect(rx).toBeLessThan(reach)
      expect(rz).toBeLessThan(reach)
    }
  })

  it('crypt leaf margin is rippled (a flat sheet would be under 0.4 cm thick)', () => {
    const build = buildCryptClump(createRng(11))
    const g = Object.values(build.leafGeometries)[0]!
    g.computeBoundingBox()
    expect(g.boundingBox!.max.z - g.boundingBox!.min.z).toBeGreaterThan(0.4)
  })
})

describe('bucephalandra and anubias petite sit on the surface', () => {
  it('buce leaves face up and hang off a rhizome of 4-8 cm along +x', () => {
    for (const seed of SEEDS) {
      const build = buildBuceRhizome(createRng(seed))
      let up = 0
      for (const leaf of build.leaves) up += tmp.setFromMatrixColumn(leaf.matrix, 2).normalize().y
      expect(up / build.leaves.length).toBeGreaterThan(0.3)
      const stems = build.stems!
      stems.computeBoundingBox()
      const sb = stems.boundingBox!
      expect(sb.max.x - sb.min.x).toBeGreaterThan(3.8)
      expect(sb.max.x - sb.min.x).toBeLessThan(8)
      expect(sb.min.y).toBeGreaterThan(-0.05)
      // every leaf base is on the rhizome
      const verts = positions(stems)
      for (const leaf of build.leaves) {
        const base = tmp.setFromMatrixPosition(leaf.matrix)
        const d = Math.min(...verts.map((v) => v.distanceTo(base)))
        expect(d).toBeLessThan(0.7)
      }
      expect(build.boundsLocal.min.y).toBeGreaterThan(-0.1)
    }
  })

  it('anubias petite is a tight cluster no wider than 5 cm', () => {
    for (const seed of SEEDS) {
      const b = buildAnubiasPetiteCluster(createRng(seed)).boundsLocal
      expect(b.max.x - b.min.x).toBeLessThan(5)
      expect(b.max.z - b.min.z).toBeLessThan(4)
      expect(b.max.y).toBeLessThan(2.5)
      expect(b.min.y).toBeGreaterThan(-0.1)
    }
  })
})

describe('rotala bunch', () => {
  it('has exactly the requested stems, each 20-28 cm tall, read from the stems geometry', () => {
    for (const stemCount of [1, 8, 10, 12]) {
      for (const seed of SEEDS.slice(0, 8)) {
        const build = buildRotalaBunch(createRng(seed), stemCount)
        const g = build.stems!
        const stem = g.getAttribute('stem')
        const pos = g.getAttribute('position')
        const ids = new Map<number, { min: number; max: number }>()
        for (let i = 0; i < pos.count; i++) {
          const id = stem.getX(i)
          const e = ids.get(id) ?? { min: Infinity, max: -Infinity }
          e.min = Math.min(e.min, pos.getY(i))
          e.max = Math.max(e.max, pos.getY(i))
          ids.set(id, e)
        }
        expect(ids.size).toBe(stemCount)
        for (const e of ids.values()) {
          expect(e.max - e.min).toBeGreaterThanOrEqual(20)
          expect(e.max - e.min).toBeLessThanOrEqual(28)
          expect(e.min).toBeGreaterThan(-0.2)
        }
      }
    }
  })

  it('three bunches totalling 25-35 stems stay under 29 cm and leaves carry exactly their stem phase', () => {
    const counts = [9, 11, 10]
    const total = counts.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThanOrEqual(25)
    expect(total).toBeLessThanOrEqual(35)
    for (const [i, n] of counts.entries()) {
      const build = buildRotalaBunch(createRng(100 + i), n)
      expect(build.boundsLocal.max.y).toBeLessThan(29)
      expect(build.boundsLocal.min.y).toBeGreaterThan(-0.2)
      const g = build.stems!
      const pos = g.getAttribute('position')
      const phase = g.getAttribute('phase')
      for (const leaf of build.leaves) {
        const base = tmp.setFromMatrixPosition(leaf.matrix)
        let best = Infinity
        for (let v = 0; v < pos.count; v++) {
          if (Math.abs(phase.getX(v) - leaf.phase) > 1e-5) continue
          best = Math.min(best, Math.hypot(pos.getX(v) - base.x, pos.getY(v) - base.y, pos.getZ(v) - base.z))
        }
        // a stem ring of the same phase lies within half a ring spacing of the leaf base
        expect(best).toBeLessThan(1.2)
      }
    }
  })

  it('shades from the base colour to the tip colour (green to orange-red)', () => {
    expect(PLANT_COLORS.rotala.base.toLowerCase()).not.toBe(PLANT_COLORS.rotala.tip.toLowerCase())
    const g = parseInt(PLANT_COLORS.rotala.base.slice(3, 5), 16)
    const rBase = parseInt(PLANT_COLORS.rotala.base.slice(1, 3), 16)
    const rTip = parseInt(PLANT_COLORS.rotala.tip.slice(1, 3), 16)
    expect(g).toBeGreaterThan(rBase)
    expect(rTip).toBeGreaterThan(200)
  })
})

describe('attach-frame builders (java fern, anubias nana)', () => {
  const makers = [
    { name: 'javaFern', fn: buildJavaFern },
    { name: 'anubiasNana', fn: buildAnubiasNana },
  ] as const

  it.each(makers)('$name: one leaf per frame, anchored on the frame, growing along its +y', ({ fn }) => {
    for (const n of [0, 1, 8, 10, 12, 16]) {
      const attach = frames(n, 17 + n)
      const before = attach.map((m) => m.toArray())
      const build = fn(createRng(5), attach)
      expect(build.leaves.length).toBe(n)
      // input frames are untouched
      expect(attach.map((m) => m.toArray())).toEqual(before)
      for (let i = 0; i < n; i++) {
        const frame = attach[i]!
        const m = build.leaves[i]!.matrix
        // leaf base is the frame origin
        expect(tmp.setFromMatrixPosition(m).distanceTo(new Vector3().setFromMatrixPosition(frame))).toBeLessThan(1e-4)
        // initial growth direction stays within 0.85 rad of the frame +y (the leaf tilt is at most 0.8)
        const frameY = new Vector3().setFromMatrixColumn(frame, 1).normalize()
        const leafY = new Vector3().setFromMatrixColumn(m, 1).normalize()
        expect(frameY.angleTo(leafY)).toBeLessThan(0.85)
        expect(m.determinant()).toBeGreaterThan(0)
      }
    }
  })

  it.each(makers)('$name: the same frame list at another pose moves the leaf rigidly with it', ({ fn }) => {
    const [frame] = frames(1, 3)
    const shift = new Matrix4().makeRotationY(0.7).setPosition(1, 2, 3)
    const a = fn(createRng(9), [frame!]).leaves[0]!.matrix
    const b = fn(createRng(9), [shift.clone().multiply(frame!)]).leaves[0]!.matrix
    const expected = shift.clone().multiply(a)
    expect(b.toArray().map((v) => Math.round(v * 1e4) / 1e4)).toEqual(expected.toArray().map((v) => Math.round(v * 1e4) / 1e4))
  })
})

describe('attach builders respond to the seed, not just to the frame list', () => {
  it.each([
    ['javaFern', buildJavaFern],
    ['anubiasNana', buildAnubiasNana],
  ] as const)('%s: one fixed frame list, two seeds', (_name, fn) => {
    const attach = frames(10, 77)
    const a = fn(createRng(1), attach).leaves.map((l) => l.matrix.toArray())
    const a2 = fn(createRng(1), attach).leaves.map((l) => l.matrix.toArray())
    const b = fn(createRng(2), attach).leaves.map((l) => l.matrix.toArray())
    expect(a2).toEqual(a)
    expect(b).not.toEqual(a)
  })
})

describe('triangle budget (informational)', () => {
  it('stays modest', () => {
    for (const c of CASES) {
      const build = c.make(1)
      let instanced = 0
      for (const l of build.leaves) instanced += triCount(build.leafGeometries[l.leaf]!)
      const stems = build.stems ? triCount(build.stems) : 0
      // a whole plant is at most 60k triangles (rotala bunch of 10 stems is the heaviest)
      expect(instanced + stems).toBeLessThan(60000)
    }
  })
})
