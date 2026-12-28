// Where every plant grows, worked out from the layout map, the substrate and
// the placed hardscape. Pure: the same hardscape always gives the same plants. It runs
// in the browser and in the node tests.
//
// The species builders in `species/` make one plant each, in its own frame. This module
// stands each plant in the tank, turns and leans it until it fits inside the glass and
// clear of the stones, and gathers the leaves into batches for instanced drawing.

import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
} from 'three'
import { INNER, PLANTS, TANK, type PlantId } from '../../data/build'
import { cellToWorld } from '../../data/layout'
import { createRng } from '../../../../../src/shared/lib/rng'
import { flowStrength } from '../../render/flow'
import { ObstacleField } from '../../sim/obstacles'
import { addEquipmentKeepOut } from '../equipment/keepOut'
import { obstacleFieldOf, type Hardscape, type Placed } from '../hardscape/source'
import { substrateTop } from '../substrate/heightfield'
import { buildAnubiasNana } from './species/anubias-nana'
import { buildAnubiasPetiteCluster } from './species/anubias-petite'
import { buildBuceRhizome } from './species/buce'
import { buildCryptClump } from './species/crypt'
import { buildHygrophilaClump } from './species/hygrophila'
import { buildJavaFern } from './species/javaFern'
import { buildRotalaBunch } from './species/rotala'
import { SWAY } from './sway'
import type { LeafInstance, PlantBuild } from './types'

/** How far a leaf of each species can move as it sways, in cm. Layout leaves this much room. */
export const SWAY_REACH_CM = Object.fromEntries(
  Object.entries(SWAY).map(([id, sway]) => [id, sway.reach]),
) as Record<PlantId, number>

/** Leaves of one shape, drawn as one instanced mesh. */
interface LeafBatch {
  id: PlantId
  geometry: BufferGeometry
  count: number
  /** 16 numbers per leaf: its transform into the tank. */
  matrices: Float32Array
  /** 3 numbers per leaf: where its plant is rooted. The sway grows with distance from here. */
  anchor: Float32Array
  /**
   * 4 numbers per leaf: sway phase, flow strength at the plant, colour variation in
   * [-1, 1], and how far up its stem the leaf is (0 to 1; -1 for plants without stems).
   */
  sway: Float32Array
  matrixAt(index: number): Matrix4
}

/** The stems or rhizomes of one species, merged, in the tank, with `anchor` and `sway` per vertex. */
interface StemBatch {
  id: PlantId
  geometry: BufferGeometry
}

export type PlantSet = Record<
  PlantId,
  {
    leafCount: number
    /** Where the species is rooted: one point per plant, or per leaf for plants on wood. */
    anchors: [number, number, number][]
    /** The true extent of its leaves and stems in the tank. */
    bounds: Box3
    /** Clumps, rhizomes or bunches. */
    plants: number
    /** Upright stems, for the stem plant. */
    stems?: number
  }
>

export interface PlantScene {
  leaves: LeafBatch[]
  stems: StemBatch[]
  set: PlantSet
}

/** One plant stood in the tank. */
interface Planted {
  build: PlantBuild
  /** Takes the plant's frame to the tank. */
  matrix: Matrix4
  /** One root point for the plant, or one per leaf when each leaf has its own. */
  roots: Vector3[]
  perLeafRoots: boolean
  flow: number
}

/** Leaves stay this far inside the glass and under the surface, beyond their sway. */
const CLEARANCE = 0.3
/** Soil plants are pushed this far into the substrate, so they look planted. */
const PLANTED_DEPTH = 0.2
/** How many ways round a rooted plant is tried, and how sparse the quick look at its vertices is. */
const TURNS = 8
const QUICK = 5
/** A rooted plant within this distance of a pane leans and shifts away from it. */
const GLASS_SHY = 14
/** The highest any plant may reach: just under the water surface. */
const TOP = TANK.waterTop - 0.5
/**
 * Plants on the driftwood stop lower: the top 5 cm of open water in the middle of the
 * tank is the medaka's, and a leaf standing up into it would be in their way.
 */
const WOOD_PLANT_TOP = 28.4

