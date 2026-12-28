import { useRef, type KeyboardEvent } from 'react'
import { CLIMATE } from '../data/build'
import { CARE, CARE_TABS, CLOSE_INFO, INFO_TITLE, LIVE, readClimate, type CareTab } from '../data/care'
import { useViewer } from '../state/viewer'
import './infoPanel.css'

function Readings() {
  const minute = useViewer((state) => Math.floor(state.hours * 60))
  const reading = readClimate(minute / 60)
  const rows = [
    { label: LIVE.warm, value: reading.warm, unit: '°F', target: CLIMATE.temperature },
    { label: LIVE.cool, value: reading.cool, unit: '°F', target: CLIMATE.temperature },
    { label: LIVE.humidity, value: reading.humidity, unit: '%', target: CLIMATE.humidity },
  ]
  return (
    <>
      <p className="info-meta">{LIVE.simulated}</p>
      <dl className="info-readings">
        {rows.map(({ label, value, unit, target: [min, max] }) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {value}<small>{unit}</small>
              <span className={value >= min && value <= max ? 'info-ok' : 'info-warn'}>
                {value >= min && value <= max ? `✓ ${LIVE.inRange}` : LIVE.outside}
              </span>
            </dd>
            <p>{min}–{max} {unit}</p>
          </div>
        ))}
        <div><dt>{LIVE.light}</dt><dd>{reading.light}</dd></div>
      </dl>
    </>
  )
}

export function InfoPanel() {
  const tab = useViewer((state) => state.infoTab)
  const setTab = useViewer((state) => state.setInfoTab)
  const setOpen = useViewer((state) => state.setShowInfo)
  const list = useRef<HTMLDivElement>(null)

  function moveTab(event: KeyboardEvent, index: number) {
    let next: number
    if (event.key === 'ArrowRight') next = (index + 1) % CARE_TABS.length
    else if (event.key === 'ArrowLeft') next = (index + CARE_TABS.length - 1) % CARE_TABS.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = CARE_TABS.length - 1
    else return
    event.preventDefault()
    setTab(CARE_TABS[next]!)
    list.current?.querySelectorAll('button')[next]?.focus()
  }

  const index = CARE_TABS.indexOf(tab)
  return (
    <aside id="care-info" className="care-info" aria-label={INFO_TITLE} onKeyDown={(event) => {
      if (event.key === 'Escape') {
        setOpen(false)
        document.getElementById('info-toggle')?.focus()
      }
    }}>
      <header>
        <h2>{INFO_TITLE}</h2>
        <button type="button" aria-label={CLOSE_INFO} onClick={() => {
          setOpen(false)
          document.getElementById('info-toggle')?.focus()
        }}>×</button>
      </header>
      <div className="info-tabs" role="tablist" aria-label={INFO_TITLE} ref={list}>
        {CARE_TABS.map((name: CareTab, i) => (
          <button type="button" key={name} role="tab" id={`care-tab-${i}`} aria-controls="care-content"
            aria-selected={name === tab} tabIndex={name === tab ? 0 : -1} onKeyDown={(e) => moveTab(e, i)}
            onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>
      <div className="info-content" id="care-content" role="tabpanel" aria-labelledby={`care-tab-${index}`} tabIndex={0} key={tab}>
        {tab === 'Live' ? <Readings /> :
          CARE[tab].map(({ heading, text }) => <section key={heading}><h3>{heading}</h3><p>{text}</p></section>)}
      </div>
    </aside>
  )
}
