/** The frame rates between which the pixel ratio is left alone, and the size of a step. */
const DPR_STEP = { lowerBelow: 50, raiseAbove: 58, size: 0.1 } as const

/**
 * The pixel ratio to use next, given the frame rate averaged over the last second or so.
 * One step of 0.1 down when the rate is under 50, one up when it is over 58, nothing in
 * between (so it doesn't hunt), always within `min` and `max`.
 */
export function nextDpr(current: number, fps: number, min: number, max: number): number {
  let next = current
  if (fps < DPR_STEP.lowerBelow) next -= DPR_STEP.size
  else if (fps > DPR_STEP.raiseAbove) next += DPR_STEP.size
  // Whole tenths, so repeated steps don't drift (1.5 - 0.1 is 1.4000000000000001).
  next = Math.round(next * 10) / 10
  return Math.min(max, Math.max(min, next))
}

/**
 * What `govern` adds to `nextDpr`.
 * `gain`: stepping all the way down must raise the frame rate by at least this share,
 * or the pixels were never what limited it. `tolerance`: how far the rate may drift and
 * still count as the same outside cap. `backoff`, `backoffMax`: readings to wait before
 * trying a ratio that has just proved too much, doubling each time it fails again.
 */
const GOVERNOR = { gain: 0.1, tolerance: 0.1, backoff: 60, backoffMax: 600 } as const

/** What the governor remembers between readings. */
interface DprGovernor {
  /** The frame rate when the current run of steps down began; null when not in one. */
  descentFrom: number | null
  /** The rate an outside cap holds the page at; null when none has been found. */
  cappedAt: number | null
  /** The last step was up, and hasn't yet been shown to hold. */
  raised: boolean
  /** Don't go above this ratio for `hold` more readings. */
  ceiling: number
  hold: number
  /** How long the next hold will be. */
  backoff: number
}

export function newGovernor(): DprGovernor {
  return {
    descentFrom: null,
    cappedAt: null,
    raised: false,
    ceiling: Infinity,
    hold: 0,
    backoff: GOVERNOR.backoff,
  }
}

/**
 * The pixel ratio to use next: `nextDpr`, with two cases it gets wrong on its own.
 *
 * - **A frame rate capped from outside** (a battery saver holding the browser to 30 fps,
 *   a 30 Hz screen). `nextDpr` would step down to the minimum for nothing. If the rate
 *   at the minimum is no better than where the steps began, the governor goes back to
 *   the maximum and stays there while the rate stays put.
 * - **Bouncing.** One step changes the pixel count by 14 to 21%, about as much as the
 *   gap between the two thresholds, so a machine on the edge can step up, fall under 50,
 *   step down, and repeat. A step up that has to be undone is not tried again for a while.
 */
export function govern(
  governor: DprGovernor,
  current: number,
  fps: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(fps)) return current
  if (governor.hold > 0) governor.hold--

  if (governor.cappedAt !== null) {
    const drift = Math.abs(fps - governor.cappedAt)
    if (drift <= governor.cappedAt * GOVERNOR.tolerance) return max
    governor.cappedAt = null
  }

  const next = nextDpr(current, fps, min, max)

  if (next < current) {
    if (governor.descentFrom === null) governor.descentFrom = fps
    if (governor.raised) {
      // The step up didn't hold. Leave that ratio alone for a while, longer each time.
      governor.ceiling = next
      governor.hold = governor.backoff
      governor.backoff = Math.min(GOVERNOR.backoffMax, governor.backoff * 2)
    }
    governor.raised = false
    return next
  }

  if (next > current) {
    if (governor.hold > 0 && next > governor.ceiling) return current
    governor.descentFrom = null
    governor.raised = true
    return next
  }

  // Holding. A step up that got this far has held.
  if (governor.raised) governor.backoff = GOVERNOR.backoff
  governor.raised = false
  if (fps >= DPR_STEP.lowerBelow) {
    governor.descentFrom = null
  } else if (governor.descentFrom !== null && current <= min && min < max) {
    // Still slow at the bottom. If lowering the ratio did not help, it isn't the pixels.
    if (fps < governor.descentFrom * (1 + GOVERNOR.gain)) {
      governor.cappedAt = fps
      governor.descentFrom = null
      return max
    }
  }
  return next
}

/**
 * How long a measuring window is, and what makes a frame a hitch: longer than
 * `hitchSeconds` and more than `hitchRatio` times the window's average frame.
 */
const DPR_WINDOW = { seconds: 1, hitchSeconds: 0.25, hitchRatio: 3 } as const

/** Frames counted toward the next frame-rate reading. */
interface FrameWindow {
  frames: number
  seconds: number
  /** The longest frame in this window, in seconds. */
  longest: number
  /** Windows still to throw away before readings count. */
  skip: number
}

/** A new window. The first second is thrown away: start-up says nothing about the scene. */
export function newFrameWindow(): FrameWindow {
  return { frames: 0, seconds: 0, longest: 0, skip: 1 }
}

/** Starts counting again and throws the next second away. Call after changing the pixel ratio. */
export function restartWindow(window: FrameWindow): void {
  window.frames = 0
  window.seconds = 0
  window.longest = 0
  window.skip = 1
}

/**
 * Counts one frame that took `delta` seconds. Once a second it returns the average frame
 * rate of that second, or null if the second isn't a fair reading: it held a hitch (a
 * load, a shader compile, a hidden tab) or it followed a restart. A second in which
 * every frame was long is slow, not a hitch, and is reported.
 */
export function addFrame(window: FrameWindow, delta: number): number | null {
  window.frames++
  window.seconds += delta
  window.longest = Math.max(window.longest, delta)
  if (window.seconds < DPR_WINDOW.seconds) return null

  const average = window.seconds / window.frames
  const hitch =
    window.longest > DPR_WINDOW.hitchSeconds && window.longest > DPR_WINDOW.hitchRatio * average
  const fair = !hitch && window.skip === 0
  const fps = window.frames / window.seconds
  if (window.skip > 0) window.skip--
  window.frames = 0
  window.seconds = 0
  window.longest = 0
  return fair ? fps : null
}
