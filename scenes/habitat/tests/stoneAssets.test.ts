import { meshNode } from '../../../src/shared/tests/modelGeometry'
import stoneMeasurements from '../../aquarium/tests/fixtures/stones.json'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { Document, NodeIO, type Node } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { beforeAll, describe, expect, it } from 'vitest'
import { glbNodeVolumeL } from '../../../tools/glb-volume.mjs'

const volumeL = glbNodeVolumeL as (path: string, node: string) => Promise<number>

const ASSETS = resolve(import.meta.dirname, '../../../public/assets')
const STONES_GLB = resolve(ASSETS, 'stones.glb')

const range = (n: number, width: number, from = 1) => Array.from({ length: n }, (_, i) => String(i + from).padStart(width, '0'))
const TALL = range(3, 1).map((i) => `stone_tall_${i}`)
const MID = range(8, 1).map((i) => `stone_mid_${i}`)
const PEBBLES = range(25, 2).map((i) => `pebble_${i}`)
const STONES = [...TALL, ...MID, ...PEBBLES]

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
