// HR Hiring offer popups (design hr_simple.html offer / ownerV / act send+cand / cancelO / login / join, checklist HS7-HS12).
// Saves are the same as the old HR pages (SendOfferModal, OfferDetailModal): keep them identical until switch day.
import { Face } from '../../components/work/Face'
import { useEffect, useState } from 'react'
import DateField from '../../components/work/DateField'
import { useNavigate } from 'react-router-dom'
import { Send, Check, FileText, User, X, Play, Copy, Mail, Clock, AlertTriangle, UserPlus, Bell, History, ChevronLeft } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import HrSheet from '../../components/hr/HrSheet'
import SendEmailModal from '../../components/v2/SendEmailModal'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'
import { useOffers, buildOfferUrl } from '../../hooks/useOffers'
import { offerWhatsAppText, designationTargetKind, offerLoginArgs, offerTargets } from '../../utils/hrOffer'
import { shortenUrl, openWhatsApp } from '../../utils/whatsapp'
import { openExternalUrl } from '../../utils/openExternal'
import { youtubeId } from '../../utils/youtube'
import { istTodayISO } from '../../utils/istDate'
import { useSave, must, Footer, rejectPatch } from './CandidateSheets'
import { loadHireJobs, hireKey, jobsDone } from '../../utils/hrHireJobs'
import { workRpc } from '../../utils/workFinish'

const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')
const dmy = (d) => d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'not set'
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const first = (name) => (name || '').trim().split(/\s+/)[0] || 'the candidate'
const last4 = (v) => String(v || '').replace(/\s/g, '').slice(-4)
const TRAVEL = [['allow_ta', 'Travel (km)'], ['allow_da', 'Daily allowance'], ['allow_hotel', 'Hotel'], ['allow_other', 'Other']]
const payText = (o) => Number(o.fixed_salary_monthly) > 0 ? `${rupees(o.fixed_salary_monthly)} a month` : 'Commission only'
const travelText = (o) => TRAVEL.filter(([k]) => o[k]).map(([, l]) => l).join(', ') || 'None'
const LIVE = ['draft', 'pending_approval', 'approved', 'sent', 'filled']

