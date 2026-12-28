import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import { DECOR, HANGING_HUT, HUT_BED, LOG_BED, RAMP, rampHeight } from '../../data/crabitat'

const [x0, z0] = RAMP.start
const [x1, z1] = RAMP.end
const dx = x1 - x0
const dy = RAMP.top - rampHeight(x0)
const dz = z1 - z0
const length = Math.hypot(dx, dy, dz)
const tilt = new Euler(0, Math.atan2(-dz, dx), Math.asin(dy / length), 'YXZ')
const center = new Vector3((x0 + x1) / 2, rampHeight((x0 + x1) / 2), (z0 + z1) / 2)

export const HIDE_PLACEMENTS = [
  { id: 'log', prefix: 'CorkLog', matrix: new Matrix4().makeTranslation(DECOR.log[0], LOG_BED, DECOR.log[1]) },
  { id: 'hut', prefix: 'Coconut', matrix: new Matrix4().makeTranslation(DECOR.hut[0], HUT_BED, DECOR.hut[1]) },
  { id: 'hanging-hut', prefix: 'Coconut', matrix: new Matrix4().makeScale(0.94, 0.94, 0.94)
    .setPosition(HANGING_HUT.x, HANGING_HUT.y, HANGING_HUT.z) },
  { id: 'ramp', prefix: 'CorkFlat', matrix: new Matrix4().compose(center, new Quaternion().setFromEuler(tilt),
    new Vector3(length / 30, 1, 1)) },
] as const
