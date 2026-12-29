import { beforeEach, describe, expect, it } from 'vitest'
import { parseHashState, viewerStateFromHash } from '../src/app/hashState'
import { DEFAULT_ORBIT_DISTANCE, orbitPose } from '../src/scene/camera/presets'
import { useViewer } from '../src/state/viewer'

beforeEach(() => {
  useViewer.setState(useViewer.getInitialState(), true)
})

describe('useViewer', () => {
  it('opens at Midday, paused, on the 3/4 view', () => {
    expect(useViewer.getState()).toMatchObject({
      hours: 14,
      playing: false,
      speed: 1,
      camera: '3q',
      showCrabs: true,
      showLabels: false,
      quality: 'high',
    })
  })

  it('has a setter for each value', () => {
    const viewer = useViewer.getState()
    viewer.setHours(9.5)
    viewer.setPlaying(true)
    viewer.setSpeed(4)
    viewer.setCamera('crab')
    viewer.setShowCrabs(false)
    viewer.setShowLabels(true)
    viewer.setQuality('balanced')
    expect(useViewer.getState()).toMatchObject({
      hours: 9.5,
      playing: true,
      speed: 4,
      camera: 'crab',
      showCrabs: false,
      showLabels: true,
      quality: 'balanced',
    })
  })

  it('jumps to the preset times', () => {
    const { jumpTo } = useViewer.getState()
    jumpTo('morning')
    expect(useViewer.getState().hours).toBe(7.75)
    jumpTo('dusk')
    expect(useViewer.getState().hours).toBe(19.75)
    jumpTo('night')
    expect(useViewer.getState().hours).toBe(23)
    jumpTo('midday')
    expect(useViewer.getState().hours).toBe(14)
  })

  it('keeps playing through a jump, and ends on the last of several', () => {
    const viewer = useViewer.getState()
    viewer.setPlaying(true)
    viewer.jumpTo('dusk')
    viewer.jumpTo('night')
    viewer.jumpTo('midday')
    expect(useViewer.getState()).toMatchObject({ hours: 14, playing: true })
  })

  it('keeps hours in [0, 24) and ignores values that are not numbers', () => {
    const { setHours } = useViewer.getState()
    setHours(24)
    expect(useViewer.getState().hours).toBe(0)
    setHours(-1)
    expect(useViewer.getState().hours).toBe(23)
    setHours(Number.NaN)
    expect(useViewer.getState().hours).toBe(23)
  })

  it('counts every camera request, so choosing the current preset again replays it', () => {
    const { setCamera } = useViewer.getState()
    const before = useViewer.getState().cameraRequest
    setCamera('3q')
    expect(useViewer.getState().camera).toBe('3q')
    expect(useViewer.getState().cameraRequest).toBe(before + 1)
    setCamera('top')
    expect(useViewer.getState().cameraRequest).toBe(before + 2)
  })
})

describe('orbited', () => {
  it('starts false, is set when the viewer orbits away, and is cleared by choosing a preset', () => {
    expect(useViewer.getState().orbited).toBe(false)
    useViewer.getState().setOrbited(true)
    expect(useViewer.getState().orbited).toBe(true)
    useViewer.getState().setCamera('front')
    expect(useViewer.getState().orbited).toBe(false)
  })
})

describe('viewerStateFromHash', () => {
  it('opens on a free orbit when the hash gives an azimuth or an elevation', () => {
    const state = viewerStateFromHash(parseHashState('#t=15&cam=crab&az=90&el=10&dist=200'))
    expect(state.orbited).toBe(true)
    expect(state.openingPose).toEqual(orbitPose(90, 10, 200))
    // A free orbit is outside the tank, so it overrides cam=crab.
    expect(state.camera).toBe('3q')
    expect(state.hours).toBe(15)
  })

  it('fills in the orbit values the hash leaves out', () => {
    const state = viewerStateFromHash(parseHashState('#el=35'))
    expect(state.openingPose).toEqual(orbitPose(0, 35, DEFAULT_ORBIT_DISTANCE))
    expect(viewerStateFromHash(parseHashState('#dist=200'))).toEqual({})
  })

  it('maps the full example hash onto the viewer state', () => {
    const hash = parseHashState('#t=22&cam=front&q=balanced&crabs=0&labels=1&paused=0')
    expect(viewerStateFromHash(hash)).toEqual({
      hours: 22,
      camera: 'front',
      quality: 'balanced',
      showCrabs: false,
      showLabels: true,
      playing: true,
    })
  })

  it('fixes the pixel ratio only when the hash asks', () => {
    expect(useViewer.getState().pixelRatio).toBeNull()
    expect(viewerStateFromHash(parseHashState('#dpr=2'))).toEqual({ pixelRatio: 2 })
  })

  it('maps paused=1 to not playing', () => {
    expect(viewerStateFromHash(parseHashState('#paused=1'))).toEqual({ playing: false })
  })

  it('opens the Info panel on the requested tab when the hash asks', () => {
    expect(viewerStateFromHash(parseHashState('#info=Setup'))).toEqual({
      showInfo: true,
      infoTab: 'Setup',
    })
  })

  it('leaves out what the hash does not set, so the defaults stand', () => {
    expect(viewerStateFromHash(parseHashState(''))).toEqual({})
    useViewer.setState(viewerStateFromHash(parseHashState('#t=18.5')))
    expect(useViewer.getState()).toMatchObject({ hours: 18.5, camera: '3q', playing: false })
  })
})
