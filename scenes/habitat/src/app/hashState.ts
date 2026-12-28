// Viewer state carried in the URL hash, e.g. `#t=15&cam=3q&q=high&crabs=1&labels=0&paused=1`
// or `#t=15&az=45&el=10&dist=220`.

import { DEFAULT_ORBIT_DISTANCE, orbitPose, type CameraPreset } from '../scene/camera/presets'
import { CARE_TABS, type CareTab } from '../data/care'
import type { Quality, ViewerState } from '../state/viewer'

interface HashState {
  /** Time of day in hours, in [0, 24). */
  t?: number
  cam?: CameraPreset
  q?: Quality
  crabs?: boolean
  labels?: boolean
  info?: CareTab
  paused?: boolean
  /** Free orbit: degrees round from the front toward the right. */
  az?: number
  /** Free orbit: degrees up from level, in [-90, 90]. */
  el?: number
  /** Free orbit: distance from the middle of the tank in cm, above 0. */
  dist?: number
  /** A fixed device pixel ratio, 0.5 to 3. */
  dpr?: number
}

const CAMERAS: readonly CameraPreset[] = ['3q', 'front', 'top', 'crab']
const QUALITIES: readonly Quality[] = ['high', 'balanced']

function oneOf<T extends string>(options: readonly T[], value: string | null): T | undefined {
  return options.find((option) => option === value)
}

function flag(value: string | null): boolean | undefined {
  if (value === '1') return true
  if (value === '0') return false
  return undefined
}

function hours(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined
  const t = Number(value)
  return Number.isFinite(t) && t >= 0 && t < 24 ? t : undefined
}

function finite(value: string | null, ok: (n: number) => boolean): number | undefined {
  if (value === null || value.trim() === '') return undefined
  const n = Number(value)
  return Number.isFinite(n) && ok(n) ? n : undefined
}

/** Parses the hash. Missing or unrecognised values are left out of the result. */
export function parseHashState(hash: string): HashState {
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash)
  const state: HashState = {}

  const t = hours(params.get('t'))
  if (t !== undefined) state.t = t
  const cam = oneOf(CAMERAS, params.get('cam'))
  if (cam !== undefined) state.cam = cam
  const q = oneOf(QUALITIES, params.get('q'))
  if (q !== undefined) state.q = q
  const crabs = flag(params.get('crabs'))
  if (crabs !== undefined) state.crabs = crabs
  const labels = flag(params.get('labels'))
  if (labels !== undefined) state.labels = labels
  const info = oneOf(CARE_TABS, params.get('info'))
  if (info !== undefined) state.info = info
  const paused = flag(params.get('paused'))
  if (paused !== undefined) state.paused = paused
  const az = finite(params.get('az'), () => true)
  if (az !== undefined) state.az = az
  const el = finite(params.get('el'), (n) => n >= -90 && n <= 90)
  if (el !== undefined) state.el = el
  const dist = finite(params.get('dist'), (n) => n > 0)
  if (dist !== undefined) state.dist = dist
  const dpr = finite(params.get('dpr'), (n) => n >= 0.5 && n <= 3)
  if (dpr !== undefined) state.dpr = dpr

  return state
}

/**
 * The viewer state a hash asks for. Keys the hash leaves out are left out here too,
 * so `useViewer.setState(viewerStateFromHash(...))` keeps the defaults for them.
 */
export function viewerStateFromHash(hash: HashState): Partial<ViewerState> {
  const state: Partial<ViewerState> = {}
  if (hash.t !== undefined) state.hours = hash.t
  if (hash.cam !== undefined) state.camera = hash.cam
  if (hash.q !== undefined) state.quality = hash.q
  if (hash.crabs !== undefined) state.showCrabs = hash.crabs
  if (hash.labels !== undefined) state.showLabels = hash.labels
  if (hash.info !== undefined) Object.assign(state, { showInfo: true, infoTab: hash.info })
  if (hash.paused !== undefined) state.playing = !hash.paused
  if (hash.dpr !== undefined) state.pixelRatio = hash.dpr
  // An azimuth or an elevation opens on a free orbit outside the tank instead of a
  // preset, so it overrides `cam`.
  if (hash.az !== undefined || hash.el !== undefined) {
    state.openingPose = orbitPose(hash.az ?? 0, hash.el ?? 0, hash.dist ?? DEFAULT_ORBIT_DISTANCE)
    state.orbited = true
    state.camera = '3q'
  }
  return state
}