/** The equipment in the water. No leaf or stem may be where a pipe or the thermometer is. */
const equipment = new ObstacleField()
// Widened by the most any plant sways plus its clearance, so one lookup per vertex is enough.
addEquipmentKeepOut(equipment, Math.max(...Object.values(SWAY).map((sway) => sway.reach)) + CLEARANCE)

const UP = new Vector3(0, 1, 0)
const point = new Vector3()

const leafMatrix = new Matrix4()

/** Visits the plant's vertices in the tank. `every` above 1 skips vertices, for a quick look. */
function eachVertex(
  build: PlantBuild,
  matrix: Matrix4,
  visit: (p: Vector3, leaf: number) => void,
  every = 1,
) {
  build.leaves.forEach((leaf, index) => {
    const position = build.leafGeometries[leaf.leaf]!.getAttribute('position')
    leafMatrix.multiplyMatrices(matrix, leaf.matrix)
    // Start at a different vertex on each leaf, so a quick look still covers every part of a leaf.
    for (let i = index % every; i < position.count; i += every) {
      visit(point.fromBufferAttribute(position, i).applyMatrix4(leafMatrix), index)
    }
  })
  if (build.stems) {
    const position = build.stems.getAttribute('position')
    for (let i = 0; i < position.count; i += every) {
      visit(point.fromBufferAttribute(position, i).applyMatrix4(matrix), -1)
    }
  }
}

/**
 * How badly a plant fits: vertices out of the water volume, and vertices inside
 * something solid. `every` above 1 looks at a sample of the vertices.
 */
function misfit(build: PlantBuild, matrix: Matrix4, field: ObstacleField, root: Vector3, every = 1) {
  const room = SWAY[build.id].reach + CLEARANCE
  let outside = 0
  let buried = 0
  eachVertex(build, matrix, (p) => {
    if (
      p.x < INNER.xMin + room ||
      p.x > INNER.xMax - room ||
      p.z < INNER.zMin + room ||
      p.z > INNER.zMax - room ||
      p.y > TOP ||
      equipment.isInside(p)
    ) {
      outside++
    } else if (p.y > root.y + 1 && field.isInside(p)) {
      buried++
    }
  }, every)
  return { outside, buried: buried * every }
}

interface SoilSpot {
  /** Where to plant, to start with. */
  x: number
  z: number
  /** Shrinks the whole plant, for stems that would otherwise break the surface. */
  fitHeight?: boolean
}

/**
 * Stands a rooted plant at a spot. Near the glass a rosette can't spread evenly, so this
 * tries a few plants of the species, each turned, leaned toward the middle of the tank
 * and moved inward a little, and keeps the one that fits inside the glass with the
 * fewest leaves in a stone.
 */
