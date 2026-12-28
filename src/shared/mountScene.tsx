import { StrictMode, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'

export function mountScene(Scene: ComponentType) {
  const root = document.getElementById('root')
  if (!root) throw new Error('The viewer is missing its mount point')
  createRoot(root).render(<StrictMode><Scene /></StrictMode>)
}
