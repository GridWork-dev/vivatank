import { describe, expect, it, vi } from 'vitest'
import { problemLine } from '../src/app/sceneReady'

describe('problemLine', () => {
  it('says nothing when nothing failed', () => {
    expect(problemLine([])).toBeNull()
  })

  it('names what failed in one line', () => {
    expect(problemLine(['hardscape'])).toBe(
      "Couldn't load the stones and furnishings. Reload the page to try again.",
    )
    expect(problemLine(['hardscape', 'substrate'])).toBe(
      "Couldn't load the stones and furnishings and the sand and coco substrate. Reload the page to try again.",
    )
    expect(problemLine(['environment', 'hardscape', 'substrate'])).toBe(
      "Couldn't load the studio lighting, the stones and furnishings and the sand and coco substrate. Reload the page to try again.",
    )
  })
})

describe('readiness transitions', () => {
  it('marks ready only after all three parts settle', async () => {
    vi.resetModules()
    const mod = await import('../src/app/sceneReady')
    expect(mod.useSceneProblems.getState()).toEqual({ ready: false, failed: [] })
    mod.markLoaded('environment')
    mod.markLoaded('substrate')
    expect(mod.useSceneProblems.getState().ready).toBe(false)
    mod.markLoaded('hardscape')
    expect(mod.useSceneProblems.getState()).toEqual({ ready: true, failed: [] })
  })

  it('records each failed part once and still settles readiness', async () => {
    vi.resetModules()
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const mod = await import('../src/app/sceneReady')
      mod.markFailed('substrate', new Error('404'))
      mod.markFailed('substrate', new Error('404 again'))
      expect(mod.useSceneProblems.getState().failed).toEqual(['substrate'])
      expect(mod.useSceneProblems.getState().ready).toBe(false)
      mod.markLoaded('environment')
      mod.markLoaded('hardscape')
      expect(mod.useSceneProblems.getState()).toEqual({ ready: true, failed: ['substrate'] })
    } finally {
      errSpy.mockRestore()
    }
  })
})
