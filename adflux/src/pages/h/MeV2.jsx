// HR Me (design hr_simple.html me(), checklist E1-E7 + PS9). Score = same office_scores call the pay uses (OfficeMeV2).
// Hiring today is counted from the hiring tables. Her own talk with the owner is saved in one_on_ones (same table as the
// Monday page). Leave uses the shared RequestLeaveModal. "My profile" = the People person file, which hides every edit
// for her own file (canEditPerson).
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Send, MessageSquare, Clock, Plus, User, LogOut, RotateCw, Check, HeartHandshake, ClipboardList, Briefcase, Lightbulb, MapPin, Wallet, ChevronRight, GraduationCap } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import HrFrame from '../../components/hr/HrFrame'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO } from '../../utils/istDate'
import { openExternalUrl } from '../../utils/openExternal'
import { loadOfficeScores, monthRange } from '../../components/work/OnTimeScoreCard'
import { RequestLeaveModal } from '../../components/leads/RepDayTools'
import { Chips, useSave, must } from './CandidateSheets'
import { PersonSheet, dmy } from './PersonSheet'
import { loadPeople } from './PeopleV2'
import { groupLeaves } from '../../utils/peopleWaiting'

const dayStart = (d) => d + 'T00:00:00+05:30'
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const LEAVE_ST = { pending: ['Waiting', 'amber'], approved: ['Approved', 'green'], rejected: ['Rejected', 'rose'] }
// Her own leave, last 6 months + anything ahead, grouped like the Approvals page (one request = one row).
async function loadMyLeave(uid, today) {
  const { data, error } = await supabase.from('leaves').select('id, user_id, status, leave_type, reason, is_paid_request, is_half_day, created_at, leave_date, admin_note')
    .eq('user_id', uid).in('status', ['pending', 'approved', 'rejected']).gte('leave_date', addDays(today, -183)).order('leave_date', { ascending: false }).limit(400)
  if (error) throw error
  return groupLeaves(data).map(g => {
    const dates = [...g.dates].sort(), nd = dates.length * (g.is_half_day ? 0.5 : 1)
    const type = { unpaid_absent: 'Absent' }[g.leave_type] || (g.leave_type || '').replace(/^./, c => c.toUpperCase())
    return { key: g.ids[0], st: g.status, first: dates[0], note: g.status === 'rejected' ? g.admin_note : null,
      line: `${dates.length === 1 ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`} · ${nd} ${nd === 1 ? 'day' : 'days'}${g.is_half_day ? ' (half)' : ''} · ${type}${g.reason ? ` · "${g.reason}"` : ''}` }
  }).sort((a, b) => b.first.localeCompare(a.first))
}

async function loadMe(uid) {
  const today = istTodayISO(), month = today.slice(0, 8) + '01'
  const monday = addDays(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7))
  const [sc, calls, added, ints, offers, joined, weekOffers, notes, open, mine, rep, pc] = await Promise.all([
    // Phase 920.2: 1st to yesterday, the same range as pay, the profile and the evening report (today is not over)
    monthRange() ? loadOfficeScores(...monthRange()) : Promise.resolve([]),
    supabase.from('hr_candidate_calls').select('duration_seconds, outcome').eq('called_by', uid).gte('call_at', dayStart(today)).limit(2000),
    supabase.from('hr_candidates').select('id', { count: 'exact', head: true }).gte('created_at', dayStart(today)),
    supabase.from('hr_candidates').select('id', { count: 'exact', head: true }).eq('stage', 'interview').gte('next_at', dayStart(today)).lt('next_at', dayStart(addDays(today, 1))),
    supabase.from('hr_offers').select('id', { count: 'exact', head: true }).neq('status', 'cancelled').gte('created_at', dayStart(today)),
    supabase.from('hr_people').select('user_id', { count: 'exact', head: true }).eq('joined_on', today),
    supabase.from('hr_offers').select('status, joining_date').neq('status', 'cancelled').gte('created_at', dayStart(monday)),
    supabase.from('person_notes').select('user_id, body').eq('for_owner', true).gte('created_at', dayStart(addDays(today, -14))),
    supabase.from('one_on_ones').select('id', { count: 'exact', head: true }).eq('has_issue', true).eq('status', 'open'),
    supabase.from('one_on_ones').select('id, meeting_date, has_issue, issue, solution, status, resolved_at').eq('user_id', uid).order('meeting_date', { ascending: false }).limit(1),
    supabase.from('hr_day_reports').select('shared_at').eq('user_id', uid).eq('report_date', today).maybeSingle(),
    // Phone log (APK), same count as the Hiring page tile (Phase 903.9).
    supabase.from('call_logs').select('duration_seconds').eq('user_id', uid).eq('direction', 'outgoing').gte('call_at', dayStart(today)).limit(2000),
  ])
  const e = [calls, added, ints, offers, joined, weekOffers, notes, open, mine, pc].find(x => x.error)?.error
  if (e) throw e
  const ids = [...new Set(notes.data.map(n => n.user_id))]
  const { data: who, error: e2 } = ids.length ? await supabase.from('users').select('id, name').in('id', ids) : { data: [] }
  if (e2) throw e2
  const k = calls.data
  return {
    today, month, scoreFailed: sc === null, score: (sc || []).find(r => r.user_id === uid) || null,
    calls: pc.data.length
      ? { n: pc.data.length, up: pc.data.filter(x => x.duration_seconds >= 10).length, min: Math.round(pc.data.reduce((s, x) => s + (x.duration_seconds || 0), 0) / 60) }
      : { n: k.length, up: k.filter(x => x.outcome !== 'no_answer').length, min: Math.round(k.reduce((s, x) => s + (x.duration_seconds || 0), 0) / 60) },
    added: added.count || 0, ints: ints.count || 0, offers: offers.count || 0, joined: joined.count || 0,
    week: { offers: weekOffers.data.length, joining: weekOffers.data.filter(o => o.joining_date && o.joining_date >= today).length },
    ownerAbout: [...new Set(who.map(u => u.name))], open: open.count || 0, last: mine.data[0] || null,
    sharedAt: rep.error ? null : rep.data?.shared_at || null, // a missing record never breaks the page
  }
}

const MORE = [
  [HeartHandshake, 'Monday meeting', 'Thank-yous and one-on-ones', '/h/monday'],
  [ClipboardList, 'Roles and rules', 'Leave, pay and targets for each role', '/h/roles'],
  [Clock, 'My Work', 'Your own tasks and timer', '/my-work'],
  [Briefcase, 'Team Work', 'Everyone\'s hours and tasks', '/team-work'],
  [Lightbulb, 'Team Evening', 'Scores and next-day actions', '/coach'],
  [MapPin, 'Sales attendance', 'Who is out in the field', '/team-dashboard'],
  [Wallet, 'TA Claims', 'Travel claims to check', '/admin/ta-payouts'],
]
const rowBtn = { width: '100%', background: 'transparent', borderLeft: 0, borderRight: 0, borderBottom: 0, color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer' }

export default function MeV2() {
  const me = useAuthStore(s => s.profile)
  const signOut = useAuthStore(s => s.signOut)
  // Phase 903.13: open training -> "My training" row first (phone had no way to reach /my-onboarding)
  const [training, setTraining] = useState(0)
  useEffect(() => {
    if (!me?.id) return
    let off = false
    supabase.from('onboarding_runs').select('id', { count: 'exact', head: true }).eq('user_id', me.id).eq('status', 'active')
      .then(({ count }) => { if (!off) setTraining(count || 0) })
    return () => { off = true }
  }, [me?.id])
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  const [leave, setLeave] = useState(null) // { rows } | { err }
  const [allLeave, setAllLeave] = useState(false)
  const [error, setError] = useState(null)
  const [sheet, setSheet] = useState(null) // 'leave' | 'talk' | 'out' | { kind: 'file', data }
  const load = useCallback(() => me?.id && loadMe(me.id).then(x => { setD(x); setError(null) }, setError), [me?.id])
  useEffect(() => { load() }, [load])
  const loadLeave = useCallback(() => me?.id && loadMyLeave(me.id, istTodayISO()).then(rows => setLeave({ rows }), err => setLeave({ err })), [me?.id])
  useEffect(() => { loadLeave() }, [loadLeave])

  const sub = [me?.name, me?.designation || 'HR'].filter(Boolean).join(' · ')
  if (error) return <HrFrame title="Me" sub={sub}><p className="err" role="alert">Could not load. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!d) return <HrFrame title="Me" sub={sub}><div className="skel" style={{ height: 120, marginBottom: 16 }} /><div className="skel" style={{ height: 300 }} /></HrFrame>

  const monthName = new Date(d.month + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })
  const score = d.score?.score != null ? Math.round(d.score.score) : null
  const lines = [['Calls made', `${d.calls.n} · ${d.calls.up} picked up`], ['Talk time', d.calls.min + ' min'], ['Candidates added', d.added], ['Interviews today', d.ints], ['Offers made today', d.offers], ['Joined today', d.joined]]
  const share = async () => {
    const body = `${me.name} · HR · ${dmy(d.today)}\n` + lines.map(([l, v]) => `${l}: ${v}`).join('\n')
    openExternalUrl('https://wa.me/?text=' + encodeURIComponent(body)) // open first, on the tap
    // Phase 891: record that it was shared today (owner sees it in her People file). Means WhatsApp was opened, not that the group got it.
    const at = new Date().toISOString()
    const { error: e } = await supabase.from('hr_day_reports').upsert({ user_id: me.id, report_date: d.today, shared_at: at, body }, { onConflict: 'user_id,report_date' })
    if (e) toastError(e, 'Report opened in WhatsApp, but could not be marked as shared.')
    else setD(v => ({ ...v, sharedAt: at }))
  }
  const openFile = async () => {
    try {
      const data = await loadPeople(me.id, { includeMe: true })
      const p = data.people.find(x => x.id === me.id)
      if (!p) throw new Error('Your file was not found.')
      setSheet({ kind: 'file', data, p })
    } catch (e) { toastError(e, 'Could not open your profile.') }
  }
  const pt = ([l, v]) => <div key={l} className="pt"><div>{l}<b>{v}</b></div></div>
  const last = d.last

  return (
    <HrFrame title="Me" sub={sub}>
      <section className="hero solo"><span className="eb">Work score · {monthName}</span>
        <b className="hn num">{score ?? '-'} <small>of 100</small></b>
        <span className="hc">{score == null ? (d.scoreFailed ? 'Could not load the score. Open this page again to retry.' : 'Shows after your first working day this month') : '85 or more = full variable pay · same number your pay uses · up to yesterday'}</span></section>
      {/* Phase 901: pages that are not on the phone bar, one tap each (same idea as the telecaller Me list) */}
      <div className="lst phone-only" style={{ marginBottom: 16 }}>
        {(training > 0 ? [[GraduationCap, 'My training', 'Steps for your new job', '/my-onboarding']] : []).concat(MORE).map(([Icon, label, sub, to], i) => (
          <button key={to} type="button" className="row" style={{ ...rowBtn, '--i': i }} onClick={() => navigate(to)}>
            <Icon size={18} strokeWidth={1.6} />
            <span className="tx"><b>{label}</b><span>{sub}</span></span>
            <ChevronRight size={16} strokeWidth={1.6} />
          </button>
        ))}
      </div>
      <div className="md" style={{ position: 'static', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
        <div className="box"><h3>My hiring today<span>counted for you</span></h3>{lines.map(pt)}
          <button type="button" className="btn y" style={{ width: '100%', marginTop: 12 }} onClick={share}><Send size={16} strokeWidth={1.6} />Share evening report</button>
          <p className="note">{d.sharedAt ? `Shared today at ${new Date(d.sharedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}. The owner sees this. ` : ''}The numbers come from the Hiring page. Nothing to type.</p></div>
        <div className="box"><h3>My one-on-one with the owner<span>{last ? 'last ' + dmy(last.meeting_date) : 'not started'}</span></h3>
          {[['Talk to the owner about', d.ownerAbout.join(', ') || 'nothing yet'], ['Offers made this week', `${d.week.offers} · ${d.week.joining} joining`]].map(pt)}
          <div className="pt" role="link" tabIndex={0} style={{ cursor: 'pointer' }} onClick={() => navigate('/h/monday?tab=one')} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && navigate('/h/monday?tab=one')}><div>Team issues still open<b>{d.open}</b></div></div>
          <button type="button" className="btn o" style={{ width: '100%', marginTop: 12 }} onClick={() => setSheet('talk')}><MessageSquare size={16} strokeWidth={1.6} />Save today&apos;s talk</button>
          <p className="note">The list fills itself from notes you marked for the owner.</p></div>
        <div className="box"><h3>My leave</h3>
          <button type="button" className="btn o" style={{ width: '100%' }} onClick={() => setSheet('leave')}><Plus size={16} strokeWidth={1.6} />Ask for leave</button>
          {!leave && <div className="skel" style={{ height: 60, marginTop: 12 }} />}
          {leave?.err && <><p className="err" role="alert">Could not load your leave. {leave.err.message}</p><button type="button" className="btn o" onClick={loadLeave}><RotateCw size={16} strokeWidth={1.6} />Retry</button></>}
          {leave?.rows && (leave.rows.length ? <div style={{ marginTop: 12 }}>
            {(allLeave ? leave.rows : leave.rows.slice(0, 5)).map(x => (
              <div key={x.key} className="rr" style={{ cursor: 'default', alignItems: 'flex-start' }}>
                <span style={{ flex: 1 }}>{x.line}{x.note && <small style={{ display: 'block', marginTop: 2 }}>Owner: {x.note}</small>}</span>
                <b style={{ color: `var(--${LEAVE_ST[x.st][1]}-t)`, fontWeight: 600 }}>{LEAVE_ST[x.st][0]}</b>
              </div>))}
            {leave.rows.length > 5 && <button type="button" className="link" style={{ minHeight: 44 }} onClick={() => setAllLeave(v => !v)}>{allLeave ? 'Show less' : `Show all ${leave.rows.length}`}</button>}
          </div> : <p className="note">No leave in the last 6 months.</p>)}
          <p className="note">The owner approves your leave. Last 6 months and days ahead.</p></div>
        <div className="box"><h3>My profile</h3>
          <button type="button" className="btn o" style={{ width: '100%' }} onClick={openFile}><User size={16} strokeWidth={1.6} />Open profile</button>
          <button type="button" className="btn o" style={{ width: '100%', marginTop: 10 }} onClick={() => setSheet('out')}><LogOut size={16} strokeWidth={1.6} />Sign out</button></div>
      </div>

      {sheet === 'leave' && <RequestLeaveModal userId={me.id} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); toastSuccess('Leave request sent to the owner.'); loadLeave() }} />}
      {sheet === 'talk' && <TalkSheet me={me} today={d.today} last={last} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} />}
      {sheet === 'out' && <HrSheet open onClose={() => setSheet(null)} title="Sign out?"
        footer={<><button type="button" className="btn o" onClick={() => setSheet(null)}>Stay signed in</button>
          <button type="button" className="btn y" style={{ flex: 1 }} onClick={async () => { await signOut(); navigate('/login') }}><LogOut size={16} strokeWidth={1.6} />Sign out</button></>}>
        <p style={{ marginTop: 0 }}>Your work stays saved.</p></HrSheet>}
      {sheet?.kind === 'file' && <PersonSheet p={sheet.p} data={sheet.data} me={me} onClose={() => setSheet(null)} onOpen={() => {}} onChanged={() => {}} />}
    </HrFrame>
  )
}

// One row a day in one_on_ones for Riya herself (same columns the Monday page writes); today's row is updated in place.
function TalkSheet({ me, today, last, onClose, onSaved }) {
  const same = last?.meeting_date === today ? last : null
  const [has, setHas] = useState(same ? (same.has_issue ? 'Has an issue' : 'No issue') : '')
  const [issue, setIssue] = useState(same?.issue || '')
  const [sol, setSol] = useState(same?.solution || '')
  const s = useSave()
  const save = () => s.run(async () => {
    if (!has) throw 'Pick No issue or Has an issue.'
    const yes = has === 'Has an issue'
    if (yes && !issue.trim()) throw 'Write the issue.'
    const status = !yes ? null : same?.status === 'resolved' ? 'resolved' : 'open' // same rule as the Monday page
    must(await supabase.from('one_on_ones').upsert({
      user_id: me.id, meeting_date: today, has_issue: yes, issue: yes ? issue.trim() : null, solution: yes ? sol.trim() || null : null,
      status, resolved_at: status === 'resolved' ? same.resolved_at : null, created_by: me.id, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,meeting_date' }))
    toastSuccess("Today's talk saved"); onSaved()
  })
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title="Today's talk with the owner"
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button>
        <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save'}</button></>}>
      <Chips label="Issue" options={['No issue', 'Has an issue']} value={has} onPick={(v) => { setHas(v); s.setErr('') }} />
      {has === 'Has an issue' && <>
        <label className="lbl" htmlFor="tk-issue" style={{ display: 'block' }}>The issue</label>
        <textarea id="tk-issue" className="fld ta" value={issue} onChange={e => { setIssue(e.target.value); s.setErr('') }} />
        <label className="lbl" htmlFor="tk-sol" style={{ display: 'block' }}>What we will do (optional)</label>
        <textarea id="tk-sol" className="fld ta" value={sol} onChange={e => setSol(e.target.value)} />
      </>}
      <p className="err" role="alert">{s.err}</p>
      <p className="note">Saving again today changes today&apos;s note.</p>
    </HrSheet>
  )
}
