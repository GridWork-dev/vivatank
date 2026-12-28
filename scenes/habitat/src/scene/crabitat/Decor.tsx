import { useFrame, useLoader } from '@react-three/fiber'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { useMemo, useRef } from 'react'
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, Vector3 } from 'three'
import { MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import { mix, positionLocal, sin, vec3 } from 'three/tsl'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { INNER } from '../../data/build'
import { DECOR, SHELLS, sandTop } from '../../data/crabitat'
import { createRng, rngRange } from '../../../../../src/shared/lib/rng'
import { useViewer } from '../../state/viewer'
import { crabPose } from '../../sim/crabs'
import { surface } from './geometry'
import { HIDE_PLACEMENTS } from './hide-placements'
import { CorkWall } from './CorkWall'
import { TurboShell } from './shells'

const TU = Math.PI * 2
const modelPath = `${import.meta.env.BASE_URL}assets/crabitat.glb`
const bark = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.94, side: DoubleSide })
const ground = new MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, side: DoubleSide })
const range = (rng: () => number, min: number, max: number) => rngRange(rng, min, max)

function Hides() {
  const { scene } = useLoader(GLTFLoader, modelPath)
  const meshes = useMemo(() => {
    scene.updateMatrixWorld(true)
    return scene.children.filter((object): object is Mesh => object instanceof Mesh)
  }, [scene])
  return HIDE_PLACEMENTS.map(({ id, prefix, matrix }) => (
    <group key={id} matrix={matrix} matrixAutoUpdate={false}>
      {meshes.filter(({ name }) => name.startsWith(prefix)).map(({ geometry, name, matrixWorld }) => (
        <mesh key={name} geometry={geometry} matrix={matrixWorld} matrixAutoUpdate={false} material={bark} castShadow receiveShadow />
      ))}
    </group>
  ))
}

function vertexColors(geometry: BufferGeometry, fn: (u: number, v: number) => Color) {
  const uv = geometry.getAttribute('uv')
  const values: number[] = []
  for (let i = 0; i < uv.count; i++) values.push(...fn(uv.getX(i), uv.getY(i)).toArray())
  geometry.setAttribute('color', new Float32BufferAttribute(values, 3))
  return geometry
}

function litter() {
  const sites = [
    [-30, -7], [-26, -2], [-27, 1], [-40, -3], [-36, -1], [-10, -20],
    [4, -20], [18, -12], [22, -8], [37, -8], [39, -18.4], [17, -18], [39, -5],
  ] as const
  const rng = createRng(8804)
  const color = new Color()
  const vein = new Color('#aa774e')
  return mergeGeometries(sites.map(([x, z], i) => {
    const size = range(rng, 10, 15) * (i > 9 ? 0.56 : 1)
    const turn = range(rng, 0, TU)
    const base = new Color().setHSL(range(rng, 0.055, 0.095), range(rng, 0.38, 0.62), range(rng, 0.19, 0.28))
    const mesh = surface(25, 14, (u, v) => {
      const edge = v * 2 - 1
      const width = Math.sin(Math.PI * u) ** 0.86 * (i > 9 ? 1 + 0.21 * Math.sin(u * 44) : 1)
      const s = (u - 0.5) * size
      const w = edge * width * size * 0.24
      const px = x + s * Math.cos(turn) - w * Math.sin(turn)
      const pz = Math.min(INNER.zMax - 0.14, Math.max(INNER.zMin + 0.14, z + s * Math.sin(turn) + w * Math.cos(turn)))
      const y = sandTop(px, pz) + 0.13 + 0.48 * edge ** 2 * width
        + 0.62 * Math.max(0, (u - 0.78) * 4.5) + 0.18 * Math.sin(u * 24 + i) * edge
      return [px, y, pz]
    }, true)
    return vertexColors(mesh, (u, v) => {
      const edge = Math.abs(v - 0.5)
      const branching = Math.max(0, Math.cos((u - 0.36 * edge) * 82)) ** 12
      return color.copy(base).lerp(vein, (branching * 0.31 + 0.68 * Math.exp(-23 * edge)) * (1 - 0.3 * u))
        .multiplyScalar(0.89 + 0.23 * Math.sin(u * 87 + v * 48) * Math.sin(v * 19))
    })
  }))
}

function moss() {
  const rng = createRng(591)
  const fronds: BufferGeometry[] = []
  const color = new Color()
  const root = new Color('#5c5535')
  const tip = new Color('#9a945e')
  for (let i = 0; i < 330; i++) {
    const a = range(rng, 0, TU)
    const r = Math.sqrt(rng())
    const x = DECOR.moss[0] + 7.5 * Math.cos(a) * r
    const z = Math.max(-23.5, DECOR.moss[1] + 5.8 * Math.sin(a) * r)
    const y = sandTop(x, z)
    const head = range(rng, 0.30, 1.35) * (1.1 - r * 0.35)
    const twist = range(rng, 0, TU)
    for (let leaf = 0; leaf < 5; leaf++) {
      const spin = twist + leaf * 2.4
      const height = 0.65 + leaf * 0.22
      fronds.push(vertexColors(surface(4, 3, (u, v) => {
        const width = 0.12 * Math.sin(u * Math.PI) * (v - 0.5)
        return [x + Math.cos(spin) * u * height + width * Math.sin(spin),
          y + Math.sin(u * 1.85) * head * (1.1 - leaf * 0.12),
          z + Math.sin(spin) * u * height - width * Math.cos(spin)]
      }), (u) => color.copy(root).lerp(tip, u * 0.65 + rng() * 0.22)))
    }
  }
  return mergeGeometries(fronds)
}

