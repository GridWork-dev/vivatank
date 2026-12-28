import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { crabPose, insideCrabBounds, outdoorWeight } from '../src/sim/crabs'
import { resolveHardscape } from '../src/scene/hardscape/source'
import { loadNodeHardscape } from './support/nodeHardscape'
import { BACK_CORK, corkWallZ, sandTop } from '../src/data/crabitat'

it('reserves the daytime for one active crab and opens all three routes at night', () => {
  expect(outdoorWeight(14)).toBe(0)
  expect(outdoorWeight(23)).toBe(1)
  for (let i = 1; i < 3; i++) {
    for (let start = 0; start < 7200; start += 600) {
      expect(crabPose(i, start, 14).action).toBe('hide')
      const night = Array.from({ length: 61 }, (_, j) => crabPose(i, start + j * 10, 23))
      expect(night.some(({ action }) => action !== 'hide')).toBe(true)
    }
  }
})

it('reaches the pools, kitchen, shells, arch and ledge', () => {
  const targets = new Set<string>()
  for (let t = 0; t < 1600; t++) {
    for (let i = 0; i < 3; i++) {
      const pose = crabPose(i, t, 23)
      if (pose.action !== 'walk' && pose.action !== 'hide') targets.add(`${i}:${pose.action}`)
      if (pose.surface === 'ledge') targets.add('ledge')
      if (pose.surface === 'cork-ledge') targets.add('cork-ledge')
      if (pose.surface === 'wall') {
        expect(pose.y).toBeLessThanOrEqual(BACK_CORK.maxClimb)
        expect(pose.z).toBeGreaterThanOrEqual(corkWallZ(pose.x, pose.y) - 0.35)
        targets.add('wall')
      }
      if (Math.abs(pose.x) < 1 && pose.z < -4 && i === 1) targets.add('arch')
    }
  }
  expect(targets).toEqual(new Set(['0:inspect', '0:dip', '1:feed', '2:dip', 'ledge', 'arch', 'cork-ledge', 'wall']))
})

it('stays continuous across midnight and after long sessions', () => {
  for (const t of [0, 59, 600, 86_400, 31_536_000]) {
    for (let i = 0; i < 3; i++) {
      const a = crabPose(i, t, 23.99999)
      const b = crabPose(i, t + 0.01, 0.00001)
      expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeLessThan(0.07)
      expect(crabPose(i, t, 24)).toEqual(crabPose(i, t, 0))
    }
  }
})

it('keeps the active body paths within the glass and clear of hardscape triangles', async () => {
  const { stones, pebbles } = resolveHardscape(await loadNodeHardscape())
  const material = new MeshBasicMaterial({ side: DoubleSide })
  const meshes = [...stones, ...pebbles].map(({ geometry, matrix, bounds, placement }) => {
    const mesh = new Mesh(geometry, material)
    mesh.matrixAutoUpdate = false
    mesh.matrixWorld.copy(matrix)
    return { mesh, bounds, name: placement.node }
  })
  const origin = new Vector3()
  const ray = new Raycaster(origin, new Vector3(0, 1, 0), 0.001)
  const crossings = new Set<string>()
  for (let i = 0; i < 3; i++) {
    for (let t = 0; t < 850; t += 0.75) {
      const { x, y, z, surface } = crabPose(i, t, 23)
      if (!insideCrabBounds(x, z)) crossings.add(`glass ${i}, ${x.toFixed(0)},${z.toFixed(0)}`)
      if (surface === 'sand' && y < sandTop(x, z) - 0.4) crossings.add(`sand ${i}, ${x.toFixed(0)},${z.toFixed(0)}`)
      if (surface === 'salt' || surface === 'fresh' || surface === 'ledge') continue
      origin.set(x, y + 0.75, z)
      for (const { mesh, bounds, name } of meshes) {
        if (!bounds.containsPoint(origin)) continue
        if (ray.intersectObject(mesh).length % 2 === 1) crossings.add(`${name}: crab ${i} near ${x.toFixed(0)},${z.toFixed(0)}`)
      }
    }
  }
  expect([...crossings]).toEqual([])
})

it('puts three distinct crabs out at the start of 23:00 and keeps two concealed at 14:00', () => {
  for (const seconds of [0, 1, 2, 4, 6]) {
    const day = [0, 1, 2].map((i) => crabPose(i, seconds, 14))
    const night = [0, 1, 2].map((i) => crabPose(i, seconds, 23))
    expect(day.filter(({ action }) => action !== 'hide')).toHaveLength(1)
    expect(night.filter(({ action }) => action !== 'hide')).toHaveLength(3)
    expect(night.map(({ action, surface }) => [action, surface]))
      .toEqual([['dip', 'salt'], ['feed', 'sand'], ['walk', 'cork']])
    for (let i = 0; i < 3; i++) {
      expect(Math.hypot(day[i]!.x - night[i]!.x, day[i]!.z - night[i]!.z)).toBeGreaterThan(7)
    }
  }
})