// Next 2 Mondays and the 1st of the next 2 months (design jd chips), plus the saved date.
function joinChoices(today, cur) {
  let d = addDays(today, 1)
  while (new Date(d + 'T00:00:00Z').getUTCDay() !== 1) d = addDays(d, 1)
  const [y, m] = today.split('-').map(Number)
  const firstOf = (n) => { const t = y * 12 + (m - 1) + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}-01` }
  return [...new Set([d, addDays(d, 7), firstOf(1), firstOf(2), ...(cur ? [cur] : [])])].sort()
}

// The person the offer is for: full offer row (PII included) + the manager's name.
function useFullOffer(id) {
  const { fetchOfferById } = useOffers()
  const [st, setSt] = useState({ offer: null, err: null, mgr: '' })
  const load = async () => {
    const { data, error } = await fetchOfferById(id)
    if (error) return setSt(s => ({ ...s, err: error }))
    const { data: m } = data.manager_id ? await supabase.from('users').select('name').eq('id', data.manager_id).maybeSingle() : { data: null }
    setSt({ offer: data, err: null, mgr: m?.name || 'No one picked' })
  }
  useEffect(() => { load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...st, reload: load }
}

function Loading({ err, onRetry, text }) {
  return err
    ? <><p className="err" role="alert">Could not load the offer. {err.message}</p><button type="button" className="btn o" onClick={onRetry}>Retry</button></>
    : <>{text && <p className="gd" role="status">{text}</p>}<div className="skel" style={{ height: 60, marginBottom: 12 }} /><div className="skel" style={{ height: 160 }} /></>
}

async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); toastSuccess(`${what} copied`) } catch { window.prompt('Copy this:', text) }
}

// HS7 Offer / Fix offer. Same hr_offers insert/update as SendOfferModal.handleCreate; goes to the owner first.
export function OfferSheet({ r, onClose, onSaved, onCancelOffer }) {
  const { fetchOfferById, createOffer, updateOffer } = useOffers()
  const fixing = r.offer?.status === 'draft' ? r.offer : null
  const [ref, setRef] = useState(null) // { desigs, heads, offer }
  const [loadErr, setLoadErr] = useState(null)
  const [f, setF] = useState(null)
  const [zeroOk, setZeroOk] = useState(false)
  const [incOpen, setIncOpen] = useState(false)
  const s = useSave()
  const today = istTodayISO()
  const isHR = useAuthStore(st => st.profile?.role) === 'hr'

  const roleBits = (d) => { // Phase 618/676: the role's defaults, as SendOfferModal.pickDesignation
    const k = designationTargetKind(d), scored = k === 'telecaller' || k === 'sales'
    return {
      allow_ta: !!d.default_allow_ta, allow_da: !!d.default_allow_da, allow_hotel: !!d.default_allow_hotel, allow_other: d.default_allow_other !== false,
      target: k === 'telecaller' ? String(d.default_min_calls || 50) : k === 'sales' ? '5' : '',
      min_quotes: scored ? (d.default_min_quotes || 0) : 0, min_followups: scored ? (d.default_min_followups || 0) : 0,
    }
  }
  async function load() {
    setLoadErr(null)
    const [dr, hr, or] = await Promise.all([
      supabase.from('designations').select('id, name, auth_role, team_role, has_incentive, default_allow_ta, default_allow_da, default_allow_hotel, default_allow_other, default_min_calls, default_min_quotes, default_min_followups').eq('is_active', true).order('display_order'),
      supabase.from('users').select('id, name').in('team_role', ['sales_manager', 'admin', 'government_partner']).eq('is_active', true).order('name'),
      fixing ? fetchOfferById(fixing.id) : Promise.resolve({ data: null }),
    ])
    const e = dr.error || hr.error || or.error
    if (e) return setLoadErr(e)
    const desigs = dr.data.filter(d => !['admin', 'co_owner'].includes(d.auth_role)) // Phase 677: no owner logins from HR
    const o = or.data
    const pct = (v, dflt) => String(+((Number(v ?? dflt) || 0) * 100).toFixed(4))
    const inc = { mult: String(o ? Number(o.incentive_sales_multiplier ?? 5) || 5 : 5), nc: pct(o?.incentive_new_client_rate, 0.05), rr: pct(o?.incentive_renewal_rate, 0.02), flat: String(o ? Number(o.incentive_flat_bonus ?? 10000) : 10000) }
    const d = desigs.find(x => x.name === (o ? (o.designation_name || o.position) : r.c.role_applied)) || desigs.find(x => x.name.toLowerCase() === (r.c.role_applied || '').trim().toLowerCase()) || null
    setRef({ desigs, heads: hr.data, offer: o, inc })
    setF(o ? {
      desig: d?.id || '', salary: String(o.fixed_salary_monthly ?? ''), join: o.joining_date || '', email: o.candidate_email || '',
      mgr: o.manager_id || '', seg: o.segment_access || 'PRIVATE',
      allow_ta: !!o.allow_ta, allow_da: !!o.allow_da, allow_hotel: !!o.allow_hotel, allow_other: o.allow_other !== false,
      target: String(Number(o.min_calls) || Number(o.min_meetings) || ''), min_quotes: Number(o.min_quotes) || 0, min_followups: Number(o.min_followups) || 0, ...inc,
    } : { ...inc, desig: d?.id || '', salary: '', join: '', email: '', mgr: '', seg: 'PRIVATE', ...(d ? roleBits(d) : { allow_ta: false, allow_da: false, allow_hotel: false, allow_other: true, target: '', min_quotes: 0, min_followups: 0 }) })
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const d = ref?.desigs.find(x => x.id === f?.desig) || null
  const kind = designationTargetKind(d)
  const hasInc = d ? !!d.has_incentive : true
  const set = (k, v) => { setF(x => ({ ...x, [k]: v })); s.setErr('') }
  const pick = (id) => { const nd = ref.desigs.find(x => x.id === id); setF(x => ({ ...x, desig: id, ...(nd ? roleBits(nd) : {}) })); s.setErr('') }

  const save = () => s.run(async () => {
    if (!d) throw 'Pick the role.'
    const sal = String(f.salary).replace(/[^\d.]/g, '')
    if (sal === '' || Number.isNaN(Number(sal))) throw 'Type the salary.'
    if (Number(sal) === 0 && !hasInc) throw 'Salary cannot be 0 for this role.'
    if (Number(sal) === 0 && !zeroOk) { setZeroOk(true); throw 'Salary 0 means commission only. Tap Send to owner again if that is right.' }
    if (!f.join) throw 'Pick the joining date.'
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) throw 'Check the email address.'
    if ((kind === 'telecaller' || kind === 'sales') && !(Number(f.target) > 0)) throw 'Type the daily target.'
    const o = ref.offer
    // incentive terms: start as the saved offer's (else the standard plan); "Change" lets HR edit them
    const num = (v) => Number(String(v).replace(/[^\d.]/g, ''))
    if (hasInc && !(num(f.mult) > 0)) throw 'Incentive: sales target times salary must be more than 0.'
    if (hasInc && [f.nc, f.rr, f.flat].some(v => String(v).trim() === '' || Number.isNaN(num(v)))) throw 'Incentive: fill every number (0 is fine).'
    // untouched box = the stored value exactly (the owner-approval guard compares terms); typed % rounded so 0.35 stays 0.0035
    const rate = (k, col, dflt) => f[k] === ref.inc[k] ? (o ? Number(o[col] ?? dflt) : dflt) : +(num(f[k]) / 100).toFixed(6)
    const payload = {
      candidate_name: r.c.name.trim(), candidate_email: f.email.trim().toLowerCase(),
      position: d.name, territory: o?.territory || null, joining_date: f.join, fixed_salary_monthly: Number(sal),
      incentive_sales_multiplier: hasInc ? num(f.mult) : 0,
      incentive_new_client_rate: hasInc ? rate('nc', 'incentive_new_client_rate', 0.05) : 0,
      incentive_renewal_rate: hasInc ? rate('rr', 'incentive_renewal_rate', 0.02) : 0,
      incentive_flat_bonus: hasInc ? num(f.flat) : 0,
      incentive_text: null, place: o?.place || 'Vadodara',
      designation_auth_role: d.auth_role ?? null, designation_team_role: d.team_role ?? null, designation_has_incentive: d.has_incentive ?? null, designation_name: d.name,
      manager_id: f.mgr || null, segment_access: f.seg,
      allow_ta: !!f.allow_ta, allow_da: !!f.allow_da, allow_hotel: !!f.allow_hotel, allow_other: !!f.allow_other,
      min_calls: kind === 'telecaller' ? Number(f.target) : 0, min_meetings: kind === 'sales' ? Number(f.target) : 0,
      min_quotes: Number(f.min_quotes) || 0, min_followups: Number(f.min_followups) || 0,
      candidate_id: r.c.id,
    }
    const res = o ? await updateOffer(o.id, { ...payload, status: 'pending_approval' }) : await createOffer(payload)
    must(res)
    toastSuccess(res.data.status === 'approved' ? 'Saved and approved · send the link next' : 'Sent to the owner · you get a message when he answers')
    onSaved()
  })

  const mgrName = ref?.heads.find(h => h.id === f?.mgr)?.name
  const summary = [mgrName ? `Reports to ${mgrName}` : 'No manager picked', kind === 'telecaller' ? `${f?.target || 0} calls a day` : kind === 'sales' ? `${f?.target || 0} meetings a day` : null, `travel: ${f ? travelText(f).toLowerCase() : ''}`].filter(Boolean).join(' · ')
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={(fixing ? 'Fix offer · ' : 'Offer · ') + r.c.name}
      footer={<>
        {fixing && <button type="button" className="btn o" disabled={s.busy} onClick={() => onCancelOffer(r)}>Cancel offer</button>}
        <Footer busy={s.busy} onCancel={onClose} onSave={save} label="Send to owner" />
      </>}>
      {!f ? <Loading err={loadErr} onRetry={load} /> : <>
        {fixing?.approval_note && <div className="rule" style={{ marginTop: 0 }}><AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--rose-t)' }} /><div><b>Owner's note.</b> {fixing.approval_note}</div></div>}
        <label className="lbl" htmlFor="of-role" style={{ display: 'block' }}>Role</label>
        <select id="of-role" className="fld" value={f.desig} onChange={e => pick(e.target.value)}>
          <option value="">Pick the role</option>
          {ref.desigs.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
        </select>
        <label className="lbl" htmlFor="of-sal" style={{ display: 'block' }}>Fixed salary each month</label>
        <input id="of-sal" className="fld" inputMode="numeric" placeholder="₹" value={f.salary} onChange={e => { set('salary', e.target.value); setZeroOk(false) }} />
        <div className="lbl">Joining date</div>
        <div className="chips" role="group" aria-label="Joining date">
          {joinChoices(today, f.join).map(x => <button key={x} type="button" className={'chip' + (f.join === x ? ' on' : '')} aria-pressed={f.join === x} onClick={() => set('join', x)}>{dmy(x)}</button>)}
        </div>
        <DateField className="fld" aria-label="Other joining date" value={f.join} onChange={e => set('join', e.target.value)} />
        <label className="lbl" htmlFor="of-mail" style={{ display: 'block' }}>Email for the offer letter</label>
        <input id="of-mail" className="fld" inputMode="email" placeholder="name@gmail.com" value={f.email} onChange={e => set('email', e.target.value)} />
        <details className="dt">
          <summary><span><b>Login details</b> · not shown on the letter<small>{summary}</small></span><span className="link">Change</span></summary>
          <div className="lbl" style={{ marginTop: 8 }}>Reports to</div>
          <div className="chips" role="group" aria-label="Reports to">
            {ref.heads.map(h => <button key={h.id} type="button" className={'chip' + (f.mgr === h.id ? ' on' : '')} aria-pressed={f.mgr === h.id} onClick={() => set('mgr', f.mgr === h.id ? '' : h.id)}>{h.name}</button>)}
          </div>
          {(kind === 'telecaller' || kind === 'sales') && <>
            <div className="lbl">Works on</div>
            <div className="chips" role="group" aria-label="Works on">
              {[['PRIVATE', 'Private'], ['GOVERNMENT', 'Government']].map(([v, l]) => <button key={v} type="button" className={'chip' + (f.seg === v ? ' on' : '')} aria-pressed={f.seg === v} onClick={() => set('seg', v)}>{l}</button>)}
            </div>
            <label className="lbl" htmlFor="of-tv" style={{ display: 'block' }}>{kind === 'telecaller' ? 'Calls a day' : 'Meetings a day'} · daily target</label>
            <input id="of-tv" className="fld" inputMode="numeric" value={f.target} onChange={e => set('target', e.target.value.replace(/\D/g, ''))} />
          </>}
          {hasInc && <><div className="lbl">Incentive</div>
            <p style={{ fontSize: 14 }}>{f.mult === '5' && f.nc === '5' && f.rr === '2' && f.flat === '10000' ? 'Standard plan' : 'Own plan'} · monthly sales target is {f.mult || 0} times the salary. {!incOpen && <button type="button" className="link" style={{ minHeight: 44 }} onClick={() => setIncOpen(true)}>Change</button>}</p>
            {incOpen && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              {[['mult', 'Sales target (times salary)'], ['nc', 'New client sales (%)'], ['rr', 'Renewals (%)'], ['flat', 'Bonus above target (₹)']].map(([k, l]) => <label key={k} className="lbl" style={{ display: 'block', margin: 0 }}>{l}
                <input className="fld" inputMode="decimal" value={f[k]} onChange={e => set(k, e.target.value)} /></label>)}
            </div>}</>}
          <div className="lbl">Travel money allowed</div>
          <div className="chips" role="group" aria-label="Travel money allowed">
            {TRAVEL.map(([k, l]) => <button key={k} type="button" className={'chip' + (f[k] ? ' on' : '')} aria-pressed={!!f[k]} onClick={() => set(k, !f[k])}>{l}</button>)}
          </div>
          <p className="note">Off means ₹0 for that part, even if the phone records the km.</p>
        </details>
        <p className="note">Place of work: Vadodara. Probation: 6 months. {isHR || fixing ? 'The offer goes to the owner first. The candidate gets the link only after he says yes.' : 'You are the owner, so your offer is approved when you save it.'}</p>
      </>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS8 Owner's screen: what the owner sees for this offer. Read-only; the owner answers on his side.
export function OwnerSheet({ r, onClose, onCancelOffer }) {
  const navigate = useNavigate()
  const { offer: o, err, mgr, reload } = useFullOffer(r.offer.id)
  const isAdmin = useAuthStore(st => st.profile?.role) === 'admin'
  const k = designationTargetKind({ auth_role: o?.designation_auth_role, team_role: o?.designation_team_role })
  return (
    <HrSheet open onClose={onClose} title={"Owner's screen · " + r.c.name}
      footer={<>
        <button type="button" className="btn o" onClick={() => onCancelOffer(r)}>Cancel offer</button>
        {isAdmin
          ? <button type="button" className="btn y" style={{ flex: 1 }} onClick={() => navigate('/hr/offers?offer=' + r.offer.id)}><Check size={16} strokeWidth={1.6} />Open to approve</button>
          : <button type="button" className="btn o" style={{ flex: 1 }} onClick={onClose}>Close</button>}
      </>}>
      {!o ? <Loading err={err} onRetry={reload} /> : <>
        <p className="note" style={{ marginTop: 0 }}>This is what the owner sees. He got a message when you sent the offer. You get one when he answers.</p>
        <div className="tl">
          <div><span>Role</span><b>{o.designation_name || o.position}</b></div>
          <div><span>Joins</span><b>{dmy(o.joining_date)} · {o.place || 'Vadodara'}</b></div>
          <div><span>Reports to</span><b>{mgr} · {o.segment_access === 'GOVERNMENT' ? 'Government' : 'Private'}</b></div>
          {k === 'telecaller' && <div><span>Calls a day</span><b>{o.min_calls}</b></div>}
          {k === 'sales' && <div><span>Meetings a day</span><b>{o.min_meetings}</b></div>}
          <div><span>Travel money</span><b>{travelText(o)}</b></div>
          {o.designation_has_incentive !== false && <div><span>Incentive</span><b>Standard plan</b></div>}
          <div><span>Fixed salary</span><b className="num">{payText(o)}</b></div>
        </div>
        <div className="rule"><Clock size={18} strokeWidth={1.6} /><div><b>Waiting for the owner.</b> He can approve, change the salary, or send it back to you with a note.</div></div>
      </>}
    </HrSheet>
  )
}

// HS9 Send link (owner said yes) / Offer link (sent, waiting). Same link + text as OfferDetailModal.
export function LinkSheet({ r, onClose, onSaved, onCancelOffer, onMakeLogin }) {
  const { markSent } = useOffers()
  const { offer: o, err, reload } = useFullOffer(r.offer.id)
  const [peek, setPeek] = useState(false)
  const [mail, setMail] = useState(false)
  const s = useSave()
  const fn = first(r.c.name)
  const waiting = ['sent', 'filled'].includes(r.offer.status)
  const url = o ? buildOfferUrl(o.invite_token) : ''
  const sentNow = async () => { if (o.status === 'approved') must(await markSent(o.id)) }
  const whatsapp = () => s.run(async () => {
    const link = await shortenUrl(url)
    openWhatsApp(r.c.phone || o.mobile || '', offerWhatsAppText(o, link))
    await sentNow()
    toastSuccess(waiting ? `Reminder opened in WhatsApp for ${fn}` : `Sent · now waiting for ${fn}`)
    onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={(waiting ? 'Offer link · ' : 'Send offer link · ') + r.c.name}
      footer={<>
        <button type="button" className="btn o" disabled={s.busy} onClick={onClose}>{waiting ? 'Close' : 'Later'}</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy || !o} onClick={whatsapp}>{waiting ? <Bell size={16} strokeWidth={1.6} /> : <Send size={16} strokeWidth={1.6} />}{s.busy ? 'Opening…' : waiting ? 'Remind on WhatsApp' : 'Send on WhatsApp'}</button>
      </>}>
      {!o ? <Loading err={err} onRetry={reload} /> : <>
        <p className="gd">{payText(o)} · joins {dmy(o.joining_date)} · {waiting ? (o.status === 'filled' ? 'details being filled' : 'link sent') : 'owner said yes'}</p>
        {waiting
          ? <div className="rule"><Clock size={18} strokeWidth={1.6} /><div><b>Waiting for {fn}.</b> {fn} has to fill details, add PAN and Aadhaar photos, and accept. The link works until you cancel the offer.</div></div>
          : <>
            <div className="rule"><FileText size={18} strokeWidth={1.6} /><div><b>What {fn} does with the link.</b> Reads the offer, fills bank and ID details, and accepts. You type nothing.</div></div>
            <div className="rule"><Send size={18} strokeWidth={1.6} /><div>WhatsApp opens on {fn}'s number{r.c.phone ? `, ${r.c.phone},` : ''} with the message ready.</div></div>
          </>}
        <div className="chips" style={{ marginTop: 12 }}>
          <button type="button" className="chip" onClick={() => copyText(url, 'Link')}><Copy size={18} strokeWidth={1.6} />Copy link</button>
          <button type="button" className="chip" onClick={() => setMail(true)}><Mail size={18} strokeWidth={1.6} />Send by email</button>
          <button type="button" className={'chip' + (peek ? ' on' : '')} aria-pressed={peek} onClick={() => setPeek(!peek)}><User size={18} strokeWidth={1.6} />See {fn}'s page</button>
          {onMakeLogin && <button type="button" className="chip" onClick={onMakeLogin}><UserPlus size={18} strokeWidth={1.6} />Make login now, skip the link</button>}
          <button type="button" className="chip" onClick={() => onCancelOffer(r)}><X size={18} strokeWidth={1.6} />Cancel offer</button>
        </div>
        {peek && <>
          <p className="note">This is the page {fn} opens from the link. No login needed. Do not fill it here.</p>
          <iframe title={`${fn}'s offer page`} src={url} style={{ width: '100%', height: 560, border: '1px solid var(--line)', borderRadius: 14, marginTop: 8, background: '#fff' }} />
        </>}
        <SendEmailModal open={mail} onClose={() => setMail(false)} kind="offer" title="Send the offer link"
          defaultTo={o.candidate_email || ''} defaultSubject="Your offer from Untitled Advertising" defaultBody={offerWhatsAppText(o, url).replace(/\*/g, '')} relatedId={o.id}
          onSent={async () => { setMail(false); try { await sentNow(); onSaved() } catch (e) { toastError(e, 'Email sent, but the offer was not marked as sent.') } }} />
      </>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS10 Cancel offer: the link stops at once, the person moves to Not selected (can be brought back).
