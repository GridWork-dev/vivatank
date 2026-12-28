import { useLoader } from '@react-three/fiber'
import { useMemo } from 'react'
import { RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from 'three'

/** The three maps of a Poly Haven texture set. */
export interface TextureSet {
  /** Albedo, sRGB. */
  diff: Texture
  /** Normal map, OpenGL convention. */
  nor: Texture
  /** Ambient occlusion in R, roughness in G. */
  arm: Texture
}

/** Poly Haven CC0 texture sets in `public/assets/textures`, see ASSETS.md. */
type TextureSetId = 'rock_01' | 'dense_sand' | 'gravel_stones'

const BASE = `${import.meta.env.BASE_URL}assets/textures`

function urlsOf(id: TextureSetId): string[] {
  return ['diff', 'nor_gl', 'arm'].map((map) => `${BASE}/${id}/${id}_${map}_1k.jpg`)
}

function prepare(texture: Texture, colour: boolean): Texture {
  texture.wrapS = RepeatWrapping
  texture.wrapT = RepeatWrapping
  texture.anisotropy = 8
  if (colour) texture.colorSpace = SRGBColorSpace
  texture.needsUpdate = true
  return texture
}

/** Loads tiling texture sets. Suspends while they load. */
export function useTextureSets<const T extends readonly TextureSetId[]>(
  ids: T,
): { [K in keyof T]: TextureSet } {
  const maps = useLoader(TextureLoader, ids.flatMap(urlsOf))
  return useMemo(
    () =>
      ids.map((_, i) => ({
        diff: prepare(maps[i * 3]!, true),
        nor: prepare(maps[i * 3 + 1]!, false),
        arm: prepare(maps[i * 3 + 2]!, false),
      })) as { [K in keyof T]: TextureSet },
    [ids, maps],
  )
}
