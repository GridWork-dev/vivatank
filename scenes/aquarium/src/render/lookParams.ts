// What the look means for the lights and the water. One pure function of the
// look; the light rig, the caustics, the shafts, the water haze, the studio and the LED
// strip all read it, so none of them can drift from the others or count the same light twice.

import type { Look } from './timeOfDay'

type Rgb = [number, number, number]

export interface LightingParams {
  /** The tank light's daytime output, 0 (off) to 1 (its full setting). */
  tankLightIntensity: number
  /** The colour of the light the tank light gives out now, as #rrggbb: white by day, blue on moonlight. */
  tankLightColor: string
  /** The studio or room daylight, 0 (dark room) to 1 (the bright studio of the Catalog look). */
  roomIntensity: number
  /** How strongly the caustic net stands out, 0 (none) to 1 (the vivid net of the Midnight look). */
  causticIntensity: number
  /** How strongly the light shafts show in the water, 0 to 1. */
  shaftIntensity: number
  /** How thick the water's haze is, per cm of water looked through. */
  hazeDensity: number
  /** The tank light's moonlight output, 0 to 1 on the same scale as `tankLightIntensity`. */
  moonIntensity: number
  /** The colour the haze scatters, linear RGB. */
  hazeColor: Rgb
  /**
   * How far the tank light brightens the haze toward the surface, 0 to 1. The shafts
   * add the structured part of the same light, so the two are set together here.
   */
  hazeLit: number
}

/** One value per look. Whatever the three look weights leave is `morning`. */
interface PerLook<T> {
  morning: T
  catalog: T
  midnight: T
  lightsOut: T
}

function weights(look: Look): PerLook<number> {
  return {
    morning: Math.max(0, 1 - look.catalog - look.midnight - look.lightsOut),
    catalog: look.catalog,
    midnight: look.midnight,
    lightsOut: look.lightsOut,
  }
}

function blend(w: PerLook<number>, values: PerLook<number>): number {
  return (
    w.morning * values.morning +
    w.catalog * values.catalog +
    w.midnight * values.midnight +
    w.lightsOut * values.lightsOut
  )
}

// Caustics and shafts: present but subtle in the Catalog look, vivid in the Midnight
// look, a faint shimmer on moonlight, none with the tank light off.
const CAUSTICS: PerLook<number> = { morning: 0, catalog: 0.3, midnight: 1, lightsOut: 0.07 }
const SHAFTS: PerLook<number> = { morning: 0, catalog: 0.1, midnight: 1, lightsOut: 0.05 }

// Aquarium water is clear, and this tank's is polished: by day the haze is next to
// nothing, about 3% across the tank front to back, so the stones at the back are as
// crisp as the ones at the front and the white film behind them stays white. It is
// thicker and more coloured in the Midnight look, where the room is dark and the lit
// water glows.
const HAZE_DENSITY: PerLook<number> = {
  morning: 0.0006,
  catalog: 0.0006,
  midnight: 0.0022,
  lightsOut: 0.0016,
}
const HAZE_COLOR: PerLook<Rgb> = {
  morning: [0.13, 0.19, 0.18],
  catalog: [0.3, 0.5, 0.47],
  midnight: [0.03, 0.3, 0.38],
  lightsOut: [0.006, 0.018, 0.06],
}

/** Morning daylight is softer than the studio lights of the Catalog look. */
const DAYLIGHT = 0.62

/**
 * Moonlight, as a share of the light's full output. Enough that the tank stays readable
 * at lights-out, visibly dark without going black.
 */
const MOON_OUTPUT = 0.38

/** The tank light's two colours, linear RGB: a neutral WRGB white and its night-mode blue. */
const WHITE: Rgb = [1, 0.96, 0.9]
const MOON_BLUE: Rgb = [0.18, 0.4, 1]

function toHex(linear: Rgb): string {
  const channel = (value: number) => {
    const c = Math.min(1, Math.max(0, value))
    const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055
    return Math.round(srgb * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${channel(linear[0])}${channel(linear[1])}${channel(linear[2])}`
}

/** The lighting for a look. Pure. */
export function lightingParams(look: Look): LightingParams {
  const w = weights(look)
  const tankLightIntensity = look.tank
  const moonIntensity = look.moon * MOON_OUTPUT

  // The light's colour is its two outputs mixed by how much of each it is giving. With
  // the light off there is nothing to colour; white keeps the value well defined.
  const output = tankLightIntensity + moonIntensity
  const share = output > 0 ? moonIntensity / output : 0
  const color = WHITE.map((white, i) => white + (MOON_BLUE[i]! - white) * share) as Rgb

  return {
    tankLightIntensity,
    tankLightColor: toHex(color),
    roomIntensity: look.room * (DAYLIGHT + (1 - DAYLIGHT) * look.catalog),
    causticIntensity: blend(w, CAUSTICS),
    shaftIntensity: blend(w, SHAFTS),
    hazeDensity: blend(w, HAZE_DENSITY),
    moonIntensity,
    hazeColor: [0, 1, 2].map((i) =>
      blend(w, {
        morning: HAZE_COLOR.morning[i]!,
        catalog: HAZE_COLOR.catalog[i]!,
        midnight: HAZE_COLOR.midnight[i]!,
        lightsOut: HAZE_COLOR.lightsOut[i]!,
      }),
    ) as Rgb,
    hazeLit: look.tank,
  }
}
