// Scene dimensions and layout.
// Units: 1 unit = 1 cm. Origin at the tank floor centre, +y up, +z toward the viewer.

export const TANK = {
  outer: { w: 90, d: 50, h: 36 },
  glass: 1,
  waterTop: 33.5,
} as const

/** Inner faces of the glass. */
export const INNER = { xMin: -44, xMax: 44, zMin: -24, zMax: 24 } as const

export const STAND = { w: 90, d: 50, h: 80, color: '#111214' } as const

export const LIGHT = { length: 90, heightAboveRim: 12 } as const

/** The lid panels stop this far short of the back glass. */
export const LID = { backGap: 2.5 } as const

/** Target volume of the River stone pack in litres (~15.9 kg at 2.65 g/cm³; aquarium places ~5.97 L). */
export const STONE_BUDGET_L = 6.0

/** Highest allowed stone top, measured from the tank floor: 4 cm under the water. */
export const STONE_TOP_MAX = 29.5

export type CellType =
  | 'Rotala'
  | 'Hygrophila'
  | 'Crypts'
  | 'Stone'
  | 'TallStone'
  | 'Sand'
  | 'SandPebbles'
  | 'StoneBuce'
  | 'StoneAnubiasPetite'
  | 'JavaFernOnWood'
  | 'AnubiasOnWood'

/**
 * Top-down layout map: 5 rows × 9 columns of 10 × 10 cm cells.
 * Row 0 is the back glass and row 4 the front; columns run left to right.
 */
// prettier-ignore
export const LAYOUT: readonly (readonly CellType[])[] = [
  ['Rotala',     'Rotala',        'Hygrophila',         'Stone',       'Sand',        'Stone',          'TallStone',   'TallStone',          'TallStone'],
  ['Hygrophila', 'Crypts',        'StoneBuce',          'Sand',        'Sand',        'JavaFernOnWood', 'StoneBuce',   'TallStone',          'Stone'],
  ['Crypts',     'AnubiasOnWood', 'StoneAnubiasPetite', 'Sand',        'Sand',        'Sand',           'Stone',       'StoneBuce',          'Crypts'],
  ['Crypts',     'Stone',         'Sand',               'Sand',        'SandPebbles', 'Sand',           'Sand',        'StoneAnubiasPetite', 'Stone'],
  ['Stone',      'Sand',          'Sand',               'SandPebbles', 'Sand',        'Sand',           'SandPebbles', 'Sand',               'Stone'],
]

export type SpeciesId = 'blackNeon' | 'blackEmperor' | 'midnightMedaka' | 'kuhli' | 'amano'

export const SPECIES: Record<SpeciesId, { count: number; lengthCm: number; label: string }> = {
  blackNeon: { count: 12, lengthCm: 4, label: 'Black neon tetra' },
  blackEmperor: { count: 8, lengthCm: 5, label: 'Black emperor tetra' },
  midnightMedaka: { count: 10, lengthCm: 3.75, label: 'Midnight medaka' },
  kuhli: { count: 6, lengthCm: 9, label: 'Kuhli loach' },
  amano: { count: 10, lengthCm: 4.75, label: 'Amano shrimp' },
}

export type PlantId =
  | 'crypt'
  | 'buce'
  | 'anubiasPetite'
  | 'hygrophila'
  | 'rotala'
  | 'javaFern'
  | 'anubiasNana'

export const PLANTS: Record<PlantId, { label: string }> = {
  crypt: { label: "Cryptocoryne wendtii 'Green'" },
  buce: { label: "Bucephalandra 'Brownie Ghost'" },
  anubiasPetite: { label: "Anubias nana 'Petite'" },
  hygrophila: { label: 'Hygrophila pinnatifida' },
  rotala: { label: "Rotala rotundifolia 'Blood Red'" },
  javaFern: { label: 'Java fern' },
  anubiasNana: { label: 'Anubias nana' },
}
