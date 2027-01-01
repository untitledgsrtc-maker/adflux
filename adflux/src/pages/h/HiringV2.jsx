// HR Hiring (design hr_simple.html hire(), checklist H1-H12): one list, one status line, one button per person.
// Every button opens a popup here: call / interview / add / not selected (CandidateSheets), offer / link / login / joining (OfferSheets).
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DateField from '../../components/work/DateField'
import { Phone, Clock, Calendar, Send, UserPlus, Plus, List, User, MessageSquare, Briefcase, RotateCw, Copy, Check, CalendarClock } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import { loadHireJobs, hireKey, jobsDone } from '../../utils/hrHireJobs'
import HrFrame from '../../components/hr/HrFrame'
import HrSheet from '../../components/hr/HrSheet'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { candidateStep, callLine, daysAgoText, sameName } from '../../utils/hrRules'
import { istTodayISO } from '../../utils/istDate'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { useAuthStore } from '../../store/authStore'
import { CandidateFile, CallSheet, InterviewSheet, RejectSheet, AddSheet, AddManySheet } from './CandidateSheets'
import TrainingStepsSheet from './TrainingStepsSheet'
import { OfferSheet, OwnerSheet, LinkSheet, CancelOfferSheet, LoginSheet, JoiningSheet } from './OfferSheets'

const IC = { call: Phone, fixint: Calendar, result: Calendar, offer: Send, fix: MessageSquare, send: Send, owner: User, link: Send, login: UserPlus, joining: List, move: CalendarClock }
const TONE = { blue: 'var(--blue-t)', amber: 'var(--amber-t)', violet: 'var(--violet-t)', rose: 'var(--rose-t)', green: 'var(--green-t)', muted: 'var(--muted)' }
const OPEN = new Set(['call', 'again', 'later', 'interview', 'offer', 'owner', 'candidate', 'login'])
const CALL_ASK = new Set(['call', 'again', 'later', 'interview']) // Phase 979: after Selected a call needs no result, so the offer button stays
const ist = (o) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', ...o })
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts))
const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')
const shortDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const ago = (d, today) => { const a = daysAgoText(d + 'T06:00:00Z', today); return a === 'today' ? 'today' : a + ' ago' }
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const last10 = (p) => String(p || '').replace(/\D/g, '').slice(-10)
const sameRole = (a, b) => (a || '').trim().toLowerCase() === (b || '').trim().toLowerCase()

