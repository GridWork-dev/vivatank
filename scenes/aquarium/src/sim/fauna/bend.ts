// How a kuhli loach bends its body.
//
// The fish material bends a body with one travelling wave: a slice at `along` (0 at the
// snout, 1 at the tip of the tail) is carried sideways by
// `sin(phase - along * wave * 2π) * (along^stiffness + 0.06) * swing`, in cm, toward the
// fish's right. Three numbers reach it for each fish: `phase`, `swing` and `wave`.
//
// A swimming fish runs the phase round with its tail beat. A loach lying still holds
// the phase instead, which freezes the wave into a gentle S. A swimming loach has 1.6
// waves along its body; frozen, that is a wriggle with three or four bends, so a
// resting loach has fewer waves, `REST_WAVE`, which leave it one S. A loach that is
// turning adds a bend toward the turn. At any moment all three are waves of the same
// shape, so they add like arrows: the length of the sum is the swing and its direction
// the phase, and the bend passes smoothly from one to another.

import { TAU, clamp, smoothstep } from './paths'

/** How the swim wave of a species runs along its body: `wave` and `stiffness` of `SWIM` in the fish material, and its tail swing at cruising speed. */
export interface SwimShape {
  wave: number
  stiffness: number
  sweep: number
  cruise: number
}

/** What the fish material is given for one fish. */
interface Swing {
  /** Phase of the wave, in [0, 2π). */
  phase: number
  /** How far the tail swings, in cm. */
  swing: number
  /** How many waves run along the body. */
  wave: number
}

/**
 * How many waves lie along a loach at rest. With the phase kept near `REST_PHASE` the
 * body crosses the line of its head once, a little past the middle: one S.
 */
const REST_WAVE = 0.8
/** Where along the body a resting loach's S crosses the line of its head. */
const REST_CROSSING = 0.55
/** How far that crossing differs from loach to loach, as a phase, so no two lie alike. */
const REST_SPREAD = 0.35

/** The sideways swing (cm) of a loach lying still: how far the tail lies from the line of its head. */
export const REST_SWING = 0.75
/** The extra swing (cm) toward a turn that is as sharp as a loach turns. */
const TURN_SWING = 0.95
/** The turn, in radians a second, at which a loach bends as far as it goes. */
const SHARPEST_TURN = 2.2
/** Slower than this (cm/s) a loach is lying still; faster than this plus `PACE_RANGE` it is swimming. */
const STILL_BELOW = 0.12
const PACE_RANGE = 0.8

/** Sideways displacement (cm, toward the fish's right) of the body at `along`, 0 at the snout to 1 at the tail. */
export function bendAt(shape: SwimShape, swing: Swing, along: number): number {
  const reach = along ** shape.stiffness + 0.06
  return Math.sin(swing.phase - along * swing.wave * TAU) * reach * swing.swing
}

/**
 * The phase that bends the body into a single curve, its tail toward the fish's right:
 * the wave as it best matches a parabola along the body.
 */
export function curvePhase(shape: SwimShape): number {
  let re = 0
  let im = 0
  const STEPS = 64
  for (let i = 0; i <= STEPS; i++) {
    const along = i / STEPS
    const weight = (along ** shape.stiffness + 0.06) * along * along
    re += weight * Math.cos(shape.wave * TAU * along)
    im -= weight * Math.sin(shape.wave * TAU * along)
  }
  // The displacement is Im(e^{i·phase}·C) for C = Σ weight·e^{-i·wave·2π·along}: largest at phase = π/2 - arg C.
  return Math.PI / 2 - Math.atan2(im, re)
}

/**
 * The phase of a loach's rest S, so that no two lie alike: every other loach is the
 * mirror image (an S or a Z), and the place where the body crosses over differs a little
 * within each kind.
 */
function restPhase(index: number): number {
  const crossing = REST_CROSSING * REST_WAVE * TAU
  const mirrored = index % 2 === 1 ? Math.PI : 0
  const shift = ((Math.floor(index / 2) % 3) - 1) * REST_SPREAD
  return (crossing + mirrored + shift + TAU) % TAU
}

/**
 * The swing and phase for a loach: what it is doing decides which bend it has.
 *
 * @param speed  how fast it is moving, cm/s
 * @param turn   how fast it is turning, radians a second: positive to the left
 * @param beat   the phase of its tail beat, from the simulation
 */
export function loachSwing(shape: SwimShape, index: number, speed: number, turn: number, beat: number): Swing {
  const swimming = smoothstep((speed - STILL_BELOW) / PACE_RANGE)
  const tail = shape.sweep * Math.min(1.5, speed / shape.cruise)
  const bend = clamp(turn / SHARPEST_TURN, -1, 1)
  const rest = restPhase(index)
  // Fewer waves the stiller it lies. The turn's bend is worked out for the same wave.
  const wave = REST_WAVE + (shape.wave - REST_WAVE) * swimming
  const curve = curvePhase({ ...shape, wave })

  // Add the three waves as arrows, each a length and an angle.
  const arrows: [number, number][] = [
    [REST_SWING * (1 - swimming), rest],
    [tail, beat],
    // A left turn bends the body to the left: its tail toward -side.
    [TURN_SWING * Math.abs(bend), bend > 0 ? curve + Math.PI : curve],
  ]
  let x = 0
  let y = 0
  for (const [length, angle] of arrows) {
    x += length * Math.cos(angle)
    y += length * Math.sin(angle)
  }
  const phase = Math.atan2(y, x)
  return { phase: phase < 0 ? phase + TAU : phase, swing: Math.hypot(x, y), wave }
}
