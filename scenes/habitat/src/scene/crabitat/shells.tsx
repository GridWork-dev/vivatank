import { Color, DoubleSide, Float32BufferAttribute, MeshStandardMaterial, type BufferGeometry } from 'three'
import { surface, type Point } from './geometry'

const TAU = 2 * Math.PI
const patterns = [
  ['#a57846', '#4d291a', '#d1a463'],
  ['#78865c', '#253732', '#9d9b70'],
  ['#c6a974', '#974621', '#d0b388'],
  ['#686b37', '#2b341d', '#928157'],
  ['#aa8964', '#573524', '#dbc199'],
] as const
const shell = new MeshStandardMaterial({ vertexColors: true, roughness: 0.53, side: DoubleSide })
const interior = new MeshStandardMaterial({ color: '#30271b', side: DoubleSide, roughness: 0.8 })

function colored(geometry: BufferGeometry, colorAt: (u: number, v: number) => Color) {
  const uv = geometry.getAttribute('uv')
  const colors: number[] = []
  for (let i = 0; i < uv.count; i++) colors.push(...colorAt(uv.getX(i), uv.getY(i)).toArray())
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function whorl(t: number, v: number, dMouth = false): Point {
  const angle = TAU * 2.75 * (t - 1)
  const growth = Math.exp(3.7 * (t - 1))
  const a = v * TAU
  const rib = 1 + 0.033 * Math.cos(a * 26 + t * 30) + 0.030 * Math.sin(t * 248)
  const opening = smoothMouth(t)
  const out = 1.09 * growth + 1.04 * growth * Math.cos(a) * rib * opening
  const y = 0.58 + 1.95 * (1 - growth) + 0.96 * growth * (dMouth ? Math.max(-0.55, Math.sin(a)) : Math.sin(a)) * rib
  return [out * Math.cos(angle) - 0.98, y, out * Math.sin(angle) - 0.08]
}

function smoothMouth(t: number) {
  return 1 + 0.16 * Math.exp(-(((1 - t) * 95) ** 2))
}

const shells = patterns.map(([ground, dark, edge], index) => {
  const base = new Color(ground)
  const mark = new Color(dark)
  const lip = new Color(edge)
  const color = new Color()
  const dMouth = index === 4
  const body = colored(surface(160, 58, (u, v) => whorl(u, v, dMouth)), (u, v) => {
    const ribs = Math.sin(u * 219 + 1.1 * Math.sin(v * 56)) * 0.16
    const folds = 0.5 + 0.5 * Math.sin(v * TAU * 5 + 1.3 * Math.sin(u * 59))
    const growthBands = 0.5 + 0.5 * Math.sin(u * 93 + Math.sin(v * 19 + u * 14) * 2.5)
    const flecks = (0.5 + 0.5 * Math.sin(u * 611 + v * 93) * Math.cos(v * 222 + u * 91)) ** 3
    const strength = index === 1 ? 0.47 * folds ** 3 + 0.53 * flecks
      : index === 2 ? growthBands ** 4 * 0.94 + flecks * 0.09
        : (0.63 * folds ** 3 + 0.48 * growthBands ** 6)
    const apron = Math.exp((u - 1) * 145)
    return color.copy(base).lerp(mark, Math.min(1, strength))
      .lerp(lip, apron * 0.64 + 0.12 * flecks).multiplyScalar(1 + ribs)

  })
  const hole = surface(40, 12, (u, v) => {
    const [x, y, z] = whorl(1, u, dMouth)
    return [0.11 + (x - 0.11) * (1 - 0.96 * v), 0.58 + (y - 0.58) * (1 - 0.96 * v), z - 0.72 * v]
  })
  return { body, hole }
})

export function TurboShell({ pattern }: { pattern: number }) {
  const { body, hole } = shells[pattern % shells.length]!
  return (
    <>
      <mesh geometry={body} material={shell} castShadow receiveShadow />
      <mesh geometry={hole} material={interior} />
    </>
  )
}