async function loadAll() {
  const me = useAuthStore.getState().profile?.id
  const [cr, or, kr, jr, dr, ur, pc, er] = await Promise.all([
    supabase.from('hr_candidates').select('id, name, phone, role_applied, stage, source, created_at, converted_user_id, reject_reason, rejected_at, next_at, notes, resume_path, referred_by').order('created_at', { ascending: false }).limit(2000),
    supabase.from('hr_offers').select('id, candidate_id, status, approval_note, joining_date, fixed_salary_monthly, converted_user_id, created_at').not('candidate_id', 'is', null).order('created_at', { ascending: false }).limit(2000),
    supabase.from('hr_candidate_calls').select('candidate_id, call_at, duration_seconds, outcome').order('call_at', { ascending: false }).limit(5000),
    supabase.from('hr_jobs').select('*').order('created_at', { ascending: false }).limit(500),
    supabase.from('designations').select('name, auth_role').eq('is_active', true).order('display_order'),
    supabase.from('users').select('name, whatsapp_number').eq('is_active', true).order('name').limit(500),
    // Her phone's own call log (APK), so calls made outside the app's Call popup count too.
    supabase.from('call_logs').select('duration_seconds, client_phone, call_at').eq('user_id', me).eq('direction', 'outgoing').gte('call_at', istTodayISO() + 'T00:00:00+05:30').limit(2000),
    supabase.from('hr_candidate_events').select('candidate_id, kind, at_time, note, created_at').order('created_at', { ascending: false }).limit(5000),
  ])
  const err = cr.error || or.error || kr.error || jr.error || dr.error || ur.error || pc.error // events: story lines only, never blank the page
  if (err) throw err
  cr.data.reverse(); jr.data.reverse()
  const offerBy = {}
  for (const o of or.data) if (o.status !== 'cancelled' && !offerBy[o.candidate_id]) offerBy[o.candidate_id] = o // newest first: latest wins
  const callsBy = {}
  for (const k of kr.data) (callsBy[k.candidate_id] ||= []).push(k)
  const eventsBy = {}
  for (const e of er.data || []) (eventsBy[e.candidate_id] ||= []).push(e)
  const userIds = [...new Set(cr.data.map(c => c.converted_user_id || offerBy[c.id]?.converted_user_id).filter(Boolean))]
  const runBy = {}, joinedBy = {}, hasRun = new Set()
  if (userIds.length) {
    const [rr, pr, hp] = await Promise.all([
      supabase.from('onboarding_runs').select('id, user_id, template_id, status').in('user_id', userIds),
      supabase.from('onboarding_steps').select('id, template_id, owner').eq('is_active', true).limit(2000),
      supabase.from('hr_people').select('user_id, joined_on').in('user_id', userIds),
    ])
    const e2 = rr.error || pr.error || hp.error
    if (e2) throw e2
    rr.data.forEach(r => hasRun.add(r.user_id)) // any run, finished ones too
    rr.data = rr.data.filter(r => r.status === 'active')
    const runIds = rr.data.map(r => r.id)
    const { data: prog, error: e3 } = runIds.length
      ? await supabase.from('onboarding_progress').select('run_id, step_id, status').in('run_id', runIds).limit(5000)
      : { data: [], error: null }
    if (e3) throw e3
    const joined = Object.fromEntries(hp.data.map(p => [p.user_id, p.joined_on]))
    Object.assign(joinedBy, joined)
    for (const r of rr.data) {
      const steps = pr.data.filter(s => s.template_id === r.template_id)
      const done = new Set(prog.filter(p => p.run_id === r.id && p.status === 'done').map(p => p.step_id))
      const count = (xs) => [xs.filter(s => done.has(s.id)).length, xs.length]
      runBy[r.user_id] = { joined_on: joined[r.user_id] || null, training: count(steps), jobs: [0, 0] }
    }
    // joining jobs = the person's hire tasks on My Work (same reader as the Joining list); extra, so a failed read shows 0 of 0
    const hire = await loadHireJobs().catch(() => ({}))
    for (const c of cr.data) {
      const uid = c.converted_user_id || offerBy[c.id]?.converted_user_id, js = hire[hireKey(c.name)]
      if (runBy[uid] && js) runBy[uid].jobs = [jobsDone(js), js.length]
    }
  }
  const roles = dr.data.filter(d => !['admin', 'co_owner'].includes(d.auth_role)).map(d => d.name)
  return { cands: cr.data, offerBy, callsBy, eventsBy, runBy, joinedBy, hasRun, jobs: jr.data, phoneCalls: pc.data, roles, team: ur.data.map(u => u.name).filter(Boolean), teamPhones: new Set(ur.data.map(u => last10(u.whatsapp_number)).filter(Boolean)) }
}

