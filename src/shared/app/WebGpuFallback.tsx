import type { CSSProperties } from 'react'

const page: CSSProperties = {
  display: 'grid',
  placeItems: 'center',
  height: '100%',
  padding: 24,
  boxSizing: 'border-box',
  background: '#e9ebee',
  color: '#1b1d21',
  font: '16px/1.5 system-ui, sans-serif',
}

export function WebGpuFallback() {
  return (
    <div style={page} data-renderer-fallback role="status">
      <div style={{ maxWidth: 520 }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 22 }}>The 3D view could not start</h2>
        <p style={{ margin: 0 }}>
          Turn on hardware acceleration in your browser settings, then reload. You need a
          current browser and device that support WebGPU or WebGL2.
        </p>
      </div>
    </div>
  )
}
