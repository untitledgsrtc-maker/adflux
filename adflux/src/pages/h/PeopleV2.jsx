// HR People (design hr_simple.html people() / plist() / today(), checklist P1-P8). One file per person: PersonSheet.jsx.
// Today's status copies TeamTable (work_sessions check-in, office on the Work timer, approved leave). Late: sales and telecalling
// use the server's check_in_status; office has no server flag, so after 10:15 IST on the first Work timer start (design rule).
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Users, Clock, Calendar, FileText, Undo2, Phone, RotateCw, Send, Check, User, MessageSquare, List } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import { loadHireJobs, hireKey } from '../../utils/hrHireJobs'
import HrFrame from '../../components/hr/HrFrame'
import { toastError } from '../../components/v2/Toast'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO } from '../../utils/istDate'
import { peopleReminders, dupKey, paidLeaveLeft, leavingJobs } from '../../utils/hrRules'
import { openExternalUrl } from '../../utils/openExternal'
import { JoiningSheet } from './OfferSheets'
import { AddLeaveSheet } from './ApprovalsV2'
import { PersonSheet, ChangeSheet, HeadSheet, NoteSheet, ProbationSheet, JoinedSheet, DetailsSheet, LeavingSheet, WarningSheet, dmy } from './PersonSheet'

const FIELD = ['sales', 'telecaller']
const istHM = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' })
const hm12 = (iso) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })
const COL = { rose: 'var(--rose-t)', amber: 'var(--amber-t)', violet: 'var(--violet-t)', muted: 'var(--muted)' }