export default function HiringV2({ embedded }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState(() => { const t = new URLSearchParams(window.location.search).get('tab'); return ['open', 'join', 'rej', 'jobs'].includes(t) ? t : 'open' })
  const [q, setQ] = useState('')
  const [allUnknown, setAllUnknown] = useState(false)
  const [job, setJob] = useState(null) // job being added / edited
  const [post, setPost] = useState(null) // job whose ready post text is shown
  const [sheet, setSheet] = useState(() => new URLSearchParams(window.location.search).get('add') === 'selected' ? { kind: 'add', selected: true } : null) // { kind, id } of the open candidate popup

  const load = useCallback(async () => {
    try { setData(await loadAll()); setError(null) } catch (e) { setError(e) }
  }, [])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)

  const today = istTodayISO()
  const view = useMemo(() => {
    if (!data) return null
    // Today's phone calls by number, shaped like saved calls so callLine can read them
    const phoneBy = {}
    for (const k of data.phoneCalls) { const p = last10(k.client_phone); if (p.length === 10) (phoneBy[p] ||= []).push({ call_at: k.call_at, duration_seconds: k.duration_seconds, outcome: (k.duration_seconds || 0) >= 10 ? null : 'no_answer' }) }
    const rows = data.cands.map(c => {
      const offer = data.offerBy[c.id] || null, calls = data.callsBy[c.id] || []
      const uid = c.converted_user_id || offer?.converted_user_id
      const run = data.runBy[uid] || null
      let step = candidateStep(c, offer, calls, run, today)
      const joinedOn = data.joinedBy[uid] || offer?.joining_date || null
      // Joined but training never started: show in New people with Start training (the joining list starts it).
      // shortcut: only joins from the last 30 days or later, so people from before training steps existed stay out
      if (uid && step.stage === 'done' && !data.hasRun.has(uid) && (!joinedOn || joinedOn >= addDays(today, -30)))
        step = { ...step, stage: 'joining', status: 'Joined · training not started', tone: 'amber', button: { key: 'joining', label: 'Start training' } }
      const sub = offer && OPEN.has(step.stage) ? `${rupees(offer.fixed_salary_monthly)} a month${offer.joining_date ? ' · joins ' + shortDate(offer.joining_date) : ''}` : step.stage === 'joining' || step.stage === 'done' ? '' : callLine(calls.some(k => istDay(k.call_at) === today) ? calls : [...calls, ...(phoneBy[last10(c.phone)] || [])], c.created_at, today) // joined people: the call line is noise
      return { c, offer, calls, events: data.eventsBy[c.id] || [], run, step, sub, since: offer?.created_at || c.created_at, joinedOn }
    })
    const mine = rows.filter(r => r.step.mine).sort((a, b) => (b.step.tone === 'rose') - (a.step.tone === 'rose') || Date.parse(a.since) - Date.parse(b.since)) // red (late / sent back) first
    const callsToday = Object.values(data.callsBy).flat().filter(k => istDay(k.call_at) === today)
    const month = today.slice(0, 7)
    const isJoined = r => (r.step.stage === 'joining' || r.step.stage === 'done') && r.joinedOn?.slice(0, 7) === month && r.joinedOn <= today
    const count = st => rows.filter(r => st.includes(r.step.stage)).length
    const jobs = data.jobs.map(j => {
      const inList = rows.filter(r => OPEN.has(r.step.stage) && sameRole(r.c.role_applied, j.title)).length
      const joined = rows.filter(r => (r.step.stage === 'joining' || r.step.stage === 'done') && sameRole(r.c.role_applied, j.title) && r.joinedOn && r.joinedOn >= istDay(j.created_at)).length
      return { ...j, inList, joined }
    }).filter(j => j.is_open && j.joined < j.need)
    // Her phone's calls today matched to the list: numbers not in it (Add) and candidates with no result saved (What happened?)
    const byPhone = {}
    for (const k of data.phoneCalls) { const p = last10(k.client_phone); if (p.length < 10) continue; const x = (byPhone[p] ||= { phone: p, n: 0, secs: 0, last: k.call_at }); x.n++; x.secs += k.duration_seconds || 0; if (k.call_at > x.last) x.last = k.call_at }
    const rowByPhone = {}
    for (const r of rows) { const p = last10(r.c.phone); if (p && (!rowByPhone[p] || Date.parse(r.c.created_at) > Date.parse(rowByPhone[p].c.created_at))) rowByPhone[p] = r }
    const phoneList = Object.values(byPhone).sort((a, b) => Date.parse(b.last) - Date.parse(a.last))
    const unknownCalls = phoneList.filter(x => !rowByPhone[x.phone] && !data.teamPhones.has(x.phone))
    const unsaved = phoneList.map(x => ({ x, r: rowByPhone[x.phone] })).filter(({ r }) => r && CALL_ASK.has(r.step.stage) && !r.calls.some(k => istDay(k.call_at) === today))
    for (const u of unsaved) u.r.phoneToday = u.x // the file shows the call and asks What happened?
    return {
      rows, mine, jobs, unknownCalls, unsaved,
      // Phone log when the phone sends one (APK); else only the calls saved here.
      calls: data.phoneCalls.length
        ? { n: data.phoneCalls.length, up: data.phoneCalls.filter(k => k.duration_seconds >= 10).length, min: Math.round(data.phoneCalls.reduce((s, k) => s + (k.duration_seconds || 0), 0) / 60), saved: callsToday.length }
        : { n: callsToday.length, up: callsToday.filter(k => k.outcome !== 'no_answer').length, min: Math.round(callsToday.reduce((s, k) => s + (k.duration_seconds || 0), 0) / 60) },
      tiles: { toCall: count(['call', 'again']) + unsaved.length, interviews: count(['interview']), offers: rows.filter(r => r.offer && ['offer', 'owner', 'candidate', 'login'].includes(r.step.stage)).length, joined: rows.filter(isJoined).length },
    }
  }, [data, today])

  const open1 = (r, kind = 'file') => setSheet({ kind, id: r.c.id })
  const KIND = { call: 'call', fixint: 'int', result: 'int', offer: 'offer', fix: 'offer', owner: 'owner', send: 'link', link: 'link', login: 'login', joining: 'joining', move: 'move' }
  const act = (r) => { const k = KIND[r.step.button?.key]; if (k) open1(r, k) }
  const saved = () => { setSheet(null); load() }
  const btn = (r, cls = 'btn o sm bw') => {
    const b = r.step.button
    if (!b) return null
    const I = IC[b.key] || Send
    if (b.key === 'call') return r.c.phone
      ? <a className={cls} href={`tel:${r.c.phone.replace(/[^\d+]/g, '')}`} onClick={() => open1(r, 'call')}><I size={16} strokeWidth={1.6} />Call</a>
      : <button type="button" className={cls} onClick={() => open1(r)}><I size={16} strokeWidth={1.6} />Add number</button>
    return <button type="button" className={cls} onClick={() => act(r)}><I size={16} strokeWidth={1.6} />{b.label}</button>
  }

  const head = { home: true, action: <>
    <button type="button" className="btn o" onClick={() => setSheet({ kind: 'add', selected: true })}><UserPlus size={16} strokeWidth={1.6} />Add someone already selected</button>
    <button type="button" className="btn o" onClick={() => setSheet({ kind: 'add' })}><Plus size={16} strokeWidth={1.6} />Add applicant</button>
  </> }

  if (error) return (
    <HrFrame {...head}>
      <p className="err" role="alert">Could not load hiring. {error.message}</p>
      <button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button>
    </HrFrame>
  )
  if (!view) return (
    <HrFrame {...head}>
      <div className="skel" style={{ height: 150, marginBottom: 20 }} />
      <div className="skel" style={{ height: 84, marginBottom: 20 }} />
      <div className="skel" style={{ height: 260 }} />
    </HrFrame>
  )

  const { rows, mine, tiles, calls, jobs, unknownCalls, unsaved } = view
  const bringBack = async (r) => {
    const { error } = await supabase.from('hr_candidates').update({ stage: 'applied', reject_reason: null, rejected_at: null, rejected_by: null, next_at: null }).eq('id', r.c.id)
    if (error) return toastError(error, 'Could not bring back.')
    toastSuccess(`${r.c.name} is back in Your turn`); setTab('open'); load()
  }
  const isTimed = r => r.c.next_at && (r.c.stage === 'interview' || r.step.stage === 'again') && !r.offer
  // red first; then an interview / call-back whose time has passed, earliest first (same order as the list)
  const first = mine.find(r => r.step.tone === 'rose') || mine.filter(r => isTimed(r) && Date.parse(r.c.next_at) <= Date.now()).sort((a, b) => Date.parse(a.c.next_at) - Date.parse(b.c.next_at))[0] || mine[0]
  const timedToday = mine.filter(r => isTimed(r) && istDay(r.c.next_at) === today).sort((a, b) => Date.parse(a.c.next_at) - Date.parse(b.c.next_at))
  const hhmm = ts => ist({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts)).replace(':00', '').toUpperCase()
  const match = r => !q || `${r.c.name} ${r.c.role_applied || ''} ${r.c.phone || ''}`.toLowerCase().includes(q.toLowerCase())
  const open = rows.filter(r => OPEN.has(r.step.stage)), openAll = open
  // one person can have two candidate rows (added twice): show them once, newest row
  const joining = rows.filter(r => r.step.stage === 'joining').sort((a, b) => Date.parse(b.c.created_at || 0) - Date.parse(a.c.created_at || 0))
    .filter((r, i, all) => { const k = String(r.c.phone || '').replace(/\D/g, '').slice(-10) || r.c.id; return all.findIndex(x => (String(x.c.phone || '').replace(/\D/g, '').slice(-10) || x.c.id) === k) === i })
  const dropped = rows.filter(r => r.step.stage === 'dropped')
  const monthName = ist({ month: 'short' }).format(new Date())

  return (
    <HrFrame {...head}>
      {/* inside admin People the bar above is hidden, so its two buttons sit here */}
      {embedded && <div className="emb-acts">{head.action}</div>}
      {first ? (
        <section className="hero">
          <span className="eb"><span className="ld" />Do this first · {isTimed(first) && Date.parse(first.c.next_at) <= Date.now()
            ? `${first.c.stage === 'interview' ? 'interview' : 'call-back'} was ${daysAgoText(first.c.next_at, today) === 'today' ? 'today' : daysAgoText(first.c.next_at, today) + ' ago'} · result not saved`
            : daysAgoText(first.since, today) === 'today' ? 'added today' : `waiting ${daysAgoText(first.since, today)}`}</span>
          <div className="hr1">
            <div className="tx">
              <b className="ht"><Face id={first.c.converted_user_id || first.offer?.converted_user_id} name={first.c.name} size={32} />{first.c.name}{first.c.role_applied ? ` · ${first.c.role_applied}` : ''}</b>
              <span className="hc">{first.step.status} · {first.sub}</span>
              {timedToday.length > 0 && !(isTimed(first) && istDay(first.c.next_at) === today) && <span className="hc" style={{ marginTop: 6, display: 'flex', alignItems: 'center', gap: 6 }}><Clock size={14} strokeWidth={1.6} />Fixed time today: {timedToday.map(r => `${hhmm(r.c.next_at)} ${r.c.name.split(' ')[0]}`).join(' · ')}</span>}
            </div>
            <span className="hn num">1<small> of {mine.length}</small></span>
          </div>
          <div className="acts">{btn(first, 'btn y')}<button type="button" className="btn o" onClick={() => open1(first)}>See {first.c.name.split(' ')[0]}</button></div>
        </section>
      ) : unsaved.length || unknownCalls.length ? (
        <section className="hero">
          <span className="eb"><span className="ld" />Finish today's calls</span>
          <div className="hr1">
            <div className="tx">
              <b className="ht">{[unsaved.length && `${unsaved.length} result${unsaved.length === 1 ? '' : 's'} to save`, unknownCalls.length && `${unknownCalls.length} number${unknownCalls.length === 1 ? '' : 's'} to add`].filter(Boolean).join(' · ')}</b>
              <span className="hc">{unsaved.length ? `Start with ${unsaved[0].r.c.name}: what happened on the call?` : 'Add the people you called as applicants, or leave the ones who were not job calls.'}</span>
            </div>
            <span className="hn num">{unsaved.length + unknownCalls.length}</span>
          </div>
          {unsaved.length > 0 && <div className="acts"><button type="button" className="btn y" onClick={() => open1(unsaved[0].r, 'call')}><Phone size={16} strokeWidth={1.6} />What happened?</button></div>}
        </section>
      ) : (
        <section className="hero solo">
          <span className="eb">All caught up</span>
          <b className="hn num">0 <small>waiting for you</small></b>
          <span className="hc">New candidates and offer news show up here.</span>
        </section>
      )}

      <div className="st2">
        {[['Calls today', calls.n, 'green', Phone, `${calls.up} picked up · ${calls.min} min${calls.saved != null ? ` · ${calls.saved} saved` : ''}`], ['To call', tiles.toCall, 'blue', Clock, unknownCalls.length ? `+ ${unknownCalls.length} number${unknownCalls.length === 1 ? '' : 's'} to add` : null], ['Interviews', tiles.interviews, 'violet', Calendar],
          ['Offers out', tiles.offers, 'amber', Send], [`Joined in ${monthName}`, tiles.joined, 'rose', UserPlus]].map(([l, v, c, I, s], i) => (
          <div key={l} className="sti" style={{ '--i': i, '--tc': `var(--${c})`, '--tt': `var(--${c}-t)` }}>
            <span className="it"><I size={18} strokeWidth={1.6} /></span>
            <div><small>{l}</small><b className="num">{v}</b>{s && <small>{s}</small>}</div>
          </div>
        ))}
      </div>

      <div className="tbar">
        <div className="tabs">
          {[['open', 'Open', open.length], ['join', 'Joining', joining.length], ['rej', 'Not selected', dropped.length], ['jobs', 'Open jobs', jobs.length]].map(([k, l, n]) => (
            <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{n ? <span className="num">{n}</span> : null}</button>
          ))}
        </div>
        <input className="fld" style={{ maxWidth: 300, margin: 0 }} placeholder="Search name, role or number" aria-label="Search" value={q} onChange={e => setQ(e.target.value)} />
      </div>

      {tab === 'open' && (() => {
        const unsavedIds = new Set(q ? [] : unsaved.map(u => u.r.c.id))
        const mine = view.mine.filter(r => !unsavedIds.has(r.c.id)), open = openAll.filter(r => !unsavedIds.has(r.c.id))
        const isSet = r => isTimed(r) && istDay(r.c.next_at) <= today
        const setToday = mine.filter(r => isSet(r) && match(r)).sort((a, b) => Date.parse(a.c.next_at) - Date.parse(b.c.next_at))
        const yours = mine.filter(r => !isSet(r) && match(r)), notMine = open.filter(r => !r.step.mine && r.step.stage !== 'later' && match(r)), coming = notMine.filter(isTimed), waiting = notMine.filter(r => !isTimed(r)), later = open.filter(r => r.step.stage === 'later' && match(r)).sort((a, b) => Date.parse(a.c.next_at) - Date.parse(b.c.next_at))
        const fmtT = ts => ist({ hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(ts)).toUpperCase()
        const callLine = x => `${x.n} call${x.n === 1 ? '' : 's'} today · last ${fmtT(x.last)}${x.secs >= 10 ? ` · talked ${Math.max(1, Math.round(x.secs / 60))} min` : ' · not picked up'}`
        return setToday.length || yours.length || notMine.length || later.length || (!q && (unsaved.length || unknownCalls.length)) ? <>
          {!q && unsaved.length > 0 && <section className="grp">
            <div className="gh"><h2>Called today, result not saved</h2><span className="c num">{unsaved.length}</span><span className="sp" /><span className="gd">from your phone</span></div>
            <div className="lst">{unsaved.map(({ x, r }, i) => (
              <div key={r.c.id} className="row td" style={{ '--i': i }}>
                <UserAvatar className="av2" name={r.c.name} userId={r.c.converted_user_id || r.offer?.converted_user_id} />
                <div className="tx" onClick={() => open1(r)} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && open1(r)} style={{ cursor: 'pointer' }}><b>{r.c.name}{r.c.role_applied && <small>{r.c.role_applied}</small>}</b><span className="s2">{callLine(x)}{isTimed(r) ? ` · next: ${r.step.status}` : ''}</span></div>
                <button type="button" className="btn o sm bw" onClick={() => open1(r, 'call')}><Phone size={16} strokeWidth={1.6} />What happened?</button>
              </div>))}</div>
          </section>}
          {!q && unknownCalls.length > 0 && <section className="grp">
            <div className="gh"><h2>Called today, not in your list</h2><span className="c num">{unknownCalls.length}</span><span className="sp" /><span className="gd">new applicant? add them</span></div>
            <div className="lst">{(allUnknown ? unknownCalls : unknownCalls.slice(0, 3)).map((x, i) => (
              <div key={x.phone} className="row td" style={{ '--i': i }}>
                <span className="av2"><Phone size={16} strokeWidth={1.6} /></span>
                <div className="tx"><b className="num">{x.phone}</b><span className="s2">{callLine(x)}</span></div>
                <button type="button" className="btn o sm bw" onClick={() => setSheet({ kind: 'add', phone: x.phone })}><Plus size={16} strokeWidth={1.6} />Add as candidate</button>
              </div>))}</div>
            {unknownCalls.length > 3 && <button type="button" className="btn o sm" style={{ marginTop: 10 }} onClick={() => setAllUnknown(v => !v)}>{allUnknown ? 'Show fewer' : `Show all ${unknownCalls.length}`}</button>}
          </section>}
          <Group title="At a set time today" note="earliest on top · late in red" rows={setToday} btn={btn} onOpen={open1} late={r => Date.parse(r.c.next_at) < Date.now()} />
          <Group title="Your turn" note="red first · then oldest" rows={yours} btn={btn} onOpen={open1} />
          <Group title="Coming up" note="set time later · nothing to do now" rows={coming} btn={btn} onOpen={open1} />
          <Group title="Waiting on someone else" note="nothing to do now" rows={waiting} btn={btn} onOpen={open1} />
          <Group title="Later" note="future prospects · come back to the top a week before the date" rows={later} btn={btn} onOpen={open1} />
        </> : <p className="emp">{q ? 'No one matches.' : 'No one in the list. Add a candidate to start.'}</p>
      })()}

      {tab === 'join' && <>
        {joining.filter(match).length ? <Group title="New people" note="joining jobs and training" rows={joining.filter(match)} btn={btn} onOpen={open1} /> : <p className="emp">No one here.</p>}
        <button type="button" className="btn o" onClick={() => setSheet({ kind: 'train' })}><List size={16} strokeWidth={1.6} />Training steps by role</button>
      </>}

      {tab === 'rej' && <div className="lst">
        {dropped.filter(match).map((r, i) => (
          <div key={r.c.id} className="row td" style={{ '--i': i }}>
            <UserAvatar className="av2" name={r.c.name} userId={r.c.converted_user_id || r.offer?.converted_user_id} />
            <div className="tx" onClick={() => open1(r)} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && open1(r)} style={{ cursor: 'pointer' }}><b>{r.c.name}<small>{r.c.role_applied}</small></b>
              <span className="s2">Why: {r.c.reject_reason || (r.offer?.status === 'declined' ? 'Did not want the job' : r.offer?.status === 'no_show' ? 'Did not join' : 'No reason written')}</span></div>
            {r.c.stage === 'rejected' && !r.offer && <button type="button" className="btn o sm bw" onClick={() => bringBack(r)}><RotateCw size={16} strokeWidth={1.6} />Bring back</button>}
          </div>
        ))}
        {!dropped.filter(match).length && <p className="emp">No one here.</p>}
      </div>}

      {tab === 'jobs' && <>
        {jobs.length ? <div className="lst">
          {jobs.map((j, i) => (
            <div key={j.id} className="row td" style={{ '--i': i }}>
              <span className="av2"><Briefcase size={16} strokeWidth={1.6} /></span>
              <div className="tx"><b>{j.title}{j.city && <small>{j.city}</small>}</b>
                <span className="s2">Need {j.need} · {j.inList} in the list · {j.joined} joined</span>
                <span className="s2">{j.site ? `Posted on ${j.site}${j.posted_on ? ' · ' + ago(j.posted_on, today) : ''}` : <span className="late">Not posted yet</span>}</span></div>
              <button type="button" className="btn o sm bw" onClick={() => j.site ? setJob(j) : setPost(j)}>{j.site ? 'Edit post' : 'Post job'}</button>
            </div>
          ))}
        </div> : <p className="emp">No open jobs. Add the jobs you are hiring for.</p>}
        <button type="button" className="btn o" style={{ marginTop: 12 }} onClick={() => setJob({})}><Plus size={16} strokeWidth={1.6} />Add a job</button>
        <p className="note">A job closes by itself when enough people have joined. The owner sees this list.</p>
      </>}

      <JobSheet job={job} onClose={() => setJob(null)} onSaved={() => { setJob(null); load() }} />
      {post && <PostSheet job={post} onClose={() => setPost(null)} onSaved={() => { setPost(null); load() }} />}
      {(() => {
        const r = sheet?.id && rows.find(x => x.c.id === sheet.id)
        const p = { r, onClose: () => setSheet(null), onSaved: saved, onCancelOffer: x => open1(x, 'cancel') }
        if (sheet?.kind === 'add') return <AddSheet key={`${sheet.selected ? 's' : 'a'}${sheet.phone || ''}`} selected={!!sheet.selected} phone={sheet.phone || ''} cands={data.cands} roles={data.roles} team={data.team} onClose={() => setSheet(null)}
          onSaved={async (id, isSelected) => { if (!isSelected || !id) return saved(); setSheet(null); await load(); setSheet({ kind: 'offer', id }) }} onMany={() => setSheet({ kind: 'many' })} onOpenId={id => setSheet({ kind: 'file', id })} />
        if (sheet?.kind === 'train') return <TrainingStepsSheet onClose={() => setSheet(null)} />
        if (sheet?.kind === 'many') return <AddManySheet cands={data.cands} roles={data.roles} onClose={() => setSheet(null)} onSaved={saved} />
        if (!r) return null
        if (sheet.kind === 'call') return <CallSheet key={r.c.id} {...p} />
        if (sheet.kind === 'int') return <InterviewSheet key={r.c.id} {...p} />
        if (sheet.kind === 'move') return <InterviewSheet key={r.c.id} {...p} move />
        if (sheet.kind === 'reject') return <RejectSheet key={r.c.id} {...p} />
        if (sheet.kind === 'offer') return <OfferSheet key={r.c.id} {...p} />
        if (r.offer && sheet.kind === 'owner') return <OwnerSheet key={r.c.id} {...p} />
        if (r.offer && sheet.kind === 'link') return <LinkSheet key={r.c.id} {...p} onMakeLogin={() => open1(r, 'loginNow')} />
        if (r.offer && sheet.kind === 'cancel') return <CancelOfferSheet key={r.c.id} {...p} />
        if (r.offer && sheet.kind === 'login') return <LoginSheet key={r.c.id} {...p} />
        if (r.offer && sheet.kind === 'loginNow') return <LoginSheet key={r.c.id} {...p} direct />
        if (sheet.kind === 'joining') return <JoiningSheet key={r.c.id} {...p} />
        return <CandidateFile key={r.c.id} {...p} roles={data.roles} twins={sameName(r.c.name, r.c.phone, data.cands).filter(x => x.id !== r.c.id)} onOpenId={id => setSheet({ kind: 'file', id })} onOpen={(x, kind) => kind ? open1(x, kind) : act(x)} />
      })()}
    </HrFrame>
  )
}

