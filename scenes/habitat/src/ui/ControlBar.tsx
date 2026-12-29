import type { CSSProperties, ReactNode } from 'react'
import { evaluateLook, formatClock, PRESET_TIMES } from '../render/timeOfDay'
import type { CameraPreset } from '../scene/camera/presets'
import { useViewer, type Quality, type Speed, type TimePreset } from '../state/viewer'
import '../../../../src/shared/ui/controlBar.css'

const VIEWS: readonly Option<CameraPreset>[] = [
  { value: '3q', label: '3/4', title: 'Three-quarter view from the front-left' },
  { value: 'front', label: 'Front', title: 'Eye level with the middle of the tank' },
  { value: 'top', label: 'Top', title: 'Straight down through the lid' },
  { value: 'crab', label: 'Crab’s-eye', title: 'Across the sand at crab height' },
]

const JUMPS: readonly Option<TimePreset>[] = [
  { value: 'morning', label: 'Morning', title: '07:45, sunrise ramp' },
  { value: 'midday', label: 'Midday', title: '14:00, tank light on in a bright room' },
  { value: 'dusk', label: 'Dusk', title: '19:45, sunset ramp' },
  { value: 'night', label: 'Night', title: '23:00, tank light off' },
]

const SPEEDS: readonly Option<Speed>[] = [
  { value: 1, label: '1×', title: 'A day in 4 minutes' },
  { value: 4, label: '4×', title: 'A day in 1 minute' },
]

const QUALITIES: readonly { value: Quality; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'balanced', label: 'Balanced' },
]

const MINUTES_PER_DAY = 24 * 60

/** The slider works in whole minutes, so the time it sets can never reach 24:00. */
function minuteOf(hours: number): number {
  return Math.min(MINUTES_PER_DAY - 1, Math.floor(hours * 60 + 1e-6))
}

// The slider track shows the day it scrubs through: night, room daylight, the bright
// Catalog hours, the Midnight hour at dusk, night again. Colours follow `evaluateLook`,
// so the track can't drift from the schedule.
const TRACK_NIGHT = [34, 50, 96]
const TRACK_MORNING = [164, 180, 196]
const TRACK_CATALOG = [250, 242, 218]
const TRACK_MIDNIGHT = [197, 116, 69]

function trackColor(hours: number): string {
  const look = evaluateLook(hours)
  const morning = 1 - look.catalog - look.midnight - look.lightsOut
  const channel = (i: number) =>
    Math.round(
      TRACK_NIGHT[i]! * look.lightsOut +
        TRACK_MORNING[i]! * morning +
        TRACK_CATALOG[i]! * look.catalog +
        TRACK_MIDNIGHT[i]! * look.midnight,
    )
  return `rgb(${channel(0)} ${channel(1)} ${channel(2)})`
}

const TRACK_GRADIENT = `linear-gradient(to right, ${Array.from({ length: 97 }, (_, i) => {
  return `${trackColor(i / 4)} ${((i / 96) * 100).toFixed(2)}%`
}).join(', ')})`

const SLIDER_STYLE = { '--cb-day': TRACK_GRADIENT } as CSSProperties

interface Option<T> {
  value: T
  label: string
  title: string
}

/** A row of mutually exclusive buttons. `value` may match none of them. */
function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly Option<T>[]
  value: T | null
  onChange: (value: T) => void
}) {
  return (
    <div className="cb-segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          className="cb-segment"
          aria-pressed={option.value === value}
          title={option.title}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  children: ReactNode
}) {
  return (
    <label className="cb-check">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {children}
    </label>
  )
}

function Views() {
  const camera = useViewer((state) => state.camera)
  // No button is lit once the viewer has orbited away from the preset.
  const orbited = useViewer((state) => state.orbited)
  const setCamera = useViewer((state) => state.setCamera)
  return (
    <Segmented
      label="Camera view"
      options={VIEWS}
      value={orbited ? null : camera}
      onChange={setCamera}
    />
  )
}

