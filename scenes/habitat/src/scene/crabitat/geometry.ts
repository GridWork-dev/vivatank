import { BufferGeometry, Float32BufferAttribute } from 'three'

export type Point = readonly [number, number, number]

/** Indexed quads sampled in centimetres, with shared normals and parametric UVs. */
export function surface(
  columns: number, rows: number, point: (u: number, v: number) => Point, flip = false,
): BufferGeometry {
  const geometry = new BufferGeometry()
  const positions: number[] = []
  const uv: number[] = []
  const indices: number[] = []
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const u = column / columns
      const v = row / rows
      positions.push(...point(u, v))
      uv.push(u, v)
      if (row === rows || column === columns) continue
      const a = row * (columns + 1) + column
      const b = a + 1
      const c = a + columns + 1
      const d = c + 1
      indices.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]))
    }
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  return geometry
}
