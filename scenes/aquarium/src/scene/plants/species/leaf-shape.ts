import { BufferGeometry, Float32BufferAttribute } from 'three'

/*
 * Shared leaf-mesh generator. One leaf is a grid of rows (along the length) by columns
 * (across the blade), with a petiole (a narrow ribbon) followed by the blade. See the
 * leaf-local frame in ../types.ts: base at the origin, +y along the leaf, front face = upper side.
 *
 * The centreline bends by integrating a heading angle: the petiole-to-blade kink plus a droop
 * that grows toward the tip. The cross-section gets a midrib fold, a camber, a ruffle on the
 * margin and a twist along the length. Arc length is rescaled so the extent along y is exactly
 * the requested leaf length.
 */

interface LeafSpec {
  /** Leaf length along y, petiole included, in cm. */
  length: number
  /** Maximum blade width in cm. */
  width: number
  /** Fraction of the length that is petiole, 0..0.6. */
  petioleFrac: number
  /** Petiole ribbon width in cm. */
  petioleWidth: number
  /** Relative half-width over the blade, s in [0, 1] from blade base to tip, result in [0, 1]. */
  profile: (s: number) => number
  petioleRows: number
  bladeRows: number
  /** Vertices across the blade minus one; must be even so a vertex sits on the midrib. */
  cols: number
  /** Heading kink (radians) at the petiole-to-blade transition, bending toward the underside. */
  bladeAngle: number
  /** Extra heading (radians) gained by the tip, bending toward the underside. */
  droop: number
  /** Exponent of the droop growth along the blade (1 = constant curvature). */
  droopPow: number
  /** Sideways drift of the tip as a fraction of the length. */
  side: number
  /** Twist of the cross-section at the tip, radians. */
  twist: number
  /** Edge rise per cm of half-width (a V fold along the midrib, edges up). */
  fold: number
  /** The same fold on the petiole: a deep channel so the stalk keeps a visible thickness edge-on. */
  petioleFold: number
  /** Quadratic cross-section curl, as edge rise relative to the half-width. */
  camber: number
  /** Ruffle amplitude in cm (up and down waves along the margin). */
  ruffleAmp: number
  /** Number of ruffle waves along the blade. */
  ruffleFreq: number
  /** Phase of the ruffle, radians. */
  rufflePhase: number
  /** Scalloping of the outline, fraction of the half-width. */
  edgeWave: number
  /** Forward sweep of the margin vertices in cm (makes lobes point toward the tip). */
  sweep: number
}

export const DEFAULT_LEAF: LeafSpec = {
  length: 10,
  width: 2,
  petioleFrac: 0.2,
  petioleWidth: 0.1,
  profile: leafProfile(0.45, 0.8, 0.9),
  petioleRows: 2,
  bladeRows: 12,
  cols: 4,
  bladeAngle: 0,
  droop: 0.3,
  droopPow: 1.4,
  side: 0,
  twist: 0,
  fold: 0.2,
  petioleFold: 1.2,
  camber: 0.1,
  ruffleAmp: 0,
  ruffleFreq: 4,
  rufflePhase: 0,
  edgeWave: 0,
  sweep: 0,
}

/**
 * Half-width profile with the widest point at `peak`. `pBase` and `pTip` shape the two sides:
 * 1 is a straight taper (pointed), 0.5 an ellipse (round), above 1 concave (drawn out).
 */
export function leafProfile(peak: number, pBase: number, pTip: number): (s: number) => number {
  const k = Math.log(0.5) / Math.log(peak)
  return (s: number) => {
    if (s <= 0 || s >= 1) return 0
    const v = Math.sin(Math.PI * Math.pow(s, k))
    return Math.pow(Math.max(0, v), s < peak ? pBase : pTip)
  }
}

