import { parseHashState, viewerStateFromHash } from './hashState'
import { Canvas } from '@react-three/fiber'
import { Suspense, useCallback, useState } from 'react'
import { createRenderer, TONE_MAPPING, type DefaultGLProps } from '../../../../src/shared/render/createRenderer'
import { createDayClock } from '../../../../src/shared/render/DayClock'
import { advanceTime, liveLook, setLiveLook } from '../render/timeOfDay'
import { useEnvironment } from '../render/environment'
import { PostFX } from '../render/PostFX'
import { LightShafts } from '../render/volume/LightShafts'
import { TankLightRig } from '../render/lights/TankLightRig'
import { CameraRig } from '../scene/camera/CameraRig'
import { CAMERA_PRESETS } from '../scene/camera/presets'
import { BackFilm } from '../scene/equipment/BackFilm'
import { Feeder } from '../scene/equipment/Feeder'
import { Lid } from '../scene/equipment/Lid'
import { Plumbing } from '../scene/equipment/Plumbing'
import { Stand } from '../scene/equipment/Stand'
import { Tank } from '../scene/equipment/Tank'
import { Thermometer } from '../scene/equipment/Thermometer'
import { TankLight } from '../scene/equipment/TankLight'
import { Fauna } from '../scene/fauna/Fauna'
import { Hardscape } from '../scene/hardscape/Hardscape'
import { Labels } from '../scene/labels/Labels'
import { Plants } from '../scene/plants/Plants'
import { Substrate } from '../scene/substrate/Substrate'
import { Water } from '../scene/water/Water'
import { useViewer } from '../state/viewer'
import { ControlBar } from '../ui/ControlBar'
import { SceneNotice, sceneNoticeState } from '../../../../src/shared/ui/SceneNotice'
import { Loaded, PartBoundary, problemLine, useSceneProblems } from './sceneReady'
import { WebGpuFallback } from '../../../../src/shared/app/WebGpuFallback'

/**
 * The device pixel ratios the canvas may use (1.0 to 1.5). On a ratio-2 screen
 * that renders at three-quarters of native size and lets the browser scale it up.
 */
const DayClock = createDayClock(useViewer.getState, advanceTime, setLiveLook)
const DPR_RANGE: [number, number] = [1, 1.5]

/** The scene: the studio, the stand and tank with its equipment, the substrate and the water. */
function Scene() {
  useEnvironment(liveLook)
  return (
    <>
      <Stand />
      <BackFilm />
      <TankLight />
      <Plumbing />
      <Feeder />
      <Thermometer />
      {/* Each part loads in the background and may fail on its own: the tank shows at
          once, and a part that can't load is left out and named in the notice. */}
      <PartBoundary part="substrate">
        <Suspense fallback={null}>
          <Substrate />
          <Loaded part="substrate" />
        </Suspense>
      </PartBoundary>
      <PartBoundary part="hardscape">
        <Suspense fallback={null}>
          <Hardscape />
          <Plants />
          <Loaded part="hardscape" />
        </Suspense>
      </PartBoundary>
      <PartBoundary part="fauna">
        <Suspense fallback={null}>
          {/* Marks itself loaded: its meshes go into the scene a few per frame. */}
          <Fauna />
        </Suspense>
      </PartBoundary>
      {/* Name tags. Not a part of the scene: if they can't be made, nothing is missing from the tank. */}
      <Suspense fallback={null}>
        <Labels />
      </Suspense>
      <Water />
      <LightShafts />
      <Lid />
      <Tank />
    </>
  )
}

export function initializeViewer() {
  useViewer.setState(viewerStateFromHash(parseHashState(window.location.hash)))
}

export function App() {
  // The preset the viewer opens on. The URL hash has already been applied.
  const [opening] = useState(() => CAMERA_PRESETS[useViewer.getState().camera])
  const [pixelRatio] = useState(() => useViewer.getState().pixelRatio)
  const ready = useSceneProblems((state) => state.ready)
  const problem = useSceneProblems((state) => problemLine(state.failed))
  const notice = sceneNoticeState(ready, problem)
  const [failed, setFailed] = useState(false)

  const gl = useCallback(
    (props: DefaultGLProps) =>
      createRenderer(props).catch(() => {
        setFailed(true)
        // R3F doesn't handle a rejected `gl` factory, so never settle: the canvas
        // is replaced by the fallback on the next render.
        return new Promise<never>(() => {})
      }),
    [],
  )

  if (failed) return <WebGpuFallback />

  return (
    <div className="viewer-layout" aria-busy={!ready}>
      <div className="viewer-scene" role="region" aria-label="Planted aquarium 3D view">
        <p className="visually-hidden">
          Interactive 3D planted aquarium in a 90 cm rimless tank with black neon tetras, black
          emperor tetras, midnight medaka, kuhli loaches, Amano shrimp, river stones, driftwood and
          seven kinds of aquatic plants.
        </p>
        <Canvas
          gl={gl}
          dpr={pixelRatio ?? DPR_RANGE}
          shadows="percentage"
          camera={{ position: opening.position, fov: opening.fov, near: 1, far: 2000 }}
          onCreated={({ gl: renderer }) => {
            renderer.toneMapping = TONE_MAPPING
          }}
        >
          <TankLightRig />
          <Scene />
          <CameraRig />
          <DayClock />
          <PostFX />
        </Canvas>
      </div>
      <SceneNotice text={notice?.text ?? null} tone={notice?.tone} />
      <ControlBar />
    </div>
  )
}
