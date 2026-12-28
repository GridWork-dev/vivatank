// What the look and the quality setting mean for post-processing. Pure: the
// post chain in `PostFX.tsx` is built from the fixed fields and driven by the rest.

import { lightingParams } from './lookParams'
import type { Look } from './timeOfDay'

export type Quality = 'high' | 'balanced'

interface PipelineParams {
  /** Ambient occlusion in crevices and under leaves. */
  gtao: boolean
  /** Bloom on the LED strip , 0 to 1. */
  bloomStrength: number
  /** Depth of field, focused mid-tank, 0 (none) to 1. */
  dofAmount: number
  /** How far the corners of the picture darken, 0 to 1. */
  vignette: number
  /** Anti-aliasing after the effects. SMAA on both settings. */
  aa: 'smaa'
  /** Multisampling of the scene pass: 4 on High, none on Balanced. */
  msaaSamples: number
  /** Resolution of the occlusion, as a share of the picture's. */
  effectScale: number
  /** The pixel ratio may move between these; equal means fixed. */
  dprMin: number
  dprMax: number
  /** Samples for the ambient occlusion. */
  aoSamples: number
}

/** What a quality setting fixes. Changing any of these rebuilds the post chain. */
const QUALITY: Record<
  Quality,
  Pick<
    PipelineParams,
    'gtao' | 'aa' | 'msaaSamples' | 'effectScale' | 'dprMin' | 'dprMax' | 'aoSamples'
  >
> = {
  high: {
    gtao: true,
    aa: 'smaa',
    msaaSamples: 4,
    effectScale: 0.5,
    dprMin: 1.0,
    dprMax: 1.5,
    aoSamples: 12,
  },
  balanced: {
    gtao: true,
    aa: 'smaa',
    msaaSamples: 0,
    effectScale: 0.5,
    dprMin: 1.0,
    dprMax: 1.0,
    aoSamples: 8,
  },
}

// Catalog: gentle bloom on the LED strip and a slight depth of field. Dusk: bloom
// and vignette, with a little more blur. Lights-out: a soft vignette and little else.
const BLOOM = { base: 0.1, tank: 0.12, midnight: 0.24, night: 0.02 }
const DOF = { base: 0.12, catalog: 0.22, midnight: 0.3, lightsOut: 0.1 }
const VIGNETTE = { base: 0.08, catalog: 0.02, midnight: 0.52, lightsOut: 0.4 }

/** The post-processing settings for a look and a quality. Pure. */
export function pipelineParams(look: Look, quality: Quality): PipelineParams {
  const light = lightingParams(look)
  return {
    ...QUALITY[quality],
    bloomStrength:
      BLOOM.base * light.roomIntensity +
      BLOOM.tank * light.tankLightIntensity +
      BLOOM.midnight * look.midnight +
      BLOOM.night * look.lightsOut,
    dofAmount:
      DOF.base + DOF.catalog * look.catalog + DOF.midnight * look.midnight + DOF.lightsOut * look.lightsOut,
    vignette:
      VIGNETTE.base +
      VIGNETTE.catalog * look.catalog +
      VIGNETTE.midnight * look.midnight +
      VIGNETTE.lightsOut * look.lightsOut,
  }
}