function plantInSoil(
  make: (seed: number) => PlantBuild,
  spot: SoilSpot,
  field: ObstacleField,
  seed: number,
): Planted {
  // Away from whichever glass is near: the closer the pane, the harder it pushes.
  const push = (gap: number) => Math.max(0, 1 - gap / GLASS_SHY)
  const inward = new Vector3(
    push(spot.x - INNER.xMin) - push(INNER.xMax - spot.x),
    0,
    push(spot.z - INNER.zMin) - push(INNER.zMax - spot.z),
  )
  if (inward.lengthSq() < 1e-6) inward.set(-Math.sign(spot.x) || 1, 0, 0)
  inward.normalize()
  const leanAxis = new Vector3().crossVectors(UP, inward).normalize()
  const cell = (x: number, z: number) => `${Math.floor((z + 25) / 10)},${Math.floor((x + 45) / 10)}`
  let best: { cost: number; planted: Planted } | undefined

  for (let attempt = 0; attempt < 4 && (!best || best.cost > 0); attempt++) {
    const build = make(seed + attempt * 101)
    for (const shift of [0, 1.5, 3, 4.5]) {
      const x = spot.x + inward.x * shift
      const z = spot.z + inward.z * shift
      // Stay in the layout cell the plant belongs to.
      if (cell(x, z) !== cell(spot.x, spot.z)) continue
      const root = new Vector3(x, substrateTop(x, z) - PLANTED_DEPTH, z)
      // Not on top of a stone or a pebble.
      if (field.topAt(x, z) - substrateTop(x, z) > 0.3) continue
      const scale = spot.fitHeight
        ? Math.min(1, (TOP - 0.1 - root.y) / build.boundsLocal.max.y)
        : 1
      for (const lean of [0, 0.2, 0.4, 0.6]) {
        for (let turn = 0; turn < TURNS; turn++) {
          const rotation = new Quaternion()
            .setFromAxisAngle(leanAxis, lean)
            .multiply(new Quaternion().setFromAxisAngle(UP, (turn / TURNS) * Math.PI * 2))
          const matrix = new Matrix4().compose(root, rotation, new Vector3(scale, scale, scale))
          // A quick look at a sample of the vertices rules most poses out; only one that
          // passes is checked in full.
          if (misfit(build, matrix, field, root, QUICK).outside > 0) continue
          const { outside, buried } = misfit(build, matrix, field, root)
          if (outside > 0) continue
          // Prefer few buried leaves, then little lean, then little moving.
          const cost = buried + lean * 6 + shift * 0.5
          if (!best || cost < best.cost) {
            best = {
              cost,
              planted: { build, matrix, roots: [root], perLeafRoots: false, flow: flowStrength(x, z) },
            }
          }
          // Upright, where it was meant to go, and touching nothing: look no further.
          if (cost === 0) return best.planted
        }
      }
    }
  }
  if (!best) throw new Error(`no room for ${make(seed).id} at ${spot.x}, ${spot.z}`)
  return best.planted
}

/** The stone standing in a layout cell. */
function stoneIn(hardscape: Hardscape, row: number, col: number): Placed {
  const { x, z } = cellToWorld(row, col)
  const stone = hardscape.stones.find((s) => {
    const centre = s.bounds.getCenter(new Vector3())
    return Math.abs(centre.x - x) < 5 && Math.abs(centre.z - z) < 5
  })
  if (!stone) throw new Error(`no stone in r${row}c${col}`)
  return stone
}

/**
 * A plant frame on a stone, for a plant glued to it: on an upward face inside the
 * stone's cell, well above the soil line, preferring faces turned to the front where
 * the plant can be seen. +y of the frame is the stone's surface normal.
 */
function frameOnStone(stone: Placed, row: number, col: number, turn: number): Matrix4 {
  const cell = cellToWorld(row, col)
  const position = stone.geometry.getAttribute('position')
  const normals = stone.geometry.getAttribute('normal')
  const normalMatrix = new Matrix3().getNormalMatrix(stone.matrix)
  const at = new Vector3()
  const normal = new Vector3()
  const bestAt = new Vector3()
  const bestNormal = new Vector3()
  let bestScore = -Infinity
  const height = stone.bounds.max.y - stone.bounds.min.y
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i).applyMatrix4(stone.matrix)
    if (Math.abs(at.x - cell.x) > 4.2 || Math.abs(at.z - cell.z) > 4.2) continue
    if (at.y < substrateTop(at.x, at.z) + 2.6) continue
    normal.fromBufferAttribute(normals, i).applyMatrix3(normalMatrix).normalize()
    if (normal.y < 0.55) continue
    const score = normal.y + 0.7 * normal.z + 0.6 * ((at.y - stone.bounds.min.y) / height)
    if (score > bestScore) {
      bestScore = score
      bestAt.copy(at)
      bestNormal.copy(normal)
    }
  }
  if (bestScore === -Infinity) throw new Error(`no upward face on the stone in r${row}c${col}`)

  // The rhizome runs along +x of the frame: level across the face, then turned a little.
  const across = new Vector3().crossVectors(UP, bestNormal)
  if (across.lengthSq() < 1e-6) across.set(1, 0, 0)
  across.normalize().applyAxisAngle(bestNormal, turn)
  const third = new Vector3().crossVectors(across, bestNormal)
  return new Matrix4().makeBasis(across, bestNormal, third).setPosition(bestAt)
}

function plantOnStone(build: PlantBuild, frame: Matrix4): Planted {
  const root = new Vector3().setFromMatrixPosition(frame)
  return {
    build,
    matrix: frame,
    roots: [root],
    perLeafRoots: false,
    flow: flowStrength(root.x, root.z),
  }
}

