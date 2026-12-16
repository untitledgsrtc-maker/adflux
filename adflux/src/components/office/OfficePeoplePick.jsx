// People picker for the office popups (Ask someone, Give to someone else): search box + photo chips, short list until
// the person searches or taps "Show all" (owner 14 Dec 2026). Pure display; the parent saves.
// value = one id, or an array of ids when several can be picked (Ask someone, owner 16 Dec 2026); onPick(id) either way.
import { useState } from 'react'
import { Search } from 'lucide-react'

const SHORT = 8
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
  const [all, setAll] = useState(false)
  const t = q.trim().toLowerCase()
  const isOn = (id) => (Array.isArray(value) ? value.includes(id) : value === id)
  const meHit = !!t && !!me && ('me'.includes(t) || String(me.name || '').toLowerCase().includes(t))
  const hits = t ? users.filter((u) => String(u.name || '').toLowerCase().includes(t)) : users
  // keep the picked person visible even when the list is cut
  const shown = t || all ? hits : hits.filter((u, n) => n < SHORT || isOn(u.id))
  return (
    <>
      <label className="pk-s"><Search size={16} strokeWidth={1.6} aria-hidden="true" />
        <input value={q} placeholder="Search a name" aria-label="Search a name" onChange={(e) => setQ(e.target.value)} /></label>
      <div className="chips" style={{ marginTop: 8 }}>
        {me && (!t || meHit) && <button type="button" className={`chip pk${isOn(me.id) ? ' on' : ''}`} aria-pressed={isOn(me.id)} onClick={() => onPick(me.id)}><Face u={me} />Me</button>}
        {shown.map((u) => <button key={u.id} type="button" className={`chip pk${isOn(u.id) ? ' on' : ''}`} aria-pressed={isOn(u.id)} title={niceName(u.name)} onClick={() => onPick(u.id)}><Face u={u} />{niceName(u.name)}</button>)}
        {!t && !all && hits.length > shown.length && <button type="button" className="chip" onClick={() => setAll(true)}>Show all {hits.length}</button>}
      </div>
      {t && hits.length === 0 && !meHit && <p className="note">No one by that name.</p>}
    </>
  )
}
