import { useEffect, useRef, useState } from 'react'
import PdfView from './PdfView.jsx'
import { PAGE } from '../cab/layout.js'

const Ic = ({ d }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
)
const ICONS = {
  open: 'M7 17L17 7M8 7h9v9',
  print: 'M6 9V3h12v6M6 18H4v-7h16v7h-2M7 14h10v7H7z',
  down: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  close: 'M6 6l12 12M18 6L6 18',
}

// The right-hand side of the workspace: no header, the whole A4 page always fits.
// Ctrl + scroll zooms, dragging pans when zoomed in, double-click returns to fit.
export default function PreviewPane({ bill, logo, disabled, onOpen, onPrint, onDownload, onClose }) {
  const box = useRef(null)
  const [fit, setFit] = useState(0)
  const [z, setZ] = useState(1)

  useEffect(() => {
    const el = box.current
    const measure = () => {
      const pad = 24
      setFit(Math.max(120, Math.min(el.clientWidth - pad, (el.clientHeight - pad) * (PAGE.w / PAGE.h))))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    const wheel = (e) => {
      if (!e.ctrlKey) return
      e.preventDefault()
      setZ((v) => Math.min(4, Math.max(1, +(v * (e.deltaY < 0 ? 1.1 : 0.9)).toFixed(3))))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { ro.disconnect(); el.removeEventListener('wheel', wheel) }
  }, [])

  const drag = useRef(null)
  const down = (e) => { if (z > 1) drag.current = { x: e.clientX, y: e.clientY, l: box.current.scrollLeft, t: box.current.scrollTop } }
  const move = (e) => {
    const d = drag.current
    if (!d) return
    box.current.scrollLeft = d.l - (e.clientX - d.x)
    box.current.scrollTop = d.t - (e.clientY - d.y)
  }
  const up = () => { drag.current = null }

  return (
    <aside className="ws-prev" aria-label="Preview">
      <div
        ref={box} className={z > 1 ? 'pv pv-zoom' : 'pv'}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up}
        onDoubleClick={() => setZ(1)}
      >
        <div className="pv-page" style={{ width: fit * z }}>
          <PdfView bill={bill} logo={logo} delay={350} />
        </div>
      </div>
      <button type="button" className="pv-btn pv-open" onClick={onOpen} disabled={disabled} aria-label="Open full preview in a new tab" title="Open full preview in a new tab"><Ic d={ICONS.open} /></button>
      {onClose && <button type="button" className="pv-btn pv-close" onClick={onClose} aria-label="Close preview" title="Close preview"><Ic d={ICONS.close} /></button>}
      <div className="pv-actions">
        <button type="button" className="pv-btn" onClick={onPrint} disabled={disabled} aria-label="Print" title="Print"><Ic d={ICONS.print} /></button>
        <button type="button" className="pv-btn pv-primary" onClick={onDownload} aria-label="Download" title="Download (PDF, Word, Image, ZIP)"><Ic d={ICONS.down} /></button>
      </div>
      {z > 1 && <button type="button" className="pv-zoom-reset" onClick={() => setZ(1)}>{Math.round(z * 100)}% · Fit</button>}
    </aside>
  )
}
