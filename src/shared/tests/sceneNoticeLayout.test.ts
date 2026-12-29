import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { StateCreator, StoreApi } from 'zustand/vanilla'

vi.mock('@react-three/fiber', () => ({
  Canvas: () => null,
}))

// In React SSR, Zustand reads `getInitialState()` as the server snapshot; mirror live state for render checks.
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
import { useViewer as useHabitatViewer } from '../../../scenes/habitat/src/state/viewer'

const ROOT = resolve(import.meta.dirname, '../../..')

function mobileBlock(css: string): string {
  const match = css.match(/@media\s*\(\s*max-width:\s*760px\s*\)\s*\{([\s\S]*)\}/)
  return match?.[1] ?? ''
}

function noticeDeclarations(css: string): Record<string, string> {
  const block = mobileBlock(css)
  const rule = block.match(/\.scene-notice\s*\{([^}]*)\}/)?.[1] ?? ''
  const entries = rule
    .split(';')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf(':')
      return [line.slice(0, idx).trim(), line.slice(idx + 1).trim()] as const
    })
  return Object.fromEntries(entries)
}

/** Counts sibling nesting depth to confirm `.scene-notice` is a direct child of `.viewer-layout`. */
function isDirectChildOfViewerLayout(html: string): boolean {
  const start = html.indexOf('<div class="viewer-layout"')
  const noticeIdx = html.indexOf('<p class="scene-notice"')
  if (start === -1 || noticeIdx === -1 || noticeIdx < start) return false
  const between = html.slice(html.indexOf('>', start) + 1, noticeIdx)
  let depth = 0
  for (const tag of between.matchAll(/<\/?([a-z0-9-]+)[^>]*>/gi)) {
    const raw = tag[0]
    const name = (tag[1] ?? '').toLowerCase()
    if (name === 'input' || name === 'br' || name === 'hr' || raw.endsWith('/>')) continue
    if (raw.startsWith('</')) depth--
    else depth++
  }
  return depth === 0
}

afterEach(() => {
  useAquariumProblems.setState({ ready: false, failed: [] })
  useHabitatProblems.setState({ ready: false, failed: [] })
  useHabitatViewer.setState({ showInfo: false })
})

describe('mobile scene notice layout', () => {
  it('places .scene-notice at the bottom of grid row 1 on narrow viewports so it clears both the control bar and Info panel header', () => {
    const viewerCss = readFileSync(resolve(ROOT, 'src/viewer.css'), 'utf8')
    const noticeCss = readFileSync(resolve(ROOT, 'src/shared/ui/sceneNotice.css'), 'utf8')
    const infoCss = readFileSync(resolve(ROOT, 'scenes/habitat/src/ui/infoPanel.css'), 'utf8')

    // Viewer grid puts scene in row 1 and control bar in row 2 at <= 760px.
    const viewerMobile = mobileBlock(viewerCss)
    expect(viewerMobile).toContain('grid-template-rows: minmax(0, 1fr) auto')
    expect(viewerMobile).toContain('grid-area: 2 / 1')

    // Info panel sits in row 1 anchored near the top (60px margin below the scene switch).
    const infoMobile = mobileBlock(infoCss)
    expect(infoMobile).toContain('grid-area: 1 / 1')

    // Notice must sit at the bottom of row 1 (in flow via grid, never fixed over the control bar or top header).
    const decls = noticeDeclarations(noticeCss)
    expect(decls['position']).toBe('relative')
    expect(decls['grid-area']).toBe('1 / 1')
    expect(decls['align-self']).toBe('end')
    expect(decls['justify-self']).toBe('center')
    expect(decls['top']).toBe('auto')
    expect(decls['bottom']).toBe('auto')
  })

  it('wires SceneNotice as a direct child of .viewer-layout in Aquarium App so grid-area applies', () => {
    useAquariumProblems.setState({ ready: true, failed: ['hardscape'] })
    const html = renderToStaticMarkup(createElement(AquariumApp))
    expect(html).toContain('<p class="scene-notice" role="status">')
    expect(isDirectChildOfViewerLayout(html)).toBe(true)
  })

  it('wires SceneNotice as a direct child of .viewer-layout in Habitat App alongside InfoPanel', () => {
    useHabitatProblems.setState({ ready: true, failed: ['hardscape'] })
    useHabitatViewer.setState({ showInfo: true })
    const html = renderToStaticMarkup(createElement(HabitatApp))
    expect(html).toContain('id="care-info"')
    expect(html).toContain('<p class="scene-notice" role="status">')
    expect(isDirectChildOfViewerLayout(html)).toBe(true)
  })
})