export async function loadPeople(meId, { includeMe = false } = {}) {
  const today = istTodayISO()
  const lvFrom = today.slice(5, 7) >= '04' ? today.slice(0, 4) + '-01-01' : (+today.slice(0, 4) - 1) + '-04-01' // this calendar year + this Apr-Mar
  // joining jobs are the slowest read (~2.5 s) and need nothing from the reads below: start them first so they run alongside
  const hireLoad = Promise.all([
    loadHireJobs().catch(() => ({})),
    supabase.from('hr_candidates').select('id, name, converted_user_id').limit(5000),
  ])
  const [ur, hp, of, nt, cr, sp, ws, wt, lv, po, dg, rn, st, rs, hd, hl] = await Promise.all([
    supabase.from('users').select('id, name, role, team_role, designation, manager_id, profile_image_url, whatsapp_number, allow_ta, allow_da, allow_hotel, allow_other, is_active, is_sales_head, created_at').neq('role', 'agency').order('name'),
    supabase.from('hr_people').select('*'),
    supabase.from('hr_offers').select('converted_user_id, candidate_id, mobile, dob, joining_date, emergency_contact_name, emergency_contact_phone, emergency_contact_rel, pan_card_path, aadhaar_card_path, bank_account_number, bank_name, bank_ifsc, invite_token, accepted_terms_at, created_at').not('converted_user_id', 'is', null).order('created_at', { ascending: false }),
    supabase.from('person_notes').select('id, user_id, kind, body, for_owner, created_at').gte('created_at', new Date(Date.now() - 365 * 86400000).toISOString()).order('created_at', { ascending: false }).limit(1000),
    supabase.from('hr_change_requests').select('user_id, new_role, new_salary, new_manager_id, from_date').eq('status', 'pending'),
    supabase.from('staff_incentive_profiles').select('user_id, monthly_salary'),
    supabase.from('work_sessions').select('user_id, check_in_at, check_out_at, check_in_status, evening_summary_sent_at').eq('work_date', today),
    supabase.from('work_time_entries').select('user_id, started_at').gte('started_at', today + 'T00:00:00+05:30').order('started_at'),
    supabase.from('leaves').select('user_id, leave_date, is_half_day').eq('status', 'approved').gte('leave_date', lvFrom).lte('leave_date', today),
    supabase.from('salary_policy').select('unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from').order('effective_from', { ascending: false }).limit(1),
    supabase.from('designations').select('name').eq('is_active', true).order('display_order'),
    // same joining data the Hiring joining list reads (JoiningSheet)
    supabase.from('onboarding_runs').select('id, user_id').eq('status', 'active'),
    supabase.from('onboarding_steps').select('id, template_id, title, owner, has_test').eq('is_active', true).limit(2000),
    // evening report sent today: same sources as work_daily_checkin (+ HR's own day report)
    supabase.from('work_report_shares').select('user_id').eq('work_date', today),
    supabase.from('hr_day_reports').select('user_id').eq('report_date', today),
    supabase.from('holidays').select('holiday_date').eq('is_active', true).eq('holiday_date', today),
  ])
  // Sunday or a holiday: nobody is expected in, so no one is 'not in yet'
  const offToday = new Date(today + 'T00:00:00Z').getUTCDay() === 0 || !!(hl.data && hl.data.length)
  const sentToday = new Set([...(rs.error ? [] : rs.data), ...(hd.error ? [] : hd.data)].map(r => r.user_id))
  const e = [ur, hp, of, nt, cr, sp, ws, wt, lv, po, dg].find(x => x.error)?.error
  if (e) throw e
  // joining reminders are extra: if those reads fail, the page still loads without them
  const runs = rn.error ? [] : rn.data, steps = st.error ? [] : st.data
  const pgr = runs.length ? await supabase.from('onboarding_progress').select('run_id, step_id, status, test_score, test_passed').in('run_id', runs.map(r => r.id)).limit(5000) : { data: [] }
  const pg = { data: pgr.error ? [] : pgr.data }
  const stepOf = Object.fromEntries(steps.map(x => [x.id, x])), runUser = Object.fromEntries(runs.map(r => [r.id, r.user_id]))
  const join = {} // user -> { late: [joining job titles past due], failed: [[title, score]] }
  for (const g of pg.data) {
    const x = stepOf[g.step_id], u = runUser[g.run_id]
    if (!x || g.status === 'done') continue
    const j = (join[u] ||= { late: [], failed: [] })
    if (x.has_test && g.test_score != null && !g.test_passed) j.failed.push([x.title, g.test_score])
  }
  // late joining jobs = the person's My Work hire tasks past their due date (same reader as the Joining list)
  const [hire, cd] = await hireLoad
  const candName = Object.fromEntries((cd.error ? [] : cd.data).map(c => [c.id, c.name]))
  const userCand = {}
  for (const c of cd.error ? [] : cd.data) if (c.converted_user_id) userCand[c.converted_user_id] = c.name
  for (const o of of.data) if (o.candidate_id && !userCand[o.converted_user_id] && candName[o.candidate_id]) userCand[o.converted_user_id] = candName[o.candidate_id]
  for (const [u, n] of Object.entries(userCand)) {
    const late = (hire[hireKey(n)] || []).filter(j => j.status !== 'finished' && j.status !== 'postponed' && j.due && j.due < today).map(j => j.title)
    if (late.length) (join[u] ||= { late: [], failed: [] }).late.push(...late)
  }
  const by = (rows, k = 'user_id') => { const m = {}; for (const r of rows) if (!m[r[k]]) m[r[k]] = r; return m }
  const hpm = by(hp.data), ofm = by(of.data, 'converted_user_id'), crm = by(cr.data), wsm = by(ws.data), wtm = by(wt.data)
  const names = Object.fromEntries(ur.data.map(u => [u.id, u.name]))
  const notes = {}; for (const n of nt.data) (notes[n.user_id] ||= []).push(n)
  const leaveDays = {}, leaveRows = {}
  for (const l of lv.data) {
    (leaveRows[l.user_id] ||= []).push(l)
    if (l.leave_date.slice(0, 4) === today.slice(0, 4)) leaveDays[l.user_id] = (leaveDays[l.user_id] || 0) + (l.is_half_day ? 0.5 : 1)
  }
  const leaveToday = {} // user -> true when every leave row today is a half day
  for (const l of lv.data) if (l.leave_date === today) leaveToday[l.user_id] = (leaveToday[l.user_id] ?? true) && !!l.is_half_day
  const p = po.data[0]
  const divisor = p?.unpaid_divisor_new && p.unpaid_divisor_from && today.slice(0, 7) >= p.unpaid_divisor_from ? p.unpaid_divisor_new : (p?.unpaid_divisor || 26)
  const since = new Date(Date.parse(today + 'T00:00:00Z') - 14 * 86400000).toISOString()

  const people = ur.data.filter(u => !['admin', 'co_owner'].includes(u.role) && (includeMe || u.id !== meId)).map(u => {
    const h = hpm[u.id] || {}, o = ofm[u.id], c = crm[u.id]
    // Phase 903.5: papers saved on hr_people (staff with no offer in the app) win; else the offer's. Bank and contact go as a set.
    const bk = h.bank_account_number ? h : o || {}, em = h.emergency_contact_name ? h : o || {}
    const papers = { aadhaar_card_path: h.aadhaar_card_path || o?.aadhaar_card_path, pan_card_path: h.pan_card_path || o?.pan_card_path,
      bank_name: bk.bank_name, bank_account_number: bk.bank_account_number, bank_ifsc: bk.bank_ifsc,
      emergency_contact_name: em.emergency_contact_name, emergency_contact_rel: em.emergency_contact_rel, emergency_contact_phone: em.emergency_contact_phone }
    const missing = [['Aadhaar', papers.aadhaar_card_path], ['PAN', papers.pan_card_path], ['Bank details', papers.bank_account_number], ...(o ? [['Signed offer letter', o.accepted_terms_at]] : [])].filter(x => !x[1]).map(x => x[0])
    const ownerNote = (notes[u.id] || []).find(n => n.for_owner && n.created_at >= since)?.body
    const s = wsm[u.id], first = wtm[u.id]
    const checkIn = s?.check_in_at || first?.started_at // same as TeamTable: the Work timer counts as being in
    const onLeave = u.id in leaveToday && !(leaveToday[u.id] && checkIn) // half day + checked in shows the check-in
    const joined = h.joined_on || o?.joining_date || (u.created_at && new Date(u.created_at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }))
    const jn = join[u.id] || {}, lateJobs = jn.late || [] // each job has its own due date (My Work)
    // no probation date saved: 6 months from joining (the offer letter rule), shown only while it has not ended
    const prob6 = joined && (() => { const d = new Date(joined + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 6); return d.toISOString().slice(0, 10) })()
    const probUntil = h.probation_until || (prob6 && prob6 >= today ? prob6 : null)
    const late = checkIn && (FIELD.includes(u.role) ? ['late', 'half_day'].includes(s?.check_in_status) : istHM(checkIn) > '10:15')
    const r = {
      ...u, ...h, probation_until: probUntil, name: u.name || 'No name', offer: o, papers, missing, notes: notes[u.id] || [], phone: u.whatsapp_number || o?.mobile || '',
      joined, paid: paidLeaveLeft({ joined, leaves: leaveRows[u.id] }, { today }), evening: !!s?.evening_summary_sent_at || sentToday.has(u.id), head: u.team_role === 'sales_manager' || u.is_sales_head,
      leaveDays: leaveDays[u.id] || 0, today: onLeave ? 'leave' : s?.check_out_at ? 'out' : checkIn ? (late ? 'late' : 'in') : offToday ? 'off' : 'not', checkIn, checkOut: s?.check_out_at,
      pending: c && [c.new_role, c.new_salary && '₹' + Number(c.new_salary).toLocaleString('en-IN'), c.new_manager_id && 'reports to ' + (names[c.new_manager_id] || ''), 'from ' + dmy(c.from_date)].filter(Boolean).join(' · '),
    }
    r.reminders = u.is_active ? [
      ...(r.left_on ? [{ key: 'leaving', text: `Leaving ${dmy(r.left_on)} · ${r.left_reason}`, tone: 'rose' }] : []),
      ...peopleReminders({ lateJobs, failedTests: jn.failed, probation_until: probUntil, probation_decision: h.probation_decision, missing, ownerNote, dob: o?.dob, photo: !!u.profile_image_url }, { today }),
    ] : []
    return r
  })
  return {
    today, offToday, people, names, divisor, users: ur.data, candNameOf: userCand,
    salary: Object.fromEntries(sp.data.map(x => [x.user_id, Number(x.monthly_salary) || 0])),
    designations: dg.data.map(d => d.name),
  }
}

