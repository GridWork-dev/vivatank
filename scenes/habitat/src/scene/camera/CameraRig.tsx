import { OrbitControls } from '@react-three/drei/core/OrbitControls'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useRef, type ComponentRef } from 'react'
import { PerspectiveCamera, Vector3, type Camera } from 'three'
import { overheadFade } from '../../render/viewUniforms'
import { useViewer } from '../../state/viewer'
import {
  CAMERA_PRESETS,
  CameraTransition,
  CRAB_LOOK,
  crabPivot,
  maxPolarAngle,
  ORBIT_LIMITS,
  overheadFadeFor,
  zoomFov,
  type ReadonlyCameraPose,
} from './presets'

type Controls = ComponentRef<typeof OrbitControls>

/**
 * What the controls are doing:
 * - `orbit`: free orbit around the tank, within `ORBIT_LIMITS`;
 * - `moving`: an eased move to a preset is playing and input is ignored;
 * - `crab`: the low viewpoint, where dragging turns the head and the wheel zooms.
 */
type Mode = 'orbit' | 'moving' | 'crab'

const forward = new Vector3()

/** How far (cm) the camera may sit from a preset and still count as being on it. */
const ON_PRESET = 0.05

function applyPose(camera: Camera, controls: Controls, pose: ReadonlyCameraPose): void {
  camera.position.set(...pose.position)
  controls.target.set(...pose.target)
  if (camera instanceof PerspectiveCamera && camera.fov !== pose.fov) {
    camera.fov = pose.fov
    camera.updateProjectionMatrix()
  }
  camera.lookAt(controls.target)
}

function livePose(camera: Camera, controls: Controls): ReadonlyCameraPose {
  return {
    position: camera.position.toArray(),
    target: controls.target.toArray(),
    fov: camera instanceof PerspectiveCamera ? camera.fov : CAMERA_PRESETS['3q'].fov,
  }
}

function configure(controls: Controls, camera: Camera, mode: Mode): void {
  // During a move, input is ignored so the two never fight over the camera. Damping is
  // off as well: that makes OrbitControls drop any inertia left from an earlier drag,
  // so the move ends exactly on the preset.
  controls.enableRotate = mode !== 'moving'
  controls.enableDamping = mode !== 'moving' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  controls.enableZoom = mode === 'orbit'

  if (mode === 'crab') {
    // Turn about a point just in front of the camera. The camera then swings through
    // a couple of centimetres at most, so no drag can take it far from the viewpoint.
    controls.target.set(...crabPivot(livePose(camera, controls)))
    controls.minDistance = CRAB_LOOK.pivot
    controls.maxDistance = CRAB_LOOK.pivot
    controls.minPolarAngle = CRAB_LOOK.polarMargin
    controls.maxPolarAngle = Math.PI - CRAB_LOOK.polarMargin
  } else if (mode === 'orbit') {
    controls.minDistance = ORBIT_LIMITS.minDistance
    controls.maxDistance = ORBIT_LIMITS.maxDistance
    controls.minPolarAngle = 0
    controls.rotateSpeed = 1
  } else {
    // The move's poses are set after the controls update, so no limit may clamp them.
    controls.minDistance = 0
    controls.maxDistance = Infinity
    controls.minPolarAngle = 0
    controls.maxPolarAngle = Math.PI
  }
}

/**
 * Free orbit within `ORBIT_LIMITS`, the eased move to a camera preset whenever one is
 * chosen in the control bar, and the look-around of the Crab’s-eye view.
 *
 * drei's OrbitControls is plain camera maths and DOM events, so it works unchanged
 * under WebGPU. It updates itself at frame priority -1; this rig runs after it, so
 * during a move the rig's pose is the one that gets rendered.
 */
