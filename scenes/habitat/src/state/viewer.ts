// Viewer state shared by the control bar and the scene.
//
// Read it with a selector in components (`useViewer((s) => s.camera)`), and with
// `useViewer.getState()` inside `useFrame`, so playback never re-renders the scene.

import type { CareTab } from '../data/care'
import { create } from 'zustand'
import { PRESET_TIMES, wrapHours } from '../render/timeOfDay'
import type { CameraPose, CameraPreset } from '../scene/camera/presets'

export type Quality = 'high' | 'balanced'
export type Speed = 1 | 4
export type TimePreset = keyof typeof PRESET_TIMES

export interface ViewerState {
  /** Time of day, in [0, 24). */
  hours: number
  /** Whether the day clock is running. Crabs animate in real time. */
  playing: boolean
  speed: Speed
  /** The camera preset last chosen. */
  camera: CameraPreset
  /** Goes up on every `setCamera`, so choosing the current preset again replays the move. */
  cameraRequest: number
  /** True once the viewer has orbited away from the preset, so no view button is lit. */
  orbited: boolean
  /** A pose to open on instead of the preset, from a free orbit in the URL hash. */
  openingPose: CameraPose | null
  showCrabs: boolean
  showLabels: boolean
  showInfo: boolean
  infoTab: CareTab
  quality: Quality
  /** A fixed device pixel ratio from the URL hash, for measurements. Null lets the viewer choose. */
  pixelRatio: number | null
}

interface ViewerActions {
  setHours: (hours: number) => void
  setPlaying: (playing: boolean) => void
  setSpeed: (speed: Speed) => void
  setCamera: (camera: CameraPreset) => void
  setOrbited: (orbited: boolean) => void
  setShowCrabs: (showCrabs: boolean) => void
  setShowLabels: (showLabels: boolean) => void
  setShowInfo: (open: boolean) => void
  setInfoTab: (tab: CareTab) => void
  setQuality: (quality: Quality) => void
  jumpTo: (preset: TimePreset) => void
}

export const useViewer = create<ViewerState & ViewerActions>()((set) => ({
  // Open at 14:00 (Midday, the Catalog look) with the day clock paused.
  hours: PRESET_TIMES.midday,
  playing: false,
  speed: 1,
  camera: '3q',
  cameraRequest: 0,
  orbited: false,
  openingPose: null,
  showCrabs: true,
  showLabels: false,
  showInfo: false,
  infoTab: 'Live',
  quality: 'high',
  pixelRatio: null,

  setHours: (hours) => {
    if (Number.isFinite(hours)) set({ hours: wrapHours(hours) })
  },
  setPlaying: (playing) => set({ playing }),
  setSpeed: (speed) => set({ speed }),
  setCamera: (camera) =>
    set((state) => ({ camera, cameraRequest: state.cameraRequest + 1, orbited: false })),
  setOrbited: (orbited) => set({ orbited }),
  setShowCrabs: (showCrabs) => set({ showCrabs }),
  setShowLabels: (showLabels) => set({ showLabels }),
  setShowInfo: (showInfo) => set({ showInfo }),
  setInfoTab: (infoTab) => set({ infoTab }),
  setQuality: (quality) => set({ quality }),
  jumpTo: (preset) => set({ hours: PRESET_TIMES[preset] }),
}))
