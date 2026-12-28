import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import { Color, CatmullRomCurve3, Group, Mesh, SphereGeometry, TubeGeometry, Vector3 } from 'three'
import { bumpMap, float, mix, mx_noise_float, positionLocal, sin, smoothstep, vec3 } from 'three/tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import { BURROWS } from '../../data/crabitat'
import { INNER } from '../../data/build'
import { crabPose, type CrabPose } from '../../sim/crabs'
import { CRAB_SCALE, LEG_COUNT, LEG_RADII, PINCERS, crabMotion, createCrabLegs, pincerMotion, solveCrabLegs } from '../../sim/crabLimbs'
import { useViewer } from '../../state/viewer'
import { TurboShell } from './shells'
import type { Point } from './geometry'

function skin(base: string, flecks: string, amount = 0.25) {
  const material = new MeshStandardNodeMaterial({ color: base, roughness: 0.64 })
  const relief = mx_noise_float(positionLocal.mul(32))
  const speckle = smoothstep(0.14, 0.4, relief)
  const banding = sin(positionLocal.y.mul(57).add(mx_noise_float(positionLocal.mul(5)).mul(4))).mul(0.075)
  const tone = new Color(flecks)
  const color = material.color
  material.colorNode = mix(vec3(color.r, color.g, color.b), vec3(tone.r, tone.g, tone.b), speckle.mul(amount)).mul(banding.add(0.94))
  material.normalNode = bumpMap(relief.mul(0.14).add(banding), float(0.18))
  material.roughnessNode = speckle.mul(0.13).add(float(0.59))
  return material
}

const purple = skin('#8039a4', '#e5b7c7', 0.64)
const rust = skin('#a65332', '#eaac77', 0.45)
const joints = skin('#803c29', '#c48767')
const tip = skin('#66302b', '#b68973')
const cream = skin('#c4a27c', '#e9d6b9')
const pale = skin('#dbc2a0', '#f4e1cc')
const feeler = skin('#bf6440', '#dfa477')
const eye = new MeshStandardNodeMaterial({ color: '#241e1b', roughness: 0.26 })
const sphere = new SphereGeometry(1, 12, 8)
const fineSphere = new SphereGeometry(1, 28, 18)
const axis = new Vector3(0, 1, 0)
const delta = new Vector3()

function curve(points: Point[], radius: number) {
  return new TubeGeometry(new CatmullRomCurve3(points.map((point) => new Vector3(...point))), 18, radius, 6, false)
}
const antenna = curve([[0,0,0], [0.07,0.17,0.35], [0.28,0.11,0.80], [0.63,-0.07,1.42]], 0.031)
const antennule = curve([[0,0,0], [0.04,0.24,0.23], [0.12,0.31,0.42]], 0.022)
const clawLower = curve([[0,0,0], [-0.16,-0.06,0.26], [-0.13,-0.075,0.52], [-0.014,-0.035,0.64]], 0.115)
const clawUpper = curve([[0,0,0], [0.16,0.07,0.23], [0.21,0.076,0.48], [0.13,0.055,0.64]], 0.112)

function Ellipsoid({ position, scale, material }: { position: Point; scale: Point; material: MeshStandardNodeMaterial }) {
  return <mesh geometry={fineSphere} position={[...position]} scale={[...scale]} material={material} castShadow receiveShadow />
}

function Pincer({ major, molting }: { major: boolean; molting: boolean }) {
  const pigment = molting ? pale : major ? purple : rust
  return (
    <>
      <Ellipsoid position={[0, 0, -0.19]} scale={[0.34, 0.31, 0.51]} material={pigment} />
      <Ellipsoid position={[0, 0.035, 0.06]} scale={[0.48, 0.37, 0.45]} material={pigment} />
      <mesh geometry={clawLower} material={pigment} position={[0.02, -0.1, 0.29]} scale={[1.35, 1.36, 1.28]} />
      <mesh geometry={clawUpper} material={pigment} position={[0.04, 0.081, 0.37]} scale={[1.08, 1.21, 1.12]} />
    </>
  )
}

function limb(mesh: Mesh, from: Vector3, to: Vector3, radius: number) {
  delta.subVectors(to, from)
  mesh.position.copy(from).addScaledVector(delta, 0.5)
  mesh.scale.set(radius, delta.length() * 0.62, radius * 0.8)
  mesh.quaternion.setFromUnitVectors(axis, delta.normalize())
}

