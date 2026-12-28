import { mountScene } from './shared/mountScene'
import './viewer.css'

const scene = new URLSearchParams(window.location.search).get('scene') === 'habitat'
  ? 'habitat'
  : 'aquarium'

document.querySelector(`[data-scene="${scene}"]`)?.setAttribute('aria-current', 'page')

const loadScene = {
  aquarium: () => import('../scenes/aquarium/src/app/App'),
  habitat: () => import('../scenes/habitat/src/app/App'),
}

void loadScene[scene]().then(({ App, initializeViewer }) => {
  initializeViewer()
  mountScene(App)
})