/**
 * A plant whose leaves each grow from an attach point on the driftwood. A leaf that
 * would cross the glass, break the surface or run into a stone is left out; a few plants
 * are tried until one keeps enough leaves.
 */
function plantOnWood(
  make: (seed: number, frames: Matrix4[]) => PlantBuild,
  frames: Matrix4[],
  field: ObstacleField,
  keep: { min: number; max: number; upright: boolean },
  seed: number,
): Planted {
  const identity = new Matrix4()
  let best: { build: PlantBuild; kept: number[] } | undefined
  for (let attempt = 0; attempt < 12; attempt++) {
    const build = make(seed + attempt * 67, frames)
    const room = SWAY[build.id].reach + CLEARANCE
    const faults = build.leaves.map(() => 0)
    const counts = build.leaves.map(() => 0)
    // A long leaf that hangs below where it grows from ends up lying on the sand: leave it out.
    if (keep.upright) {
      build.leaves.forEach((leaf, i) => {
        const e = leaf.matrix.elements
        if (e[5]! / Math.hypot(e[4]!, e[5]!, e[6]!) < 0.2) faults[i] = 1000
      })
    }
    eachVertex(build, identity, (p, leaf) => {
      if (leaf < 0) return
      counts[leaf]!++
      const out =
        p.x < INNER.xMin + room ||
        p.x > INNER.xMax - room ||
        p.z < INNER.zMin + room ||
        p.z > INNER.zMax - room ||
        p.y > WOOD_PLANT_TOP ||
        equipment.isInside(p)
      // One vertex out of the water rules a leaf out; so do many inside a stone.
      if (out) faults[leaf]! += 1000
      else if (field.isInside(p)) faults[leaf]!++
    })
    const kept = build.leaves
      .map((_, i) => i)
      .filter((i) => faults[i]! <= counts[i]! * 0.05)
      .slice(0, keep.max)
    if (!best || kept.length > best.kept.length) best = { build, kept }
    if (kept.length >= keep.max) break
  }
  if (!best || best.kept.length < keep.min) {
    throw new Error(`only ${best?.kept.length ?? 0} leaves fit on the wood, need ${keep.min}`)
  }
  const leaves = best.kept.map((i) => best.build.leaves[i]!)
  const roots = leaves.map((leaf) => new Vector3().setFromMatrixPosition(leaf.matrix))
  const middle = roots.reduce((sum, r) => sum.add(r), new Vector3()).divideScalar(roots.length)
  return {
    build: { ...best.build, leaves },
    matrix: identity,
    roots,
    perLeafRoots: true,
    flow: flowStrength(middle.x, middle.z),
  }
}

