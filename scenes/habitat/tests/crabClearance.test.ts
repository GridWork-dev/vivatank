import { KHRMeshQuantization } from '@gltf-transform/extensions'
import { NodeIO } from '@gltf-transform/core'
import { resolve } from 'node:path'
import { Box3, Euler, Group, Matrix4, Mesh, Quaternion, Vector3, type BufferGeometry } from 'three'
import { Capsule } from 'three/addons/math/Capsule.js'
import { Octree } from 'three/addons/math/Octree.js'
import { expect, it } from 'vitest'
import { CORK_LEDGE, POOLS, poolRim } from '../src/data/crabitat'
import { corkLedgeBark, corkLedgeTop, corkWallGeometry } from '../src/scene/crabitat/CorkWall'
import { HIDE_PLACEMENTS } from '../src/scene/crabitat/hide-placements'
import { poolDishGeometry } from '../src/scene/crabitat/Pools'
import { CRAB_SCALE, LEG_RADII, PINCERS, createCrabLegs, pincerMotion, solveCrabLegs } from '../src/sim/crabLimbs'
import { crabPose } from '../src/sim/crabs'
import { ASSETS, geometryOf } from './support/nodeHardscape'

function obstacle(name: string, geometries: BufferGeometry[], transform = new Matrix4()) {
  const group = new Group()
  group.matrixAutoUpdate = false
  group.matrix.copy(transform)
  for (const geometry of geometries) group.add(new Mesh(geometry))
  return { name, bounds: new Box3().setFromObject(group), tree: new Octree().fromGraphNode(group) }
}

it('checks the animated legs and claws against the rendered cork, huts and pool walls', async () => {
  const asset = await new NodeIO().registerExtensions([KHRMeshQuantization]).read(resolve(ASSETS, 'crabitat.glb'))
  const nodes = asset.getRoot().listNodes()
  const obstacles = [
    ...HIDE_PLACEMENTS.map(({ id, prefix, matrix }) =>
      obstacle(id, nodes.filter((node) => node.getName().startsWith(prefix)).map(geometryOf), matrix)),
    obstacle('cork-wall', [corkWallGeometry]),
    obstacle('cork-ledge', [corkLedgeBark, corkLedgeTop],
      new Matrix4().makeTranslation(CORK_LEDGE.x, CORK_LEDGE.y, CORK_LEDGE.z)),
    ...POOLS.map((pool) => obstacle(pool.id, [poolDishGeometry],
      new Matrix4().makeTranslation(pool.x, poolRim(pool), pool.z))),
  ]
  const rig = createCrabLegs()
  const capsule = new Capsule()
  const world = new Matrix4()
  const rotation = new Quaternion()
  const size = new Vector3()
  const position = new Vector3()
  const bounds = new Box3()
  const problems = new Map<string, string[]>()
  const clawMatrix = new Matrix4()
  const clawSize = new Vector3()
  function checkLimb(kind: string, at: string) {
    bounds.setFromPoints([capsule.start, capsule.end]).expandByScalar(capsule.radius)
    for (const { name, bounds: prop, tree } of obstacles) {
      if (!bounds.intersectsBox(prop)) continue
      const hit = tree.capsuleIntersect(capsule)
      if (!hit || hit.depth < 0.075) continue
      const key = `${name} / ${kind}`
      const notes = problems.get(key) ?? []
      if (notes.length < 4) notes.push(`${at} depth ${hit.depth.toFixed(2)}`)
      problems.set(key, notes)
    }
  }

  for (const [hours, length] of [[14, 240], [19.75, 780], [23, 1260]] as const) {
    for (let i = 0; i < 3; i++) {
      size.setScalar(CRAB_SCALE[i]!)
      for (let t = 0; t < length; t += 0.8) {
        const pose = crabPose(i, t, hours)
        if (pose.action === 'hide') continue
        const at = `${hours}h crab ${i} ${t.toFixed(1)}s (${pose.x.toFixed(1)}, ${pose.y.toFixed(1)}, ${pose.z.toFixed(1)})`
        solveCrabLegs(rig, i, t, pose)
        rotation.setFromEuler(new Euler(pose.pitch, pose.yaw, 0, 'YXZ'))
        world.compose(position.set(pose.x, pose.y + 0.04, pose.z), rotation, size)
        for (const { hip, knee, ankle, foot } of rig) {
          const joints = [hip, knee, ankle, foot]
          LEG_RADII.forEach((radius, segment) => {
            capsule.start.copy(joints[segment]!).applyMatrix4(world)
            capsule.end.copy(joints[segment + 1]!).applyMatrix4(world)
            capsule.radius = radius * size.x
            checkLimb('walking leg', at)
          })
        }
        const motion = pincerMotion(i, t, pose)
        PINCERS.forEach(({ position: [x, y, z], scale }, n) => {
          rotation.setFromEuler(new Euler(n === 0 ? motion.pitch : 0, n === 0 ? motion.yaw : -0.12, 0))
          clawMatrix.compose(position.set(x, y + motion.bow, z + motion.retract), rotation, clawSize.setScalar(scale))
          clawMatrix.premultiply(world)
          capsule.start.set(0, 0.035, -0.35).applyMatrix4(clawMatrix)
          capsule.end.set(0.06, 0.035, 0.73).applyMatrix4(clawMatrix)
          capsule.radius = 0.30 * scale * size.x
          checkLimb('claw', at)
        })
      }
    }
  }
  expect([...problems]).toEqual([])
}, 15000)
