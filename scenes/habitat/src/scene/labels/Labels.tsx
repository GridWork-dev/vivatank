import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { Vector3 } from 'three'
import { useViewer } from '../../state/viewer'
import '../../../../../src/shared/ui/labels.css'
import { crabitatLabels } from './entries'


/** Screen layout of a tag, in CSS pixels. */
const TAG = { stem: 16, gap: 3, edge: 6 }

interface Tag {
  /** The dot and the stem, in the lower layer. */
  pin: HTMLDivElement
  stem: HTMLDivElement
  /** The name, in the upper layer, so no other tag's stem is drawn across it. */
  name: HTMLDivElement
  /** The name's size, measured once it is in the page. */
  width: number
  height: number
}

function makeTag(text: string): Tag {
  const pin = document.createElement('div')
  pin.className = 'label-pin'
  const dot = document.createElement('div')
  dot.className = 'label-dot'
  const stem = document.createElement('div')
  stem.className = 'label-stem'
  pin.append(stem, dot)
  const name = document.createElement('div')
  name.className = 'label-name'
  name.textContent = text
  return { pin, stem, name, width: 0, height: 0 }
}

const point = new Vector3()

/**
 * Name tags for the crabs and their habitat. Off by default; the
 * control bar's Labels box and `labels=1` in the address turn them on.
 *
 * The tags are plain DOM over the canvas, placed every frame by projecting each entry's
 * point through the camera. Nothing in React re-renders as they move. Names that would
 * overlap are stacked upward, each on a longer stem; stems run under the names.
 *
 */
export function Labels() {
  const show = useViewer((state) => state.showLabels)
  const showCrabs = useViewer((state) => state.showCrabs)
  const canvas = useThree((state) => state.gl.domElement)

  const layer = useMemo(() => {
    const element = document.createElement('div')
    element.className = 'label-layer'
    element.hidden = true
    // Two layers: every pin under every name.
    const pins = document.createElement('div')
    const names = document.createElement('div')
    element.append(pins, names)
    return { element, pins, names, tags: new Map<string, Tag>() }
  }, [])

  useEffect(() => {
    canvas.parentElement?.append(layer.element)
    return () => layer.element.remove()
  }, [canvas, layer])

  useEffect(() => {
    layer.element.hidden = !show
  }, [layer, show])

  useFrame(({ camera, size, clock }) => {
    if (!show) return
    const placed: { left: number; right: number; top: number; bottom: number }[] = []
    for (const entry of crabitatLabels(clock.elapsedTime, useViewer.getState().hours)) {
      let tag = layer.tags.get(entry.id)
      if (!tag) {
        tag = makeTag(entry.text)
        layer.tags.set(entry.id, tag)
        layer.pins.append(tag.pin)
        layer.names.append(tag.name)
      }
      if (tag.width === 0) {
        tag.width = tag.name.offsetWidth
        tag.height = tag.name.offsetHeight
      }

      point.set(...entry.position).project(camera)
      const x = (point.x * 0.5 + 0.5) * size.width
      const y = (-point.y * 0.5 + 0.5) * size.height
      const seen =
        entry.hidden !== true &&
        point.z < 1 &&
        x > 0 &&
        x < size.width &&
        y > 0 &&
        y < size.height &&
        (showCrabs || !entry.id.startsWith('crab:'))
      tag.pin.hidden = !seen
      tag.name.hidden = !seen
      if (!seen) continue

      // The name sits above its point, kept on screen, and climbs until it is clear of
      // the names already placed.
      const half = tag.width / 2
      const centre = Math.min(size.width - half - TAG.edge, Math.max(half + TAG.edge, x))
      let bottom = y - TAG.stem
      for (let tries = 0; tries < 12; tries++) {
        const box = { left: centre - half, right: centre + half, top: bottom - tag.height, bottom }
        const hit = placed.find(
          (other) =>
            box.left < other.right + TAG.gap &&
            box.right > other.left - TAG.gap &&
            box.top < other.bottom + TAG.gap &&
            box.bottom > other.top - TAG.gap,
        )
        if (!hit) break
        bottom = hit.top - TAG.gap
      }
      placed.push({ left: centre - half, right: centre + half, top: bottom - tag.height, bottom })

      tag.pin.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`
      tag.stem.style.height = `${(y - bottom).toFixed(1)}px`
      tag.name.style.transform = `translate(${centre.toFixed(1)}px, ${bottom.toFixed(1)}px) translate(-50%, -100%)`
    }
  })

  return null
}