export function CameraRig() {
  const camera = useThree((state) => state.camera)
  const canvas = useThree((state) => state.gl.domElement)
  const narrow = useThree((state) => state.size.width <= 760)
  const controlsRef = useRef<Controls>(null)
  const request = useViewer((state) => state.cameraRequest)
  const handledRequest = useRef(request)
  const transition = useRef<CameraTransition | null>(null)
  const mode = useRef<Mode>('orbit')

  // Open on the chosen preset, or on the free orbit from the URL hash, at once.
  // Only later requests are eased.
  useLayoutEffect(() => {
    const controls = controlsRef.current
    if (!controls) return
    const { camera: preset, openingPose } = useViewer.getState()
    transition.current = new CameraTransition(preset)
    applyPose(camera, controls, openingPose ?? CAMERA_PRESETS[preset])
    mode.current = preset === 'crab' ? 'crab' : 'orbit'
    configure(controls, camera, mode.current)
    controls.update()
  }, [camera])

  useEffect(() => {
    const controls = controlsRef.current
    if (!controls || !transition.current || request === handledRequest.current) return
    handledRequest.current = request
    const preset = useViewer.getState().camera
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      applyPose(camera, controls, CAMERA_PRESETS[preset])
      mode.current = preset === 'crab' ? 'crab' : 'orbit'
      configure(controls, camera, mode.current)
      controls.update()
      return
    }
    // Start from the live camera: the viewer may have orbited away from the last preset.
    transition.current.request(
      preset,
      performance.now(),
      livePose(camera, controls),
    )
    mode.current = 'moving'
    configure(controls, camera, 'moving')
  }, [camera, request])

  // In the Crab’s-eye view the wheel zooms the lens instead of moving the camera.
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      if (mode.current !== 'crab' || !(camera instanceof PerspectiveCamera)) return
      event.preventDefault()
      camera.fov = zoomFov(camera.fov, event.deltaY)
      camera.updateProjectionMatrix()
    }
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => canvas.removeEventListener('wheel', onWheel)
  }, [camera, canvas])

  useFrame(() => {
    const controls = controlsRef.current
    if (!controls) return

    if (camera instanceof PerspectiveCamera) {
      const preset = useViewer.getState().camera
      // Front sits closer to the glass than 3/4, so it needs extra room on narrow screens.
      const fit = preset === 'front' && narrow ? 1.72 : 1.2
      const zoom = preset === '3q' || preset === 'front' ? Math.min(1, camera.aspect / fit) : 1
      if (camera.zoom !== zoom) {
        camera.zoom = zoom
        camera.updateProjectionMatrix()
      }
    }

    if (mode.current === 'moving' && transition.current) {
      const pose = transition.current.sample(performance.now())
      applyPose(camera, controls, pose)
      if (pose.done) {
        mode.current = useViewer.getState().camera === 'crab' ? 'crab' : 'orbit'
        configure(controls, camera, mode.current)
      }
    }

    if (mode.current === 'orbit') {
      // OrbitControls has no floor limit of its own: cap the polar angle so the camera
      // stays at or above ORBIT_LIMITS.minY at its current distance.
      controls.maxPolarAngle = maxPolarAngle(
        controls.target.y,
        camera.position.distanceTo(controls.target),
      )
      // Once the viewer has orbited or zoomed away from the preset, its button goes dark.
      const viewer = useViewer.getState()
      if (!viewer.orbited) {
        const preset = CAMERA_PRESETS[viewer.camera]
        const [px, py, pz] = preset.position
        const moved = Math.hypot(
          camera.position.x - px,
          camera.position.y - py,
          camera.position.z - pz,
        )
        if (moved > ON_PRESET) viewer.setOrbited(true)
      }
    }
  })

  // What the materials need to know about the view. Runs after the pose is final.
  useFrame(() => {
    camera.getWorldDirection(forward)
    overheadFade.value = overheadFadeFor(camera.position.y, -forward.y)
  })

  return <OrbitControls ref={controlsRef} makeDefault enablePan={false} />
}
