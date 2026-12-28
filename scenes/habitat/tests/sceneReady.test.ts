import { describe, expect, it } from 'vitest'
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
