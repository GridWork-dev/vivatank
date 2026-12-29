// Scene dimensions and layout.
// Units: 1 unit = 1 cm. Origin at the tank floor centre, +y up, +z toward the viewer.

export const TANK = {
  outer: { w: 90, d: 50, h: 36 },
  glass: 1,
} as const

/** Inner faces of the glass. */
export const INNER = { xMin: -44, xMax: 44, zMin: -24, zMax: 24 } as const

export const STAND = { w: 90, d: 50, h: 80, color: '#111214' } as const

export const LIGHT = { length: 90, heightAboveRim: 9 } as const

/** The lid panels stop this far short of the back glass. */
export const LID = { backGap: 2.5 } as const

/** Target stone volume in litres (6.0 L pack ±10%; habitat places ~6.46 L, about 17.1 kg at 2.65 g/cm³). */
export const STONE_BUDGET_L = 6.0

/** Highest allowed stone top, measured from the tank floor: 7 cm below the lid. */
export const STONE_TOP_MAX = 28

export const SUBSTRATE = { front: 15, nominal: 18, deep: 20, volume: [55, 68], sandParts: 5, cocoParts: 1 } as const
export const SCHEDULE_HOURS = { dawn: 7, rise: 7.5, on: 8, roomDim: 18, sunset: 19.5, off: 20 } as const
export const LIGHT_PERCENT = 40
export const CLIMATE = {
  temperature: [75, 85], humidity: [75, 85],
  warmDay: [82, 84], warmNight: 78, cool: [76, 78],
  humidityDay: [78, 82], humidityNight: [82, 86],
} as const

export const STONE_PLATFORM_HEIGHT = [6, 8] as const
