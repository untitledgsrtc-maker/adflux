// People picker for the office popups (Ask someone, Give to someone else): search box + photo chips in one row that slides
// left and right (owner 16 Dec 2026; was a wrapped short list with "Show all"). Pure display; the parent saves.
// value = one id, or an array of ids when several can be picked (Ask someone, owner 16 Dec 2026); onPick(id) either way.
import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'

// "DIXITA UMEDBHAI GOHEL" -> "Dixita Umedbhai Gohel"; mixed-case names stay as typed.
export const niceName = (n) => { const s = String(n || '').trim(); return s && s === s.toUpperCase() ? s.toLowerCase().replace(/\b\p{L}/gu, (c) => c.toUpperCase()) : s }

function Face({ u }) {
  const [bad, setBad] = useState(false)
  return u.profile_image_url && !bad
    ? <img className="pk-av" src={u.profile_image_url} alt="" onError={() => setBad(true)} />
    : <span className="pk-av" aria-hidden="true">{(niceName(u.name)[0] || '?').toUpperCase()}</span>
}

export default function OfficePeoplePick({ users, value, onPick, me }) {
  const [q, setQ] = useState('')
  // Mouse wheel slides the row on a computer (Windows app); hands back to the page at either end.
  const row = useRef(null)
  useEffect(() => {
    const el = row.current
    if (!el) return undefined
    const onWheel = (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
      const max = el.scrollWidth - el.clientWidth
      if (max <= 0 || (e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max - 1)) return
      e.preventDefault(); el.scrollLeft += e.deltaY
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  const t = q.trim().toLowerCase()
  const isOn = (id) => (Array.isArray(value) ? value.includes(id) : value === id)
  const meHit = !!t && !!me && ('me'.includes(t) || String(me.name || '').toLowerCase().includes(t))
  const hits = t ? users.filter((u) => String(u.name || '').toLowerCase().includes(t)) : users
  return (
    <>
      <label className="pk-s"><Search size={16} strokeWidth={1.6} aria-hidden="true" />
        <input value={q} placeholder="Search a name" aria-label="Search a name" onChange={(e) => setQ(e.target.value)} /></label>
      <div ref={row} className="chips pk-row" style={{ marginTop: 8 }}>
        {me && (!t || meHit) && <button type="button" className={`chip pk${isOn(me.id) ? ' on' : ''}`} aria-pressed={isOn(me.id)} onClick={() => onPick(me.id)}><Face u={me} />Me</button>}
        {hits.map((u) => <button key={u.id} type="button" className={`chip pk${isOn(u.id) ? ' on' : ''}`} aria-pressed={isOn(u.id)} title={niceName(u.name)} onClick={() => onPick(u.id)}><Face u={u} />{niceName(u.name)}</button>)}
      </div>
      {t && hits.length === 0 && !meHit && <p className="note">No one by that name.</p>}
    </>
  )
}