/** Stands every plant of the build in the tank. */
function plantAll(hardscape: Hardscape): Record<PlantId, Planted[]> {
  const field = obstacleFieldOf(hardscape)
  const soil = (
    make: (seed: number) => PlantBuild,
    spots: SoilSpot[],
    seed: number,
  ): Planted[] => spots.map((spot, i) => plantInSoil(make, spot, field, seed + i * 13))
  const onStone = (
    make: (seed: number) => PlantBuild,
    cells: [number, number][],
    seed: number,
  ): Planted[] =>
    cells.map(([row, col], i) =>
      plantOnStone(
        make(seed + i * 17),
        frameOnStone(stoneIn(hardscape, row, col), row, col, (i - 1) * 0.5),
      ),
    )

  return {
    // At the stone bases: r2c2, r3c1, r4c1 and r3c9 on the map (rows and columns from 1).
    crypt: soil(
      (seed) => buildCryptClump(createRng(seed)),
      [
        { x: -30.5, z: -10.5 },
        { x: -39.4, z: 0 },
        { x: -39.4, z: 10 },
        { x: 40.0, z: 3.4 },
      ],
      1100,
    ),
    // Back-left, r1c3 and r2c1.
    hygrophila: soil(
      (seed) => buildHygrophilaClump(createRng(seed)),
      [
        { x: -20, z: -19.4 },
        { x: -39, z: -10.6 },
      ],
      2200,
    ),
    // The back-left corner, r1c1–r1c2: three bunches, 30 stems.
    rotala: soil(
      (seed) => buildRotalaBunch(createRng(seed), 10),
      [
        { x: -39.0, z: -16.4, fitHeight: true },
        { x: -32.6, z: -19.2, fitHeight: true },
        { x: -28.4, z: -16.6, fitHeight: true },
      ],
      3300,
    ),
    // Glued on stones.
    buce: onStone(
      (seed) => buildBuceRhizome(createRng(seed)),
      [
        [1, 2],
        [1, 6],
        [2, 7],
      ],
      4400,
    ),
    anubiasPetite: onStone(
      (seed) => buildAnubiasPetiteCluster(createRng(seed)),
      [
        [2, 2],
        [3, 7],
      ],
      5500,
    ),
    // On the driftwood they arrive on.
    javaFern: [
      plantOnWood(
        (seed, frames) => buildJavaFern(createRng(seed), frames),
        hardscape.attach.wood_fern ?? [],
        field,
        { min: 12, max: 16, upright: true },
        6600,
      ),
    ],
    anubiasNana: [
      plantOnWood(
        (seed, frames) => buildAnubiasNana(createRng(seed), frames),
        hardscape.attach.wood_anubias ?? [],
        field,
        { min: 8, max: 10, upright: false },
        7700,
      ),
    ],
  }
}

function extentY(geometry: BufferGeometry): number {
  geometry.computeBoundingBox()
  return geometry.boundingBox!.max.y - geometry.boundingBox!.min.y
}

/** Gathers the leaves of a species into one batch per leaf shape. */
function batchLeaves(id: PlantId, planted: Planted[]): LeafBatch[] {
  // Each plant is built with its own copies of the species' few leaf shapes. One copy of
  // each shape is drawn for all of them; a leaf made for a slightly longer or shorter
  // copy is rescaled so it keeps the length it was given.
  const shapes = new Map<string, BufferGeometry>()
  const rows = new Map<string, { matrix: Matrix4; root: Vector3; leaf: LeafInstance; flow: number; grade: number }[]>()
  for (const plant of planted) {
    const height = plant.build.boundsLocal.max.y
    plant.build.leaves.forEach((leaf, index) => {
      const own = plant.build.leafGeometries[leaf.leaf]!
      if (!shapes.has(leaf.leaf)) shapes.set(leaf.leaf, own)
      const refit = extentY(own) / extentY(shapes.get(leaf.leaf)!)
      const matrix = new Matrix4()
        .multiplyMatrices(plant.matrix, leaf.matrix)
        .multiply(new Matrix4().makeScale(refit, refit, refit))
      // How far up the stem a stem plant's leaf sits, for its base-to-tip colour.
      const grade = plant.build.stems && id === 'rotala' ? leaf.matrix.elements[13]! / height : -1
      const root = plant.perLeafRoots ? plant.roots[index]! : plant.roots[0]!
      const list = rows.get(leaf.leaf) ?? []
      list.push({ matrix, root, leaf, flow: plant.flow, grade })
      rows.set(leaf.leaf, list)
    })
  }

  return [...rows.entries()].map(([key, list]) => {
    const matrices = new Float32Array(list.length * 16)
    const anchor = new Float32Array(list.length * 3)
    const sway = new Float32Array(list.length * 4)
    list.forEach((row, i) => {
      row.matrix.toArray(matrices, i * 16)
      row.root.toArray(anchor, i * 3)
      sway.set([row.leaf.phase, row.flow, row.leaf.tint, row.grade], i * 4)
    })
    return {
      id,
      geometry: shapes.get(key)!,
      count: list.length,
      matrices,
      anchor,
      sway,
      matrixAt: (index: number) => new Matrix4().fromArray(matrices, index * 16),
    }
  })
}