function Crab({ id, molting = false }: { id: number; molting?: boolean }) {
  const root = useRef<Group>(null)
  const shell = useRef<Group>(null)
  const front = useRef<Group>(null)
  const claw = useRef<Group>(null)
  const legs = useRef<(Mesh | null)[]>([])
  const sensors = useRef<(Group | null)[]>([])
  const size = CRAB_SCALE[id]!
  const jointsAt = useMemo(createCrabLegs, [])

  useFrame(({ clock }) => {
    if (!root.current || !shell.current || !front.current || !claw.current) return
    const seconds = clock.elapsedTime
    const { hours, showCrabs } = useViewer.getState()
    if (!showCrabs) {
      root.current.visible = false
      return
    }
    const burrow = BURROWS[0]
    const pose: CrabPose = molting
      ? { x: burrow.x - 0.6, y: burrow.y - 1.83, z: INNER.zMax - 1.33, yaw: 0.45, pitch: 0,
          action: 'hide', actionWeight: 0, moving: 0, surface: 'sand' as const }
      : crabPose(id, seconds, hours)
    const slow = molting ? 0 : seconds
    const { gait, startled, dipping } = crabMotion(id, slow, pose)
    const pincer = pincerMotion(id, slow, pose)
    root.current.position.set(pose.x, pose.y + 0.04, pose.z)
    root.current.visible = showCrabs && (molting || pose.action !== 'hide')
    root.current.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ')
    shell.current.rotation.z = -0.23 + 0.055 * Math.sin(gait * 2) * pose.moving
    shell.current.rotation.x = -0.18 + dipping * 0.18
    front.current.position.z = pincer.retract
    front.current.position.y = pincer.bow
    claw.current.rotation.y = pincer.yaw
    claw.current.rotation.x = pincer.pitch
    sensors.current.forEach((sensor, i) => {
      if (!sensor) return
      sensor.rotation.y = Math.sin(slow * (i > 3 ? 11.2 : 2.7) + i) * (i < 2 ? 0.13 : 0.39)
      sensor.rotation.x = Math.cos(slow * 1.7 + i) * 0.14 + 0.5 * startled
    })

    solveCrabLegs(jointsAt, id, slow, pose)
    jointsAt.forEach(({ hip, knee, ankle, foot }, i) => {
      limb(legs.current[i * 3]!, hip, knee, LEG_RADII[0])
      limb(legs.current[i * 3 + 1]!, knee, ankle, LEG_RADII[1])
      limb(legs.current[i * 3 + 2]!, ankle, foot, LEG_RADII[2])
    })
  })

  return (
    <group ref={root} scale={size}>
      <group position={[0.06, 0.42, 0.24]} ref={shell}><TurboShell pattern={molting ? 4 : id} /></group>
      {Array.from({ length: LEG_COUNT }).flatMap((_, i) => [joints, rust, tip].map((mat, j) => (
        <mesh key={i * 3 + j} ref={(part) => { legs.current[i * 3 + j] = part }}
          geometry={sphere} material={molting ? pale : mat} />
      )))}
      <group ref={front}>
        <Ellipsoid position={[0.07, 0.83, 0.15]} scale={[0.44, 0.39, 0.55]} material={molting ? pale : joints} />
        <Ellipsoid position={[0, 0.83, 0.43]} scale={[0.55, 0.4, 0.51]} material={molting ? pale : rust} />
        <group ref={claw} position={[...PINCERS[0].position]} scale={PINCERS[0].scale}><Pincer major molting={molting} /></group>
        <group position={[...PINCERS[1].position]} rotation-y={-0.12} scale={PINCERS[1].scale}><Pincer major={false} molting={molting} /></group>
        {[-1, 1].map((side, i) => (
          <group key={side}>
            <group ref={(part) => { sensors.current[i] = part }} position={[side * 0.235, 1.02, 0.73]}
              rotation-z={side * -0.19}>
              <Ellipsoid position={[0, 0.22, 0.08]} scale={[0.086, 0.29, 0.071]} material={cream} />
              <Ellipsoid position={[0.02 * side, 0.44, 0.11]} scale={[0.111, 0.153, 0.092]} material={eye} />
            </group>
            <group ref={(part) => { sensors.current[i + 2] = part }} position={[side * 0.17, 1.0, 0.81]}>
              <mesh geometry={antenna} material={feeler} scale-x={side} />
            </group>
            <group ref={(part) => { sensors.current[i + 4] = part }} position={[side * 0.10, 0.96, 0.86]}>
              <mesh geometry={antennule} material={cream} scale-x={side} />
            </group>
          </group>
        ))}
      </group>
    </group>
  )
}

export function Crabs() {
  const show = useViewer((state) => state.showCrabs)
  const burrow = BURROWS[0]
  return (
    <>
      <Crab id={0} /><Crab id={1} /><Crab id={2} /><Crab id={3} molting />
      <group visible={show} position={[burrow.x + 2.7, burrow.y - 1.65, INNER.zMax - 1.0]}
        rotation-y={-0.8} scale={[0.55, 0.39, 0.60]}>
        <Pincer major molting />
        {[-1, 1].flatMap((side) => [0, 1].map((i) => (
          <mesh key={`${side}-${i}`} geometry={antenna} material={pale}
            position={[side * 0.37, 0.1, i * 0.42 - 0.48]} rotation-y={side * 0.8} scale={[side, 1, 1]} />
        )))}
      </group>
    </>
  )
}
