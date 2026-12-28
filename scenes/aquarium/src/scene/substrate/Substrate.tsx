import { useMemo } from 'react'
import { substrateMaterial } from '../../render/materials/substrate'
import { useTextureSets } from '../../render/textures'
import { buildSubstrateGeometry } from './heightfield'

const SETS = ['gravel_stones', 'dense_sand'] as const

/**
 * The substrate: black aqua soil sloping up to the back and into the back-right mound,
 * with the golden sand river through it. Its cut edge shows through the glass.
 *
 * Suspends while its textures load; wrap it in `<Suspense>`.
 */
export function Substrate() {
  const [soil, sand] = useTextureSets(SETS)
  const geometry = useMemo(buildSubstrateGeometry, [])
  const material = useMemo(() => substrateMaterial(soil, sand), [soil, sand])
  return <mesh geometry={geometry} material={material} receiveShadow />
}
