// HR person file + its popups (design hr_simple.html openP / chg / headP / noteP / prob / leaveP; checklist PS1-PS6).
// Saves: set_user_ta_da + set_sales_head (same RPCs as RepProfileV2), person_notes, hr_change_requests, hr_people (Phase 880).
import { Face } from '../../components/work/Face'
import { useEffect, useRef, useState } from 'react'
import DateField from '../../components/work/DateField'
import { useNavigate } from 'react-router-dom'
import { Check, Plus, Send, FileText, Clock, AlertTriangle, User, Power } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'
import { canEditPerson, absentDays, leavingJobs, dupKey } from '../../utils/hrRules'
import { openWhatsApp } from '../../utils/whatsapp'
import { openExternalUrl } from '../../utils/openExternal'
import { buildOfferUrl } from '../../hooks/useOffers'
import { Chips, useSave, must, Footer } from './CandidateSheets'
import { viewCard } from './OfferSheets'
import { compressTo512 } from '../../components/profile/ProfilePicUploader'

// Roles only the owner gives; HR never proposes them.
const OWNER_ONLY = /proprietor|partner|^admin$/i

export const dmy = (d) => d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : ''
export const rupees = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN')
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const addMonths = (d, n) => { // 31 Jan + 1 month = 28 Feb, not 3 Mar
  const [y, m, day] = d.split('-').map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)), last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate()
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), Math.min(day, last))).toISOString().slice(0, 10)
}
const istDate = (ts) => new Date(ts).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const istHM = (ts) => new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
const dmyT = (ts) => new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const TA = [['allow_ta', 'Travel pay · ₹3 a km'], ['allow_da', 'Daily allowance'], ['allow_hotel', 'Hotel'], ['allow_other', 'Other claims']]
const KIND = ['Talk', 'Warning', 'Praise', 'Salary talk']

