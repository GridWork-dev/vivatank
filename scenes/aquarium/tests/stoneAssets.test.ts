import { meshNode } from '../../../src/shared/tests/modelGeometry'
import stoneMeasurements from './fixtures/stones.json'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Document, NodeIO, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { beforeAll, describe, expect, it } from 'vitest'
import { glbNodeVolumeL } from '../../../tools/glb-volume.mjs'

const volumeL = glbNodeVolumeL as (path: string, node: string) => Promise<number>

const ASSETS = resolve(import.meta.dirname, '../../../public/assets')
const STONES_GLB = resolve(ASSETS, 'stones.glb')
const DRIFTWOOD = resolve(ASSETS, 'driftwood.glb')

const range = (n: number, width: number, from = 1) => Array.from({ length: n }, (_, i) => String(i + from).padStart(width, '0'))
const TALL = range(3, 1).map((i) => `stone_tall_${i}`)
const MID = range(8, 1).map((i) => `stone_mid_${i}`)
const PEBBLES = range(25, 2).map((i) => `pebble_${i}`)
const STONES = [...TALL, ...MID, ...PEBBLES]
const FERN_ATTACH = range(16, 2, 0).map((i) => `attach_fern_${i}`)
const ANUBIAS_ATTACH = range(10, 2, 0).map((i) => `attach_anubias_${i}`)

type Vec3 = [number, number, number]
interface Geometry {
  positions: Vec3[]
  normals: Vec3[]
  min: Vec3
  max: Vec3
}

/** World-space vertices, normals and bounds of a mesh node. */
function geometryOf(node: Node): Geometry {
  const meshOwner = meshNode(node)
  const mesh = meshOwner.getMesh()
  if (!mesh) throw new Error(`${node.getName()} has no mesh`)
  const m = meshOwner.getWorldMatrix()
  const positions: Vec3[] = []
  const normals: Vec3[] = []
  const min: Vec3 = [Infinity, Infinity, Infinity]
  const max: Vec3 = [-Infinity, -Infinity, -Infinity]
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')
    const nor = prim.getAttribute('NORMAL')
    if (!pos) continue
    const point: Vec3 = [0, 0, 0]
    const direction: Vec3 = [0, 0, 0]
    for (let i = 0; i < pos.getCount(); i++) {
      const [x, y, z] = pos.getElement(i, point)
      const w: Vec3 = [
        m[0]! * x + m[4]! * y + m[8]! * z + m[12]!,
        m[1]! * x + m[5]! * y + m[9]! * z + m[13]!,
        m[2]! * x + m[6]! * y + m[10]! * z + m[14]!,
      ]
      positions.push(w)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, w[k]!)
        max[k] = Math.max(max[k]!, w[k]!)
      }
      if (nor) {
        const [nx, ny, nz] = nor.getElement(i, direction)
        normals.push([
          m[0]! * nx + m[4]! * ny + m[8]! * nz,
          m[1]! * nx + m[5]! * ny + m[9]! * nz,
          m[2]! * nx + m[6]! * ny + m[10]! * nz,
        ])
      }
    }
  }
  return { positions, normals, min, max }
}

const sizeOf = (g: Geometry): Vec3 => [g.max[0] - g.min[0], g.max[1] - g.min[1], g.max[2] - g.min[2]]

describe('stones.glb', () => {
  let doc: Document
  let nodes: Map<string, Node>
  const geo = new Map<string, Geometry>()

  beforeAll(async () => {
    doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(STONES_GLB)
    nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]))
    for (const name of STONES) {
      const node = nodes.get(name)
      if (node) geo.set(name, geometryOf(node))
    }
  })

  it('exists and stays within the size budget', () => {
    expect(statSync(STONES_GLB).size).toBeLessThanOrEqual(12 * 1024 * 1024)
  })

  it('has every named node: 3 tall, 8 mid, 25 pebbles', () => {
    for (const name of STONES) expect(nodes.has(name), name).toBe(true)
    expect(STONES).toHaveLength(36)
  })

  it('embeds baked normal, ambient-occlusion and albedo maps', () => {
    const materials = doc.getRoot().listMaterials()
    expect(materials.length).toBeGreaterThan(0)
    for (const mat of materials) {
      expect(mat.getNormalTexture(), 'normal map').not.toBeNull()
      expect(mat.getOcclusionTexture(), 'AO map').not.toBeNull()
      expect(mat.getBaseColorTexture(), 'albedo map').not.toBeNull()
    }
  })

  it('tall stones are 14-17 cm tall', () => {
    for (const name of TALL) {
      const h = sizeOf(geo.get(name)!)[1]
      expect(h, name).toBeGreaterThanOrEqual(14)
      expect(h, name).toBeLessThanOrEqual(17)
    }
  })

  it('mid stones are 7-11 cm tall', () => {
    for (const name of MID) {
      const h = sizeOf(geo.get(name)!)[1]
      expect(h, name).toBeGreaterThanOrEqual(7)
      expect(h, name).toBeLessThanOrEqual(11)
    }
  })

  it('pebbles are 2-5 cm in their largest dimension', () => {
    for (const name of PEBBLES) {
      const d = Math.max(...sizeOf(geo.get(name)!))
      expect(d, name).toBeGreaterThanOrEqual(2)
      expect(d, name).toBeLessThanOrEqual(5)
    }
  })

  it('every piece rests on y = 0 with its origin at the footprint centre', () => {
    for (const name of STONES) {
      const g = geo.get(name)!
      expect(Math.abs(g.min[1]), name).toBeLessThan(0.01)
      const h = g.max[1] - g.min[1]
      const foot = g.positions.filter((p) => p[1] < g.min[1] + 0.12 * h)
      const cx = foot.reduce((s, p) => s + p[0], 0) / foot.length
      const cz = foot.reduce((s, p) => s + p[2], 0) / foot.length
      expect(Math.abs(cx), `${name} footprint x`).toBeLessThan(0.5)
      expect(Math.abs(cz), `${name} footprint z`).toBeLessThan(0.5)
    }
  })

  it('totals 6.0 L +/-10% (the model’s stone budget)', async () => {
    let total = 0
    for (const name of STONES) total += await volumeL(STONES_GLB, name)
    expect(total).toBeGreaterThanOrEqual(5.4)
    expect(total).toBeLessThanOrEqual(6.6)
  })

  it('measurements.volumeL and measurements.heightCm match the mesh within 2%', async () => {
    for (const name of STONES) {
      const measurements = stoneMeasurements[name as keyof typeof stoneMeasurements]
      const computed = await volumeL(STONES_GLB, name)
      expect(measurements.volumeL, `${name} volumeL`).toBeTypeOf('number')
      expect(Math.abs(measurements.volumeL! - computed) / computed, `${name} volumeL drift`).toBeLessThan(0.02)
      const h = sizeOf(geo.get(name)!)[1]
      expect(Math.abs(measurements.heightCm! - h) / h, `${name} heightCm drift`).toBeLessThan(0.02)
    }
  })

  it('every stone is a unique shape', () => {
    const signatures = new Set(STONES.map((n) => sizeOf(geo.get(n)!).map((v) => v.toFixed(2)).join('x')))
    expect(signatures.size).toBe(STONES.length)
  })
})

