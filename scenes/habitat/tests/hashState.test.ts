import { describe, expect, it } from 'vitest'
import { parseHashState } from '../src/app/hashState'

describe('parseHashState', () => {
  it('parses a hash with all viewer settings', () => {
    expect(parseHashState('#t=15&cam=3q&q=high&crabs=1&labels=0&paused=1')).toEqual({
      t: 15,
      cam: '3q',
      q: 'high',
      crabs: true,
      labels: false,
      paused: true,
    })
  })

  it('returns an empty object for an empty hash', () => {
    expect(parseHashState('')).toEqual({})
    expect(parseHashState('#')).toEqual({})
  })

  it('accepts a hash without the leading #', () => {
    expect(parseHashState('t=18.5&cam=crab')).toEqual({ t: 18.5, cam: 'crab' })
  })

  it('keeps only the keys that are present', () => {
    expect(parseHashState('#q=balanced')).toEqual({ q: 'balanced' })
  })

  it('drops values it does not recognise', () => {
    expect(parseHashState('#t=noon&cam=side&q=ultra&crabs=yes&labels=2&paused=')).toEqual({})
  })

  it('drops times outside [0, 24)', () => {
    expect(parseHashState('#t=24')).toEqual({})
    expect(parseHashState('#t=-1')).toEqual({})
    expect(parseHashState('#t=0')).toEqual({ t: 0 })
  })

  it('ignores unknown keys', () => {
    expect(parseHashState('#foo=bar&cam=top')).toEqual({ cam: 'top' })
  })

  it('parses a free orbit: azimuth, elevation and distance', () => {
    expect(parseHashState('#az=45&el=10&dist=220')).toEqual({ az: 45, el: 10, dist: 220 })
    expect(parseHashState('#az=-135&el=-5')).toEqual({ az: -135, el: -5 })
  })

  it('drops orbit values that are not numbers or are out of range', () => {
    expect(parseHashState('#az=left&el=high&dist=far')).toEqual({})
    expect(parseHashState('#el=91')).toEqual({})
    expect(parseHashState('#el=-91')).toEqual({})
    expect(parseHashState('#dist=0')).toEqual({})
    expect(parseHashState('#dist=-10')).toEqual({})
  })

  it('parses a fixed pixel ratio between 0.5 and 3', () => {
    expect(parseHashState('#dpr=1.5')).toEqual({ dpr: 1.5 })
    expect(parseHashState('#dpr=2')).toEqual({ dpr: 2 })
    expect(parseHashState('#dpr=0.25')).toEqual({})
    expect(parseHashState('#dpr=4')).toEqual({})
    expect(parseHashState('#dpr=retina')).toEqual({})
  })

  it('parses recognised Info tabs and drops unknown ones', () => {
    expect(parseHashState('#info=Live')).toEqual({ info: 'Live' })
    expect(parseHashState('#info=Setup')).toEqual({ info: 'Setup' })
    expect(parseHashState('#info=Crabs')).toEqual({ info: 'Crabs' })
    expect(parseHashState('#info=unknown')).toEqual({})
  })
})
