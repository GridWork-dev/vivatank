import { expect, it } from 'vitest'
import { LABELS } from '../src/data/care'
import { crabitatLabels } from '../src/scene/labels/entries'

it('labels each required habitat feature and uses unique keys', () => {
  const labels = crabitatLabels(50, 23)
  expect(new Set(labels.map(({ id }) => id)).size).toBe(labels.length)
  expect(new Set(labels.map(({ text }) => text))).toEqual(new Set(Object.values(LABELS)))
  expect(labels.filter(({ id }) => id.startsWith('crab:'))).toHaveLength(4)
})

it('only marks the active explorer and molting crab visible during the day', () => {
  const animals = crabitatLabels(10, 14).filter(({ id }) => id.startsWith('crab:') && id !== 'crab:3')
  expect(animals.filter(({ hidden }) => !hidden)).toHaveLength(1)
})
