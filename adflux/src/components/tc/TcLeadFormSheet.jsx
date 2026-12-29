// Telecaller "New lead" sheet (design: tcLeadForm in telecaller_minimal.html).
// Same save rules as LeadFormV2 (plain new lead, not meeting mode): company, person, mobile,
// city required; phone dedup via findLeadByPhone; segment from segment_access; the telecaller
// owns it (telecaller_id = self, assigned_to = self); stage New, heat cold. LeadFormV2 untouched.
import { useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { hasRealWord } from '../../utils/leadName'
import { findLeadByPhone } from '../../utils/leadDedup'
import Sheet from './TcSheet'
import { isSalesNew } from '../../utils/salesTrial'
import PhotoCapture from '../leads/PhotoCapture'
import { toastSuccess } from '../v2/Toast'

const SOURCES = ['Manual', 'Referral', 'Walk-in', 'Website', 'IndiaMart', 'Justdial']

export default function TcLeadFormSheet(props) {
  const profile = useAuthStore(s => s.profile)
  return isSalesNew(profile) ? <SalesLeadForm {...props} /> : <TcLeadForm {...props} />
}

function TcLeadForm({ open, onClose, onSaved, segment: segPick }) {
  const profile = useAuthStore(s => s.profile)
  const access = profile?.segment_access || 'ALL'
  const segs = access === 'GOVERNMENT' ? ['GOVERNMENT'] : access === 'PRIVATE' ? ['PRIVATE'] : ['PRIVATE', 'GOVERNMENT']
  const blank = () => ({ company: '', name: '', phone: '', city: profile?.city || '', source: 'Manual', segment: segs.includes(segPick) ? segPick : segs[0] })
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
      : f.name.trim() && !hasRealWord(f.name) ? 'Type the person\'s real name (at least 2 letters), or leave it empty.'
      : phone10.length !== 10 ? 'Mobile must be 10 digits.'
      : !f.city.trim() ? 'Add the city.' : ''
    if (e) { setErr(e); return }
    const segment = segs.includes(f.segment) ? f.segment : segs[0]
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
        // design: person optional, the lead name is then the company
        name: f.name.trim() || f.company.trim(), company: f.company.trim(), phone: f.phone.trim(), city: f.city.trim(),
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
        {[['company', 'Company *', 'e.g. Sunrise Diagnostics', 'text'], ['name', 'Person', 'e.g. Dr. Mehta', 'text'],
          ['phone', 'Mobile *', '98XXXXXXXX', 'tel'], ['city', 'City *', 'Type the city', 'text']].map(([k, l, ph, t]) => (
          <div key={k}><label className="fl" htmlFor={`tlf-${k}`}>{l}</label>
            <input id={`tlf-${k}`} className="tin" type={t} inputMode={t === 'tel' ? 'tel' : undefined} placeholder={ph} value={f[k]} onChange={set(k)} /></div>
        ))}
        <div><span className="fl">Lead came from</span>
          <div className="chips" style={{ flexWrap: 'wrap' }}>{SOURCES.map(s => (
            <button key={s} type="button" className={`chip${f.source === s ? ' on' : ''}`} aria-pressed={f.source === s} onClick={() => setF(x => ({ ...x, source: s }))}>{s}</button>
          ))}</div></div>
        {segs.length > 1 && <div><span className="fl">Segment *</span>
          <div className="chips" style={{ flexWrap: 'wrap' }}>{[['PRIVATE', 'Private'], ['GOVERNMENT', 'Government']].map(([v, l]) => (
            <button key={v} type="button" className={`chip${f.segment === v ? ' on' : ''}`} aria-pressed={f.segment === v} onClick={() => setF(x => ({ ...x, segment: v }))}>{l}</button>
          ))}</div></div>}
        {err && <p className="tcl-err" role="alert">{err}{dupId && <> <button type="button" className="linkbtn" onClick={() => { const id = dupId; close(); onSaved?.(id, true) }}>Open it</button></>}</p>}
        <button type="button" className="cta" disabled={busy} onClick={save}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save lead'}</button>
      </div>
    </Sheet>
  )
}

