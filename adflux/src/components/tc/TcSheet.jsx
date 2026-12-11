// Bottom sheet for the /tc pages (design: open() sheets). Same props as primitives/Modal
// (open, onClose, title, children), same look as TcOutcomeSheet. The shared Modal is untouched.
import { useEffect, useRef } from 'react'
import { X } from 'lucide-react'

export default function TcSheet({ open, onClose, title, children }) {
  return open ? <Sheet onClose={onClose} title={title}>{children}</Sheet> : null
}

function Sheet({ onClose, title, children }) {
  const sheetRef = useRef(null)
  const closeRef = useRef(null)
  // onClose may refuse (callers guard with !busy).
  closeRef.current = () => onClose?.()

  useEffect(() => {
    const prevFocus = document.activeElement
    sheetRef.current?.focus()
    const onKey = e => { if (e.key === 'Escape') closeRef.current() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; prevFocus?.focus?.() }
  }, [])

  return (
    <div className="tc-veil" onClick={e => { if (e.target === e.currentTarget) closeRef.current() }}>
      <div ref={sheetRef} tabIndex={-1} className="tcn outsheet tc-sheet" role="dialog" aria-modal="true" aria-label={title || undefined}>
        <div className="sheet-top">
          <span className="grab" aria-hidden="true" />
          <button type="button" className="sheet-x" aria-label="Close" onClick={() => closeRef.current()}><X size={18} strokeWidth={1.6} /></button>
        </div>
        {title && <h4>{title}</h4>}
        {children}
      </div>
    </div>
  )
}
