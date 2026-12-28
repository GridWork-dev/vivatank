import type { GLProps } from '@react-three/fiber'
import { AgXToneMapping, WebGPURenderer } from 'three/webgpu'

type AsyncGlFactory = Extract<GLProps, (props: never) => Promise<unknown>>

/** The props R3F hands to an async `gl` factory. R3F doesn't export this type by name. */
export type DefaultGLProps = Parameters<AsyncGlFactory>[0]

/**
 * The viewer's tone mapping. R3F resets `toneMapping` to ACES once, after the `gl`
 * factory resolves, so `App` applies this again in `onCreated`.
 */
export const TONE_MAPPING = AgXToneMapping

const renderers = new WeakMap<DefaultGLProps['canvas'], Promise<WebGPURenderer>>()

async function initRenderer(canvas: DefaultGLProps['canvas']): Promise<WebGPURenderer> {
  const renderer = new WebGPURenderer({
    // R3F only ever passes the <canvas> element it rendered.
    canvas: canvas as HTMLCanvasElement,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  })
  // Falls back to WebGL2 when WebGPU is unavailable; rejects when neither works.
  await renderer.init()
  renderer.toneMapping = TONE_MAPPING
  const isWebGPU = (renderer.backend as { isWebGPUBackend?: boolean }).isWebGPUBackend === true
  renderer.domElement.dataset.renderer = isWebGPU ? 'WebGPU' : 'WebGL2'
  return renderer
}

/**
 * R3F `gl` factory: one initialised `WebGPURenderer` per canvas.
 *
 * R3F calls the factory again if `<Canvas>` re-renders while the first call is
 * still pending, so the promise is cached to keep a canvas from getting two renderers.
 */
export function createRenderer(props: DefaultGLProps): Promise<WebGPURenderer> {
  let renderer = renderers.get(props.canvas)
  if (!renderer) {
    renderer = initRenderer(props.canvas)
    renderers.set(props.canvas, renderer)
  }
  return renderer
}