/** Merges the stems of a species into one geometry in the tank. */
function batchStems(id: PlantId, planted: Planted[]): StemBatch | undefined {
  const withStems = planted.filter((plant) => plant.build.stems)
  if (withStems.length === 0) return undefined
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const anchor: number[] = []
  const sway: number[] = []
  const index: number[] = []
  const p = new Vector3()
  const n = new Vector3()
  for (const plant of withStems) {
    const stems = plant.build.stems!
    const base = position.length / 3
    const normalMatrix = new Matrix3().getNormalMatrix(plant.matrix)
    const height = plant.build.boundsLocal.max.y
    const count = stems.getAttribute('position').count
    for (let i = 0; i < count; i++) {
      p.fromBufferAttribute(stems.getAttribute('position'), i)
      const grade = id === 'rotala' ? p.y / height : -1
      p.applyMatrix4(plant.matrix)
      n.fromBufferAttribute(stems.getAttribute('normal'), i).applyMatrix3(normalMatrix).normalize()
      position.push(p.x, p.y, p.z)
      normal.push(n.x, n.y, n.z)
      uv.push(stems.getAttribute('uv').getX(i), stems.getAttribute('uv').getY(i))
      anchor.push(...plant.roots[0]!.toArray())
      // Rhizomes are glued down and don't sway; upright stems sway with their leaves.
      sway.push(stems.getAttribute('phase').getX(i), id === 'rotala' ? plant.flow : 0, 0, grade)
    }
    const source = stems.getIndex()
    if (source) for (let i = 0; i < source.count; i++) index.push(base + source.getX(i))
    else for (let i = 0; i < count; i++) index.push(base + i)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchor), 3))
  geometry.setAttribute('sway', new BufferAttribute(new Float32Array(sway), 4))
  geometry.setIndex(index)
  return { id, geometry }
}

function stemCount(planted: Planted[]): number {
  let stems = 0
  for (const plant of planted) {
    const attribute = plant.build.stems?.getAttribute('stem')
    if (!attribute) continue
    const seen = new Set<number>()
    for (let i = 0; i < attribute.count; i++) seen.add(attribute.getX(i))
    stems += seen.size
  }
  return stems
}

const built = new WeakMap<Hardscape, PlantScene>()

/**
 * Every plant of the build, placed and gathered for drawing, with the summary of each
 * species. Worked out once per hardscape: the renderer and the creatures' habitat share it.
 */
export function buildPlants(hardscape: Hardscape): PlantScene {
  let scene = built.get(hardscape)
  if (!scene) {
    scene = layOut(hardscape)
    built.set(hardscape, scene)
  }
  return scene
}

function layOut(hardscape: Hardscape): PlantScene {
  const planted = plantAll(hardscape)
  const leaves: LeafBatch[] = []
  const stems: StemBatch[] = []
  const set = {} as PlantSet

  for (const id of Object.keys(PLANTS) as PlantId[]) {
    const plants = planted[id]
    leaves.push(...batchLeaves(id, plants))
    const stemBatch = batchStems(id, plants)
    if (stemBatch) stems.push(stemBatch)

    // Bounds of what is drawn: every vertex of every batched leaf, and the stems.
    const bounds = new Box3()
    const leafMatrix = new Matrix4()
    for (const batch of leaves.filter((b) => b.id === id)) {
      const position = batch.geometry.getAttribute('position')
      for (let i = 0; i < batch.count; i++) {
        leafMatrix.fromArray(batch.matrices, i * 16)
        for (let v = 0; v < position.count; v++) {
          bounds.expandByPoint(point.fromBufferAttribute(position, v).applyMatrix4(leafMatrix))
        }
      }
    }
    if (stemBatch) bounds.union(new Box3().setFromBufferAttribute(stemBatch.geometry.getAttribute('position') as BufferAttribute))
    set[id] = {
      leafCount: plants.reduce((n, plant) => n + plant.build.leaves.length, 0),
      anchors: plants.flatMap((plant) =>
        plant.roots.map((root) => root.toArray() as [number, number, number]),
      ),
      bounds,
      plants: plants.length,
      ...(id === 'rotala' ? { stems: stemCount(plants) } : {}),
    }
  }
  return { leaves, stems, set }
}

/** The summary of each species: how many leaves, where it is rooted and what space it fills. */
export function buildPlantInstances(hardscape: Hardscape): PlantSet {
  return buildPlants(hardscape).set
}
