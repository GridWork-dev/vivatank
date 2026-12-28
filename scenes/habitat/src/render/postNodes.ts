// The parts of the post chain that three's display nodes don't cover: a readable copy of
// the scene’s depth and an edge-keeping upsample.

import {
  Fn,
  float,
  passTexture,
  perspectiveDepthToViewZ,
  reference,
  textureSize,
  uv,
  vec2,
  vec4,
} from 'three/tsl'
import {
  DepthTexture,
  FloatType,
  MeshBasicNodeMaterial,
  NearestFilter,
  NodeUpdateType,
  PassNode,
  QuadMesh,
  RenderTarget,
  RendererUtils,
  TempNode,
  Vector2,
  type Camera,
  type Node,
  type NodeFrame,
  type TextureNode,
} from 'three/webgpu'

const size = new Vector2()
let rendererState: RendererUtils.RendererState | undefined

/**
 * A plain copy of the scene pass's depth, at a share of its resolution.
 *
 * Why it exists: on High the scene pass is multisampled, and three r186 hands a
 * multisampled pass's depth over unresolved. Depth of field can read that directly. Ambient occlusion needs a copy (its shader fails to compile). The effects that run
 * at half resolution want depth at half resolution anyway, so this draws one quad that
 * writes the pass's depth into an ordinary depth texture of that size.
 */
export class DepthCopyNode extends TempNode<'float'> {
  private readonly target: RenderTarget
  private readonly quad: QuadMesh
  private readonly material: MeshBasicNodeMaterial
  private readonly textureNode: TextureNode

  constructor(
    depthNode: Node,
    private readonly scale: number,
  ) {
    super('float')
    const depthTexture = new DepthTexture(1, 1, FloatType)
    depthTexture.minFilter = NearestFilter
    depthTexture.magFilter = NearestFilter
    this.target = new RenderTarget(1, 1, { depthBuffer: true, depthTexture })
    this.target.texture.name = 'DepthCopy.unused'

    // Writes depth and nothing else; `depthTest` off means "always pass", not "don't write".
    const material = new MeshBasicNodeMaterial()
    material.colorNode = vec4(0)
    material.depthNode = depthNode
    material.depthTest = false
    material.depthWrite = true
    this.material = material
    this.quad = new QuadMesh(material)

    this.textureNode = passTexture(this as unknown as PassNode, depthTexture)
    this.updateBeforeType = NodeUpdateType.FRAME
  }

  /** The copied depth, as a texture to sample. */
  getTextureNode(): TextureNode {
    return this.textureNode
  }

  override updateBefore(frame: NodeFrame): undefined {
    const renderer = frame.renderer
    if (!renderer) return
    renderer.getDrawingBufferSize(size)
    this.target.setSize(
      Math.max(1, Math.round(size.x * this.scale)),
      Math.max(1, Math.round(size.y * this.scale)),
    )

    rendererState = RendererUtils.resetRendererState(renderer, rendererState as RendererUtils.RendererState)
    renderer.setRenderTarget(this.target)
    this.quad.render(renderer)
    RendererUtils.restoreRendererState(renderer, rendererState)
  }

  override setup(): TextureNode {
    return this.textureNode
  }

  override dispose(): void {
    this.target.dispose()
    this.material.dispose()
    super.dispose()
  }
}

/** Depths further apart than this share of the distance are different surfaces. */
const SAME_SURFACE = 0.012

/** Where the upsample reads the effect, in texels of the effect. */
const TAPS: readonly (readonly [number, number])[] = [
  [0, 0],
  [1, 1],
  [-1, 1],
  [1, -1],
  [-1, -1],
]

/**
 * Reads a half-resolution effect at full resolution without smearing it over edges: five
 * taps, each weighted by how close its depth is to the depth at this pixel. It also
 * averages away the grain of the effect's own sampling.
 *
 * `effect`: the effect's picture. `effectDepth`: the scene's depth at the effect's
 * resolution (a `DepthCopyNode`). `viewZ`: the scene's view-space depth at this pixel.
 */
export function upsampleByDepth(
  effect: TextureNode,
  effectDepth: TextureNode,
  viewZ: Node<'float'>,
  camera: Camera,
): Node<'vec4'> {
  const near = reference('near', 'float', camera)
  const far = reference('far', 'float', camera)

  return Fn(() => {
    const at = uv()
    const texel = vec2(1).div(vec2(textureSize(effect) as unknown as Node<'ivec2'>))
    const here = viewZ.toVar()
    const sum = vec4(0).toVar()
    const weight = float(0).toVar()
    for (const [dx, dy] of TAPS) {
      const tapUV = at.add(texel.mul(vec2(dx, dy)))
      const tapZ = perspectiveDepthToViewZ(effectDepth.sample(tapUV).r, near, far)
      const apart = tapZ.sub(here).div(here.mul(SAME_SURFACE))
      const w = float(1).div(apart.mul(apart).add(1))
      sum.addAssign(effect.sample(tapUV).mul(w))
      weight.addAssign(w)
    }
    return sum.div(weight)
  })() as unknown as Node<'vec4'>
}
