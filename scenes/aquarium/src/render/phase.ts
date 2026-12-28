// Clocks for shaders.
//
// A shader's own `time` is a 32-bit float that keeps growing: after an hour it has lost
// enough precision for motion to stutter, and anything multiplied by it gets worse. So
// nothing here hands raw time to the GPU. Each value is wrapped on the CPU, where time is
// a double, and only the wrapped value is sent.

import { uniform } from 'three/tsl'

export const TAU = Math.PI * 2

/**
 * A phase in [0, 2π) that advances by `radiansPerSecond`, for use inside `sin` or `cos`.
 * The wrap is invisible there, whatever the rate.
 */
export function wrappedPhase(radiansPerSecond: number, offset = 0) {
  return uniform(0).onFrameUpdate(({ time }) => (time * radiansPerSecond + offset) % TAU)
}

/**
 * The length of the loop that `loopTime` runs through, in seconds. Anything driven by
 * `loopTime` must come back to where it started after this long, or it will jump once
 * every ten minutes. `turnsPerLoop` and `loopSpeed` give rates that do.
 */
export const LOOP_SECONDS = 600

/** The frame clock as it last was, in seconds, as a double. */
const frame = { seconds: 0 }

const shared = uniform(0).onFrameUpdate(({ time }) => {
  frame.seconds = time
  return time % LOOP_SECONDS
})

/** Seconds in [0, LOOP_SECONDS), wrapped on the CPU. One uniform, shared. */
export function loopTime() {
  return shared
}

/**
 * The clock every shader phase above is cut from, unwrapped, for code that runs on the
 * CPU and wants absolute time (the creatures: `creatureState` takes seconds that never
 * wrap). It is the renderer's own frame clock, read as each frame is drawn, so whatever
 * reads it sees the time of the frame before. One clock for the fish and the water means
 * neither can run on without the other.
 *
 * It only advances while something drawn uses `loopTime()`. The caustic light does, and
 * it lights everything.
 */
export function sceneSeconds(): number {
  return frame.seconds
}

/**
 * Radians per second for something that makes a whole number of turns per loop, so
 * `sin(loopTime × rate)` is the same at the wrap as at the start. Throws on a fraction.
 */
export function turnsPerLoop(turns: number): number {
  if (!Number.isInteger(turns)) throw new Error(`turnsPerLoop needs a whole number, got ${turns}`)
  return (turns * TAU) / LOOP_SECONDS
}

/**
 * Speed for something that travels a whole number of `span`s per loop and wraps at
 * `span`, such as a mote that rises through the water and re-enters at the bottom.
 */
export function loopSpeed(spans: number, span: number): number {
  if (!Number.isInteger(spans)) throw new Error(`loopSpeed needs a whole number, got ${spans}`)
  return (spans * span) / LOOP_SECONDS
}
