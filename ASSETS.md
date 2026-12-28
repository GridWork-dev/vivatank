# Asset sources

[ASSETS.json](ASSETS.json) lists every checked-in image and model by file and digest. Visual review records can be added there after independent review.

## Lighting and textures

Poly Haven publishes these source assets under [CC0 1.0](https://polyhaven.com/license).

| Asset | Source | Use |
| --- | --- | --- |
| Studio light | [Studio Kontrast 04](https://polyhaven.com/a/studio_kontrast_04) | Equirectangular lighting and reflections in both scenes. The viewer draws its background as a gradient. |
| Rock 01 | [Rock 01](https://polyhaven.com/a/rock_01) | Rock color, normal and packed surface properties in both scenes. |
| Dense Sand | [Dense Sand](https://polyhaven.com/a/dense_sand) | Sand color, normal and packed surface properties in both scenes. |
| Gravel Stones | [Gravel Stones](https://polyhaven.com/a/gravel_stones) | Soil color, normal and packed surface properties in the aquarium. |

The repeating 1024 × 1024 JPEGs are changed copies of Poly Haven's 2K maps. They were downsampled with Lanczos and re-encoded with 4:4:4 sampling and metadata removed. The JPEG quality settings are 83 for albedo, 85 for normal and 82 for packed surface maps. Each set includes an albedo map (`diff`), a normal map (`nor_gl`) and a packed ambient occlusion, roughness and metalness map (`arm`). The studio lighting is a metadata-free PNG. The source 2K HDR image was decoded to linear RGB, clamped to 5, divided by 5, square-root encoded and rounded to 8-bit RGB. [The loader](src/studioTexture.ts) reverses the encoding for use as a linear lighting map.

## Models and their generated textures

The [Blender scripts](assets-src/blender) generate geometry and textures without external inputs. The outputs and embedded textures are covered by the project’s MIT licence. The shipped GLBs use mesh quantization. Three of them store their embedded maps as WebP. The habitat shelters use vertex colors. Fish and shrimp keep floating-point positions so their existing deformation and joint pivots stay in model units. The browser handles WebP and Three.js handles quantized geometry locally.

| Model | Source | Embedded textures |
| --- | --- | --- |
| `stones.glb` | [stones.py](assets-src/blender/stones.py) | `stones_normal`, `stones_ao`, `stones_color` |
| `driftwood.glb` | [driftwood.py](assets-src/blender/driftwood.py) | `driftwood_normal`, `driftwood_ao`, `driftwood_color` |
| `fauna.glb` | [fauna.py](assets-src/blender/fauna.py) | `amano_basecolor` and a `normal`, `basecolor`, `orm` and `fins` map for each of `black_emperor`, `black_neon`, `kuhli` and `midnight_medaka` |
| `crabitat.glb` | [crabitat.py](assets-src/blender/crabitat.py) | Uses vertex colors for the cork and coconut shelters. |

The aquarium generates plant meshes and leaf detail in [its plant code](scenes/aquarium/src/scene/plants). Its [water and lighting code](scenes/aquarium/src/render) generates surface detail and caustics. The habitat generates [crab geometry, shells, cork, climate effects and pools](scenes/habitat/src/scene/crabitat) at runtime. Both scenes use system fonts (including Georgia when available). The browser supplies the fonts.

The screenshots, favicon and two small UI icons are original and covered by the MIT licence.

## Model rebuilds

Blender is optional. To regenerate the models, use Blender 5.2, Python 3, `jpegtran` and the installed glTF Transform CLI. From the project root:

```sh
mkdir -p model-stage
blender -b --factory-startup -P assets-src/blender/stones.py -- build --out model-stage/stones.raw.glb --stage model-stage --seed 90
blender -b --factory-startup -P assets-src/blender/driftwood.py -- build --out model-stage/driftwood.raw.glb --stage model-stage --seed 90
blender -b --factory-startup -P assets-src/blender/fauna.py -- --out model-stage/fauna.raw.glb
blender -b --factory-startup -P assets-src/blender/crabitat.py -- --out model-stage/crabitat.raw.glb
```

The shipped stone and wood models were deduplicated, welded and pruned with `--keep-leaves true` to keep positioning markers. The fauna model was deduplicated and pruned. Use the commands on the installed `node_modules/.bin/gltf-transform` if regenerating those files. Run [prepare-model.py](tools/prepare-model.py) with the staged file and destination to remove image metadata. Pass `--fixture` with the matching JSON fixture in `scenes/aquarium/tests/fixtures` for stones and fauna. Save the cleaned models to a staging folder before running the final compression:

```sh
gltf=node_modules/.bin/gltf-transform
for model in stones driftwood crabitat; do
  "$gltf" quantize "model-stage/$model.glb" "model-stage/$model.quantized.glb" \
    --quantize-position 16 --quantize-normal 10 --quantize-texcoord 14
  "$gltf" webp "model-stage/$model.quantized.glb" "public/assets/$model.glb" --quality 88
done
"$gltf" quantize model-stage/fauna.glb model-stage/fauna.quantized.glb \
  --pattern '{NORMAL,TANGENT,TEXCOORD_*,COLOR_*}' --quantize-normal 10 --quantize-texcoord 14
"$gltf" webp model-stage/fauna.quantized.glb public/assets/fauna.glb --quality 88
bun tools/mark-quantized.mjs public/assets/fauna.glb
```

For fauna, the last step declares the mesh quantization extension required by its integer normals. Recheck model geometry, review the images, and update the asset digests when the outputs change.
