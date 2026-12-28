import { Color, DoubleSide, Float32BufferAttribute, MeshStandardMaterial } from 'three'
import { MeshPhysicalNodeMaterial } from 'three/webgpu'
import { INNER, TANK } from '../../data/build'
import { BACK_CORK, CORK_LEDGE, HANGING_HUT, corkWallZ } from '../../data/crabitat'
import { RENDER_ORDER } from '../../render/layers'
import { surface } from './geometry'

export const corkWallGeometry = surface(390, 136, (u, v) => {
  const x = INNER.xMin + u * (INNER.xMax - INNER.xMin)
  const top = BACK_CORK.top + 0.22 * Math.sin(x * 0.37) + 0.08 * Math.sin(x * 1.7)
  const y = TANK.glass + v * (top - TANK.glass)
  return [x, y, corkWallZ(x, y)]
})
const upperEdge = surface(390, 1, (u, v) => {
  const x = INNER.xMin + u * (INNER.xMax - INNER.xMin)
  const y = BACK_CORK.top + 0.22 * Math.sin(x * 0.37) + 0.08 * Math.sin(x * 1.7)
  return [x, y - 0.01 * v, INNER.zMin + 0.04 + v * (corkWallZ(x, y) - INNER.zMin - 0.04)]
}, true)
const wallGeometry = corkWallGeometry.getAttribute('position')
const shades: number[] = []
const bright = new Color('#9f7654')
const shadow = new Color('#2d2119')
const shade = new Color()
for (let i = 0; i < wallGeometry.count; i++) {
  const x = wallGeometry.getX(i)
  const y = wallGeometry.getY(i)
  const streak = Math.sin(x * 3.19 + Math.sin(y * 0.48) * 0.67)
  const flecks = Math.cos(x * 9.8 + y * 10.6) * Math.sin(y * 8.2 - x * 7.1)
  const pores = (0.5 + 0.5 * Math.sin(x * 15.1 + y * 18.1) * Math.cos(x * 13.5)) ** 5
  const patch = Math.sin(x * 0.27 + Math.cos(y * 0.62) * 1.6) * Math.sin(y * 0.81 - x * 0.20)
  const light = 0.36 + (wallGeometry.getZ(i) - INNER.zMin - 1) * 0.18 + 0.085 * streak + 0.13 * flecks + 0.15 * patch
  shade.copy(shadow).lerp(bright, Math.max(0.04, light - pores * 0.20))
  shades.push(...shade.toArray())
}
corkWallGeometry.setAttribute('color', new Float32BufferAttribute(shades, 3))

const cork = new MeshStandardMaterial({ vertexColors: true, roughness: 0.94, side: DoubleSide })
const edge = new MeshStandardMaterial({ color: '#70543c', roughness: 0.92, side: DoubleSide })
const mount = new MeshStandardMaterial({ color: '#423a31', roughness: 0.82, metalness: 0.15 })
const cup = new MeshPhysicalNodeMaterial({ color: '#c4b998', transparent: true, opacity: 0.46, depthWrite: false, roughness: 0.23 })

function split(x: number, z: number) {
  return (0.5 + 0.5 * Math.cos(z * 12 + 1.8 * Math.sin(x * 0.59))) ** 7
}

export const corkLedgeBark = surface(120, 60, (u, v) => {
  const a = v * Math.PI
  const x = (u - 0.5) * CORK_LEDGE.width
  const radius = 4.0 + 0.20 * Math.sin(u * 31 + v * 15) - 0.28 * split(x, v * 11)
  return [x, -Math.sin(a) * radius * 0.69, radius * Math.cos(a) + 1.0]
})
const ledgeColors: number[] = []
const ledgePosition = corkLedgeBark.getAttribute('position')
for (let i = 0; i < ledgePosition.count; i++) {
  const x = ledgePosition.getX(i)
  const z = ledgePosition.getZ(i)
  const weight = 0.69 + 0.14 * Math.sin(x * 7 + Math.cos(z * 4)) - 0.56 * split(x, z)
  ledgeColors.push(...shade.copy(shadow).lerp(bright, weight).toArray())
}
corkLedgeBark.setAttribute('color', new Float32BufferAttribute(ledgeColors, 3))

export const corkLedgeTop = surface(108, 52, (u, v) => [(u - 0.5) * CORK_LEDGE.width,
  0.02 - 0.17 * (v * 2 - 1) ** 2 + Math.sin(u * 43 + v * 5) * 0.05,
  1 + (v - 0.5) * CORK_LEDGE.depth], true)
const cutFace = new Color('#c89e70')
const weathered = new Color('#7d5c42')
const cutColors: number[] = []
const cutPosition = corkLedgeTop.getAttribute('position')
for (let i = 0; i < cutPosition.count; i++) {
  const x = cutPosition.getX(i)
  const z = cutPosition.getZ(i)
  const pores = (0.5 + 0.5 * Math.sin(x * 21 + z * 31) * Math.cos(z * 17)) ** 4
  cutColors.push(...shade.copy(cutFace).lerp(weathered, 0.48 * split(x, z) + 0.22 * pores).toArray())
}
corkLedgeTop.setAttribute('color', new Float32BufferAttribute(cutColors, 3))

export function CorkWall() {
  return (
    <>
      <mesh geometry={corkWallGeometry} material={cork} receiveShadow />
      <mesh geometry={upperEdge} material={edge} receiveShadow />
      <group position={[CORK_LEDGE.x, CORK_LEDGE.y, CORK_LEDGE.z]}>
        <mesh geometry={corkLedgeBark} material={cork} receiveShadow castShadow />
        <mesh geometry={corkLedgeTop} material={cork} receiveShadow />
      </group>
      <group position={[HANGING_HUT.x, HANGING_HUT.y + 3.0, HANGING_HUT.z - 3.1]}>
        <mesh material={cup} rotation-x={Math.PI / 2} renderOrder={RENDER_ORDER.inTank}>
          <cylinderGeometry args={[1.3, 0.90, 0.44, 24]} />
        </mesh>
        <mesh material={mount} position={[0, -0.42, 0.39]}>
          <boxGeometry args={[0.29, 2.18, 0.2]} />
        </mesh>
        <mesh material={mount} position={[0, -1.23, 1.01]}>
          <boxGeometry args={[0.29, 0.2, 1.4]} />
        </mesh>
      </group>
    </>
  )
}