function Toggles() {
  const showInfo = useViewer((state) => state.showInfo)
  const setShowInfo = useViewer((state) => state.setShowInfo)
  const showCrabs = useViewer((state) => state.showCrabs)
  const showLabels = useViewer((state) => state.showLabels)
  const setShowCrabs = useViewer((state) => state.setShowCrabs)
  const setShowLabels = useViewer((state) => state.setShowLabels)
  return (
    <>
      <Check checked={showCrabs} onChange={setShowCrabs}>
        Crabs
      </Check>
      <Check checked={showLabels} onChange={setShowLabels}>
        Labels
      </Check>
      <button type="button" id="info-toggle" className="cb-segment" aria-expanded={showInfo}
        aria-controls="care-info" onClick={() => setShowInfo(!showInfo)}>Info</button>
    </>
  )
}

function QualitySelect() {
  const quality = useViewer((state) => state.quality)
  const setQuality = useViewer((state) => state.setQuality)
  return (
    <label className="cb-field">
      <span className="cb-label">Quality</span>
      <select
        className="cb-select"
        value={quality}
        onChange={(event) => {
          const chosen = QUALITIES.find((option) => option.value === event.target.value)
          if (chosen) setQuality(chosen.value)
        }}
      >
        {QUALITIES.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function PlayButton() {
  const playing = useViewer((state) => state.playing)
  const setPlaying = useViewer((state) => state.setPlaying)
  const label = playing ? 'Pause the day' : 'Play the day'
  return (
    <button
      type="button"
      className="cb-play"
      aria-label={label}
      title={label}
      onClick={() => setPlaying(!playing)}
    >
      {/* Drawn, not typed: the ▶ and ⏸ characters can render as colour emoji. */}
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        {playing ? (
          <path d="M2.5 1.5h2.5v9H2.5zM7 1.5h2.5v9H7z" />
        ) : (
          <path d="M3 1.2v9.6a.4.4 0 0 0 .6.35l7.9-4.8a.4.4 0 0 0 0-.7L3.6.85A.4.4 0 0 0 3 1.2z" />
        )}
      </svg>
    </button>
  )
}

/**
 * Clock, slider and jump buttons. They follow the day by the minute, not by the frame,
 * so playback re-renders them a few times a second at most.
 */
function TimeScrubber() {
  const minute = useViewer((state) => minuteOf(state.hours))
  const playing = useViewer((state) => state.playing)
  const setHours = useViewer((state) => state.setHours)
  const jumpTo = useViewer((state) => state.jumpTo)
  const clock = formatClock(minute / 60)
  // A jump button is lit while the day rests on its time. During playback none is, or
  // each would flash for a split second as the clock passed it.
  const atJump = playing
    ? undefined
    : JUMPS.find((jump) => minuteOf(PRESET_TIMES[jump.value]) === minute)
  return (
    <>
      {/* For the eye only: the slider beside it announces the same time. */}
      <span className="cb-clock" aria-hidden="true">
        {clock}
      </span>
      <input
        className="cb-slider"
        style={SLIDER_STYLE}
        type="range"
        min={0}
        max={MINUTES_PER_DAY - 1}
        step={1}
        value={minute}
        aria-label="Time of day"
        aria-valuetext={clock}
        onChange={(event) => setHours(Number(event.target.value) / 60)}
      />
      <Segmented
        label="Jump to a time of day"
        options={JUMPS}
        value={atJump?.value ?? null}
        onChange={jumpTo}
      />
    </>
  )
}

function SpeedSwitch() {
  const speed = useViewer((state) => state.speed)
  const setSpeed = useViewer((state) => state.setSpeed)
  return <Segmented label="Playback speed" options={SPEEDS} value={speed} onChange={setSpeed} />
}

/** The viewer's controls: a translucent dark bar along the bottom edge. */
export function ControlBar() {
  return (
    <section className="control-bar" aria-label="Viewer controls">
      <div className="cb-row">
        <span className="cb-label cb-row-label">View</span>
        <Views />
        <span className="cb-spacer" />
        <Toggles />
        <QualitySelect />
      </div>
      <div className="cb-row">
        <span className="cb-label cb-row-label">Time</span>
        <PlayButton />
        <TimeScrubber />
        <SpeedSwitch />
      </div>
    </section>
  )
}
