// Telecaller "New lead" sheet (design: tcLeadForm in telecaller_minimal.html).
// Same save rules as LeadFormV2 (plain new lead, not meeting mode): company, person, mobile,
// city required; phone dedup via findLeadByPhone; segment from segment_access; the telecaller
// owns it (telecaller_id = self, assigned_to = self); stage New, heat cold. LeadFormV2 untouched.
import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { hasRealWord } from '../../utils/leadName'
import { findLeadByPhone } from '../../utils/leadDedup'
import Sheet from './TcSheet'

const SOURCES = ['Manual', 'Referral', 'Walk-in', 'Website', 'IndiaMart', 'Justdial']

export default function TcLeadFormSheet({ open, onClose, onSaved }) {
  const profile = useAuthStore(s => s.profile)
  const blank = () => ({ company: '', name: '', phone: '', city: profile?.city || '', source: 'Manual' })
  const [f, setF] = useState(blank)
  const [err, setErr] = useState('')
  const [dupId, setDupId] = useState(null)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)   // §47 latch: WebView ghost-clicks must not save twice
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const close = () => { if (busyRef.current) return; setF(blank()); setErr(''); setDupId(null); onClose() }

  async function save() {
    if (busyRef.current) return
    const phone10 = f.phone.replace(/\D/g, '').slice(-10)
    const e = !f.company.trim() ? 'Add the company name.'
      : !hasRealWord(f.name) ? 'Type the person\'s real name (at least 2 letters).'
      : phone10.length !== 10 ? 'Mobile must be 10 digits.'
      : !f.city.trim() ? 'Add the city.' : ''
    if (e) { setErr(e); return }
    const access = profile?.segment_access || 'ALL'
    const segment = access === 'GOVERNMENT' ? 'GOVERNMENT' : 'PRIVATE'
    busyRef.current = true; setBusy(true); setErr(''); setDupId(null)
    try {
      const dup = await findLeadByPhone(f.phone)
      if (dup) {
        const mine = (dup.owner_id || dup.assigned_to) === profile?.id
        setErr(mine
          ? `This number is already in your list as "${dup.name}".`
          : `This number is already with ${dup.owner_name || 'another rep'} as "${dup.name}". Ask admin to move it to you.`)
        if (mine) setDupId(dup.id)
        return
      }
      const { data, error } = await supabase.from('leads').insert([{
        name: f.name.trim(), company: f.company.trim(), phone: f.phone.trim(), city: f.city.trim(),
        segment, source: f.source, heat: 'cold', stage: 'New',
        assigned_to: profile.id, telecaller_id: profile.team_role === 'telecaller' ? profile.id : null, created_by: profile.id,   // sales trial reps own by assigned_to only
      }]).select('id').single()
      if (error) { setErr(`Could not save: ${error.message}`); return }
      setF(blank())
      onSaved?.(data.id)
    } finally { busyRef.current = false; setBusy(false) }
  }

  return (
    <Sheet open={open} onClose={close} title="New lead">
      <div className="tcn tcl-sheet">
        {[['company', 'Company *', 'e.g. Sunrise Diagnostics', 'text'], ['name', 'Person *', 'e.g. Dr. Mehta', 'text'],
          ['phone', 'Mobile *', '98XXXXXXXX', 'tel'], ['city', 'City *', 'Type the city', 'text']].map(([k, l, ph, t]) => (
          <div key={k}><label className="fl" htmlFor={`tlf-${k}`}>{l}</label>
            <input id={`tlf-${k}`} className="tin" type={t} inputMode={t === 'tel' ? 'tel' : undefined} placeholder={ph} value={f[k]} onChange={set(k)} /></div>
        ))}
        <div><span className="fl">Lead came from</span>
          <div className="chips" style={{ flexWrap: 'wrap' }}>{SOURCES.map(s => (
            <button key={s} type="button" className={`chip${f.source === s ? ' on' : ''}`} aria-pressed={f.source === s} onClick={() => setF(x => ({ ...x, source: s }))}>{s}</button>
          ))}</div></div>
        {err && <p className="tcl-err" role="alert">{err}{dupId && <> <button type="button" className="linkbtn" onClick={() => { const id = dupId; close(); onSaved?.(id, true) }}>Open it</button></>}</p>}
        <button type="button" className="cta" disabled={busy} onClick={save}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save lead'}</button>
      </div>
    </Sheet>
  )
}
