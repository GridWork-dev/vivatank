import { useFrame } from '@react-three/fiber'
import { useMemo } from 'react'
import {
  CanvasTexture, CatmullRomCurve3, DoubleSide, InstancedMesh, Matrix4, PlaneGeometry,
  SRGBColorSpace, TubeGeometry, Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { MeshBasicNodeMaterial, MeshPhysicalNodeMaterial, MeshStandardNodeMaterial } from 'three/webgpu'
import { float, fract, mix, sin, smoothstep, uniform, uv, vec2 } from 'three/tsl'
import { INNER, LID } from '../../data/build'
import { GAUGE, HEAT_MAT, HEAT_MAT_SIZE, THERMOSTAT } from '../../data/crabitat'
import { readClimate } from '../../data/care'
import { RENDER_ORDER } from '../../render/layers'
import { lightingUniforms } from '../../render/lightingUniforms'
import { liveLook } from '../../render/timeOfDay'
import { useViewer } from '../../state/viewer'
import type { Point } from './geometry'

const wire = new MeshStandardNodeMaterial({ color: '#2a2825', roughness: 0.84 })
const steel = new MeshStandardNodeMaterial({ color: '#444744', metalness: 0.48, roughness: 0.56 })
const gaugeBody = new RoundedBoxGeometry(6.0, 3.55, 0.93, 4, 0.28)
const controller = new RoundedBoxGeometry(5.9, 4.7, 2.1, 4, 0.34)
const pad = new RoundedBoxGeometry(HEAT_MAT_SIZE.length, HEAT_MAT_SIZE.height, HEAT_MAT_SIZE.thickness, 3, 0.039)
const buttons = new RoundedBoxGeometry(0.55, 0.33, 0.14, 2, 0.07)

function cable(path: Point[], radius: number) {
  return new TubeGeometry(new CatmullRomCurve3(path.map((p) => new Vector3(...p))), 64, radius, 7, false)
}
const power = cable([[-45.10, 20, -21], [-45.4, 13, -21.7], [-45.4, 2, -23.7], [-43, -0.5, -27.3],
  [8, -0.75, -27.7], [33, -0.1, -27.0], [39, 1.0, -27.6]], 0.12)
const probe = cable([[43, 3.7, -27.3], [43, 14, -26.1], [43, 25, -25.7], [43, 36, -25.5],
  [42.2, 36.4, -23.5], [41.4, 35.7, -22.75], [40.9, 33.0, -23.1], [40.8, 20.1, -23.4]], 0.066)

function meshStrip() {
  const geometry = new RoundedBoxGeometry(1, 1, 1, 1, 0.12)
  const material = steel
  const width = INNER.xMax - INNER.xMin
  const z = INNER.zMin + LID.backGap / 2
  const along = 8
  const across = 252
  const wires = new InstancedMesh(geometry, material, along + across)
  const position = new Matrix4()
  for (let i = 0; i < along; i++) {
    position.makeScale(width, 0.07, 0.07)
    position.setPosition(0, 35.17, INNER.zMin + ((i + 0.5) * LID.backGap) / along)
    wires.setMatrixAt(i, position)
  }
  for (let i = 0; i < across; i++) {
    position.makeScale(0.07, 0.07, LID.backGap)
    position.setPosition(INNER.xMin + ((i + 0.5) * width) / across, 35.20, z)
    wires.setMatrixAt(along + i, position)
  }
  return wires
}

function makeDisplay() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 242
  const ctx = canvas.getContext('2d')!
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  const material = new MeshBasicNodeMaterial({ map: texture })
  return { ctx, texture, material, key: '' }
}

function showDisplay(display: ReturnType<typeof makeDisplay>, hours: number, thermostat: boolean) {
  const { warm, humidity } = readClimate(hours)
  const key = `${warm}/${humidity}`
  if (display.key === key) return
  display.key = key
  const { ctx, texture } = display
  ctx.fillStyle = thermostat ? '#171d1b' : '#293132'
  ctx.fillRect(0, 0, 512, 242)
  ctx.fillStyle = thermostat ? '#e4967c' : '#dfe6c5'
  ctx.font = 'bold 112px monospace'
  ctx.fillText(`${warm}°`, 26, 113)
  ctx.font = 'bold 82px monospace'
  ctx.fillText(thermostat ? '82°' : `${humidity}%`, 29, 207)
  ctx.font = '28px sans-serif'
  ctx.fillText('TEMP °F', 325, 104)
  ctx.fillText(thermostat ? 'SET °F' : 'RH', 325, 194)
  texture.needsUpdate = true
}