const ACTION = {
  leaving: ['Open file', User], probation: ['Decide', Check], papers: ['Ask on WhatsApp', Send],
  owner: ['Open file', MessageSquare], birthday: ['Wish on WhatsApp', Send], photo: ['Ask on WhatsApp', Send],
  join: ['Joining list', List], test: ['Joining list', List],
}
const paidText = (p) => !p.paid ? 'No paid days yet' : p.paid.from ? 'Paid leave from ' + dmy(p.paid.from) : `${p.paid.left} paid day${p.paid.left === 1 ? '' : 's'} left`

// Mark leave from Today: the Approvals add-leave popup, with this person picked. It needs the leave days and holidays near today.
function MarkLeave({ p, data, me, onClose, onSaved }) {
  const [x, setX] = useState(null)
  useEffect(() => {
    let off = false
    const t = data.today, d = (n) => new Date(Date.parse(t + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
    Promise.all([
      supabase.from('leaves').select('user_id, leave_date, status').gte('leave_date', d(-40)).lte('leave_date', d(60)).limit(2000),
      supabase.from('holidays').select('holiday_date').eq('is_active', true).gte('holiday_date', d(-40)),
    ]).then(([l, h]) => {
      if (off) return
      if (l.error || h.error) { toastError(l.error || h.error, 'Could not open the leave form.'); return onClose() }
      setX({ ...data, users: data.users.filter(u => u.is_active), monthLeaves: l.data, holidays: h.data.map(r => r.holiday_date) })
    })
    return () => { off = true }
  }, [data, onClose])
  return x ? <AddLeaveSheet data={x} me={me} who={p.id} onClose={onClose} onSaved={onSaved} /> : null
}

export default function PeopleV2() {
  const me = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('on')
  const [q, setQ] = useState('')
  const [sheet, setSheet] = useState(() => { const id = new URLSearchParams(window.location.search).get('person'); return id ? { kind: 'file', id } : null }) // { kind, id, back?, why? }
  const loaded = useRef(false)

  const load = useCallback(async () => {
    try { setData(await loadPeople(me?.id)); setError(null); loaded.current = true } catch (e) { if (loaded.current) toastError(e, 'Could not refresh.'); else setError(e) }
  }, [me?.id])
  useEffect(() => { load() }, [load])

  const working = useMemo(() => (data?.people || []).filter(p => p.is_active), [data])
  const left = useMemo(() => (data?.people || []).filter(p => !p.is_active).sort((a, b) => (b.left_on || '').localeCompare(a.left_on || '')), [data])
  const match = (p) => !q.trim() || `${p.name} ${p.designation || ''} ${p.role}`.toLowerCase().includes(q.trim().toLowerCase())
  const needs = useMemo(() => working.flatMap(p => p.reminders.map(r => ({ p, ...r }))), [working])

  const wa = (p, text) => {
    if (!dupKey(p.phone)) return toastError(null, `No phone number for ${p.name}.`)
    openExternalUrl(`https://wa.me/91${dupKey(p.phone)}?text=${encodeURIComponent(text)}`)
  }
  const act = (a) => {
    const first = a.p.name.split(' ')[0]
    if (a.key === 'join' || a.key === 'test') return setSheet({ kind: 'joining', id: a.p.id })
    if (a.key === 'probation') return setSheet({ kind: 'probation', id: a.p.id })
    if (a.key === 'papers') return wa(a.p, `Hi ${first}, please send a photo of your ${a.p.missing.join(', ')} to HR on this number. Thank you.`)
    if (a.key === 'birthday') return wa(a.p, `Happy birthday ${first}! Wishing you a great year ahead, from all of us at Untitled Advertising.`)
    if (a.key === 'photo') return wa(a.p, `Hi ${first}, please send a clear photo of your face for your profile in the app.`)
    setSheet({ kind: 'file', id: a.p.id })
  }
  const done = () => { setSheet(sh => sh?.back ? { kind: 'file', id: sh.id } : null); load() }
  const closeSheet = useCallback(() => setSheet(null), [])
  const back = () => setSheet(sh => sh?.back ? { kind: 'file', id: sh.id } : null)

  const sub = `${working.length} people working · one file for each person`
  const action = <>
    <button type="button" className="btn o" onClick={() => navigate('/team-work')}><Clock size={16} strokeWidth={1.6} />Team Work · view only</button>
    <button type="button" className="btn o" onClick={() => navigate('/coach')}><FileText size={16} strokeWidth={1.6} />Team Evening · view only</button>
  </>
  if (error) return <HrFrame title="People" sub="One file for each person"><p className="err" role="alert">Could not load. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!data) return <HrFrame title="People" sub="One file for each person"><div className="skel" style={{ height: 140, marginBottom: 16 }} /><div className="skel" style={{ height: 320 }} /></HrFrame>

  const notIn = working.filter(p => p.today === 'not'), onLeave = working.filter(p => p.today === 'leave')
  const a = needs[0], person = sheet && data.people.find(p => p.id === sheet.id)
  const row = (p, i, line2, btn) => (
    <div key={p.id + (line2?.key || '')} className="row td" style={{ '--i': i }}>
      <UserAvatar className="av2" name={p.name} url={p.profile_image_url} userId={p.id} />
      <div className="tx" role="button" tabIndex={0} onClick={() => setSheet({ kind: 'file', id: p.id })} onKeyDown={e => e.key === 'Enter' && setSheet({ kind: 'file', id: p.id })}>
        <b>{p.name}<small>{p.designation || p.role}</small></b>{line2}
      </div>
      {btn || <button type="button" className="btn o sm bw" onClick={() => setSheet({ kind: 'file', id: p.id })}>Open file</button>}
    </div>
  )
  const group = (title, rows, note, body) => rows.length > 0 && (
    <section className="grp"><div className="gh"><h2>{title}</h2><span className="c num">{rows.length}</span><span className="sp" />{note && <span className="gd">{note}</span>}</div>
      <div className="lst">{rows.map(body)}</div></section>
  )

  return (
    <HrFrame title="People" sub={sub} action={action}>
      {a ? (
        <section className="hero">
          <span className="eb"><span className="ld" />Needs you · 1 of {needs.length}</span>
          <div className="hr1">
            <UserAvatar className="av2" name={a.p.name} url={a.p.profile_image_url} userId={a.p.id} size={44} />
            <div className="tx"><b className="ht">{a.p.name} · {a.p.designation || a.p.role}</b><span className="hc">{a.text}{a.p.joined ? ' · joined ' + dmy(a.p.joined) : ''}</span></div>
            <span className="hn num">1<small> of {needs.length}</small></span>
          </div>
          <div className="acts">
            {(() => { const [l, I] = ACTION[a.key]; return <button type="button" className="btn y" onClick={() => act(a)}><I size={16} strokeWidth={1.6} />{l}</button> })()}
            {ACTION[a.key][0] !== 'Open file' && <button type="button" className="btn o" onClick={() => setSheet({ kind: 'file', id: a.p.id })}>Open file</button>}
          </div>
        </section>
      ) : (
        <section className="hero solo"><span className="eb">All in order</span><b className="hn num">{working.length} <small>people</small></b><span className="hc">Probation dates, missing papers and birthdays show up here.</span></section>
      )}

      <div className="st2">
        {[['Working', working.length, 'green', Users], ['Not in yet', notIn.length, 'rose', Clock, data.offToday ? 'Off today' : notIn.map(p => p.name.split(' ')[0]).join(', ')],
          ['On leave today', onLeave.length, 'violet', Calendar, onLeave.map(p => p.name.split(' ')[0]).join(', ')], ['Papers missing', working.filter(p => p.missing.length).length, 'rose', FileText],
          ['On probation', working.filter(p => p.probation_until && !p.probation_decision).length, 'amber', Clock], ['Left', left.length, 'blue', Undo2]].map(([l, v, c, I, s], i) => (
          <div key={l} className="sti" style={{ '--i': i, '--tc': `var(--${c})`, '--tt': `var(--${c}-t)` }}>
            <span className="it"><I size={18} strokeWidth={1.6} /></span>
            <div><small>{l}</small><b className="num">{v}</b>{s && <small>{s}</small>}</div>
          </div>
        ))}
      </div>

      <div className="tbar">
        <div className="tabs">
          {[['on', 'Working', working.length], ['td', 'Today', notIn.length ? notIn.length + ' not in' : ''], ['left', 'Left', left.length]].map(([k, l, n]) => (
            <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{n ? <span className="num">{n}</span> : null}</button>
          ))}
        </div>
        <input className="fld" style={{ maxWidth: 300, margin: 0 }} placeholder="Search name or role" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      {tab === 'on' && <>
        {group('Needs you', needs.filter(x => match(x.p)), null, (x, i) => {
          const [l, I] = ACTION[x.key]
          return row(x.p, i, <span key={x.key} className="s2" style={{ color: COL[x.tone], fontWeight: 600 }}>{x.text}</span>,
            <button type="button" className="btn o sm bw" onClick={() => act(x)}><I size={16} strokeWidth={1.6} />{l}</button>)
        })}
        <section className="grp"><div className="gh"><h2>Everyone</h2><span className="c num">{working.filter(match).length}</span><span className="sp" /><span className="gd">tap a name to open the file</span></div>
          <div className="lst">
            {working.filter(match).map((p, i) => row(p, i, <>
              <span className="s2"><Face id={data.names[p.manager_id] && p.manager_id} name={data.names[p.manager_id]} size={20} />Reports to {data.names[p.manager_id] || 'no one'}{p.joined ? ' · joined ' + dmy(p.joined) : ''}</span>
              <span className="s2">Leave {p.leaveDays} day{p.leaveDays === 1 ? '' : 's'} this year {istTodayISO() >= '2027-04-01' ? ` · ${paidText(p)}` : ''} · {p.missing.length ? <span style={{ color: 'var(--rose-t)', fontWeight: 600 }}>{p.missing.length} paper{p.missing.length > 1 ? 's' : ''} missing</span> : 'all papers in'}</span>
            </>))}
            {!working.filter(match).length && <p className="emp">No one matches.</p>}
          </div></section>
      </>}

      {tab === 'td' && <>
        {group('Not in yet, no leave', notIn.filter(match), 'call them first', (p, i) => row(p, i, <span className="s2">Not in yet · no leave</span>, <>
          <a className="btn o sm" href={p.phone ? `tel:${dupKey(p.phone)}` : undefined} aria-disabled={!p.phone} onClick={e => { if (!p.phone) { e.preventDefault(); toastError(null, `No phone number for ${p.name}.`) } }}><Phone size={16} strokeWidth={1.6} />Call</a>
          <button type="button" className="btn o sm" onClick={() => setSheet({ kind: 'leave', id: p.id })}>Mark leave</button></>))}
        {group('Late today', working.filter(p => p.today === 'late' && match(p)), 'sales after 9:30 · office after 10:15', (p, i) => row(p, i, <span className="s2">In at {hm12(p.checkIn)}</span>))}
        {group('On leave', onLeave.filter(match), 'approved', (p, i) => row(p, i, <span className="s2">On leave today · approved</span>))}
        {group('In on time', working.filter(p => p.today === 'in' && match(p)), null, (p, i) => row(p, i, <span className="s2">In at {hm12(p.checkIn)}</span>))}
        {group('Checked out', working.filter(p => p.today === 'out' && match(p)), null, (p, i) => row(p, i, <span className="s2">In {p.checkIn ? hm12(p.checkIn) : ''} · out {hm12(p.checkOut)}</span>))}
        {(() => {
          const inToday = working.filter(p => p.checkIn), sent = inToday.filter(p => p.evening), notSent = inToday.filter(p => !p.evening)
          return inToday.length > 0 && <div className="box" style={{ marginTop: 12 }}><h3>Evening report today<span>{sent.length} of {inToday.length} sent</span></h3>
            <p style={{ fontSize: 14, margin: 0 }}>{notSent.length ? <>Not sent yet: <b>{notSent.map(p => p.name.split(' ')[0]).join(', ')}</b></> : 'Everyone who came in has sent it.'}</p></div>
        })()}
        <p className="note">Times come from the check-in on their phone; office staff from the Work timer. Sales and telecalling are late by the app's own check-in rule; office after 10:15.</p>
      </>}

      {tab === 'left' && <div className="lst">
        {left.filter(match).map((p, i) => {
          const jobs = leavingJobs(p), n = jobs.filter(x => x[1]).length
          return row(p, i, <><span className="s2">{p.left_on ? `Last day ${dmy(p.left_on)}` : 'Last day not recorded'}{p.left_reason ? ' · ' + p.left_reason : ''}</span>
            <span className="s2" style={n < jobs.length ? { color: 'var(--rose-t)', fontWeight: 600 } : undefined}>{n === jobs.length ? 'All leaving jobs done' : `Leaving jobs ${n} of ${jobs.length}`}</span></>)
        })}
        {!left.filter(match).length && <p className="emp">No one here.</p>}
      </div>}

      {person && sheet.kind === 'file' && <PersonSheet p={person} data={data} me={me} onClose={() => setSheet(null)} onChanged={load}
        onOpen={(kind) => setSheet({ kind, id: person.id, back: true })} />}
      {person && sheet.kind === 'change' && <ChangeSheet p={person} data={data} me={me} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'head' && <HeadSheet p={person} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'warning' && <WarningSheet p={person} me={me} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'note' && <NoteSheet p={person} me={me} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'probation' && <ProbationSheet p={person} me={me} onClose={back} onSaved={done}
        onLetGo={() => setSheet(sh => ({ ...sh, kind: 'leaving', why: 'Did not pass probation' }))} />}
      {person && sheet.kind === 'joining' && <JoiningSheet r={{ c: { converted_user_id: person.id, name: data.candNameOf?.[person.id] || person.name, role_applied: person.designation || person.role }, joinedOn: person.joined }}
        onClose={() => setSheet(null)} onSaved={done} />}
      {person && sheet.kind === 'leave' && <MarkLeave p={person} data={data} me={me} onClose={closeSheet} onSaved={done} />}
      {person && sheet.kind === 'joined' && <JoinedSheet p={person} me={me} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'details' && <DetailsSheet p={person} me={me} onClose={back} onSaved={done} />}
      {person && sheet.kind === 'leaving' && <LeavingSheet p={person} me={me} why={sheet.why} onClose={back} onSaved={done} />}
    </HrFrame>
  )
}
