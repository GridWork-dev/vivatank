import { uniform } from 'three/tsl'
export { overheadFade } from '../../../../src/shared/render/overheadFade'

/** 1 while the camera is under water, else 0. Set by the camera rig every frame. */
export const cameraUnderwater = uniform(0)
