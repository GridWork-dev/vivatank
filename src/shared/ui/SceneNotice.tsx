import './sceneNotice.css'

export type NoticeTone = 'info' | 'warning'

/** Decide what the status pill shows: a load failure first, else a brief loading line until ready. */
export function sceneNoticeState(
  ready: boolean,
  problem: string | null,
): { text: string; tone: NoticeTone } | null {
  if (problem !== null) return { text: problem, tone: 'warning' }
  if (!ready) return { text: 'Loading scene…', tone: 'info' }
  return null
}

/** One line over the viewer while the scene loads or when a part could not be loaded. Nothing otherwise. */
export function SceneNotice({
  text,
  tone = 'warning',
}: {
  text: string | null
  tone?: NoticeTone
}) {
  if (text === null) return null
  return (
    <p
      className={tone === 'info' ? 'scene-notice scene-notice--info' : 'scene-notice'}
      role="status"
    >
      {text}
    </p>
  )
}
