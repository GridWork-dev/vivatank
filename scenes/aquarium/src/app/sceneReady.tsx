import { Component, use, useEffect, type ReactNode } from 'react'
import { create } from 'zustand'

/** The parts of the scene that load in the background, and what to call each in a message. */
const PARTS = {
  environment: 'the studio lighting',
  substrate: 'the sand and soil',
  hardscape: 'the stones and plants',
  fauna: 'the fish',
} as const
type Part = keyof typeof PARTS

const settled = new Set<Part>()

function settle(part: Part): void {
  settled.add(part)
  if (settled.size === Object.keys(PARTS).length) {
    useSceneProblems.setState({ ready: true })
  }
}

/** Loading state and the parts named in the notice. */
export const useSceneProblems = create<{ ready: boolean; failed: Part[] }>(() => ({
  ready: false,
  failed: [],
}))

/** Call when a part is on screen. */
export function markLoaded(part: Part): void {
  settle(part)
}

/** A failed part counts as settled so the rest of the scene can continue. */
export function markFailed(part: Part, error: unknown): void {
  // Several components may read the same failed load; say it once.
  if (!useSceneProblems.getState().failed.includes(part)) {
    console.error(`Could not load ${PARTS[part]}:`, error instanceof Error ? error.message : error)
    useSceneProblems.setState(({ failed }) => ({ failed: [...failed, part] }))
  }
  settle(part)
}

type Outcome<T> = { value: T } | { error: unknown }
const outcomes = new WeakMap<Promise<unknown>, Promise<Outcome<unknown>>>()

/**
 * Reads what a part of the scene is loading, suspending until it settles. Returns null
 * if the load failed, after marking the part failed; render nothing then.
 *
 * Why not `use(loading)` and let `PartBoundary` catch the rejection: R3F hands every
 * error a boundary catches to `reportError`, which the browser treats as an uncaught
 * page error. A file that can't be fetched is expected and handled, and shouldn't look
 * like a crash. `PartBoundary` stays for what isn't expected.
 *
 * Pass the same promise on every render (the loaders cache theirs).
 */
export function usePart<T>(part: Part, loading: Promise<T>): T | null {
  let outcome = outcomes.get(loading) as Promise<Outcome<T>> | undefined
  if (!outcome) {
    outcome = loading.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    )
    outcomes.set(loading, outcome)
  }
  const result = use(outcome)
  const error = 'error' in result ? result.error : undefined
  const failed = 'error' in result
  useEffect(() => {
    if (failed) markFailed(part, error)
  }, [part, failed, error])
  return 'value' in result ? result.value : null
}

/** One line naming what failed, or null if nothing did. */
export function problemLine(failed: readonly Part[]): string | null {
  if (failed.length === 0) return null
  const names = failed.map((part) => PARTS[part])
  const list =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  return `Couldn't load ${list}. Reload the page to try again.`
}

/**
 * Put one of these last inside each `<Suspense>` of the scene. It mounts when everything
 * before it in that boundary has loaded.
 */
export function Loaded({ part }: { part: Part }) {
  useEffect(() => markLoaded(part), [part])
  return null
}

/**
 * Wrap each background-loaded part of the scene in one of these. If the part throws
 * (a missing file, a model without the node the code expects), the part is left out and
 * named in the notice, and the tank, the camera and the control bar keep working.
 * Without it one failed part unmounts the whole page.
 */
export class PartBoundary extends Component<{ part: Part; children: ReactNode }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    markFailed(this.props.part, error)
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}
