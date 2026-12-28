import { useMemo } from 'react'
import { Vector3 } from 'three'
import { usePart } from '../../app/sceneReady'
import { createRng, rngRange } from '../../../../../src/shared/lib/rng'
import { stoneMaterial, woodMaterial } from '../../render/materials/stone'
import { useTextureSets } from '../../render/textures'
import { loadHardscape, type LoadedHardscape } from './browser'
import type { Placed } from './source'

const ROCK = ['rock_01'] as const

/** A shade for each stone: a touch lighter or darker, a touch bluer or greener. */
function tints(count: number): Vector3[] {
  const rng = createRng(4411)
  return Array.from({ length: count }, () => {
    const shade = rngRange(rng, 0.82, 1.16)
    const hue = rngRange(rng, -0.06, 0.06)
    return new Vector3(shade * (1 - hue), shade, shade * (1 + hue))
  })
}

const NO_TINT = new Vector3(1, 1, 1)

function Pieces({
  pieces,
  material,
  shades,
}: {
  pieces: Placed[]
  material: ReturnType<typeof stoneMaterial>
  shades?: Vector3[]
}) {
  return (
    <>
      {pieces.map((piece, i) => (
        <mesh
          key={piece.placement.node}
          geometry={piece.geometry}
          material={material}
          matrix={piece.matrix}
          matrixAutoUpdate={false}
          castShadow
          receiveShadow
          userData={{ tint: shades?.[i] ?? NO_TINT }}
        />
      ))}
    </>
  )
}

/**
 * The River stones, the pebbles and the two pieces of driftwood, set into the substrate.
 *
 * Suspends while the GLBs and the rock texture load; wrap it in `<Suspense>`.
 */
export function Hardscape() {
  const loaded = usePart('hardscape', loadHardscape())
  return loaded ? <SetInPlace loaded={loaded} /> : null
}

function SetInPlace({ loaded }: { loaded: LoadedHardscape }) {
  const { hardscape, stoneMaps, woodMaps } = loaded
  const [rock] = useTextureSets(ROCK)
  const stone = useMemo(() => stoneMaterial(stoneMaps, rock), [stoneMaps, rock])
  const wood = useMemo(() => woodMaterial(woodMaps), [woodMaps])
  const shades = useMemo(
    () => tints(hardscape.stones.length + hardscape.pebbles.length),
    [hardscape],
  )
  return (
    <group>
      <Pieces pieces={hardscape.stones} material={stone} shades={shades} />
      <Pieces
        pieces={hardscape.pebbles}
        material={stone}
        shades={shades.slice(hardscape.stones.length)}
      />
      <Pieces pieces={hardscape.wood} material={wood} />
    </group>
  )
}