function lerpN(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

interface Pass {
  positions: number[]
  uvs: number[]
  yMin: number
  yMax: number
}

function rowParams(spec: LeafSpec): number[] {
  const ts: number[] = []
  const pf = spec.petioleFrac
  if (pf > 0 && spec.petioleRows > 0) {
    for (let i = 0; i < spec.petioleRows; i++) ts.push((pf * i) / spec.petioleRows)
  }
  const bladeStart = pf > 0 && spec.petioleRows > 0 ? pf : 0
  for (let i = 0; i <= spec.bladeRows; i++) {
    ts.push(Math.min(1, bladeStart + ((1 - bladeStart) * i) / spec.bladeRows))
  }
  return ts
}

function pass(spec: LeafSpec, arc: number): Pass {
  const { cols, petioleFrac: pf } = spec
  const positions: number[] = []
  const uvs: number[] = []
  let yMin = Infinity
  let yMax = -Infinity
  const halfRef = Math.max(spec.width * 0.5, 1e-6)
  const hwP = spec.petioleWidth * 0.5

  const heading = (t: number): number => {
    const s = pf > 0 ? Math.max(0, (t - pf) / (1 - pf)) : t
    const kink = pf > 0 ? spec.bladeAngle * smoothstep(pf - 0.06, pf + 0.2, t) : spec.bladeAngle * smoothstep(0, 0.3, t)
    return kink + spec.droop * Math.pow(s, spec.droopPow)
  }
  // Centreline by midpoint integration of the heading (heading > 0 bends toward -z, the underside).
  const centre = (t: number): { y: number; z: number } => {
    const n = Math.max(2, Math.ceil(t * 96))
    let y = 0
    let z = 0
    for (let i = 0; i < n; i++) {
      const phi = heading(((i + 0.5) / n) * t)
      y += Math.cos(phi) * (t / n) * arc
      z -= Math.sin(phi) * (t / n) * arc
    }
    return { y, z }
  }

  for (const t of rowParams(spec)) {
    const s = pf > 0 ? Math.max(0, (t - pf) / (1 - pf)) : t
    const inBlade = t >= pf - 1e-9
    let hw = hwP
    if (inBlade) {
      const wave = 1 + spec.edgeWave * Math.sin(2 * Math.PI * spec.ruffleFreq * s * 1.3 + spec.rufflePhase + 1.1) * smoothstep(0.05, 0.3, s)
      hw = Math.max(halfRef * spec.profile(s) * wave, hwP * (1 - s))
    }
    const phi = heading(t)
    const sinP = Math.sin(phi)
    const cosP = Math.cos(phi)
    const c = centre(t)
    const tw = spec.twist * t
    const cosT = Math.cos(tw)
    const sinT = Math.sin(tw)
    const foldNow = lerpN(spec.petioleFold, spec.fold, pf > 0 ? smoothstep(pf - 0.02, pf + 0.12, t) : 1)
    const ruffleScale = inBlade ? Math.min(1, (hw / halfRef) * 2.5) * smoothstep(0.02, 0.25, s) : 0
    for (let j = 0; j <= cols; j++) {
      const ux = (2 * j) / cols - 1
      const x = ux * hw
      const rise = foldNow * Math.abs(x) + (spec.camber * x * x) / halfRef
      const ruffle =
        spec.ruffleAmp *
        ruffleScale *
        Math.pow(Math.abs(ux), 1.5) *
        Math.sin(2 * Math.PI * spec.ruffleFreq * s + spec.rufflePhase + (ux < 0 ? 0.9 : 0))
      const z0 = rise + ruffle
      const xr = x * cosT - z0 * sinT
      const zr = x * sinT + z0 * cosT
      const px = xr + spec.side * arc * t * t
      // The forward sweep fades with the half-width, so the tip row still closes to a single point.
      const sweepY = inBlade ? spec.sweep * Math.pow(Math.abs(ux), 1.5) * smoothstep(0.1, 0.4, s) * Math.min(1, (hw / halfRef) * 2) : 0
      const py = c.y + zr * sinP + sweepY
      const pz = c.z + zr * cosP
      positions.push(px, py, pz)
      uvs.push(j / cols, t)
      if (py < yMin) yMin = py
      if (py > yMax) yMax = py
    }
  }
  return { positions, uvs, yMin, yMax }
}

/** Build a leaf geometry whose extent along y equals `spec.length`. */
export function createLeafGeometry(spec: LeafSpec): BufferGeometry {
  // Pass 1 measures how much the bend shortens the y extent; pass 2 compensates for it.
  const first = pass(spec, spec.length)
  const arc = (spec.length * spec.length) / Math.max(1e-6, first.yMax - first.yMin)
  const second = pass(spec, arc)
  const k = spec.length / Math.max(1e-6, second.yMax - second.yMin)
  const positions = second.positions.map((v) => v * k)

  const rows = positions.length / 3 / (spec.cols + 1)
  const index: number[] = []
  const w = spec.cols + 1
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < spec.cols; j++) {
      const a = i * w + j
      const b = a + 1
      const c = a + w
      const d = c + 1
      index.push(a, b, c, b, d, c)
    }
  }

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(second.uvs, 2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  // Rows that collapse to a point (the tip) have only degenerate faces on some vertices; borrow the
  // normal of the same column one row below.
  const normal = geometry.getAttribute('normal')
  for (let i = 1; i < rows; i++) {
    for (let j = 0; j <= spec.cols; j++) {
      const v = i * w + j
      if (Math.hypot(normal.getX(v), normal.getY(v), normal.getZ(v)) < 0.5) {
        const u = (i - 1) * w + j
        normal.setXYZ(v, normal.getX(u), normal.getY(u), normal.getZ(u))
      }
    }
  }
  geometry.computeBoundingBox()
  geometry.computeBoundingSphere()
  geometry.userData = { length: spec.length, width: spec.width, petioleFrac: spec.petioleFrac }
  return geometry
}
