import { INNER } from '../../data/build'
import { LABELS } from '../../data/care'
import { BACK_CORK, BURROWS, CORK_LEDGE, DECOR, HANGING_HUT, GAUGE, HEAT_MAT, THERMOSTAT, POOLS, poolRim, sandTop } from '../../data/crabitat'
import { crabPose } from '../../sim/crabs'
import type { Point } from '../crabitat/geometry'

interface LabelEntry {
  id: string
  text: string
  position: Point
  hidden?: boolean
}

const onSand = ([x, z]: readonly [number, number], offset: number): Point => [x, sandTop(x, z) + offset, z]
const fixed: LabelEntry[] = [
  ...POOLS.map((pool): LabelEntry => ({ id: pool.id, text: LABELS[pool.id], position: [pool.x, poolRim(pool), pool.z] })),
  { id: 'backdrop', text: LABELS.backdrop, position: [-7, BACK_CORK.top - 0.8, -21] },
  { id: 'cork-ledge', text: LABELS.corkLedge, position: [CORK_LEDGE.x, CORK_LEDGE.y, CORK_LEDGE.z + 3] },
  { id: 'hanging-hut', text: LABELS.hangingHut, position: [HANGING_HUT.x, HANGING_HUT.y + 1.8, HANGING_HUT.z] },
  { id: 'platform', text: LABELS.platform, position: [0, 4.2, 23.8] },
  { id: 'arch', text: LABELS.arch, position: [0, 27, -6] },
  { id: 'cork', text: LABELS.cork, position: onSand(DECOR.cork, 4) },
  { id: 'log', text: LABELS.log, position: onSand(DECOR.log, 4) },
  { id: 'hut', text: LABELS.hut, position: onSand(DECOR.hut, 4) },
  { id: 'moss', text: LABELS.moss, position: onSand(DECOR.moss, 1) },
  { id: 'leaves', text: LABELS.leaves, position: onSand([-35, -1], 0.7) },
  { id: 'shells', text: LABELS.shells, position: onSand(DECOR.shells, 1.3) },
  { id: 'food', text: LABELS.food, position: onSand(DECOR.food, 1) },
  { id: 'cuttlebone', text: LABELS.cuttlebone, position: onSand(DECOR.cuttlebone, 0.3) },
  { id: 'mat', text: LABELS.mat, position: HEAT_MAT },
  { id: 'thermostat', text: LABELS.thermostat, position: THERMOSTAT },
  { id: 'gauge', text: LABELS.gauge, position: GAUGE },
  { id: 'mesh', text: LABELS.mesh, position: [18, 35.2, -22.7] },
  { id: 'substrate', text: LABELS.substrate, position: [4, 6.2, INNER.zMax] },
  { id: 'crab:3', text: LABELS.molt, position: [BURROWS[0].x, BURROWS[0].y, INNER.zMax - 1] },
]

export function crabitatLabels(seconds: number, hours: number): LabelEntry[] {
  return [...fixed, ...[0, 1, 2].map((i): LabelEntry => {
    const { x, y, z, action } = crabPose(i, seconds, hours)
    return { id: `crab:${i}`, text: i === 0 ? LABELS.colony : LABELS.crab, position: [x, y + 2.8, z], hidden: action === 'hide' }
  })]
}
