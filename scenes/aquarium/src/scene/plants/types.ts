import type { BufferGeometry, Box3, Matrix4 } from 'three'
import type { PlantId } from '../../data/build'

/*
 * Plant geometry contract. Units: 1 unit = 1 cm.
 *
 * Plant frame: the anchor is the origin, +y is up from the substrate (or along the attach
 * normal for epiphytes). Everything in a PlantBuild is expressed in that frame.
 *
 * Leaf-local frame (every geometry in `leafGeometries` obeys it):
 *   - the base (start of the petiole) is at the origin, v = 0; the tip is at v = 1;
 *   - +y runs along the leaf. The extent of the geometry along y IS the leaf length, petiole
 *     included, so the length of an instance is extent(y) * |matrix y column|;
 *   - +x is across the blade, u = 0 .. 1, and the midrib is at u = 0.5;
 *   - the front (counter-clockwise) face and the +z normals are the UPPER side of the leaf.
 *     The material is double sided: the front face takes the "top" colour and sheen, the back
 *     face the underside colour. Instance matrices are right-handed (no mirroring).
 */

export interface LeafInstance {
  /** Local to the plant's anchor. */
  matrix: Matrix4
  /** Key into PlantBuild.leafGeometries. */
  leaf: string
  /** Colour variation in [-1, 1]. */
  tint: number
  /** Sway phase in [0, 2π). */
  phase: number
}

export interface PlantBuild {
  id: PlantId
  leafGeometries: Record<string, BufferGeometry>
  leaves: LeafInstance[]
  /**
   * Stems / rhizomes as one merged geometry, each stem a separate run of vertices.
   * Attributes: position, normal, uv (u around the stem, v from 0 at the base to 1 at the tip of
   * each stem), `phase` (one float per vertex, equal to the sway phase of the leaves on that
   * stem, so the leaves and the stem move together) and `stem` (the stem index, as a float).
   */
  stems?: BufferGeometry
  boundsLocal: Box3
}

/** Hex colours matching the scene lighting presets. `base` is the leaf base, `tip` the leaf tip. */
export const PLANT_COLORS: Record<PlantId, { base: string; tip: string; underside?: string }> = {
  // green with a bronze tint
  crypt: { base: '#44682a', tip: '#6c6a32', underside: '#6b6a3c' },
  // dark bronze-green
  buce: { base: '#364626', tip: '#5a5230', underside: '#5e5436' },
  // tiny, dark green
  anubiasPetite: { base: '#2c4a28', tip: '#3d6633', underside: '#4a6a3e' },
  // olive-brown on top, a dull red-brown underneath (crimson only with CO2, which this tank doesn't have)
  hygrophila: { base: '#646634', tip: '#85693a', underside: '#6f4a3a' },
  // green below shading to orange-red at the tips (more orange than red: no CO2)
  rotala: { base: '#5a8a35', tip: '#e0652a' },
  // dark green, lighter underneath
  javaFern: { base: '#274d26', tip: '#3f6e31', underside: '#4f7541' },
  // glossy dark green
  anubiasNana: { base: '#2b552b', tip: '#417637', underside: '#4a7040' },
}