const density = uniform(0.1)
function condensate(width: number, height: number) {
  const cells = uv().mul(vec2(width * 1.82, height * 1.82))
  const id = cells.floor()
  const seed = fract(sin(id.dot(vec2(41.63, 13.08))).mul(9318))
  const offset = vec2(seed.mul(0.48).add(0.25), fract(seed.mul(33.2)).mul(0.51).add(0.21))
  const dot = cells.fract().sub(offset)
  const radius = dot.mul(vec2(1, 0.86)).length()
  const drop = smoothstep(0.17, 0.065, radius).mul(smoothstep(0.34, 0.84, seed))
  const glint = smoothstep(0.083, 0.023, dot.add(vec2(-0.043, 0.066)).length())
  const material = new MeshPhysicalNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.2, side: DoubleSide })
  const { tankLightIntensity } = lightingUniforms(liveLook)
  material.colorNode = mix(vec2(0.50).x, float(0.98), glint)
  const mist = sin(cells.x.mul(0.14).add(sin(cells.y.mul(0.32)))).mul(0.5).add(0.5).mul(0.045)
  material.opacityNode = drop.mul(0.46).add(glint.mul(drop).mul(0.36)).add(mist)
    .mul(smoothstep(0.0, 0.34, uv().y)).mul(density).mul(tankLightIntensity.mul(0.5).add(0.8))
  return material
}
const paneDrops = condensate(88, 7.8)
const sideDrops = condensate(48, 7.8)
const lidDrops = condensate(43.3, 44.8)
const horizontal = new PlaneGeometry(88, 7.8)
const side = new PlaneGeometry(48, 7.8)
const underside = new PlaneGeometry(43.3, 44.8)

export function Climate() {
  const gauge = useMemo(makeDisplay, [])
  const thermostat = useMemo(makeDisplay, [])
  const mesh = useMemo(meshStrip, [])
  const mat = useMemo(() => {
    const m = new MeshStandardNodeMaterial({ color: '#262725', roughness: 0.79 })
    m.roughnessNode = sin(uv().x.mul(400)).mul(0.085).add(0.79)
    return m
  }, [])

  useFrame(() => {
    const { hours } = useViewer.getState()
    showDisplay(gauge, hours, false)
    showDisplay(thermostat, hours, true)
    density.value = 0.09 + 0.83 * (0.5 + 0.5 * Math.cos((hours - 7.1) * Math.PI / 12)) ** 2.7
  })

  return (
    <>
      <primitive object={mesh} />
      <mesh material={steel} position={[0, 35.2, -23.96]}><boxGeometry args={[88, 0.25, 0.18]} /></mesh>
      <mesh material={steel} position={[0, 35.2, -21.5]}><boxGeometry args={[88, 0.25, 0.18]} /></mesh>
      <mesh geometry={pad} material={mat} position={[...HEAT_MAT]} rotation-y={Math.PI / 2} />
      <mesh geometry={power} material={wire} />
      <mesh geometry={probe} material={wire} />
      <mesh material={steel} position={[40.8, 19.7, -23.4]}><cylinderGeometry args={[0.14, 0.14, 0.85, 10]} /></mesh>
      <group position={[...THERMOSTAT]} rotation-y={Math.PI}>
        <mesh geometry={controller} material={wire} />
        <mesh material={thermostat.material} position={[-0.35, 0.43, 1.06]}><planeGeometry args={[4.6, 2.4]} /></mesh>
        {[-1, 0, 1].map((x) => <mesh key={x} geometry={buttons} material={steel} position={[x, -1.42, 1.07]} />)}
      </group>
      <group position={[...GAUGE]}>
        <mesh geometry={gaugeBody}><meshStandardMaterial color="#eeede5" roughness={0.8} /></mesh>
        <mesh material={gauge.material} position={[0, 0.055, 0.47]}><planeGeometry args={[4.98, 2.57]} /></mesh>
      </group>
      {[-1, 1].map((sign) => (
        <group key={sign}>
          <mesh geometry={horizontal} material={paneDrops} position={[0, 31.67, 23.94 * sign]}
            renderOrder={RENDER_ORDER.condensation} />
          <mesh geometry={side} material={sideDrops} position={[43.94 * sign, 31.67, 0]}
            rotation-y={Math.PI / 2} renderOrder={RENDER_ORDER.condensation} />
          <mesh geometry={underside} material={lidDrops} position={[21.85 * sign, 34.95, 1.05]}
            rotation-x={Math.PI / 2} renderOrder={RENDER_ORDER.condensation} />
        </group>
      ))}
    </>
  )
}
