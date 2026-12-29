import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@react-three/fiber', () => ({
  Canvas: () => null,
}))

vi.mock('../mountScene', () => ({
  mountScene: vi.fn(),
}))

import { App as AquariumApp } from '../../../scenes/aquarium/src/app/App'
import { App as HabitatApp } from '../../../scenes/habitat/src/app/App'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

async function runMainWithSearch(search: string) {
  const heading = { textContent: 'Vivatank' }
  const links: Record<string, Record<string, string>> = {
    aquarium: {},
    habitat: {},
  }
  const fakeDocument = {
    title: 'Vivatank',
    querySelector(selector: string) {
      if (selector === 'h1') return heading
      const match = selector.match(/^\[data-scene="([^"]+)"\]$/)
      const key = match?.[1]
      if (!key || !links[key]) return null
      return {
        setAttribute(name: string, value: string) {
          links[key]![name] = value
        },
      }
    },
  }
  vi.stubGlobal('window', { location: { search, hash: '' } })
  vi.stubGlobal('document', fakeDocument)
  vi.resetModules()
  await import('../../main')
  // Wait for the dynamic import microtask in main.ts to settle.
  await new Promise((resolve) => setTimeout(resolve, 20))
  return { title: fakeDocument.title, heading: heading.textContent, links }
}

describe('scene accessibility wiring', () => {
  it('sets matching colon-separated document title, h1 and aria-current for each scene in main.ts', async () => {
    const aq = await runMainWithSearch('')
    expect(aq.title).toBe('Vivatank: Planted tank')
    expect(aq.heading).toBe('Vivatank: Planted tank')
    expect(aq.links['aquarium']?.['aria-current']).toBe('page')
    expect(aq.links['habitat']?.['aria-current']).toBeUndefined()

    const hab = await runMainWithSearch('?scene=habitat')
    expect(hab.title).toBe('Vivatank: Hermit crab habitat')
    expect(hab.heading).toBe('Vivatank: Hermit crab habitat')
    expect(hab.links['habitat']?.['aria-current']).toBe('page')
    expect(hab.links['aquarium']?.['aria-current']).toBeUndefined()
  })

  it('wires region label, accurate plant count description and section control bar in Aquarium App', () => {
    const html = renderToStaticMarkup(createElement(AquariumApp))
    expect(html).toContain('role="region" aria-label="Planted aquarium 3D view"')
    expect(html).toContain('seven kinds of aquatic plants.')
    expect(html).not.toContain('seven aquatic plant species')
    expect(html).toContain('<section class="control-bar" aria-label="Viewer controls">')
    expect(html).not.toContain('<footer class="control-bar"')
  })

  it('wires region label, scene description and section control bar in Habitat App', () => {
    const html = renderToStaticMarkup(createElement(HabitatApp))
    expect(html).toContain('role="region" aria-label="Hermit crab habitat 3D view"')
    expect(html).toContain('four purple pincher crabs')
    expect(html).toContain('<section class="control-bar" aria-label="Viewer controls">')
    expect(html).not.toContain('<footer class="control-bar"')
  })
})
