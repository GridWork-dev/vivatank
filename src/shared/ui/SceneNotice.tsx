import './sceneNotice.css'

/** One line over the viewer when part of the scene could not be loaded. Nothing otherwise. */
export function SceneNotice({ text }: { text: string | null }) {
  if (text === null) return null
  return (
    <p className="scene-notice" role="status">
      {text}
    </p>
  )
}