function Group({ title, note, rows, btn, onOpen, late }) {
  if (!rows.length) return null
  return (
    <section className="grp">
      <div className="gh"><h2>{title}</h2><span className="c num">{rows.length}</span><span className="sp" /><span className="gd">{note}</span></div>
      <div className="lst">
        {rows.map((r, i) => (
          <div key={r.c.id} className="row td" style={{ '--i': i }}>
            <UserAvatar className="av2" name={r.c.name} userId={r.c.converted_user_id || r.offer?.converted_user_id} />
            <div className="tx" onClick={() => onOpen(r)} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && onOpen(r)} style={{ cursor: 'pointer' }}>
              <b>{r.c.name}{r.c.role_applied && <small>{r.c.role_applied}</small>}</b>
              <span className="s2" style={{ color: late?.(r) ? 'var(--rose-t)' : TONE[r.step.tone], fontWeight: 600 }}>{late?.(r) ? 'Late · ' : ''}{r.step.status}</span>
              <span className="s2">{r.sub}</span>
            </div>
            {btn(r)}
          </div>
        ))}
      </div>
    </section>
  )
}

// Add or edit a job (design H10). Closing a job keeps it, just off the list.
function JobSheet({ job, onClose, onSaved }) {
  const [f, setF] = useState({})
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (job) setF({ title: job.title || '', city: job.city || '', need: job.need || 1, site: job.site || '', posted_on: job.posted_on || '' }) }, [job])
  const set = k => e => setF(v => ({ ...v, [k]: e.target.value }))
  async function save(extra = {}) {
    if (!f.title.trim()) return toastError(null, 'Write the job name.')
    const need = Number(f.need)
    if (!Number.isInteger(need) || need < 1 || need > 50) return toastError(null, 'How many people: a number from 1 to 50.')
    setBusy(true)
    const row = { title: f.title.trim(), city: f.city.trim() || null, need, site: f.site.trim() || null, posted_on: f.posted_on || null, ...extra }
    const { error } = job.id ? await supabase.from('hr_jobs').update(row).eq('id', job.id) : await supabase.from('hr_jobs').insert(row)
    setBusy(false)
    if (error) return toastError(error, 'Could not save the job.')
    toastSuccess(extra.is_open === false ? 'Job closed.' : 'Job saved.')
    onSaved()
  }
  return (
    <HrSheet open={!!job} onClose={() => !busy && onClose()} title={job?.id ? 'Edit job' : 'Add a job'}
      footer={<>
        {job?.id && <button type="button" className="btn o" disabled={busy} onClick={() => save({ is_open: false })}>Close job</button>}
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={busy} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>
      </>}>
      <label className="lbl" htmlFor="job-title" style={{ display: 'block' }}>Job</label><input id="job-title" className="fld" value={f.title || ''} onChange={set('title')} placeholder="Telecaller" />
      <label className="lbl" htmlFor="job-city" style={{ display: 'block' }}>City</label><input id="job-city" className="fld" value={f.city || ''} onChange={set('city')} placeholder="Vadodara" />
      <label className="lbl" htmlFor="job-need" style={{ display: 'block' }}>How many people</label><input id="job-need" className="fld" inputMode="numeric" value={f.need ?? ''} onChange={set('need')} />
      <label className="lbl" htmlFor="job-site" style={{ display: 'block' }}>Posted on (site)</label><input id="job-site" className="fld" value={f.site || ''} onChange={set('site')} placeholder="Work India" />
      <label className="lbl" htmlFor="job-posted_on" style={{ display: 'block' }}>Posted date</label><DateField id="job-posted_on" className="fld" value={f.posted_on || ''} onChange={set('posted_on')} />
    </HrSheet>
  )
}

