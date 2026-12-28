import type { PlantId } from '../../data/build'

/**
 * How a plant sways, per species: the farthest a leaf tip moves in the strongest flow
 * (cm), and the distance from the plant's root at which a leaf gets that full movement.
 * Leaves nearer the root move less, so nothing tears away from where it is planted.
 */
export const SWAY: Record<PlantId, { reach: number; span: number }> = {
  rotala: { reach: 1.3, span: 22 },
  javaFern: { reach: 0.9, span: 17 },
  crypt: { reach: 0.7, span: 12 },
  hygrophila: { reach: 0.6, span: 14 },
  anubiasNana: { reach: 0.25, span: 5 },
  buce: { reach: 0.12, span: 2.5 },
  anubiasPetite: { reach: 0.08, span: 1.4 },
}
