// Bottom/centre sheet for the new office pages (styles: .ofn .veil / .sh in office-new.css). Modal tier 9000 (frozen z-index scale).
import { useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'

export default function OfficeSheet({ title, onClose, foot, children }) {
  const close = useRef(onClose)
  close.current = onClose
  // Design: veil fades and sheet slides in one frame after mount; X / veil / Escape slide it out before closing.
  const [on, setOn] = useState(false)
  const shutting = useRef(false)
  useEffect(() => { const r = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(r) }, [])
  const shut = () => { if (shutting.current) return; shutting.current = true; setOn(false); setTimeout(() => close.current(), 280) }
  useEffect(() => {
    // Escape inside a field (open select / time picker) only leaves the field; only the top sheet closes.
    const k = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || /^(SELECT|INPUT|TEXTAREA)$/.test(e.target?.tagName)) return
      e.preventDefault(); shut()
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])
  return <>
    <div className={`veil${on ? ' on' : ''}`} onClick={shut} aria-hidden="true" style={{ zIndex: 9000 }} />
    <div className={`sh${on ? ' on' : ''}`} role="dialog" aria-modal="true" aria-label={title} style={{ color: 'var(--ink)', zIndex: 9001 }}>
      <div className="h"><h3>{title}</h3><button type="button" className="ib mo" aria-label="Close" onClick={shut}><X size={18} strokeWidth={1.6} /></button></div>
      <div className="c">{children}</div>
      {foot && <div className="f">{foot}</div>}
    </div>
  </>
}