// Who the person file is about: one merged row from PeopleV2.loadPeople.
export function PersonSheet({ p, data, me, onClose, onOpen, onChanged }) {
  const navigate = useNavigate()
  const can = canEditPerson(me || {}, p)
  const s = useSave()
  const [x, setX] = useState(null) // this month's attendance, thank-yous, last one-on-one, last approved salary change
  const [bank, setBank] = useState(false)
  const today = istTodayISO(), month = today.slice(0, 8) + '01'
  const field = ['sales', 'telecaller'].includes(p.role)

  useEffect(() => {
    let off = false
    Promise.all([
      supabase.from('work_sessions').select('work_date, check_in_at, check_in_status').eq('user_id', p.id).gte('work_date', month),
      supabase.from('thank_you_recipients').select('thank_you_id, thank_yous!inner(meeting_date)').eq('user_id', p.id).gte('thank_yous.meeting_date', month),
      supabase.from('one_on_ones').select('meeting_date, has_issue, issue, status').eq('user_id', p.id).order('meeting_date', { ascending: false }).limit(1),
      // Phase 920.3: an HR evening report = the hiring report (Me page) OR the My Work day report, one per day, earliest time
      p.role === 'hr' ? Promise.all([
        supabase.from('hr_day_reports').select('report_date, shared_at').eq('user_id', p.id).gte('report_date', addDays(today, -6)),
        supabase.from('work_report_shares').select('work_date, shared_at').eq('user_id', p.id).gte('work_date', addDays(today, -6)),
      ]).then(([h, w]) => {
        if (h.error && w.error) return { error: h.error }
        const by = {}
        for (const r of [...(h.data || []), ...(w.data || []).map((x) => ({ report_date: x.work_date, shared_at: x.shared_at }))])
          if (!by[r.report_date] || Date.parse(r.shared_at) < Date.parse(by[r.report_date].shared_at)) by[r.report_date] = r
        return { data: Object.values(by) }
      }) : Promise.resolve({ data: null }),
      supabase.from('holidays').select('holiday_date').eq('is_active', true).gte('holiday_date', month).lte('holiday_date', today),
      supabase.from('leaves').select('leave_date').eq('user_id', p.id).eq('status', 'approved').eq('is_half_day', false).gte('leave_date', month).lte('leave_date', today),
      supabase.from('hr_change_requests').select('new_role, new_salary, from_date').eq('user_id', p.id).eq('status', 'approved').not('new_salary', 'is', null).order('from_date', { ascending: false }).limit(1),
      field ? Promise.resolve({ data: [] }) : supabase.from('work_time_entries').select('started_at, source').eq('user_id', p.id).gte('started_at', month + 'T00:00:00+05:30'),
    ]).then(([a, t, o, rep, hol, lv, ch, we]) => {
      if (off) return
      const rows = a.data || []
      // Late: sales/telecaller by the server's check-in flag; office when the day's first check-in is after 10:15.
      // Office first check-in = same as pay (_compute_monthly_salary_base): earliest of the phone check-in and the Work timer,
      // skipping hand-added timer entries that start before 07:00 IST.
      const first = {} // IST day -> earliest check-in time
      const put = (d, ts) => { if (!first[d] || Date.parse(ts) < Date.parse(first[d])) first[d] = ts }
      for (const r of rows) if (r.check_in_at) put(field ? r.work_date : istDate(r.check_in_at), r.check_in_at)
      if (!field) for (const r of we.data || []) if (!(r.source === 'added_later' && istHM(r.started_at) < '07:00')) put(istDate(r.started_at), r.started_at)
      const days = Object.keys(first), from = [month, (p.joined || '').slice(0, 10)].sort().pop()
      const to = [addDays(today, -1), p.left_on || '9999-12-31'].sort()[0]
      const att = {
        present: days.length,
        late: field ? rows.filter(r => ['late', 'half_day'].includes(r.check_in_status)).length : days.filter(d => istHM(first[d]) > '10:15').length,
        absent: absentDays(from, to, { present: days, holidays: (hol.data || []).map(h => h.holiday_date), leave: (lv.data || []).map(l => l.leave_date) }),
      }
      setX({ att, err: a.error || t.error || o.error || hol.error || lv.error || we.error, thanks: (t.data || []).length, one: (o.data || [])[0], rep: rep.error ? null : rep.data, sal: ch.error ? null : (ch.data || [])[0] })
    })
    return () => { off = true }
  }, [p.id, p.role, p.joined, field, month, today])

  // Phase 891: HR (or the owner) puts a photo on someone else's file. Same resize as ProfilePicUploader; the link is set by
  // hr_set_profile_photo (HR has no write on users; it refuses owners and herself, as the storage rule does).
  const pic = useRef(null)
  const upload = (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; s.run(async () => {
    if (f.size > 15 * 1024 * 1024) throw 'Photo too large (max 15 MB).'
    const { file, compressed } = await compressTo512(f)
    if (!compressed && file.size > 5 * 1024 * 1024) throw 'Could not shrink this photo. Use a JPEG.'
    const path = `${p.id}/${Date.now()}.jpg`
    must(await supabase.storage.from('user-avatars').upload(path, file, { contentType: 'image/jpeg', upsert: false, cacheControl: '300' }))
    const url = supabase.storage.from('user-avatars').getPublicUrl(path).data?.publicUrl
    if (!url) throw 'Photo saved but no link came back. Try again.'
    must(await supabase.rpc('hr_set_profile_photo', { p_user_id: p.id, p_url: url }))
    toastSuccess(`Photo added for ${p.name}`); await onChanged()
  }) }
  // Phase 903.5: HR uploads an Aadhaar / PAN photo for staff (same bucket + folder rule as the candidate form), saved on hr_people.
  const card = useRef(null)
  const uploadCard = (e) => { const f = e.target.files?.[0], k = e.target.dataset.k; e.target.value = ''; if (!f || !k) return; s.run(async () => {
    if (f.size > 10 * 1024 * 1024) throw 'File too large (max 10 MB).'
    const ext = (f.name.split('.').pop() || 'jpg').toLowerCase()
    const path = `staff-${p.id}/${k}/${Date.now()}.${ext}`
    must(await supabase.storage.from('hr-offer-pii').upload(path, f, { contentType: f.type, upsert: false }))
    must(await supabase.from('hr_people').upsert({ user_id: p.id, [k + '_card_path']: path, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }))
    toastSuccess(`${k === 'pan' ? 'PAN' : 'Aadhaar'} saved for ${p.name}`); await onChanged()
  }) }
  const rep = x?.rep, repToday = rep?.find(r => r.report_date === today)

  const travel = (k) => s.run(async () => {
    const v = { p_user_id: p.id, p_ta: p.allow_ta, p_da: p.allow_da, p_hotel: p.allow_hotel, p_other: p.allow_other }
    v['p_' + k.slice(6)] = !p[k]
    must(await supabase.rpc('set_user_ta_da', v))
    toastSuccess(`${TA.find(t => t[0] === k)[1]} is ${p[k] ? 'off' : 'on'} for ${p.name}`)
    await onChanged() // keep the buttons locked until p has the new values
  })

  const askPapers = () => {
    if (!dupKey(p.phone)) return toastError(null, `No phone number for ${p.name}.`)
    openWhatsApp(p.phone, `Hi ${p.name.split(' ')[0]}, please send a photo of your ${p.missing.join(', ')} to HR on this number. Thank you.`)
  }
  const o = p.offer, pp = p.papers || {}, sal = data.salary[p.id] || 0, salOk = !!x?.sal && Math.round(Number(x.sal.new_salary)) === Math.round(sal), monthName = new Date(today + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
  const one = x?.one
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={p.name}
      footer={can.payRole ? <>
        <button type="button" className="btn o" onClick={() => onOpen('leaving')}>{p.left_on ? 'Change leaving' : 'Person is leaving'}</button>
        {p.is_active !== false && <button type="button" className="btn o" style={{ flex: 1 }} onClick={() => onOpen('change')}>Change pay or role</button>}
      </> : <button type="button" className="btn o" style={{ flex: 1 }} onClick={onClose}>Close</button>}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <UserAvatar className="av2" name={p.name} url={p.profile_image_url} userId={p.id} size={56} />
        <p style={{ color: 'var(--muted)', margin: 0 }}>{p.designation || p.role} · <Face id={data.names[p.manager_id] && p.manager_id} name={data.names[p.manager_id]} size={20} />reports to {data.names[p.manager_id] || 'no one'}</p>
      </div>
      {p.pending && <div className="rule"><Clock size={18} strokeWidth={1.6} /><div><b>Waiting for the owner:</b> {p.pending}</div></div>}
      {p.left_on && <LeavingList p={p} can={can.payRole} today={today} busy={s.busy} run={s.run} onChanged={onChanged} />}
      {s.err && <p className="err" role="alert">{s.err}</p>}

      <div className="lbl">Details</div>
      <div className="tl">
        <div><span>Photo</span><b>{p.profile_image_url ? 'Added' : 'Not added'}</b>{can.payRole && <><button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} disabled={s.busy} onClick={() => pic.current?.click()}>{p.profile_image_url ? 'Change' : 'Add photo'}</button>
          <input ref={pic} type="file" accept="image/*" hidden onChange={upload} /></>}</div>
        {rep && <div><span>Evening report</span><b>{repToday ? 'Shared today ' + new Date(repToday.shared_at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : 'Not shared today'} · {rep.length} of last 7 days</b></div>}
        <div><span>Joined</span><b>{p.joined ? dmy(p.joined) : 'Not recorded'}{p.probation_until && !p.probation_decision ? ` · probation ends ${dmy(p.probation_until)}` : p.probation_decision === 'confirmed' ? ' · confirmed' : ''}</b>
          {can.payRole && <button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={() => onOpen('joined')}>Fix date</button>}
          {can.payRole && !p.probation_decision && <button type="button" className="link" style={{ minHeight: 44 }} onClick={() => onOpen('probation')}>{p.probation_until ? 'Decide' : 'Set probation'}</button>}</div>
        <div><span>Salary</span><b>{sal ? rupees(sal) + ' a month' : 'Not set'}</b></div>
        <div><span>Phone</span><b>{p.phone || 'Not filled'}</b></div>
        <div><span>Emergency contact</span><b>{pp.emergency_contact_name ? [pp.emergency_contact_rel, pp.emergency_contact_name, pp.emergency_contact_phone].filter(Boolean).join(' · ') : 'Not filled'}</b>
          {can.payRole && <button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={() => onOpen('details')}>{pp.emergency_contact_name ? 'Fix' : 'Add'}</button>}</div>
        {can.salesHead && <div><span>Sales Head</span><b>{p.head ? 'Yes · 1% of team sales' : 'No'}</b><button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={() => onOpen('head')}>{p.head ? 'Remove' : 'Make Sales Head'}</button></div>}
      </div>

      {can.travel && <>
        <div className="lbl">Travel money · what this person can claim</div>
        <div className="tl">{TA.map(([k, l]) => (
          <div key={k}><span>{l}</span><b style={{ color: `var(--${p[k] ? 'green' : 'rose'}-t)` }}>{p[k] ? 'On' : 'Off'}</b>
            <button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} disabled={s.busy} onClick={() => travel(k)}>Turn {p[k] ? 'off' : 'on'}</button></div>
        ))}</div>
        <p className="note" style={{ marginTop: 6 }}>Off means ₹0 for that part. Km is still recorded.</p>
      </>}

      <div className="lbl">Papers</div>
      <div className="tl">
        {[['Aadhaar', pp.aadhaar_card_path, 'aadhaar'], ['PAN', pp.pan_card_path, 'pan'], ['Bank details', pp.bank_account_number && 'bank', 'bank'], ...(o ? [['Signed offer letter', o.accepted_terms_at && 'signed']] : [])].map(([l, v, k]) => (
          <div key={l}><span>{l}</span><b style={{ color: `var(--${v ? 'green' : 'rose'}-t)` }}>{!v ? 'Missing' : v === 'bank' && bank ? [pp.bank_name, 'account ending ' + String(pp.bank_account_number).replace(/\s/g, '').slice(-4), pp.bank_ifsc].filter(Boolean).join(' · ') : 'In the file'}</b>
            {v && <button type="button" className="link" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={() => v === 'bank' ? setBank(b => !b) : v === 'signed' ? (o.invite_token ? openExternalUrl(buildOfferUrl(o.invite_token)) : toastError(null, 'No link for this offer.')) : viewCard(v)}>{v === 'bank' && bank ? 'Hide' : 'See'}</button>}
            {can.payRole && k && <button type="button" className="link" style={{ marginLeft: v ? 0 : 'auto', minHeight: 44 }} disabled={s.busy} onClick={() => k === 'bank' ? onOpen('details') : (card.current.dataset.k = k, card.current.click())}>{v ? 'Change' : k === 'bank' ? 'Add' : 'Upload'}</button>}
            {!v && can.payRole && <button type="button" className="link" style={{ minHeight: 44 }} onClick={askPapers}>Ask</button>}</div>
        ))}
        <input ref={card} type="file" accept="image/*,application/pdf" hidden onChange={uploadCard} />
      </div>

      <div className="lbl">Leave · this year</div>
      <div className="tl">
        <div><span>Taken</span><b>{p.leaveDays} day{p.leaveDays === 1 ? '' : 's'}</b></div>
        {sal > 0 && <div><span>Each leave day cuts</span><b>{rupees(sal / (['sales', 'telecaller'].includes(p.role) ? 26 : data.divisor))}</b></div>}
      </div>

      {p.is_active !== false && <>
      <div className="lbl">Attendance · {monthName}</div>
      {!x ? <div className="skel" style={{ height: 44 }} /> : x.err ? <p className="err">Could not load attendance.</p> : <div className="tl">
        <div><span>Present</span><b>{x.att.present} days</b></div>
        <div><span>Late</span><b>{x.att.late} days</b></div><div><span>Absent</span><b>{x.att.absent} days</b></div>
      </div>}
      {x && !x.err && <p className="note" style={{ marginTop: 6 }}>Absent = a working day up to yesterday with no check-in and no approved full-day leave. {field ? 'Late by the app check-in rule.' : 'Late = first Work timer start after 10:15.'}</p>}
      </>}

      <div className="lbl">Monday meeting</div>
      {x && <div className="tl">
        <div><span>Thank-yous</span><b>{x.thanks} this month</b></div>
        <div><span>One-on-one</span><b>{!one ? 'Not started yet' : one.has_issue && one.status === 'open' ? 'Open issue: ' + one.issue : `Last met ${dmy(one.meeting_date)} · no open issue`}</b></div>
      </div>}

      {can.payRole && <>
        <div className="lbl">Notes and talks · only you and the owner see these</div>
        {p.notes.length ? <div className="tl">{p.notes.map(n => (
          <div key={n.id} style={{ alignItems: 'flex-start' }}><span style={{ width: 90 }}>{dmyT(n.created_at)}</span>
            <b style={{ fontWeight: 500 }}>{n.body}{n.for_owner && <> <span className="tag t-amber">for the owner</span></>}</b></div>
        ))}</div> : <p className="note" style={{ marginTop: 0 }}>No notes yet.</p>}
        <button type="button" className="btn o" style={{ width: '100%', marginTop: 8 }} onClick={() => onOpen('note')}><Plus size={16} strokeWidth={1.6} />Add a note</button>
        <div className="lbl">Letters</div>
        <div className="chips"><button type="button" className="chip" onClick={() => navigate(`/hr/offer/${p.id}`)}><FileText size={14} strokeWidth={1.6} />Joining letter</button>
          <button type="button" className="chip" disabled={!salOk} onClick={() => letter('sal', p, today, x.sal).catch(e => toastError(e, 'Could not make the letter.'))}><FileText size={14} strokeWidth={1.6} />Salary change letter</button>
          {p.left_on && <button type="button" className="chip" onClick={() => letter('exp', p, today).catch(e => toastError(e, 'Could not make the letter.'))}><FileText size={14} strokeWidth={1.6} />Experience letter</button>}
          <button type="button" className="chip" onClick={() => onOpen('warning')}><FileText size={14} strokeWidth={1.6} />Warning letter</button></div>
        {x && !salOk && <p className="note">Salary change letter: {x.sal ? 'the new salary is not in the pay sheet yet.' : 'no salary change approved by the owner yet.'}</p>}
      </>}
      {!can.payRole && p.id === me?.id && <p className="note">Your pay, role and leave are set by the owner. Ask him if something is wrong.</p>}
    </HrSheet>
  )
}

