// Bodies as straight segments, for creature-against-creature tests.

export type Vec3 = readonly [number, number, number]

/** The shortest distance between segments p1–q1 and p2–q2. */
export function segmentDistance(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): number {
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
  const d1 = sub(q1, p1)
  const d2 = sub(q2, p2)
  const r = sub(p1, p2)
  const a = dot(d1, d1)
  const e = dot(d2, d2)
  const f = dot(d2, r)
  let s = 0
  let t = 0
  if (a <= 1e-12 && e <= 1e-12) return Math.hypot(...r)
  if (a <= 1e-12) t = clamp01(f / e)
  else {
    const c = dot(d1, r)
    if (e <= 1e-12) s = clamp01(-c / a)
    else {
      const b = dot(d1, d2)
      const denom = a * e - b * b
      s = denom > 1e-12 ? clamp01((b * f - c * e) / denom) : 0
      t = (b * s + f) / e
      if (t < 0) {
        t = 0
        s = clamp01(-c / a)
      } else if (t > 1) {
        t = 1
        s = clamp01((b - c) / a)
      }
    }
  }
  return Math.hypot(
    p1[0] + d1[0] * s - (p2[0] + d2[0] * t),
    p1[1] + d1[1] * s - (p2[1] + d2[1] * t),
    p1[2] + d1[2] * s - (p2[2] + d2[2] * t),
  )
}

/**
 * The axis of a creature's body as a straight segment of `length` cm through its
 * middle, along the way it faces (the head is toward +x at yaw 0 and toward -z a quarter
 * turn on). Real bodies bend a little; this is the straight line through them.
 */
export function bodyAxis(position: Vec3, yaw: number, length: number): [Vec3, Vec3] {
  const hx = (Math.cos(yaw) * length) / 2
  const hz = (-Math.sin(yaw) * length) / 2
  return [
    [position[0] - hx, position[1], position[2] - hz],
    [position[0] + hx, position[1], position[2] + hz],
  ]
}
