import { useMemo } from 'react'
import { INNER, TANK } from '../../data/build'
import { BURROWS, PLATFORM_SECTION, substrateTop } from '../../data/crabitat'
import { substrateMaterial } from '../../render/materials/substrate'
import { useTextureSets } from '../../render/textures'
import { surface } from '../crabitat/geometry'

const SAND = ['dense_sand'] as const

function buildSubstrate() {
  const { xMin, xMax, zMin, zMax } = INNER
  const top = surface(220, 120, (u, v) => {
    const x = xMin + (xMax - xMin) * u
    const z = zMin + (zMax - zMin) * v
    return [x, substrateTop(x, z), z]
  }, true)

  const walls = [
    { from: [xMin, zMax], to: [xMax, zMax], face: 'front' },
    { from: [xMax, zMax], to: [xMax, zMin], face: 'side' },
    { from: [xMax, zMin], to: [xMin, zMin], face: 'rear' },
    { from: [xMin, zMin], to: [xMin, zMax], face: 'side' },
  ] as const
  const edges = walls.map(({ from, to, face }) => ({
    face,
    geometry: surface(132, 2, (u, v) => {
      const x = from[0] + (to[0] - from[0]) * u
      const z = from[1] + (to[1] - from[1]) * u
      return [x, TANK.glass + v * (substrateTop(x, z) - TANK.glass), z]
    }),
  }))

  const hollows = [...BURROWS, PLATFORM_SECTION].map((opening) => {
    const { x, y, width, height, depth } = opening
    return surface(72, 24, (u, v) => {
      const theta = u * Math.PI * 2
      const reach = Math.cos(v * Math.PI * 0.5)
      const exponent = opening === PLATFORM_SECTION ? 0.5 : 1
      const edgeX = Math.sign(Math.cos(theta)) * Math.abs(Math.cos(theta)) ** exponent
      const edgeY = Math.sign(Math.sin(theta)) * Math.abs(Math.sin(theta)) ** exponent
      const z = zMax + 0.003 - depth * Math.sin(v * Math.PI * 0.5)
      const wriggle = 1 + 0.035 * Math.sin(theta * 9 + v * 14) * Math.sin(v * Math.PI)
      return [x + edgeX * width * reach * wriggle + 0.9 * v,
        y + edgeY * height * reach * wriggle - 0.42 * v, z]
    })
  })
  return { top, edges, hollows }
}

const geometry = buildSubstrate()

export function Substrate() {
  const [sand] = useTextureSets(SAND)
  const materials = useMemo(() => ({
    top: substrateMaterial(sand, 'top'),
    front: substrateMaterial(sand, 'front'),
    rear: substrateMaterial(sand, 'back'),
    side: substrateMaterial(sand, 'side'),
    burrow: substrateMaterial(sand, 'burrow'),
  }), [sand])

  return (
    <group>
      <mesh geometry={geometry.top} material={materials.top} receiveShadow />
      {geometry.edges.map(({ face, geometry }, i) => (
        <mesh key={i} geometry={geometry} material={materials[face]} receiveShadow />
      ))}
      {geometry.hollows.map((shape, i) => (
        <mesh key={i} geometry={shape} material={materials.burrow} receiveShadow />
      ))}
    </group>
  )
}