// PS2: goes to the owner as an hr_change_requests row; the owner decides (only admin / co_owner can approve).
export function ChangeSheet({ p, data, me, onClose, onSaved }) {
  const sal = data.salary[p.id] || 0
  const heads = data.users.filter(u => u.id !== p.id && (u.id === p.manager_id || (u.is_active && (u.role === 'admin' || u.team_role === 'sales_manager' || /head/i.test(u.designation || '')))))
  const [role, setRole] = useState(p.designation || '')
  const [amount, setAmount] = useState(sal ? String(Math.round(sal)) : '')
  const [mgr, setMgr] = useState(data.names[p.manager_id] || '')
  const [from, setFrom] = useState('1st of next month')
  const [fromDate, setFromDate] = useState('') // Phase 927: Pick a date
  const [why, setWhy] = useState('')
  const s = useSave()
  const save = () => s.run(async () => {
    const n = Number(amount.replace(/[,\s₹]/g, ''))
    if (!Number.isInteger(n) || n <= 0) throw 'Type the salary in whole rupees.'
    const mgrId = heads.find(u => u.name === mgr)?.id || null
    if (role === (p.designation || '') && n === Math.round(sal) && mgrId === (p.manager_id || null)) throw 'Nothing is changed yet.'
    const t = istTodayISO()
    if (from === 'Pick a date' && !fromDate) throw 'Pick the date the change starts.'
    must(await supabase.from('hr_change_requests').insert({
      user_id: p.id, new_role: role || null, new_salary: n, new_manager_id: mgrId,
      from_date: from === 'Pick a date' ? fromDate : from === 'Today' ? t : addMonths(t.slice(0, 8) + '01', 1), note: why.trim() || null, status: 'pending', asked_by: me.id,
    }))
    toastSuccess('Sent to the owner'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Change pay or role · ' + p.name}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Send size={16} strokeWidth={1.6} />{s.busy ? 'Sending…' : 'Send to owner'}</button></>}>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>Now: {p.designation || p.role} · {sal ? rupees(sal) + ' a month' : 'salary not set'} · <Face id={data.names[p.manager_id] && p.manager_id} name={data.names[p.manager_id]} size={20} />reports to {data.names[p.manager_id] || 'no one'}</p>
      <label className="lbl" htmlFor="ch-role" style={{ display: 'block' }}>Role</label>
      <select id="ch-role" className="fld" value={role} onChange={e => setRole(e.target.value)}>
        {[...new Set([p.designation, ...data.designations.filter(d => !OWNER_ONLY.test(d))].filter(Boolean))].map(d => <option key={d}>{d}</option>)}
      </select>
      <label className="lbl" htmlFor="ch-sal" style={{ display: 'block' }}>Salary each month</label>
      <input id="ch-sal" className="fld" inputMode="numeric" value={amount} onChange={e => { setAmount(e.target.value); s.setErr('') }} />
      <div className="lbl">Reports to</div><Chips label="Reports to" options={heads.map(u => u.name)} value={mgr} onPick={setMgr} />
      <div className="lbl">From</div><Chips label="From" options={['1st of next month', 'Today', 'Pick a date']} value={from} onPick={setFrom} />
      {from === 'Pick a date' && <DateField className="fld" aria-label="Change starts on" value={fromDate} min={istTodayISO()} onChange={e => { setFromDate(e.target.value); s.setErr('') }} />}
      <label className="lbl" htmlFor="ch-why" style={{ display: 'block' }}>Why (optional)</label>
      <input id="ch-why" className="fld" value={why} onChange={e => setWhy(e.target.value)} placeholder="One line for the owner" />
      <p className="err" role="alert">{s.err}</p>
      <p className="note">A salary or role change goes to the owner first. The letter is ready after he says yes.</p>
    </HrSheet>
  )
}

// PS3: same RPC as the old person page (Phase 817).
export function HeadSheet({ p, onClose, onSaved }) {
  const s = useSave()
  const save = () => s.run(async () => {
    must(await supabase.rpc('set_sales_head', { p_user_id: p.id, p_on: !p.head }))
    toastSuccess(p.head ? `${p.name} is no longer Sales Head` : `${p.name} is now Sales Head`); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={(p.head ? 'Remove Sales Head · ' : 'Make Sales Head · ') + p.name}
      footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label={p.head ? 'Remove Sales Head' : 'Make Sales Head'} danger={p.head} />}>
      {p.head
        ? <div className="rule" style={{ marginTop: 0 }}><User size={18} strokeWidth={1.6} /><div>{p.name} goes back to Sr. Sales Executive. Their team moves to the owner. The score goes back to their own work from tomorrow.</div></div>
        : <div className="rule" style={{ marginTop: 0 }}><User size={18} strokeWidth={1.6} /><div>{p.name} becomes Sales Head. Every private sales person and telecaller who reports to no one or to the owner moves under {p.name}. Their score becomes the team average from tomorrow.</div></div>}
      <p className="note">Pay: the Sales Head gets 1% of all team sales each month, once the team's sales pass 3 times the team's salaries (head included).</p>
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// PS4
export function NoteSheet({ p, me, onClose, onSaved }) {
  const [kind, setKind] = useState('Talk')
  const [text, setText] = useState('')
  const [owner, setOwner] = useState(false)
  const s = useSave()
  const save = () => s.run(async () => {
    if (!text.trim()) throw 'Write what was said.'
    must(await supabase.from('person_notes').insert({ user_id: p.id, kind: kind === 'Talk' ? 'talk' : 'note', body: `${kind}: ${text.trim()}`, for_owner: owner, created_by: me.id }))
    toastSuccess('Note saved'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Add a note · ' + p.name}
      footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label="Save note" />}>
      <div className="lbl" style={{ marginTop: 0 }}>Kind</div><Chips label="Kind" options={KIND} value={kind} onPick={setKind} />
      <label className="lbl" htmlFor="nt-text" style={{ display: 'block' }}>What was said</label>
      <textarea id="nt-text" className="fld ta" value={text} onChange={e => { setText(e.target.value); s.setErr('') }} placeholder="What the person said, and what was agreed" />
      <label className="ck"><input type="checkbox" checked={owner} onChange={e => setOwner(e.target.checked)} /><span>Talk to the owner about this</span></label>
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// Phase 890: leaving list, worked out from facts (nothing to tick by hand). HR may switch the login off (set_user_active
// allows hr, never for owners or herself); open leads can only be moved by the owner (reassign RPC), on his Approvals page.
function LeavingList({ p, can, today, busy, run, onChanged }) {
  const due = p.left_on <= today
  const off = () => run(async () => {
    if (!(await confirmDialog({ title: `Switch off ${p.name}'s login?`, danger: true, confirmLabel: 'Switch off',
      message: (due ? '' : `Their last day is ${dmy(p.left_on)}, which is not here yet. `) + 'They can no longer open the app. The owner can switch it back on.' }))) return
    must(await supabase.rpc('set_user_active', { p_user_id: p.id, p_active: false }))
    toastSuccess(`${p.name}'s login is switched off`); await onChanged()
  })
  return (
    <div className="box" style={{ margin: '12px 0' }}><h3>Leaving list<span>last day {dmy(p.left_on)} · {(j => `${j.filter(x => x[1]).length} of ${j.length} done`)(leavingJobs(p))}</span></h3>
      <div className="tl">
        <div><span>Why</span><b>{p.left_reason}</b></div>
        <div><span>Open leads</span><b style={{ fontWeight: 500 }}>The owner moves them to another person on his Approvals page.</b></div>
        <div><span>Last salary</span><b style={{ fontWeight: 500 }}>Shows the days worked. The owner pays it.</b></div>
        <div><span>Experience letter</span><b style={{ fontWeight: 500 }}>Download it below, under Letters.</b></div>
        <div><span>Login</span><b>{p.is_active ? (due ? 'Still on: switch it off' : 'On until the last day') : 'Switched off'}</b></div>
      </div>
      {can && p.is_active && <button type="button" className={'btn ' + (due ? 'r' : 'o')} style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={off}><Power size={16} strokeWidth={1.6} />Switch login off</button>}
    </div>
  )
}

async function letter(kind, p, today, w) { // throws, so a caller never reports success after a failed PDF
  const L = await import('../../components/hr/HrLettersPDF')
  const doc = kind === 'exp' ? <L.ExperienceLetter p={p} today={today} /> : kind === 'sal' ? <L.SalaryChangeLetter p={p} today={today} c={w} /> : <L.WarningLetter p={p} today={today} w={w} />
  await L.downloadLetter(doc, `${{ exp: 'Experience', sal: 'Salary_Change', wrn: 'Warning' }[kind]}_Letter_${p.name}`)
}

// Phase 890: warning letter. HR types the reason; the letter downloads and a "Warning" note is saved in the file.
export function WarningSheet({ p, me, onClose, onSaved }) {
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const s = useSave()
  const save = () => s.run(async () => {
    if (!reason.trim()) throw 'Write the reason in one line.'
    if (!details.trim()) throw 'Write what happened.'
    await letter('wrn', p, istTodayISO(), { reason: reason.trim(), details: details.trim() }) // PDF first: a failed letter saves no note
    must(await supabase.from('person_notes').insert({ user_id: p.id, kind: 'note', body: `Warning letter: ${reason.trim()}. ${details.trim()}`, for_owner: true, created_by: me.id }))
    toastSuccess('Warning letter downloaded and noted for the owner'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Warning letter · ' + p.name}
      footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label="Download letter" />}>
      <label className="lbl" htmlFor="wr-r" style={{ display: 'block', marginTop: 0 }}>Reason (one line)</label>
      <input id="wr-r" className="fld" value={reason} onChange={e => { setReason(e.target.value); s.setErr('') }} placeholder="For example: late to office 6 times in November" />
      <label className="lbl" htmlFor="wr-d" style={{ display: 'block' }}>What happened</label>
      <textarea id="wr-d" className="fld ta" value={details} onChange={e => { setDetails(e.target.value); s.setErr('') }} placeholder="Dates and facts, in plain words" />
      <p className="note">The letter goes out on the company letterhead, signed by the owner. A note is saved in this file and marked for the owner.</p>
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}

// PS5. Probation length is not a live rule yet, so HR sets the end date by hand (6 months from joining is only the first guess).
export function ProbationSheet({ p, me, onClose, onSaved, onLetGo }) {
  const [until, setUntil] = useState(p.probation_until || (p.joined ? addMonths(p.joined.slice(0, 10), 6) : ''))
  const [d, setD] = useState('')
  const s = useSave()
  const save = () => s.run(async () => {
    if (d === 'Let go') return onLetGo()
    if (!until) throw 'Pick the day probation ends.'
    const row = { user_id: p.id, probation_until: d === 'Extend 1 month' ? addMonths(until, 1) : until, updated_by: me.id, updated_at: new Date().toISOString() }
    if (d === 'Confirm as permanent') row.probation_decision = 'confirmed'
    must(await supabase.from('hr_people').upsert(row, { onConflict: 'user_id' }))
    toastSuccess(d === 'Confirm as permanent' ? `${p.name} is confirmed` : d ? 'Probation extended by 1 month' : 'Probation date saved'); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Probation · ' + p.name}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Later</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save'}</button></>}>
      <p style={{ color: 'var(--muted)', marginTop: 0 }}>{p.designation || p.role}{p.joined ? ' · joined ' + dmy(p.joined) : ''}</p>
      <label className="lbl" htmlFor="pr-until" style={{ display: 'block' }}>Probation ends on</label>
      <DateField id="pr-until" className="fld" value={until} onChange={e => { setUntil(e.target.value); s.setErr('') }} />
      {p.probation_until && <><div className="lbl">Decision</div><Chips label="Decision" options={['Confirm as permanent', 'Extend 1 month', 'Let go']} value={d} onPick={setD} /></>}
      <p className="err" role="alert">{s.err}</p>
      <p className="note">{d === 'Let go' ? 'Save opens Person is leaving, where you set the last day.' : 'The owner sees your decision.'}</p>
    </HrSheet>
  )
}

// PS5b. The first-day date. Many came from the day the login was made, not the real joining day; paid leave (from Apr 2027) counts from it.
export function JoinedSheet({ p, me, onClose, onSaved }) {
  const [on, setOn] = useState(p.joined ? p.joined.slice(0, 10) : '')
  const s = useSave()
  const save = () => s.run(async () => {
    if (!on) throw 'Pick the first working day.'
    if (on > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })) throw 'The joining day cannot be in the future.'
    must(await supabase.from('hr_people').upsert({ user_id: p.id, joined_on: on, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }))
    toastSuccess(`Joining date saved for ${p.name}`); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Joining date · ' + p.name}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save'}</button></>}>
      <label className="lbl" htmlFor="jn-on" style={{ display: 'block' }}>First working day</label>
      <DateField id="jn-on" className="fld" value={on} onChange={e => { setOn(e.target.value); s.setErr('') }} />
      <p className="err" role="alert">{s.err}</p>
      <p className="note">Use the real first day at work. Paid leave from April 2027 counts from this date.</p>
    </HrSheet>
  )
}

// PS5c. Bank details + emergency contact for staff (Phase 903.5). Saved on hr_people; the file shows these before the offer's.
export function DetailsSheet({ p, me, onClose, onSaved }) {
  const pp = p.papers || {}
  const [f, setF] = useState({ bank_name: pp.bank_name || '', bank_account_number: pp.bank_account_number || '', bank_ifsc: pp.bank_ifsc || '',
    emergency_contact_name: pp.emergency_contact_name || '', emergency_contact_rel: pp.emergency_contact_rel || '', emergency_contact_phone: pp.emergency_contact_phone || '' })
  const s = useSave()
  const set = (k) => (e) => { setF(v => ({ ...v, [k]: e.target.value })); s.setErr('') }
  const save = () => s.run(async () => {
    const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.trim() || null]))
    v.bank_account_number = v.bank_account_number && v.bank_account_number.replace(/\s/g, '')
    v.bank_ifsc = v.bank_ifsc && v.bank_ifsc.toUpperCase()
    if (v.bank_account_number && !/^\d{6,18}$/.test(v.bank_account_number)) throw 'Account number should be 6 to 18 digits.'
    if (v.bank_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(v.bank_ifsc)) throw 'IFSC looks wrong. It is 11 letters and numbers, like SBIN0001234.'
    if (v.bank_account_number && !v.bank_ifsc) throw 'Add the IFSC with the account number.'
    if (v.emergency_contact_phone && dupKey(v.emergency_contact_phone).length !== 10) throw 'Emergency phone should be a 10-digit mobile number.'
    if (v.emergency_contact_name && !v.emergency_contact_phone) throw 'Add the emergency contact phone.'
    must(await supabase.from('hr_people').upsert({ user_id: p.id, ...v, updated_by: me.id, updated_at: new Date().toISOString() }, { onConflict: 'user_id' }))
    toastSuccess(`Details saved for ${p.name}`); onSaved()
  })
  const fld = (k, label, props = {}) => <><label className="lbl" htmlFor={'dt-' + k} style={{ display: 'block' }}>{label}</label>
    <input id={'dt-' + k} className="fld" value={f[k]} onChange={set(k)} {...props} /></>
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={'Bank and contact · ' + p.name}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save'}</button></>}>
      {fld('bank_name', 'Bank name')}
      {fld('bank_account_number', 'Account number', { inputMode: 'numeric', autoComplete: 'off' })}
      {fld('bank_ifsc', 'IFSC', { autoCapitalize: 'characters', autoComplete: 'off' })}
      {fld('emergency_contact_name', 'Emergency contact name')}
      {fld('emergency_contact_rel', 'Relation (father, wife, ...)')}
      {fld('emergency_contact_phone', 'Emergency contact phone', { type: 'tel', inputMode: 'tel' })}
      <p className="err" role="alert">{s.err}</p>
      <p className="note">Only HR and the owner can see these.</p>
    </HrSheet>
  )
}

// PS6. Records the last day and why (hr_people). Switching the login off stays with the owner for now.
const LEAVE_WHY = ['Took another job', 'Personal reason', 'Asked to leave', 'Did not pass probation', 'Other']
export function LeavingSheet({ p, me, why: whyFirst, onClose, onSaved }) {
  const t = istTodayISO()
  const endWeek = addDays(t, (6 - new Date(t + 'T00:00:00Z').getUTCDay() + 7) % 7)
  const endMonth = addDays(addMonths(t.slice(0, 8) + '01', 1), -1)
  const [last, setLast] = useState(p.left_on ? 'Pick a date' : 'End of this month')
  const [date, setDate] = useState(p.left_on || '')
  const firstWhy = whyFirst || p.left_reason || ''
  const known = !firstWhy || LEAVE_WHY.includes(firstWhy)
  const [why, setWhy] = useState(known ? firstWhy : 'Other') // Phase 927: Other + typed reason
  const [whyText, setWhyText] = useState(known ? '' : firstWhy)
  const s = useSave()
  const day = { Today: t, 'End of this week': endWeek, 'End of this month': endMonth }[last] || date
  const save = () => s.run(async () => {
    if (!day) throw 'Pick the last working day.'
    if (!why) throw 'Pick why.'
    if (why === 'Other' && !whyText.trim()) throw 'Write why they are leaving.'
    const row = { user_id: p.id, left_on: day, left_reason: why === 'Other' ? whyText.trim() : why, updated_by: me.id, updated_at: new Date().toISOString() }
    if (why === 'Did not pass probation') row.probation_decision = 'let_go'
    else if (p.probation_decision === 'let_go') row.probation_decision = null
    must(await supabase.from('hr_people').upsert(row, { onConflict: 'user_id' }))
    toastSuccess(`${p.name} is leaving ${dmy(day)}`); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title={p.name + ' is leaving'}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn r" style={{ flex: 1 }} disabled={s.busy} onClick={save}>{s.busy ? 'Saving…' : 'Mark as leaving'}</button></>}>
      <div className="lbl" style={{ marginTop: 0 }}>Last working day</div>
      <Chips label="Last working day" options={['Today', 'End of this week', 'End of this month', 'Pick a date']} value={last} onPick={setLast} />
      {last === 'Pick a date' && <DateField className="fld" aria-label="Last working day" value={date} min={addDays(t, -60)} onChange={e => setDate(e.target.value)} />}
      <div className="lbl">Why</div>
      <Chips label="Why" options={LEAVE_WHY} value={why} onPick={setWhy} />
      {why === 'Other' && <input className="fld" aria-label="Why, other" value={whyText} onChange={e => { setWhyText(e.target.value); s.setErr('') }} placeholder="One line" />}
      <div className="rule"><AlertTriangle size={18} strokeWidth={1.6} style={{ color: 'var(--rose-t)' }} /><div>On the last day, switch the login off from the leaving list in this file. The owner moves their open leads to someone else.</div></div>
      <div className="rule"><FileText size={18} strokeWidth={1.6} /><div>The last salary shows the days worked. The owner pays it.</div></div>
      <p className="err" role="alert">{s.err}</p>
    </HrSheet>
  )
}