describe('driftwood.glb', () => {
  let doc: Document
  let nodes: Map<string, Node>

  beforeAll(async () => {
    doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(DRIFTWOOD)
    nodes = new Map(doc.getRoot().listNodes().map((n) => [n.getName(), n]))
  })

  it('exists and stays within the size budget', () => {
    expect(statSync(DRIFTWOOD).size).toBeLessThanOrEqual(6 * 1024 * 1024)
  })

  it('has both pieces with baked normal and AO maps', () => {
    for (const name of ['wood_fern', 'wood_anubias']) {
      const node = nodes.get(name)
      expect(node, name).toBeDefined()
      const mat = meshNode(node!).getMesh()!.listPrimitives()[0]!.getMaterial()!
      expect(mat.getNormalTexture(), `${name} normal map`).not.toBeNull()
      expect(mat.getOcclusionTexture(), `${name} AO map`).not.toBeNull()
    }
  })

  it('wood_fern is 18-22 cm long and wood_anubias 8-12 cm, both resting on y = 0', () => {
    const fern = sizeOf(geometryOf(nodes.get('wood_fern')!))
    const anubias = sizeOf(geometryOf(nodes.get('wood_anubias')!))
    expect(Math.max(...fern)).toBeGreaterThanOrEqual(18)
    expect(Math.max(...fern)).toBeLessThanOrEqual(22)
    expect(Math.max(...anubias)).toBeGreaterThanOrEqual(8)
    expect(Math.max(...anubias)).toBeLessThanOrEqual(12)
    expect(Math.abs(geometryOf(nodes.get('wood_fern')!).min[1])).toBeLessThan(0.01)
    expect(Math.abs(geometryOf(nodes.get('wood_anubias')!).min[1])).toBeLessThan(0.01)
  })

  it.each([
    ['wood_fern', FERN_ATTACH],
    ['wood_anubias', ANUBIAS_ATTACH],
  ] as const)('%s has its attach empties, on the surface with +Y along the normal', (wood, names) => {
    const g = geometryOf(nodes.get(wood)!)
    for (const name of names) {
      const empty = nodes.get(name)
      expect(empty, name).toBeDefined()
      expect(empty!.getMesh(), `${name} is an empty`).toBeNull()
      expect(empty!.getParentNode()?.getName(), `${name} parent`).toBe(wood)
      const m = empty!.getWorldMatrix()
      const pos: Vec3 = [m[12]!, m[13]!, m[14]!]
      const up: Vec3 = [m[4]!, m[5]!, m[6]!]
      const upLen = Math.hypot(...up)
      let best = -1
      let bestD = Infinity
      for (let i = 0; i < g.positions.length; i++) {
        const p = g.positions[i]!
        const d = Math.hypot(p[0] - pos[0], p[1] - pos[1], p[2] - pos[2])
        if (d < bestD) {
          bestD = d
          best = i
        }
      }
      expect(bestD, `${name} distance to surface`).toBeLessThan(0.1)
      const n = g.normals[best]!
      const nLen = Math.hypot(...n)
      const dot = (up[0] * n[0] + up[1] * n[1] + up[2] * n[2]) / (upLen * nLen)
      expect(dot, `${name} +Y vs surface normal`).toBeGreaterThan(0.9)
      expect(up[1] / upLen, `${name} leans upward`).toBeGreaterThan(0.2)
    }
  })
})
