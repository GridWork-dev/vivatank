import { Box3, BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three'
import type { PlantId } from '../../../data/build'
import type { LeafInstance, PlantBuild } from '../types'

export const TAU = Math.PI * 2
/** Golden angle in radians, for rosette phyllotaxis. */
export const GOLDEN = 2.399963229728653

export type Rng = () => number

export function clamp(x: number, a: number, b: number): number {
  return Math.min(b, Math.max(a, x))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function wrapPhase(p: number): number {
  const w = p % TAU
  return w < 0 ? w + TAU : w
}

const _x = new Vector3()
const _y = new Vector3()
const _z = new Vector3()

/**
 * Right-handed leaf matrix: +y along `dir`, +z (the upper face) as close to `hint` as it can be
 * while staying perpendicular to `dir`, rolled around +y by `roll`. `sx` scales across the blade,
 * `sy` along the length and the leaf's thickness/ruffle (sz = sy).
 */
export function leafMatrix(pos: Vector3, dir: Vector3, hint: Vector3, sx: number, sy: number, roll = 0): Matrix4 {
  _y.copy(dir).normalize()
  _z.copy(hint).addScaledVector(_y, -hint.dot(_y))
  if (_z.lengthSq() < 1e-8) {
    _z.set(0, 0, 1)
    if (Math.abs(_y.z) > 0.9) _z.set(1, 0, 0)
    _z.addScaledVector(_y, -_z.dot(_y))
  }
  _z.normalize()
  _x.crossVectors(_y, _z)
  if (roll !== 0) {
    const c = Math.cos(roll)
    const s = Math.sin(roll)
    _z.multiplyScalar(c).addScaledVector(_x, s).normalize()
    _x.crossVectors(_y, _z)
  }
  const m = new Matrix4()
  m.makeBasis(_x.clone().multiplyScalar(sx), _y.clone().multiplyScalar(sy), _z.clone().multiplyScalar(sy))
  m.setPosition(pos)
  return m
}

/** Length of the leaf geometry along its own y axis. */
export function leafExtentY(geometry: BufferGeometry): number {
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const box = geometry.boundingBox!
  return box.max.y - box.min.y
}

/**
 * Accumulates tubes (stems, rhizomes) into one geometry. Each tube is a separate run of vertices
 * with attributes position, normal, uv (u around, v along 0..1), phase and stem.
 */
export class TubeBuilder {
  private positions: number[] = []
  private normals: number[] = []
  private uvs: number[] = []
  private phases: number[] = []
  private stemIds: number[] = []
  private index: number[] = []
  private count = 0

  /**
   * Add a tube through `points` with `radii[i]` at each point. `ref` seeds the ring frame (any
   * direction not parallel to the first segment). Returns the stem id.
   */
  addTube(points: Vector3[], radii: number[], radial: number, phase: number, ref: Vector3): number {
    const id = this.count++
    const n = points.length
    const t = new Vector3()
    const n1 = new Vector3()
    const b1 = new Vector3()
    const prev = new Vector3()
    const base = this.positions.length / 3
    for (let k = 0; k < n; k++) {
      const p = points[k]!
      const a = points[Math.max(0, k - 1)]!
      const b = points[Math.min(n - 1, k + 1)]!
      t.subVectors(b, a).normalize()
      if (k === 0) {
        n1.copy(ref).addScaledVector(t, -ref.dot(t))
        if (n1.lengthSq() < 1e-8) n1.set(1, 0, 0).addScaledVector(t, -t.x)
        n1.normalize()
      } else {
        // Parallel transport: remove the tangent component from the previous normal.
        n1.copy(prev).addScaledVector(t, -prev.dot(t)).normalize()
      }
      prev.copy(n1)
      b1.crossVectors(t, n1)
      const r = radii[k]!
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * TAU
        const cx = Math.cos(th)
        const sx = Math.sin(th)
        const nx = n1.x * cx + b1.x * sx
        const ny = n1.y * cx + b1.y * sx
        const nz = n1.z * cx + b1.z * sx
        this.positions.push(p.x + nx * r, p.y + ny * r, p.z + nz * r)
        this.normals.push(nx, ny, nz)
        this.uvs.push(j / radial, k / (n - 1))
        this.phases.push(phase)
        this.stemIds.push(id)
      }
    }
    const w = radial + 1
    for (let k = 0; k < n - 1; k++) {
      for (let j = 0; j < radial; j++) {
        const a = base + k * w + j
        const b = a + 1
        const c = a + w
        const d = c + 1
        // Counter-clockwise seen from outside: ring direction x tube direction points outward.
        this.index.push(a, b, c, b, d, c)
      }
    }
    return id
  }

  build(): BufferGeometry | undefined {
    if (this.count === 0) return undefined
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normals, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uvs, 2))
    g.setAttribute('phase', new Float32BufferAttribute(this.phases, 1))
    g.setAttribute('stem', new Float32BufferAttribute(this.stemIds, 1))
    g.setIndex(this.index)
    g.computeBoundingBox()
    g.computeBoundingSphere()
    return g
  }
}

/** Exact bounds of every transformed leaf vertex plus the stems geometry. */
function computeBounds(
  leaves: LeafInstance[],
  leafGeometries: Record<string, BufferGeometry>,
  stems?: BufferGeometry,
): Box3 {
  const box = new Box3()
  const v = new Vector3()
  for (const leaf of leaves) {
    const g = leafGeometries[leaf.leaf]!
    const pos = g.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(leaf.matrix)
      box.expandByPoint(v)
    }
  }
  if (stems) {
    const pos = stems.getAttribute('position')
    for (let i = 0; i < pos.count; i++) {
      v.set(pos.getX(i), pos.getY(i), pos.getZ(i))
      box.expandByPoint(v)
    }
  }
  // A hair of slack so float32 round-off never puts a vertex outside.
  return box.expandByScalar(1e-4)
}

export function finishBuild(
  id: PlantId,
  leafGeometries: Record<string, BufferGeometry>,
  leaves: LeafInstance[],
  stems?: BufferGeometry,
): PlantBuild {
  const build: PlantBuild = { id, leafGeometries, leaves, boundsLocal: computeBounds(leaves, leafGeometries, stems) }
  if (stems) build.stems = stems
  return build
}