export function CancelOfferSheet({ r, onClose, onSaved }) {
  const { cancelOffer } = useOffers()
  const [more, setMore] = useState('')
  const s = useSave()
  const save = () => s.run(async () => {
    if (!LIVE.includes(r.offer.status)) throw 'This offer can no longer be cancelled here.'
    must(await cancelOffer(r.offer.id)) // offer first: a retry after a failed candidate save just repeats it
    must(await supabase.from('hr_candidates').update(rejectPatch('Offer cancelled', more)).eq('id', r.c.id))
    toastSuccess('Offer cancelled · moved to Not selected'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={`Cancel offer · ${r.c.name}?`}
      footer={<>
        <button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Keep the offer</button>
        <button type="button" className="btn r" style={{ flex: 1 }} disabled={s.busy} onClick={save}>{s.busy ? 'Saving…' : 'Cancel offer'}</button>
      </>}>
      <p className="gd">{r.sub}</p>
      <div className="rule"><AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--rose-t)' }} /><div>The offer link stops working at once. {r.c.name} moves to Not selected. You can bring the person back and make a new offer.</div></div>
      <label className="lbl" htmlFor="co-why" style={{ display: 'block' }}>Why (optional)</label>
      <textarea id="co-why" className="fld ta" value={more} onChange={e => setMore(e.target.value)} placeholder="Example: asked for more salary after the offer" />
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// ---- Make login: copy of OfferDetailModal helpers + handleConvert. Keep identical until switch day. ----
function genPassword() {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const buf = new Uint32Array(8)
  crypto.getRandomValues(buf)
  return Array.from(buf, n => chars[n % chars.length]).join('')
}
function incentiveText(o, hasIncentive) {
  if (hasIncentive === false) return ''
  const mult = Number(o.incentive_sales_multiplier) || 5
  const nc = +(((Number(o.incentive_new_client_rate) || 0.05) * 100).toFixed(2))
  const rr = +(((Number(o.incentive_renewal_rate) || 0.02) * 100).toFixed(2))
  const flat = Number(o.incentive_flat_bonus) || 0
  return `${mult}x salary target - ${nc}% on new-client revenue - ${rr}% on renewals` + (flat > 0 ? ` - flat bonus Rs ${flat.toLocaleString('en-IN')} above target` : '')
}
function loginMessage(d) {
  return [
    `Hi ${first(d.name)},`, '', 'Welcome to Untitled Advertising! Your login is ready.', '',
    `App: ${d.appUrl}`, `Email: ${d.email}`,
    d.reused ? 'Password: use your existing password' : `Password: ${d.password}`,
    d.designation ? `Role: ${d.designation}` : null,
    d.salary > 0 ? `Fixed salary: Rs ${d.salary.toLocaleString('en-IN')} per month` : 'Pay: commission only',
    d.incentive ? `Incentive: ${d.incentive}` : null,
    '', 'Please sign in and keep this message safe.',
  ].filter(l => l !== null).join('\n')
}
export async function viewCard(path) {
  const { data, error } = await supabase.storage.from('hr-offer-pii').createSignedUrl(path, 600)
  if (error || !data?.signedUrl) return toastError(error, 'Could not open the card.')
  openExternalUrl(data.signedUrl)
}

// Returns the done-message data. Throws a plain string for a question, an Error for a failed save (safe to retry).
async function convertOffer(offer, password, reused, updateOffer) {
  const email = (offer.candidate_email || '').trim().toLowerCase()
  const name = offer.full_legal_name || offer.candidate_name
  const hasIncentive = offer.designation_has_incentive
  const desigName = offer.designation_name || null
  const { data: created, error: rpcErr } = await supabase.rpc('admin_create_user', {
    p_email: email, p_password: password, p_name: name,
    p_role: offer.designation_auth_role || 'sales', p_team_role: offer.designation_team_role || 'sales',
    p_designation: desigName || offer.position || null, p_signature_mobile: offer.mobile || null,
    p_city: offer.city || 'Vadodara', ...offerLoginArgs(offer),
  })
  if (rpcErr) throw rpcErr
  const userId = created?.id
  if (!userId) throw new Error('User creation failed, no user id returned')

  const salaryNum = Number(offer.fixed_salary_monthly) || 0
  const { data: existingProf, error: exErr } = await supabase.from('staff_incentive_profiles').select('id, monthly_salary').eq('user_id', userId).maybeSingle()
  if (exErr) throw new Error('Login made, but the salary profile did not save: ' + exErr.message)
  if (!(existingProf && Number(existingProf.monthly_salary) > 0)) {
    const inc = hasIncentive !== false
    const payload = {
      user_id: userId, monthly_salary: salaryNum, join_date: offer.joining_date || istTodayISO(), is_active: true,
      sales_multiplier: inc ? Number(offer.incentive_sales_multiplier) || 5 : 0,
      new_client_rate: inc ? Number(offer.incentive_new_client_rate) || 0.05 : 0,
      renewal_rate: inc ? Number(offer.incentive_renewal_rate) || 0.02 : 0,
      flat_bonus: inc ? Number(offer.incentive_flat_bonus) || 0 : 0,
    }
    const { error: profErr } = await supabase.from('staff_incentive_profiles').upsert([payload], { onConflict: 'user_id' })
    if (profErr) throw new Error('Login made, but the salary profile did not save: ' + profErr.message)
  }
  await startWork(offer, userId)
  if (offer.candidate_id) {
    const { error: cErr } = await supabase.from('hr_candidates').update({ converted_user_id: userId, stage: 'hired' }).eq('id', offer.candidate_id)
    if (cErr) toastError(cErr, 'Login made, but the candidate card was not updated.')
  }
  const { error: linkErr } = await updateOffer(offer.id, { converted_user_id: userId, converted_at: new Date().toISOString(), status: 'converted_to_user' })
  if (linkErr) throw new Error('Login made, but linking it to the offer failed: ' + linkErr.message)
  return { name, email, password, reused, appUrl: window.location.origin, designation: desigName || offer.position || '', salary: salaryNum, incentive: incentiveText(offer, hasIncentive), phone: offer.mobile }
}

// daily targets + training: the same after a new login or an old login switched back on
async function startWork(offer, userId) {
  const targets = offerTargets(offer)
  if (targets) {
    const { data: activeT } = await supabase.from('daily_targets').select('id').eq('user_id', userId).is('effective_to', null).limit(1)
    if (!activeT?.length) {
      const { error: tErr } = await supabase.from('daily_targets').insert([{ user_id: userId, ...targets, effective_from: offer.joining_date || istTodayISO() }])
      if (tErr) toastError(tErr, 'Login made, but daily targets were not saved - set them on the profile.')
    }
  }
  const { error: obErr } = await supabase.rpc('create_onboarding_run', { p_user_id: userId })
  if (obErr) toastError(obErr, 'Login made, but training did not start - start it from Onboarding.')
}

// Phase 898: a returning person gets their old switched-off login back (hr_link_old_login switches it on and
// copies role, pay, manager, travel and joining date from the offer, links offer + candidate). Password unchanged.
async function linkOldLogin(offer, user) {
  const { data, error } = await supabase.rpc('hr_link_old_login', { p_offer_id: offer.id, p_user_id: user.id })
  if (error) throw error
  await startWork(offer, user.id)
  const salary = Number(offer.fixed_salary_monthly) || 0
  return { name: offer.full_legal_name || offer.candidate_name, email: data?.email || user.email, reused: true, old: true, appUrl: window.location.origin,
    designation: offer.designation_name || offer.position || '', salary, incentive: incentiveText(offer, offer.designation_has_incentive), phone: offer.mobile }
}
const last10 = (v) => String(v || '').replace(/\D/g, '').slice(-10)

// HS11 Make login: papers the candidate filled, temporary password, then the login is sent.
// direct: the owner approved the offer but the candidate link is skipped; no ID, bank or address details are collected.
export function LoginSheet({ r, onClose, onSaved, direct = false }) {
  const { updateOffer, fetchOfferById } = useOffers()
  const { offer: o, err, reload } = useFullOffer(r.offer.id)
  const isHR = useAuthStore(st => st.profile?.role) === 'hr'
  const pwKey = 'offerConvertPw:' + r.offer.id // same key as OfferDetailModal: a half-done login keeps its password
  const savedPw = (() => { try { return sessionStorage.getItem(pwKey) } catch { return null } })()
  const [pw, setPw] = useState(() => savedPw || genPassword())
  const [locked, setLocked] = useState(!!savedPw)
  const [existing, setExisting] = useState(null) // null = checking, false = new email, true = email has a login
  const [done, setDone] = useState(null)
  const [mail, setMail] = useState(false)
  const [olds, setOlds] = useState(null) // null = list closed, [] = switched-off logins
  const [pick, setPick] = useState(null) // the old login chosen, shown side by side before saving
  const s = useSave()
  const fn = first(r.c.name)
  const ready = (x) => x.status === 'accepted' || (direct && ['approved', 'sent', 'filled'].includes(x.status) && !!x.approved_at)
  const openOlds = async () => {
    const { data, error } = await supabase.from('users').select('id, name, email, whatsapp_number, designation, role')
      .eq('is_active', false).not('role', 'in', '(admin,co_owner,agency)').order('name')
    if (error) return toastError(error, 'Could not load old logins.')
    const mob = last10(o?.mobile || r.c.phone)
    setOlds([...data].sort((a, b) => (last10(b.whatsapp_number) === mob) - (last10(a.whatsapp_number) === mob)))
  }
  const saveOld = () => s.run(async () => {
    const { data: fresh, error } = await fetchOfferById(o.id)
    if (error) throw error
    if (fresh.converted_user_id && fresh.converted_user_id !== pick.id) throw 'This offer already has a login.'
    if (!fresh.converted_user_id && !ready(fresh)) throw 'The candidate has not accepted the offer yet.'
    setDone(await linkOldLogin(fresh, pick))
  })
  useEffect(() => {
    if (!o) return
    if (savedPw) return setExisting(false)
    setExisting(null)
    supabase.from('users').select('id').eq('email', (o.candidate_email || '').trim().toLowerCase()).limit(1)
      .then(({ data, error }) => setExisting(!error && !!data?.length))
  }, [o]) // eslint-disable-line react-hooks/exhaustive-deps

  const make = () => s.run(async () => {
    if (pw.trim().length < 6) throw 'Password needs 6 letters or more.'
    if (existing === null) throw 'Still checking the email. Tap again in a second.'
    if (existing && isHR) throw 'This email already belongs to a staff member. Use the new person\'s own email (Fix the offer), or ask the owner.'
    const { data: fresh, error } = await fetchOfferById(o.id) // refuse a second login for the same offer
    if (error) throw error
    const keptPw = (() => { try { return sessionStorage.getItem(pwKey) } catch { return null } })()
    const linked = fresh.converted_user_id || fresh.status === 'converted_to_user'
    // linked but this phone still holds the password: the last try finished but its answer was lost; rerun (every step is safe twice) to show the message
    if (linked && !keptPw) { toastSuccess('Login is already made'); return onSaved() }
    if (!linked && !ready(fresh)) throw direct ? 'The owner has not approved this offer yet.' : 'The candidate has not accepted the offer yet.'
    // the first try's password is the only one that works if that try made the login (admin_create_user never resets it)
    const usePw = keptPw || pw.trim()
    try { sessionStorage.setItem(pwKey, usePw) } catch { /* ignore */ }
    setPw(usePw); setLocked(true)
    setDone(await convertOffer({ ...fresh, mobile: fresh.mobile || last10(r.c.phone) || null }, usePw, !!existing, updateOffer)) // a failure keeps the password for the retry
    try { sessionStorage.removeItem(pwKey) } catch { /* ignore */ }
  })

  if (done) {
    const msg = loginMessage(done)
    return (
      <HrSheet open onClose={onSaved} title={'Login made · ' + r.c.name}
        footer={<>
          <button type="button" className="btn o" onClick={onSaved}>Later</button>
          <button type="button" className="btn y" style={{ flex: 1 }} onClick={() => { openWhatsApp(r.c.phone || done.phone || '', msg); onSaved() }}><Send size={16} strokeWidth={1.6} />Send on WhatsApp</button>
        </>}>
        <div className="rule" style={{ marginTop: 0 }}><Check size={18} strokeWidth={1.6} /><div><b>Login is ready.</b> Now send it to {fn}. {done.old ? 'Merged with the old login, so the old email and password stay.' : done.reused ? 'This email had a login already, so the old password stays.' : 'The password is shown only this once.'}</div></div>
        <div className="lbl">Message</div>
        <div className="msgb" style={{ whiteSpace: 'pre-line' }}>{msg}</div>
        <div className="chips" style={{ marginTop: 12 }}>
          <button type="button" className="chip" onClick={() => setMail(true)}><Mail size={18} strokeWidth={1.6} />Send by email</button>
          <button type="button" className="chip" onClick={() => copyText(msg, 'Message')}><Copy size={18} strokeWidth={1.6} />Copy</button>
        </div>
        <SendEmailModal open={mail} onClose={() => setMail(false)} kind="offer" title="Send login details"
          defaultTo={done.email} defaultSubject="Your Untitled Advertising login" defaultBody={msg} onSent={() => setMail(false)} />
      </HrSheet>
    )
  }
  const row = (label, value, path) => <div><span>{label}</span><b>{value || 'Not filled'}</b>{path && <button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={() => viewCard(path)}>See card</button>}</div>
  if (pick) {
    const same = last10(pick.whatsapp_number) && last10(pick.whatsapp_number) === last10(o?.mobile || r.c.phone)
    return (
      <HrSheet open onClose={() => !s.busy && onClose()} title={'Merge with old login · ' + r.c.name}
        footer={<>
          <button type="button" className="btn o" disabled={s.busy} onClick={() => { setPick(null); s.setErr('') }}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>
          <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={saveOld}><History size={16} strokeWidth={1.6} />{s.busy ? 'Merging…' : 'Merge'}</button>
        </>}>
        <div className="lbl" style={{ marginTop: 0 }}>Old login</div>
        <div className="tl">
          <div><span>Name</span><b>{pick.name}</b></div>
          <div><span>Was</span><b>{pick.designation || pick.role}</b></div>
          <div><span>Login email</span><b>{pick.email}</b></div>
          <div><span>Phone</span><b>{pick.whatsapp_number || 'Not saved'}</b></div>
        </div>
        <div className="lbl">This offer</div>
        <div className="tl">
          <div><span>Name</span><b>{o.full_legal_name || o.candidate_name}</b></div>
          <div><span>Role and pay</span><b>{o.designation_name || o.position} · {payText(o)}</b></div>
          <div><span>Joins</span><b>{dmy(o.joining_date)}</b></div>
          <div><span>Mobile</span><b>{o.mobile || r.c.phone || 'Not filled'}</b></div>
        </div>
        <div className="rule">{same ? <Check size={18} strokeWidth={1.6} /> : <AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--amber-t)' }} />}<div>{same ? 'Same mobile number. ' : <><b>The mobile numbers are different.</b> Check this is the same person. </>}
          The login is switched on with the role, pay, manager, travel and joining date of this offer. {fn} signs in with the old email and old password; old leads, pay and attendance stay with them.</div></div>
        <p className="err" role="alert">{s.err}</p>
      </HrSheet>
    )
  }
  if (olds) return (
    <HrSheet open onClose={onClose} title="Pick the old login to merge with"
      footer={<button type="button" className="btn o" style={{ flex: 1 }} onClick={() => setOlds(null)}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>}>
      <p className="note" style={{ marginTop: 0 }}>Logins that are switched off. Same mobile number shows first.</p>
      {olds.length ? <div className="box" style={{ padding: 0 }}>{olds.map((u, i) => {
        const same = last10(u.whatsapp_number) && last10(u.whatsapp_number) === last10(o?.mobile || r.c.phone)
        return <button key={u.id} type="button" className="row" style={{ '--i': i, width: '100%', textAlign: 'left', background: 'none', border: 0, borderTop: i ? '1px solid var(--line)' : 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }} onClick={() => setPick(u)}>
          <span className="tx"><b><Face id={u.id} name={u.name} size={24} />{u.name}</b><span>{[u.designation || u.role, u.whatsapp_number, same && 'same mobile'].filter(Boolean).join(' · ')}</span></span>
        </button>
      })}</div> : <p className="note">No switched-off logins.</p>}
    </HrSheet>
  )
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Make login · ' + r.c.name}
      footer={<>
        <button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy || !o} onClick={make}><UserPlus size={16} strokeWidth={1.6} />{s.busy ? 'Making login…' : 'Make login'}</button>
      </>}>
      {!o ? <Loading err={err} onRetry={reload} /> : <>
        {direct ? <div className="rule" style={{ marginTop: 0 }}><AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--amber-t)' }} /><div><b>Link skipped.</b> {fn}'s address, PAN, Aadhaar and bank details are not collected. Add them in People later.</div></div> : <>
        <div className="lbl" style={{ marginTop: 0 }}>What {fn} filled in the offer link</div>
        <div className="tl">
          {row("Father's name, birth date", [o.fathers_name, o.dob && dmy(o.dob) + ' ' + String(o.dob).slice(0, 4)].filter(Boolean).join(' · '))}
          {row('Address', [o.address_line1, o.address_line2, o.city, o.pincode].filter(Boolean).join(', '))}
          {row('PAN', o.pan_number, o.pan_card_path)}
          {row('Aadhaar', o.aadhaar_number && 'XXXX XXXX ' + last4(o.aadhaar_number), o.aadhaar_card_path)}
          {row('Bank', o.bank_name && `${o.bank_name} · account ending ${last4(o.bank_account_number)}${o.bank_ifsc ? ' · ' + o.bank_ifsc : ''}`)}
          {row('Emergency contact', o.emergency_contact_name && [o.emergency_contact_rel, o.emergency_contact_name, o.emergency_contact_phone].filter(Boolean).join(' · '))}
        </div>
        </>}
        <div className="lbl">Login</div>
        <div className="tl">
          <div><span>Role and pay</span><b>{o.designation_name || o.position} · {payText(o)}</b></div>
          <div><span>Joins</span><b>{dmy(o.joining_date)} · {o.place || 'Vadodara'}</b></div>
          <div><span>Login email</span><b>{o.candidate_email}</b></div>
          <div><span>Mobile</span><b>{o.mobile || r.c.phone || 'Not filled'}</b></div>
        </div>
        <button type="button" className="link" style={{ minHeight: 44 }} disabled={s.busy || locked} onClick={openOlds}>Worked here before? Merge with an old login</button>
        {existing
          ? <div className="rule"><AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--amber-t)' }} /><div>{isHR ? 'This email already belongs to a staff member. Fix the offer with the new person\'s own email, or ask the owner.' : 'This email already has a login. Make login links it and keeps its existing password.'}</div></div>
          : <>
            <label className="lbl" htmlFor="ml-pw" style={{ display: 'block' }}>Temporary password</label>
            <input id="ml-pw" className="fld" value={pw} disabled={locked} onChange={e => { setPw(e.target.value); s.setErr('') }} autoComplete="off" />
            <p className="note">{locked ? 'The last try already made the login with this password. Tap Make login to finish.' : `Made for you. Change it if you want. ${fn} sets a new one after signing in.`}</p>
          </>}
        <div className="rule"><Check size={18} strokeWidth={1.6} /><div><b>Made by itself with the login:</b> manager, daily targets and travel pay from the offer, the pay profile, your joining jobs, and the {o.designation_name || o.position} training.</div></div>
      </>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// HS12 Joining list: the role's training steps (onboarding_progress) + HR's joining jobs (the My Work hire tasks, utils/hrHireJobs).
export function JoiningSheet({ r, onClose, onSaved }) {
  const uid = r.c.converted_user_id || r.offer?.converted_user_id
  const [st, setSt] = useState(null) // { run, items } | { none: true }
  const [jobs, setJobs] = useState(null) // the person's hire tasks from My Work
  const [names, setNames] = useState({}) // assignee id -> first name, for jobs that are not mine
  const [peek, setPeek] = useState(false)
  const [vid, setVid] = useState(null) // { step, id }: YouTube video HR plays in the preview
  const [err, setErr] = useState(null)
  const s = useSave()
  const me = useAuthStore(x => x.profile?.id) ?? null
  const isAdmin = useAuthStore(x => x.profile?.role) === 'admin'
  const today = istTodayISO()
  const fn = first(r.c.name)
  async function load() {
    setErr(null)
    try {
      const js = (await loadHireJobs())[hireKey(r.c.name)] || []
      const other = [...new Set(js.map(j => j.assignee).filter(a => a && a !== me))]
      if (other.length) {
        const { data: us } = await supabase.from('users').select('id, name').in('id', other)
        setNames(Object.fromEntries((us || []).map(u => [u.id, first(u.name)])))
      }
      setJobs(js)
    } catch (e) { return setErr(e) }
    if (!uid) return setSt({ none: true })
    const { data: run, error } = await supabase.from('onboarding_runs').select('id, template_id, status').eq('user_id', uid).maybeSingle()
    if (error) return setErr(error)
    if (!run) return setSt({ none: true })
    const [sr, pr] = await Promise.all([
      supabase.from('onboarding_steps').select('id, step_order, title, description, owner, has_test, material_type, material_url, material_url_gu').eq('template_id', run.template_id).eq('is_active', true).order('step_order'),
      supabase.from('onboarding_progress').select('id, step_id, status, test_score, test_passed').eq('run_id', run.id),
    ])
    if (sr.error || pr.error) return setErr(sr.error || pr.error)
    const byStep = Object.fromEntries(pr.data.map(p => [p.step_id, p]))
    setSt({ run, items: sr.data.filter(x => byStep[x.id]).map(x => ({ ...x, p: byStep[x.id] })) })
  }
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => s.run(async () => {
    const { data, error } = await supabase.rpc('create_onboarding_run', { p_user_id: uid })
    if (error) throw error
    if (!data) throw 'This role has no training steps yet. Add them in Training steps by role.'
    await load()
  })
  const tick = (it) => s.run(async () => { // same write as HROnboardingV2.markStep
    const done = it.p.status !== 'done'
    must(await supabase.from('onboarding_progress').update({ status: done ? 'done' : 'pending', done_by: done ? me : null, done_at: done ? new Date().toISOString() : null }).eq('id', it.p.id))
    setSt(x => ({ ...x, items: x.items.map(y => y.id === it.id ? { ...y, p: { ...y.p, status: done ? 'done' : 'pending' } } : y) }))
  })
  // a job ticks the same My Work task: finished, or reopened (allowed for its owner; admin is a work head)
  const tickJob = (j) => s.run(async () => {
    const done = j.status !== 'finished'
    must(await workRpc('work_move_part', { p_part: j.partId, p_to: done ? 'finished' : 'in_process' }))   // Phase 977.2: asks for the screenshot
    setJobs(xs => xs.map(y => y.partId === j.partId ? { ...y, status: done ? 'finished' : 'in_process' } : y))
  })
  const who = { hire: [fn, 'blue'], hr: ['You', 'violet'], manager: ['Manager', 'grey'] }
  const on = { background: 'var(--green)', borderColor: 'var(--green)' }
  const training = st?.items || []
  const nDone = (xs) => xs.filter(x => x.p.status === 'done').length
  const joined = r.joinedOn
  // Same as the candidate file's "Did not join": offer -> no_show, candidate -> Not selected. Login is not switched off here.
  const noShow = async () => {
    const ok = await confirmDialog({ title: 'Did not join?', message: `${r.c.name} moves to Not selected. The offer stays on record. If a login was made, switch it off from People.`, confirmLabel: 'Yes', danger: true })
    if (ok) s.run(async () => {
      must(await supabase.from('hr_offers').update({ status: 'no_show' }).eq('id', r.offer.id)) // offer first: a retry just repeats it
      must(await supabase.from('hr_candidates').update(rejectPatch('Did not join')).eq('id', r.c.id))
      toastSuccess('Moved to Not selected'); onSaved()
    })
  }
  if (peek && st?.items) {
    const mineSteps = training
    const d = nDone(mineSteps)
    return (
      <HrSheet open onClose={() => { setVid(null); setPeek(false) }} title={fn + "'s phone · My training"}
        footer={<button type="button" className="btn o" style={{ flex: 1 }} onClick={() => { setVid(null); setPeek(false) }}>Back</button>}>
        <p className="note" style={{ marginTop: 0 }}>This is what {fn} sees in the app until training is done. If you watched a step together, tap Watched together.</p>
        <b style={{ fontFamily: 'var(--display)', fontSize: 20, display: 'block', marginTop: 10 }}>Welcome, {fn}</b>
        <p style={{ color: 'var(--muted)', fontSize: 13 }}>{d} of {mineSteps.length} steps done</p>
        <div className="pg" style={{ margin: '8px 0 4px' }}><i style={{ width: `${mineSteps.length ? d / mineSteps.length * 100 : 0}%` }} /></div>
        {mineSteps.map((it, i) => (
          <div key={it.id} className="hs"><b>{i + 1}. {it.title}</b><br />
            {it.description && <span style={{ display: 'block', whiteSpace: 'pre-wrap', fontSize: 13, color: 'var(--muted)', margin: '4px 0' }}>{it.description}</span>}
            <span style={it.p.status === 'done' ? { color: 'var(--green-t)', fontWeight: 600 } : { color: 'var(--muted)' }}>
              {it.p.status === 'done' ? 'Done' + (it.p.test_score != null ? ` · test ${it.p.test_score}%` : '')
                : it.owner === 'manager' ? 'Your manager does this with you'
                : it.owner !== 'hire' ? 'HR is setting this up'
                : it.has_test ? (it.p.test_score != null ? `Test not passed yet · last ${it.p.test_score}%` : 'Test not taken yet') : 'Not done yet'}
            </span>
            {it.material_type === 'link' && (it.material_url || it.material_url_gu) && (
              <span style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
                {[['Hindi', it.material_url], ['Gujarati', it.material_url_gu]].filter(([, u]) => u).map(([lang, u]) => (
                  <button key={lang} type="button" className="btn o sm" onClick={() => { const id = youtubeId(u); if (id) setVid({ step: it.id, id }); else openExternalUrl(u) }}>
                    <Play size={14} strokeWidth={1.6} />Play {lang}</button>
                ))}
              </span>)}
            {vid?.step === it.id && (
              <span style={{ display: 'block', marginTop: 8 }}>
                <span style={{ display: 'block', position: 'relative', paddingTop: '56.25%', borderRadius: 10, overflow: 'hidden', background: 'var(--bg)' }}>
                  <iframe title="Training video" src={`https://www.youtube-nocookie.com/embed/${vid.id}?autoplay=1&rel=0&playsinline=1`}
                    allow="autoplay; encrypted-media; fullscreen" allowFullScreen style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} />
                </span>
                <button type="button" className="btn o sm" style={{ marginTop: 8 }} onClick={() => setVid(null)}><X size={14} strokeWidth={1.6} />Close video</button>
              </span>)}
            {it.owner === 'hire' && !it.has_test && (
              <button type="button" className="btn o sm" style={{ display: 'flex', marginTop: 8 }} disabled={s.busy} onClick={() => tick(it)}>
                <Check size={14} strokeWidth={1.6} />{it.p.status === 'done' ? 'Undo done' : 'Watched together'}</button>)}
          </div>
        ))}
      </HrSheet>
    )
  }
  return (
    <HrSheet open onClose={() => !s.busy && (onSaved || onClose)()} title={'Joining · ' + r.c.name}
      footer={<>
        {r.offer && joined && joined > today && <button type="button" className="btn r" disabled={s.busy} onClick={noShow}>Did not join</button>}
        {st?.items && <button type="button" className="btn o" disabled={s.busy} onClick={() => setPeek(true)}><User size={16} strokeWidth={1.6} />See {fn}'s screen</button>}
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={onSaved}>Done</button>
      </>}>
      <p className="gd">{r.c.role_applied || 'No role'} · {joined ? (joined > today ? 'joins ' : 'joined ') + dmy(joined) : 'joining date not set'}</p>
      {err ? <Loading err={err} onRetry={load} /> : !st || !jobs ? <Loading text="Loading the training steps and joining jobs…" /> : <>{st.none ? <>
        <p className="emp">Training has not started for {fn}.</p>
        {uid && <button type="button" className="btn o" disabled={s.busy} onClick={start}>Start training</button>}
      </> : <>
        <div className="lbl">Training · {nDone(training)} of {training.length} steps</div>
        <div className="pg" style={{ marginBottom: 8 }}><i style={{ width: `${training.length ? nDone(training) / training.length * 100 : 0}%` }} /></div>
        {training.map(it => {
          const mine = it.owner !== 'hire', d = it.p.status === 'done'
          const together = !mine && !it.has_test // hire step HR can tick after watching it with them
          const sub = it.has_test ? (it.p.test_score == null ? 'test not taken yet' : `test ${it.p.test_score}% · ${it.p.test_passed ? 'passed' : 'not passed, can try again'}`) : d ? 'done' : mine ? 'tap to tick' : `waiting for ${fn} · tap to tick if done together`
          const body = <><span className="bx" style={d ? on : undefined} /><span style={{ flex: 1, fontSize: 14 }}>{it.title}<br /><small style={{ color: 'var(--muted)' }}>{sub}</small></span><span className={'tag t-' + who[it.owner]?.[1]}>{who[it.owner]?.[0] || 'HR'}</span></>
          const links = it.material_type === 'link' ? [['Hindi', it.material_url], ['Gujarati', it.material_url_gu]].filter(([, u]) => u) : []
          return <div key={it.id}>
            {mine || together
              ? <button type="button" className="rr tall" aria-pressed={d} disabled={s.busy} onClick={() => tick(it)}>{body}</button>
              : <div className="rr tall" style={{ cursor: 'default' }}>{body}</div>}
            {links.length > 0 && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '0 0 10px 40px' }}>
              {links.map(([lang, u]) => (
                <button key={lang} type="button" className="btn o sm" onClick={() => { const id = youtubeId(u); if (id) setVid({ step: it.id, id }); else openExternalUrl(u) }}>
                  <Play size={14} strokeWidth={1.6} />Play {lang}</button>))}
            </div>}
            {vid?.step === it.id && <div style={{ margin: '0 0 12px 40px' }}>
              <div style={{ position: 'relative', paddingTop: '56.25%', borderRadius: 10, overflow: 'hidden', background: 'var(--bg)' }}>
                <iframe title="Training video" src={`https://www.youtube-nocookie.com/embed/${vid.id}?autoplay=1&rel=0&playsinline=1`}
                  allow="autoplay; encrypted-media; fullscreen" allowFullScreen style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }} />
              </div>
              <button type="button" className="btn o sm" style={{ marginTop: 8 }} onClick={() => setVid(null)}><X size={14} strokeWidth={1.6} />Close video</button>
            </div>}
          </div>
        })}
      </>}
        <div className="lbl">Joining jobs · {jobsDone(jobs)} of {jobs.length}</div>
        {jobs.map(j => {
          const d = j.status === 'finished', late = !d && j.due && j.due < today
          const mine = j.assignee === me || isAdmin, held = j.status === 'postponed'
          const body = <>
            <span className="bx" style={d ? on : undefined} />
            <span style={{ flex: 1, fontSize: 14, ...(d ? { color: 'var(--muted)', textDecoration: 'line-through' } : {}) }}>{j.title}
              {j.assignee !== me && <><br /><small style={{ color: 'var(--muted)' }}><Face id={names[j.assignee] && j.assignee} name={names[j.assignee]} size={20} />{names[j.assignee] || 'Someone else'} does this</small></>}</span>
            <small className={late ? 'late' : ''} style={late ? undefined : { color: 'var(--muted)' }}>{d ? 'done' : held ? 'postponed' : (late ? 'late · ' : '') + (j.due ? 'due ' + dmy(j.due) : '')}</small>
          </>
          return mine && !held
            ? <button key={j.partId} type="button" className="rr" aria-pressed={d} disabled={s.busy} onClick={() => tickJob(j)}>{body}</button>
            : <div key={j.partId} className="rr" style={{ cursor: 'default' }}>{body}</div>
        })}
        {!jobs.length && <p className="note">No joining jobs for {fn}. They are made when the candidate is marked Selected.</p>}
        <p className="note">Steps with {fn}'s name are done on {fn}'s own phone, or ticked here after you watch them together. A test passes at 70% and can be taken again. Joining jobs are the same tasks as on My Work: a tick here ticks them there too.</p>
      </>}
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}