const slate = new MeshStandardNodeMaterial({ color: '#4b4b45', roughness: 0.9 })
const nacre = new MeshPhysicalNodeMaterial({ roughness: 0.31, metalness: 0.24, iridescence: 0.65, side: DoubleSide })
nacre.colorNode = mix(vec3(0.19, 0.31, 0.30), vec3(0.79, 0.68, 0.57),
  sin(positionLocal.x.mul(2.4).add(positionLocal.z.mul(6))).mul(0.19).add(0.55))
const abalone = surface(72, 25, (u, v) => {
  const theta = u * TU
  const rib = 1 + 0.045 * Math.sin(theta * 14) * v
  return [2.95 * v * Math.cos(theta) * rib, 0.57 * v ** 2 + 0.07 * Math.sin(theta * 10) * v,
    1.95 * v * Math.sin(theta) * (1 + 0.2 * Math.cos(theta)) * rib]
})
const foodStone = new RoundedBoxGeometry(8.8, 0.62, 6.4, 4, 0.30)
const mango = new RoundedBoxGeometry(1.15, 0.83, 0.93, 3, 0.16)
const carrot = new RoundedBoxGeometry(0.13, 0.12, 1.28, 2, 0.055)
const cuttlebone = surface(48, 24, (u, v) => {
  const a = TU * u
  return [2.45 * Math.sin(v * Math.PI) * Math.cos(a),
    0.34 * Math.sin(v * Math.PI) * Math.sin(a), 1.03 * Math.cos(v * Math.PI)]
})
const romaine = surface(28, 12, (u, v) => [2.22 * (u - 0.5), 0.16 + v * v * 0.25 + Math.sin(u * 35) * 0.07,
  (v - 0.5) * 1.45 * Math.sin(u * Math.PI) * (1 + 0.15 * Math.sin(u * 40))], true)

function Food() {
  const [x, z] = DECOR.food
  const [cx, cz] = DECOR.cuttlebone
  return (
    <>
      <group position={[x, sandTop(x, z), z]} rotation-y={-0.23}>
        <mesh geometry={foodStone} material={slate} castShadow receiveShadow />
        <mesh geometry={abalone} material={nacre} position-y={0.35} castShadow receiveShadow />
        <mesh geometry={mango} position={[-1.12, 0.87, 0.30]} rotation-y={0.43} castShadow>
          <meshStandardMaterial color="#e99d26" roughness={0.54} />
        </mesh>
        <mesh geometry={romaine} position={[0.9, 0.49, -0.8]} castShadow receiveShadow>
          <meshStandardMaterial color="#446b29" roughness={0.81} side={DoubleSide} />
        </mesh>
        {[-0.39, -0.08, 0.12, 0.22].map((turn, i) => (
          <mesh key={i} geometry={carrot} position={[0.18 + i * 0.28, 0.49 + i * 0.06, 0.69]} rotation-y={turn} castShadow>
            <meshStandardMaterial color={i % 2 ? '#ed771f' : '#c75211'} roughness={0.74} />
          </mesh>
        ))}
        {[0, 1, 2].map((i) => (
          <mesh key={i} position={[-0.42 + i * 0.40, 0.54, -0.77 + i * 0.16]} rotation={[Math.PI / 2, 0, i * 0.6]}>
            <torusGeometry args={[0.30, 0.105, 7, 18, 3.8]} />
            <meshStandardMaterial color={i === 1 ? '#c58b62' : '#ab7454'} roughness={0.98} />
          </mesh>
        ))}
      </group>
      <mesh geometry={cuttlebone} position={[cx, sandTop(cx, cz) + 0.26, cz]} rotation-y={0.45} castShadow receiveShadow>
        <meshStandardMaterial color="#eee7d5" roughness={0.92} side={DoubleSide} />
      </mesh>
    </>
  )
}

const leaves = litter()
const sphagnum = moss()

export function Decor() {
  const inspected = useRef<Group>(null)
  useFrame(({ clock }) => {
    if (!inspected.current) return
    const t = clock.elapsedTime
    const pose = crabPose(0, t, useViewer.getState().hours)
    const turn = pose.action === 'inspect' ? pose.actionWeight : 0
    inspected.current.rotation.y = SHELLS[0]!.angle + turn * 0.5 * Math.sin(t * 1.7)
  })
  return (
    <>
      <CorkWall />
      <Hides />
      <mesh geometry={leaves} material={ground} castShadow receiveShadow />
      <mesh geometry={sphagnum} material={ground} castShadow receiveShadow />
      {SHELLS.map(({ x, z, angle, scale, pattern }, i) => (
        <group key={i} ref={i === 0 ? inspected : undefined}
          position={new Vector3(x, sandTop(x, z) + 0.56 * scale, z)} rotation-y={angle} scale={scale}>
          <group rotation-z={-0.85}><TurboShell pattern={pattern} /></group>
        </group>
      ))}
      <Food />
    </>
  )
}