// Post job (design H10 "Post job"): ready text to copy for the job site, then mark it as posted (same hr_jobs update as JobSheet).
// Salary range is typed here only for the text; hr_jobs has no salary column, so it is not saved.
const SITES = ['Work India', 'Naukri', 'Indeed', 'Instagram', 'WhatsApp']
function PostSheet({ job, onClose, onSaved }) {
  const [pay, setPay] = useState('')
  const [site, setSite] = useState('')
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  const text = [
    `We are hiring: ${job.title}${job.city ? ' · ' + job.city : ''}`,
    `People needed: ${job.need}`,
    pay.trim() ? `Salary: ${pay.trim()} a month` : null,
    'Send your name, phone number and resume to apply.',
  ].filter(Boolean).join('\n')
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); toastSuccess('Job post copied') } catch { window.prompt('Copy this:', text) }
  }
  async function mark() {
    if (lock.current) return
    if (!site) return toastError(null, 'Pick where you posted it.')
    lock.current = true; setBusy(true)
    const { error } = await supabase.from('hr_jobs').update({ site, posted_on: istTodayISO() }).eq('id', job.id)
    lock.current = false; setBusy(false)
    if (error) return toastError(error, 'Could not mark as posted.')
    toastSuccess(`Marked as posted on ${site}`); onSaved()
  }
  return (
    <HrSheet open onClose={() => !busy && onClose()} title={'Post job · ' + job.title}
      footer={<>
        <button type="button" className="btn o" disabled={busy} onClick={copy}><Copy size={16} strokeWidth={1.6} />Copy</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={busy} onClick={mark}><Check size={16} strokeWidth={1.6} />{busy ? 'Saving…' : 'Mark as posted'}</button>
      </>}>
      <label className="lbl" htmlFor="pj-pay" style={{ display: 'block' }}>Salary range (optional)</label>
      <input id="pj-pay" className="fld" value={pay} onChange={e => setPay(e.target.value)} placeholder="₹12,000 to ₹15,000" />
      <div className="lbl">Ready to copy</div>
      <div className="msgb" style={{ whiteSpace: 'pre-line' }}>{text}</div>
      <div className="lbl">Posted on</div>
      <div className="chips" role="group" aria-label="Posted on">
        {SITES.map(x => <button key={x} type="button" className={'chip' + (site === x ? ' on' : '')} aria-pressed={site === x} onClick={() => setSite(x)}>{x}</button>)}
      </div>
      <p className="note">Copy the text, post it on the job site, then tap Mark as posted.</p>
    </HrSheet>
  )
}
