import { describe, expect, it, vi } from 'vitest'
import { problemLine } from '../src/app/sceneReady'

describe('problemLine', () => {
  it('says nothing when nothing failed', () => {
    expect(problemLine([])).toBeNull()
  })

  it('names what failed in one line', () => {
    expect(problemLine(['hardscape'])).toBe(
      "Couldn't load the stones and plants. Reload the page to try again.",
    )
    expect(problemLine(['hardscape', 'fauna'])).toBe(
      "Couldn't load the stones and plants and the fish. Reload the page to try again.",
    )
    expect(problemLine(['environment', 'hardscape', 'fauna'])).toBe(
      "Couldn't load the studio lighting, the stones and plants and the fish. Reload the page to try again.",
    )
  })
})

describe('readiness transitions', () => {
  it('marks ready only after all four parts settle', async () => {
    vi.resetModules()
    const mod = await import('../src/app/sceneReady')
    expect(mod.useSceneProblems.getState()).toEqual({ ready: false, failed: [] })
    mod.markLoaded('environment')
    mod.markLoaded('substrate')
    mod.markLoaded('hardscape')
    expect(mod.useSceneProblems.getState().ready).toBe(false)
    mod.markLoaded('fauna')
    expect(mod.useSceneProblems.getState()).toEqual({ ready: true, failed: [] })
  })

  it('records each failed part once and still settles readiness', async () => {
    vi.resetModules()
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const mod = await import('../src/app/sceneReady')
      mod.markFailed('hardscape', new Error('404'))
      mod.markFailed('hardscape', new Error('404 again'))
      expect(mod.useSceneProblems.getState().failed).toEqual(['hardscape'])
      expect(mod.useSceneProblems.getState().ready).toBe(false)
      mod.markLoaded('environment')
      mod.markLoaded('substrate')
      mod.markLoaded('fauna')
      expect(mod.useSceneProblems.getState()).toEqual({ ready: true, failed: ['hardscape'] })
    } finally {
      errSpy.mockRestore()
    }
  })
})
