import { uniform, vec3 } from 'three/tsl'
import type { Look } from './timeOfDay'

function field(look: Look, key: keyof Look) {
  // Pulled from the look once a frame, so a material follows a look that changes in place.
  return uniform(look[key]).onFrameUpdate(() => look[key])
}

function build(look: Look) {
  return {
    room: field(look, 'room'),
    tank: field(look, 'tank'),
    moon: field(look, 'moon'),
    catalog: field(look, 'catalog'),
    midnight: field(look, 'midnight'),
    lightsOut: field(look, 'lightsOut'),
  }
}

type LookUniforms = ReturnType<typeof build>

const cache = new WeakMap<Look, LookUniforms>()

/**
 * TSL uniforms for a look's six fields. Every material built from the same `Look` object
 * shares one set. Pass `liveLook` to follow the day; pass any other look to hold it.
 */
export function lookUniforms(look: Look): LookUniforms {
  let uniforms = cache.get(look)
  if (!uniforms) {
    uniforms = build(look)
    cache.set(look, uniforms)
  }
  return uniforms
}

/** One number or colour per look. Whatever the three look weights leave is `morning`. */
export interface PerLook<T> {
  morning: T
  catalog: T
  midnight: T
  lightsOut: T
}

function morningWeight(u: LookUniforms) {
  // The three look weights never sum to more than 1; the remainder is the plain morning look.
  return u.catalog.add(u.midnight).add(u.lightsOut).oneMinus()
}

/** A linear RGB colour blended across the four looks. */
export function colorByLook(u: LookUniforms, values: PerLook<readonly [number, number, number]>) {
  return vec3(...values.morning)
    .mul(morningWeight(u))
    .add(vec3(...values.catalog).mul(u.catalog))
    .add(vec3(...values.midnight).mul(u.midnight))
    .add(vec3(...values.lightsOut).mul(u.lightsOut))
}
