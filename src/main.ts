import { mountScene } from './shared/mountScene'
import './viewer.css'

const SCENE_TITLES = {
  aquarium: 'Planted tank',
  habitat: 'Hermit crab habitat',
} as const

const scene = new URLSearchParams(window.location.search).get('scene') === 'habitat'
  ? 'habitat'
  : 'aquarium'

document.title = `Vivatank: ${SCENE_TITLES[scene]}`
const heading = document.querySelector('h1')
if (heading) heading.textContent = `Vivatank: ${SCENE_TITLES[scene]}`
document.querySelector(`[data-scene="${scene}"]`)?.setAttribute('aria-current', 'page')

const loadScene = {
  aquarium: () => import('../scenes/aquarium/src/app/App'),
  habitat: () => import('../scenes/habitat/src/app/App'),
}

void loadScene[scene]().then(({ App, initializeViewer }) => {
  initializeViewer()
  mountScene(App)
})
