// Phase 963.68 (owner 26 Dec 2026) - admin Leads list: one "Everyone" button in place of the row of name chips.
// people: [{ id, name }]; value: person id or 'all'; countOf(id | 'all') runs only while the list is open.
import { useEffect, useRef, useState } from 'react'
import { ChevronDown, User } from 'lucide-react'
import { Face } from '../work/Face'

export default function PersonFilter({ people, value, onChange, countOf }) {
  const [open, setOpen] = useState(false)
  const [flip, setFlip] = useState(false)   // open to the left when the list would pass the screen edge
  const wrap = useRef(null)
  const btn = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const down = e => { if (!wrap.current?.contains(e.target)) setOpen(false) }
    const key = e => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    document.addEventListener('mousedown', down); document.addEventListener('keydown', key)
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key) }
  }, [open])
  const toggle = () => { setFlip(btn.current.getBoundingClientRect().left + 312 > window.innerWidth); setOpen(o => !o) }
  const picked = people.find(p => p.id === value)
  const pick = id => { onChange(id); setOpen(false); btn.current?.focus() }
  const shown = value === 'all' ? 'Everyone' : picked?.name || 'One person'
  return (
    <div ref={wrap} className="pf" onBlur={e => { if (e.relatedTarget && !wrap.current.contains(e.relatedTarget)) setOpen(false) }}>
      <button ref={btn} type="button" className={`pf-btn${value !== 'all' ? ' on' : ''}`} aria-expanded={open} aria-label={`Show leads of: ${shown}`} onClick={toggle}>
        {picked ? <Face id={picked.id} name={picked.name} size={22} /> : <User size={16} strokeWidth={1.6} />}
        <span className="pf-name">{shown}</span>
        <ChevronDown size={14} strokeWidth={1.6} />
      </button>
      {open && (
        <div className={`pf-list${flip ? ' flip' : ''}`} role="group" aria-label="Show leads of">
          {[{ id: 'all', name: 'Everyone' }, ...people].map(p => (
            <button key={p.id} type="button" className="pf-row" aria-pressed={p.id === value} onClick={() => pick(p.id)}>
              {p.id === 'all' ? <span className="pf-all"><User size={16} strokeWidth={1.6} /></span> : <Face id={p.id} name={p.name} size={26} />}
              <span className="pf-name">{p.name}</span>
              <span className="tabular-nums pf-n">{countOf(p.id)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
