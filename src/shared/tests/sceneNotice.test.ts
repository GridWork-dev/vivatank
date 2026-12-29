import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StateCreator, StoreApi } from 'zustand/vanilla'

vi.mock('@react-three/fiber', () => ({
  Canvas: () => null,
}))

vi.mock('zustand', async (importOriginal) => {
  const mod = await importOriginal<typeof import('zustand')>()
  const { createStore } = await import('zustand/vanilla')
  const wrap = <T>(initializer: StateCreator<T>) => {
    const api = createStore(initializer)
    const liveApi: StoreApi<T> = { ...api, getInitialState: api.getState }
    const useBound = <U = T>(selector?: (state: T) => U) =>
      selector ? mod.useStore(liveApi, selector) : mod.useStore(liveApi)
    return Object.assign(useBound, liveApi)
  }
  const create = <T>(initializer?: StateCreator<T>) =>
    initializer ? wrap(initializer) : (init: StateCreator<T>) => wrap(init)
  return { ...mod, create }
})

import { App as AquariumApp } from '../../../scenes/aquarium/src/app/App'
import { useSceneProblems as useAquariumProblems } from '../../../scenes/aquarium/src/app/sceneReady'
import { App as HabitatApp } from '../../../scenes/habitat/src/app/App'
import { useSceneProblems as useHabitatProblems } from '../../../scenes/habitat/src/app/sceneReady'
import { sceneNoticeState } from '../ui/SceneNotice'

afterEach(() => {
  useAquariumProblems.setState({ ready: false, failed: [] })
  useHabitatProblems.setState({ ready: false, failed: [] })
})

describe('sceneNoticeState', () => {
  it('shows a neutral loading line before the scene settles', () => {
    expect(sceneNoticeState(false, null)).toEqual({
      text: 'Loading scene…',
      tone: 'info',
    })
  })

  it('hides the notice once ready with no failures', () => {
    expect(sceneNoticeState(true, null)).toBeNull()
  })

  it('prioritises load failures with a warning tone even before ready', () => {
    const problem = "Couldn't load the fish. Reload the page to try again."
    expect(sceneNoticeState(false, problem)).toEqual({ text: problem, tone: 'warning' })
    expect(sceneNoticeState(true, problem)).toEqual({ text: problem, tone: 'warning' })
  })
})

describe('loading notice wiring in both scene apps', () => {
  it('wires loading, ready and failure states in Aquarium App', () => {
    useAquariumProblems.setState({ ready: false, failed: [] })
    const loading = renderToStaticMarkup(createElement(AquariumApp))
    expect(loading).toContain('aria-busy="true"')
    expect(loading).toContain('<p class="scene-notice scene-notice--info" role="status">Loading scene…</p>')

    useAquariumProblems.setState({ ready: true, failed: [] })
    const ready = renderToStaticMarkup(createElement(AquariumApp))
    expect(ready).toContain('aria-busy="false"')
    expect(ready).not.toContain('scene-notice')

    useAquariumProblems.setState({ ready: false, failed: ['hardscape'] })
    const failed = renderToStaticMarkup(createElement(AquariumApp))
    expect(failed).toContain('<p class="scene-notice" role="status">')
    expect(failed).not.toContain('scene-notice--info')
  })

  it('wires loading, ready and failure states in Habitat App', () => {
    useHabitatProblems.setState({ ready: false, failed: [] })
    const loading = renderToStaticMarkup(createElement(HabitatApp))
    expect(loading).toContain('aria-busy="true"')
    expect(loading).toContain('<p class="scene-notice scene-notice--info" role="status">Loading scene…</p>')

    useHabitatProblems.setState({ ready: true, failed: [] })
    const ready = renderToStaticMarkup(createElement(HabitatApp))
    expect(ready).toContain('aria-busy="false"')
    expect(ready).not.toContain('scene-notice')

    useHabitatProblems.setState({ ready: false, failed: ['hardscape'] })
    const failed = renderToStaticMarkup(createElement(HabitatApp))
    expect(failed).toContain('<p class="scene-notice" role="status">')
    expect(failed).not.toContain('scene-notice--info')
  })
})
