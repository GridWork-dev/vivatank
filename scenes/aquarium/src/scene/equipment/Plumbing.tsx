import { useMemo } from 'react'
import { fract, step, uv } from 'three/tsl'
import {
  CatmullRomCurve3,
  CylinderGeometry,
  LatheGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three/webgpu'
import { TANK } from '../../data/build'
import { RENDER_ORDER } from '../../render/layers'
import { clearPartMaterial, solidMaterial } from '../../../../../src/shared/render/materials/equipment'
import { equipmentLayout } from './layout'

/** Height of the top of the bend that carries each pipe over the back rim. */
const BEND_CLEARANCE = 1.4
/** Where the glass pipes end and the hoses begin, on the outside of the back glass. */
const HOSE_JOIN_Y = 23
const STRAINER = { top: 17, bottom: 7.2, radius: 0.98 }
const SKIMMER_HEIGHT = 3
const LILY_LENGTH = 2.9

/** A half-circle of points over the back rim, from outside (z0) to inside (z1) at height y. */
function overTheRim(x: number, y: number, z0: number, z1: number): Vector3[] {
  const centre = (z0 + z1) / 2
  const radius = (z1 - z0) / 2
  return Array.from({ length: 9 }, (_, i) => {
    const angle = Math.PI - (i / 8) * Math.PI
    return new Vector3(x, y + Math.sin(angle) * radius, centre + Math.cos(angle) * radius)
  })
}

function tube(points: Vector3[], radius: number, segments = 96): TubeGeometry {
  return new TubeGeometry(new CatmullRomCurve3(points, false, 'catmullrom', 0.25), segments, radius, 20)
}

/** The strainer: the same clear glass, cut by rows of slots. */
function strainerMaterial() {
  const around = fract(uv().x.mul(14))
  const along = fract(uv().y.mul(5))
  return clearPartMaterial(undefined, step(0.55, around).mul(step(0.16, along)))
}

/**
 * Filter plumbing: glass lily pipes for 17 mm hose over the back rim, and the black
 * 16/22 mm hoses that run from them down the back of the tank into the cabinet.
 * The intake (slotted strainer plus a surface skimmer) is at the back-left; the lily
 * outflow is at the back-right, aimed along the back glass.
 */
export function Plumbing() {
  const layout = equipmentLayout()
  const { intake, outflow, skimmer, pipeDropZ: zIn, pipeOutsideZ: zOut, pipeRadius: r } = layout
  const glass = useMemo(() => clearPartMaterial(), [])
  const slotted = useMemo(strainerMaterial, [])
  const hose = useMemo(() => solidMaterial('#0b0b0c', 0.55), [])

  const geometry = useMemo(() => {
    const bendY = TANK.outer.h + BEND_CLEARANCE
    const [ix] = intake
    const [ox, oy, oz] = outflow
    const dropX = ox + LILY_LENGTH + 1.0

    // Intake: up the outside, over the rim, down to the strainer.
    const intakePipe = tube(
      [
        new Vector3(ix, HOSE_JOIN_Y, zOut),
        new Vector3(ix, bendY - 4, zOut),
        ...overTheRim(ix, bendY, zOut, zIn),
        new Vector3(ix, bendY - 4, zIn),
        new Vector3(ix, STRAINER.top, zIn),
      ],
      r,
    )
    const strainer = new CylinderGeometry(
      STRAINER.radius,
      STRAINER.radius,
      STRAINER.top - STRAINER.bottom,
      28,
      1,
    )
    // The skimmer: a side arm from the intake to a small cup that sits at the surface.
    const cupBottom = skimmer[1] - SKIMMER_HEIGHT
    const skimmerArm = tube(
      [
        new Vector3(ix, cupBottom - 1.4, zIn),
        new Vector3((ix + skimmer[0]) / 2, cupBottom - 1.5, (zIn + skimmer[2]) / 2),
        new Vector3(skimmer[0], cupBottom - 0.9, skimmer[2]),
        new Vector3(skimmer[0], cupBottom, skimmer[2]),
      ],
      0.5,
      24,
    )
    const skimmerCup = new CylinderGeometry(layout.skimmerRadius, layout.skimmerRadius * 0.8, SKIMMER_HEIGHT, 28, 1, true)

    // Outflow: over the rim, down, then a bend toward the middle of the tank and
    // forward, into the flared lily mouth.
    const outflowPipe = tube(
      [
        new Vector3(dropX, HOSE_JOIN_Y, zOut),
        new Vector3(dropX, bendY - 4, zOut),
        ...overTheRim(dropX, bendY, zOut, zIn),
        new Vector3(dropX, bendY - 4, zIn),
        new Vector3(dropX, oy + 2.6, zIn),
        new Vector3(dropX - 0.35, oy + 0.9, (zIn + oz) / 2),
        new Vector3(ox + LILY_LENGTH + 0.1, oy + 0.05, oz),
        new Vector3(ox + LILY_LENGTH - 0.4, oy, oz),
      ],
      r,
    )
    // The lily: a trumpet from the pipe's radius to the mouth, opening along -x.
    const profile = Array.from({ length: 14 }, (_, i) => {
      const t = i / 13
      return new Vector2(r + (layout.lilyMouthRadius - r) * t ** 2.2, t * LILY_LENGTH)
    })
    const lily = new LatheGeometry(profile, 36)

    const hoses = [ix, dropX].map((x) =>
      tube(
        [
          new Vector3(x, HOSE_JOIN_Y + 3.5, zOut),
          new Vector3(x, 8, zOut),
          new Vector3(x, -2.5, zOut),
          new Vector3(x, -6.5, zOut + 0.5),
          new Vector3(x, -8.6, zOut + 2.2),
          new Vector3(x, -9.2, zOut + 4.5),
        ],
        layout.hoseRadius,
        48,
      ),
    )
    return { intakePipe, strainer, skimmerArm, skimmerCup, outflowPipe, lily, hoses, cupBottom }
  }, [intake, outflow, skimmer, zIn, zOut, r, layout.hoseRadius, layout.skimmerRadius, layout.lilyMouthRadius])

  const order = RENDER_ORDER.inTank
  const strainerY = (STRAINER.top + STRAINER.bottom) / 2
  return (
    <group>
      <mesh geometry={geometry.intakePipe} material={glass} renderOrder={order} />
      <mesh
        geometry={geometry.strainer}
        material={slotted}
        position={[intake[0], strainerY, zIn]}
        renderOrder={order}
      />
      <mesh geometry={geometry.skimmerArm} material={glass} renderOrder={order} />
      <mesh
        geometry={geometry.skimmerCup}
        material={glass}
        position={[skimmer[0], geometry.cupBottom + SKIMMER_HEIGHT / 2, skimmer[2]]}
        renderOrder={order}
      />
      <mesh geometry={geometry.outflowPipe} material={glass} renderOrder={order} />
      {/* The lathe's axis is +y; turn it to point along -x, mouth toward the tank's middle. */}
      <mesh
        geometry={geometry.lily}
        material={glass}
        position={[outflow[0] + LILY_LENGTH, outflow[1], outflow[2]]}
        rotation-z={Math.PI / 2}
        renderOrder={order}
      />
      {geometry.hoses.map((hoseGeometry, i) => (
        <mesh key={i} geometry={hoseGeometry} material={hose} />
      ))}
    </group>
  )
}
