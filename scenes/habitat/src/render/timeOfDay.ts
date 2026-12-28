import { createLiveLook } from '../../../../src/shared/render/liveLook'

import { LIGHT_PERCENT, SCHEDULE_HOURS } from '../data/build'

// The day/night cycle. One time-of-day value in hours drives every light, colour and
// effect through `evaluateLook`.

/** What the scene looks like at one moment. Every field is in [0, 1]. */
export interface Look {
  /** Room light: 0 is a dark room, 1 is daylight or the bright studio. */
  room: number
  /** The tank light's daytime output: 0 is off, 1 is its full setting. */
  tank: number
  /** Weight of the Catalog look: the realistic studio product photo. */
  catalog: number
  /** Weight of the Midnight look: dark room, warm dusk. */
  midnight: number
  /** Weight of the lights-out look: very dark blue. */
  lightsOut: number
}

// The four looks the schedule moves between. The three look weights never sum to more
// than 1; what is left is the plain morning look (room daylight, tank light off).
const LIGHTS_OUT: Look = { room: 0, tank: 0, catalog: 0, midnight: 0, lightsOut: 1 }
const MORNING: Look = { room: 1, tank: 0, catalog: 0, midnight: 0, lightsOut: 0 }
const CATALOG: Look = { room: 1, tank: LIGHT_PERCENT / 100, catalog: 1, midnight: 0, lightsOut: 0 }
const MIDNIGHT: Look = { room: 0, tank: LIGHT_PERCENT / 100, catalog: 0, midnight: 1, lightsOut: 0 }

const { dawn, rise, on, roomDim, sunset, off } = SCHEDULE_HOURS
export const SCHEDULE: readonly { readonly t: number; readonly look: Look }[] = [
  { t: 0, look: LIGHTS_OUT },
  { t: dawn, look: LIGHTS_OUT },
  { t: rise, look: MORNING },
  { t: on, look: CATALOG },
  { t: roomDim, look: CATALOG },
  { t: sunset, look: MIDNIGHT },
  { t: off, look: LIGHTS_OUT },
]

export const PRESET_TIMES = { morning: 7.75, midday: 14, dusk: 19.75, night: 23 } as const

const DAY_HOURS = 24

/** Simulated hours per real second at 1×: one hour per 10 s, a full day in 4 minutes. */
const HOURS_PER_SECOND = 1 / 10

/** Wraps any finite number of hours into [0, 24). */
export function wrapHours(hours: number): number {
  const wrapped = ((hours % DAY_HOURS) + DAY_HOURS) % DAY_HOURS
  // A tiny negative input rounds up to exactly 24 in the line above.
  return wrapped >= DAY_HOURS ? 0 : wrapped
}

function smoothstep(x: number): number {
  return x * x * (3 - 2 * x)
}

function mix(a: number, b: number, s: number): number {
  return a + (b - a) * s
}

/** The look at a time of day. Pure, so scrubbing or jumping always lands on the same look. */
export function evaluateLook(hours: number): Look {
  const h = wrapHours(hours)

  // The last keyframe at or before `h`. SCHEDULE starts at t = 0, so there always is one.
  let index = 0
  for (let i = 1; i < SCHEDULE.length; i++) {
    if (SCHEDULE[i]!.t <= h) index = i
  }
  const from = SCHEDULE[index]!
  const next = SCHEDULE[index + 1]
  const to = next ?? SCHEDULE[0]!
  const toTime = next ? next.t : to.t + DAY_HOURS

  const s = smoothstep((h - from.t) / (toTime - from.t))
  const a = from.look
  const b = to.look
  return {
    room: mix(a.room, b.room, s),
    tank: mix(a.tank, b.tank, s),
    catalog: mix(a.catalog, b.catalog, s),
    midnight: mix(a.midnight, b.midnight, s),
    lightsOut: mix(a.lightsOut, b.lightsOut, s),
  }
}

/** Moves the day clock on by `dtSeconds` of real time, wrapping into [0, 24). */
export function advanceTime(hours: number, dtSeconds: number, speed: 1 | 4): number {
  return wrapHours(hours + dtSeconds * speed * HOURS_PER_SECOND)
}

/** The time of day as a 24-hour clock, e.g. 18.5 → "18:30". Rounds down to the minute. */
export function formatClock(hours: number): string {
  // The small nudge undoes rounding error: (123 / 60) * 60 is a hair under 123.
  const minutes = Math.floor(wrapHours(hours) * 60 + 1e-6) % (DAY_HOURS * 60)
  const hh = String(Math.floor(minutes / 60)).padStart(2, '0')
  const mm = String(minutes % 60).padStart(2, '0')
  return `${hh}:${mm}`
}

export const { liveLook, setLiveLook } = createLiveLook(evaluateLook, PRESET_TIMES.midday)