// Sales trial reps (design sales_minimal.html leadForm). Same save rules as above (phone dedup via
// findLeadByPhone, owner = self, ref latch) plus the design fields. Person + mobile optional; the
// lead name is the person, else the company. The phone pin is saved as the lead's location only for
// Walk-in / Field Meeting leads (rep is at the client), accuracy 100 m or better.
const SALES_SOURCES = ['Manual', 'Referral', 'Walk-in', 'Field Meeting', 'Website', 'IndiaMart', 'Justdial']
const AT_CLIENT = ['Walk-in', 'Field Meeting']
const HEATS = [['hot', 'Hot'], ['warm', 'Warm'], ['cold', 'Cold']]

function SalesLeadForm({ open, onClose, onSaved, onAdded, segment: segPick }) {
  const profile = useAuthStore(s => s.profile)
  const access = profile?.segment_access || 'ALL'
  const segs = access === 'GOVERNMENT' ? ['GOVERNMENT'] : access === 'PRIVATE' ? ['PRIVATE'] : ['PRIVATE', 'GOVERNMENT']
  const blank = () => ({ company: '', name: '', phone: '', city: profile?.city || '', source: 'Manual', segment: segs.includes(segPick) ? segPick : segs[0], heat: 'warm',
    notes: '', designation: '', email: '', website: '', industry: '', value: '' })
  const [f, setF] = useState(blank)
  const [more, setMore] = useState(false)
  const [err, setErr] = useState('')
  const [dup, setDup] = useState(null)   // live match while typing the mobile
  const [gps, setGps] = useState(null)   // { lat, lng, acc } | 'busy' | null
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }))
  const close = () => { if (busyRef.current) return; setF(blank()); setMore(false); setErr(''); setDup(null); onClose() }

  useEffect(() => {
    if (!open) return
    let live = true
    setGps('busy')
    import('../../utils/captureGps').then(({ captureGps }) => captureGps({ userId: profile?.id, lowAccuracyTimeout: 8000, highAccuracyTimeout: 20000 }))
      .then(r => { if (live) setGps(r?.coords ? { lat: r.coords.lat, lng: r.coords.lng, acc: r.coords.accuracy } : null) })
      .catch(() => { if (live) setGps(null) })
    return () => { live = false }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const phone10 = f.phone.replace(/\D/g, '').slice(-10)
  useEffect(() => {
    if (phone10.length !== 10) { setDup(null); return }
    let live = true
    const t = setTimeout(() => findLeadByPhone(phone10).then(d => { if (live) setDup(d || null) }).catch(() => {}), 400)
    return () => { live = false; clearTimeout(t) }
  }, [phone10])

  const dupMine = dup && (dup.owner_id || dup.assigned_to) === profile?.id
  const dupText = dup && (dupMine ? <>This number is already in your pipeline as <b>{dup.name}</b>.</>
    : <>This number is already with {dup.owner_name || 'another rep'} as <b>{dup.name}</b>. Ask admin to move it to you.</>)

  async function save(again) {
    if (busyRef.current) return
    const typed = f.phone.replace(/\D/g, '')
    const e = !f.company.trim() ? 'Add the company name.'
      : !f.city.trim() ? 'Add the city.'
      : typed && phone10.length !== 10 ? 'Mobile must be 10 digits.'
      : f.value && !/^\d+$/.test(f.value.replace(/,/g, '')) ? 'Expected value must be a number.' : ''
    if (e) { setErr(e); return }
    busyRef.current = true; setBusy(true); setErr('')
    try {
      if (typed) {
        const d = await findLeadByPhone(f.phone)
        if (d) { setDup(d); setErr('This number is already a lead. Open it instead of adding it again.'); return }
      }
      const pin = AT_CLIENT.includes(f.source) && gps && gps !== 'busy' && gps.acc <= 100
        ? { lat: gps.lat, lng: gps.lng, geocoded_at: new Date().toISOString(), geocode_source: 'rep_gps' } : {}
      const { data, error } = await supabase.from('leads').insert([{
        name: f.name.trim() || f.company.trim(), company: f.company.trim(), phone: typed ? f.phone.trim() : null, city: f.city.trim(),
        segment: f.segment, source: f.source, heat: f.heat, stage: 'New', notes: f.notes.trim() || null,
        designation: f.designation.trim() || null, email: f.email.trim() || null, website: f.website.trim() || null,
        industry: f.industry.trim() || null, expected_value: f.value ? Number(f.value.replace(/,/g, '')) : null,
        assigned_to: profile.id, created_by: profile.id, ...pin,
      }]).select('id').single()
      if (error) { setErr(`Could not save: ${error.message}`); return }
      const co = f.company.trim()
      setF(blank()); setMore(false); setDup(null)
      if (again) { toastSuccess(`${co} saved. Add the next one.`); onAdded?.(); return }
      toastSuccess(`${co} saved as a new lead.`)
      onSaved?.(data.id)
    } finally { busyRef.current = false; setBusy(false) }
  }

  const field = (k, l, ph, t = 'text', extra = {}) => (
    <div key={k}><label className="fl" htmlFor={`slf-${k}`}>{l}</label>
      <input id={`slf-${k}`} className="tin" type={t} inputMode={t === 'tel' ? 'tel' : undefined} placeholder={ph} value={f[k]} onChange={set(k)} {...extra} /></div>
  )
  const chips = (k, list) => (
    <div className="chips lf-chips">{list.map(([v, l]) => (
      <button key={v} type="button" className={`chip${f[k] === v ? ' on' : ''}`} aria-pressed={f[k] === v} onClick={() => setF(x => ({ ...x, [k]: v }))}>{l}</button>
    ))}</div>
  )

  return (
    <Sheet open={open} onClose={close} title="New lead">
      <div className="tcn tcl-sheet">
        <div className="lf-scan"><span>Have a business card? Scan it to fill the form.</span>
          <PhotoCapture buttonLabel="Scan card" onFieldsExtracted={d => {
            setF(x => ({ ...x, company: x.company || d.company || '', name: x.name || d.name || '', phone: x.phone || d.phone || '',
              city: x.city || d.city || '', designation: x.designation || d.designation || d.role || '', email: x.email || d.email || '', website: x.website || d.website || '' }))
            if (d.designation || d.role || d.email || d.website) setMore(true)
            toastSuccess('Card read. Check the details, then save.')
          }} /></div>
        <div className="lf-gps"><i className={gps && gps !== 'busy' ? 'on' : ''} />
          {gps === 'busy' ? 'Finding your location…' : gps ? `Pin captured · ±${Math.round(gps.acc)} m` : 'No location yet. Turn on GPS to pin it.'}</div>
        {field('company', 'Company *', 'e.g. Sunrise Diagnostics')}
        {field('name', 'Person', 'e.g. Dr. Mehta')}
        {field('phone', 'Mobile', '98XXXXXXXX', 'tel')}
        {dup && <div className="lf-dup"><span>{dupText}</span>{dupMine && <button type="button" className="sec" onClick={() => { const id = dup.id; close(); onSaved?.(id, true) }}>Open lead</button>}</div>}
        {field('city', 'City *', 'Type to search')}
        <span className="fl">Source *</span>{chips('source', SALES_SOURCES.map(v => [v, v]))}
        {segs.length > 1 && <><span className="fl">Segment *</span>{chips('segment', [['PRIVATE', 'Private'], ['GOVERNMENT', 'Government']])}</>}
        <span className="fl">Heat</span>{chips('heat', HEATS)}
        {field('notes', 'Notes', 'Met at the trade fair, wants LED near the shop')}
        <button type="button" className="linkbtn" onClick={() => setMore(m => !m)}>{more ? 'Hide more details' : 'More details · designation, email, website, value'}</button>
        {more && <>{field('designation', 'Designation', 'e.g. Marketing Manager')}{field('email', 'Email', 'name@company.com', 'email')}
          {field('website', 'Website', 'www.example.com')}{field('industry', 'Industry', 'Healthcare, Retail')}
          {field('value', 'Expected value (₹)', '3,80,000', 'text', { inputMode: 'numeric' })}</>}
        {err && <p className="tcl-err" role="alert">{err}</p>}
        <button type="button" className="cta" disabled={busy} onClick={() => save(false)}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Save lead'}</button>
        {onAdded && <div className="two"><button type="button" className="sec" disabled={busy} onClick={close}>Cancel</button><button type="button" className="sec" disabled={busy} onClick={() => save(true)}>Save &amp; add another</button></div>}
      </div>
    </Sheet>
  )
}
