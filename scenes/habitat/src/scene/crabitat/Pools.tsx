import { createRng } from '../../../../../src/shared/lib/rng'
import { DoubleSide, Float32BufferAttribute, MeshPhysicalNodeMaterial, MeshStandardMaterial } from 'three/webgpu'
import { cameraPosition, float, mix, normalView, positionWorld, sin, smoothstep, uniform, vec3 } from 'three/tsl'
import { POOLS, POOL_SIZE, poolRim, type Pool } from '../../data/crabitat'
import { useFrame } from '@react-three/fiber'
import { lightingUniforms } from '../../render/lightingUniforms'
import { liveLook } from '../../render/timeOfDay'
import { RENDER_ORDER } from '../../render/layers'
import { surface, type Point } from './geometry'
import { useViewer } from '../../state/viewer'
import { poolContact } from '../../sim/crabs'

const TAU = Math.PI * 2
const slate = new MeshStandardMaterial({ color: '#55636a', roughness: 0.87, side: DoubleSide, vertexColors: true })
const { halfWidth, halfDepth, depth, freeboard } = POOL_SIZE

function ring(u: number, y: number, radius: number): Point {
  const a = TAU * u
  const sx = Math.cos(a)
  const sz = Math.sin(a)
  const edge = 1 + 0.014 * Math.sin(17 * a) + 0.020 * Math.sin(7 * a + 3)
  return [halfWidth * Math.sign(sx) * Math.sqrt(Math.abs(sx)) * radius * edge,
    y, halfDepth * Math.sign(sz) * Math.sqrt(Math.abs(sz)) * radius * edge]
}

const POOL_PROFILE = [[-depth, 0], [-depth, 0.72], [-depth + 0.20, 0.86],
  [-0.58, 1.013], [-0.10, 1.047], [0.13, 1.009], [0.095, 0.905],
  [-0.20, 0.899], [-depth + 0.58, 0.75], [-depth + 0.52, 0]] as const
export const poolDishGeometry = surface(112, POOL_PROFILE.length - 1, (u, v) => {
  const [y, r] = POOL_PROFILE[Math.round(v * (POOL_PROFILE.length - 1))]!
  return ring(u, y, r)
})
const rng = createRng(131)
const stoneColor = poolDishGeometry.getAttribute('uv')
const rgb: number[] = []
for (let i = 0; i < stoneColor.count; i++) {
  const rim = stoneColor.getY(i) > 0.3 && stoneColor.getY(i) < 0.81
  const shade = (rim ? 1.38 : 0.90) + 0.19 * rng() + 0.16 * Math.sin(stoneColor.getX(i) * 47) ** 2
  rgb.push(shade, shade, shade)
}
poolDishGeometry.setAttribute('color', new Float32BufferAttribute(rgb, 3))
const water = surface(96, 9, (u, v) => ring(u, -freeboard, 0.887 * v), true)

function waterSurface(x: number, z: number, ramp: number) {
  const touch = uniform(0)
  const phase = uniform(0)
  const dx = positionWorld.x.sub(x + 3.2 * ramp)
  const dz = positionWorld.z.sub(z)
  const radius = dx.mul(dx).add(dz.mul(dz)).sqrt()
  const wave = sin(radius.mul(5).sub(phase)).mul(touch).mul(smoothstep(4, 0.5, radius)).mul(0.065)
  const material = new MeshPhysicalNodeMaterial({
    color: '#829eaa', opacity: 0.40, transparent: true, depthWrite: false,
    roughness: 0.115, metalness: 0.10, side: DoubleSide,
  })
  material.normalNode = normalView.add(vec3(dx.mul(wave), float(0), dz.mul(wave))).normalize()
  material.roughnessNode = mix(float(0.12), float(0.21), wave.abs().mul(8))
  const toEye = cameraPosition.sub(positionWorld)
  const height = float(45).sub(positionWorld.y)
  const hit = positionWorld.xz.sub(toEye.xz.mul(height.div(toEye.y.max(0.25))))
  const glint = smoothstep(2.5, 0.7, hit.y.add(wave.mul(4)).abs())
    .mul(smoothstep(44, 38, hit.x.abs())).mul(smoothstep(0, 1.5, toEye.y))
  const { tankLightColor, tankLightIntensity } = lightingUniforms(liveLook)
  material.emissiveNode = tankLightColor.mul(tankLightIntensity).mul(glint).mul(1.05)
    .add(vec3(0.08, 0.12, 0.17).mul(smoothstep(0.45, 0.12, toEye.normalize().y)).mul(0.26))
  return { material, touch, phase }
}

function makePool(pool: Pool) {
  return { pool, surface: waterSurface(pool.x, pool.z, pool.ramp) }
}
const pools = POOLS.map(makePool)

export function Pools() {
  useFrame(({ clock }) => {
    const seconds = clock.elapsedTime
    const { hours, showCrabs } = useViewer.getState()
    for (const { pool, surface } of pools) {
      surface.touch.value = showCrabs ? poolContact(pool, seconds, hours) : 0
      surface.phase.value = (seconds * 7) % TAU
    }
  })
  return pools.map(({ pool, surface }) => (
    <group key={pool.id} position={[pool.x, poolRim(pool), pool.z]}>
      <mesh geometry={poolDishGeometry} material={slate} receiveShadow />
      <mesh geometry={water} material={surface.material} renderOrder={RENDER_ORDER.pool} />
    </group>
  ))
}
