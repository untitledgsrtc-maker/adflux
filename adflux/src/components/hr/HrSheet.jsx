// Popup of the new HR pages (design sh()): title, X, body, footer buttons; bottom sheet on the phone (hr-new.css).
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export default function HrSheet({ open, onClose, title, footer, children }) {
  const ref = useRef(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    if (!open) return
    const prevFocus = document.activeElement
    ref.current?.focus()
    const onKey = e => { if (e.key === 'Escape') closeRef.current?.() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; prevFocus?.focus?.() }
  }, [open])
  if (!open) return null
  return (
    <>
      <div className="veil on" onClick={() => closeRef.current?.()} />
      <aside ref={ref} tabIndex={-1} className="sh on" role="dialog" aria-modal="true" aria-label={title}>
        <div className="h">
          <h3>{title}</h3>
          <button type="button" className="ib mo" aria-label="Close" onClick={() => closeRef.current?.()}><X size={18} strokeWidth={1.6} /></button>
        </div>
        <div className="c">{children}</div>
        {footer && <div className="f">{footer}</div>}
      </aside>
    </>
  )
}
