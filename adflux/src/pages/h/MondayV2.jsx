// HR Monday meeting (design hr_simple.html mm() / thanks() / oneTab() / issue(), checklist M1-M7, MS1).
// Same tables and saves as MondayMeetingV2 (keep identical until switch day): thank_yous + thank_you_recipients
// (insert, recipients rolled back on error, delete), one_on_ones upsert on (user_id, meeting_date), resolve update.
// Phase 803.2 rules kept: latest Monday, admin/co_owner/agency left out, no one-on-one with HR herself, nothing pre-picked.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DateField from '../../components/work/DateField'
import { useSearchParams } from 'react-router-dom'
import { Heart, Check, Clock, MessageSquare, Plus, User, Users, X, RotateCw } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { ThanksBurst } from '../../components/v2/ThanksPopup'
import { supabase } from '../../lib/supabase'
import HrFrame from '../../components/hr/HrFrame'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO, istCurrentMonthYM } from '../../utils/istDate'
import { notThankedSince } from '../../utils/teamCounts'
import { Chips, useSave, must } from './CandidateSheets'

const TEAMS = {
  sales: 'Sales team', designer: 'Design team', video_editor: 'Video team', telecaller: 'Telecalling team',
  ops_execution: 'Operations team', accounts: 'Accounts team', office_admin: 'Office team', hr: 'HR team',
}
const teamKey = (r) => (r === 'sales_manager' ? 'sales' : r)
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
// chips show a first name, ALL-CAPS names in normal case (design: Aarti, Nikhil)
const firstName = (n) => { const w = (n || '').trim().split(/\s+/)[0] || ''; return w === w.toUpperCase() ? w.charAt(0) + w.slice(1).toLowerCase() : w }
const weekStart = (iso) => addDays(iso, -((new Date(iso + 'T00:00:00Z').getUTCDay() + 6) % 7))
const longDay = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDay = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const monthName = (ym) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

// Tiles is passed by the admin Team page only: adds the four number tiles, name chips and the All time switch.
export default function MondayV2({ Tiles }) {
  const me = useAuthStore(s => s.profile)
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'one' ? 'one' : 'thanks'
  const t0 = istTodayISO()
  // Phase 803.2: the latest Monday (today if Monday); on Sunday (off day) the coming Monday, as in the design
  const latest = new Date(t0 + 'T00:00:00Z').getUTCDay() === 0 ? addDays(t0, 1) : weekStart(t0)
  // A past meeting can be picked (?d=), so missed weeks can be filled in. Any day picks that week's Monday.
  const picked = /^\d{4}-\d{2}-\d{2}$/.test(params.get('d') || '') ? weekStart(params.get('d')) : latest
  const date = picked // Phase 978: future Mondays allowed (owner, 1 Jan 2027)
  const setDate = (v) => { const p = Object.fromEntries(params); if (v && weekStart(v) !== latest) p.d = weekStart(v); else delete p.d; setParams(p) }
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const loaded = useRef(false)

  const load = useCallback(async () => {
    const [ur, tr, or] = await Promise.all([
      supabase.from('users').select('id, name, designation, team_role, role, created_at').eq('is_active', true).order('name'),
      supabase.from('thank_yous').select('id, meeting_date, from_user_id, reason, created_at, thank_you_recipients(user_id, team_role)').order('created_at', { ascending: false }).limit(1000),
      supabase.from('one_on_ones').select('*').order('meeting_date', { ascending: false }).limit(1000),
    ])
    const e = ur.error || tr.error || or.error
    if (e) { if (loaded.current) toastError(e, 'Could not refresh.'); else setError(e); return }
    loaded.current = true
    setError(null)
    setD({
      users: ur.data.filter(u => !['admin', 'co_owner', 'agency'].includes(u.role)),
      thanks: tr.data.map(({ thank_you_recipients, ...t }) => ({ ...t, to: thank_you_recipients || [] })),
      ones: or.data,
    })
  }, [])
  useEffect(() => { load() }, [load])

  const people = useMemo(() => d ? d.users.filter(u => u.id !== me?.id) : [], [d, me?.id])
  const sub = `${longDay(date)} · thank-yous and one-on-ones`
  if (error) return <HrFrame title="Monday meeting" sub={sub}><p className="err" role="alert">Could not load. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!d) return <HrFrame title="Monday meeting" sub={sub}><div className="skel" style={{ height: 52, marginBottom: 16 }} /><div className="skel" style={{ height: 320 }} /></HrFrame>

  const todayThanks = d.thanks.filter(t => t.meeting_date === date)
  const metWeek = new Set(d.ones.filter(r => r.meeting_date >= date && r.meeting_date <= addDays(date, 6)).map(r => r.user_id))
  const met = people.filter(u => metWeek.has(u.id)).length

  return (
    <HrFrame title="Monday meeting" sub={sub}>
      <div className="tbar"><div className="tabs">
        {[['thanks', 'Thank-you', todayThanks.length], ['one', 'One-on-one', `${met} of ${people.length}`]].map(([k, l, n]) => (
          <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => { const p = Object.fromEntries(params); if (k === 'one') p.tab = 'one'; else delete p.tab; setParams(p) }}>{l}{n ? <span className="num">{n}</span> : null}</button>
        ))}
      </div>
        <label className="gd" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>Meeting
          <DateField className="fld" style={{ margin: 0, width: 'auto' }} aria-label="Meeting date" value={date} onChange={e => setDate(e.target.value)} />
        </label>
        {date !== latest && <button type="button" className="btn o" onClick={() => setDate(null)}>Back to this week</button>}
      </div>
      {tab === 'thanks'
        ? <Thanks d={d} date={date} today={todayThanks} reload={load} Tiles={Tiles} />
        : <Ones d={d} people={people} date={date} reload={load} />}
    </HrFrame>
  )
}

function Thanks({ d, date, today, reload, Tiles }) {
  const [all, setAll] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState([]) // [{ kind: 'user'|'team', id }]
  const [why, setWhy] = useState('')
  const s = useSave()
  const [sent, setSent] = useState(null)   // Phase 959: 'Thank-you sent' card after save
  const byId = useMemo(() => Object.fromEntries(d.users.map(u => [u.id, u])), [d.users])
  const teams = useMemo(() => [...new Set(d.users.map(u => teamKey(u.team_role)).filter(k => TEAMS[k]))], [d.users])
  const label = (p) => p.kind === 'team' ? TEAMS[p.id] || p.id : byId[p.id]?.name || 'Former staff'
  const recName = (r) => r.user_id ? byId[r.user_id]?.name || 'Former staff' : TEAMS[teamKey(r.team_role)] || r.team_role
  const has = (kind, id) => to.some(p => p.kind === kind && p.id === id)
  const addTo = (v) => { if (!v) return; const [kind, id] = v.split(':'); if (!has(kind, id)) setTo([...to, { kind, id }]); s.setErr('') }

  const ym = istCurrentMonthYM()
  const top = useMemo(() => {
    const c = {}
    for (const t of d.thanks) if (all || t.meeting_date.startsWith(ym)) for (const r of t.to) { const k = r.user_id || 'team:' + r.team_role; c[k] = (c[k] || 0) + 1 }
    return Object.entries(c).map(([k, n]) => ({ k, n, label: k.startsWith('team:') ? TEAMS[teamKey(k.slice(5))] || k.slice(5) : byId[k]?.name || 'Former staff' })).sort((a, b) => b.n - a.n).slice(0, 8)
  }, [d.thanks, ym, byId, all])
  const since = addDays(istTodayISO(), -28)
  const notThanked = notThankedSince(d.users, d.thanks, since)

  const save = () => s.run(async () => {
    if (!from) throw 'Pick who is thanking.'
    if (!to.length) throw 'Add at least one name or team.'
    if (!why.trim()) throw 'Write for what, in one line.'
    const { data, error } = await supabase.from('thank_yous').insert({ meeting_date: date, from_user_id: from, reason: why.trim() }).select('id').single()
    if (error) throw error
    const { error: e2 } = await supabase.from('thank_you_recipients').insert(to.map(p => p.kind === 'team' ? { thank_you_id: data.id, team_role: p.id } : { thank_you_id: data.id, user_id: p.id }))
    if (e2) { await supabase.from('thank_yous').delete().eq('id', data.id); throw e2 }
    setSent({ pics: to.map(p => ({ name: label(p), userId: p.kind === 'user' ? p.id : undefined })), names: to.map(p => p.kind === 'user' ? firstName(label(p)) : label(p)), from: { name: byId[from]?.name || '', userId: from }, why: why.trim() })
    setFrom(''); setTo([]); setWhy(''); reload()
  })
  async function remove(t) {
    if (!(await confirmDialog({ title: 'Delete thank-you?', message: `Delete "${t.reason}"? This cannot be undone.`, confirmLabel: 'Delete', danger: true }))) return
    const { error } = await supabase.from('thank_yous').delete().eq('id', t.id)
    if (error) toastError(error, 'Could not delete.'); else reload()
  }

  return <>
    {sent && <ThanksBurst pics={sent.pics} from={sent.from} kicker="Thank-you sent" title={sent.names.length > 2 ? `${sent.names.slice(0, -1).join(', ')} and ${sent.names.at(-1)}` : sent.names.join(' and ')} reason={sent.why}
      fromLine={`from ${firstName(sent.from.name)} · ${sent.names.length > 1 ? 'each gets their own popup' : 'they get a popup'}`} ms={4200} onClose={() => setSent(null)} />}
    {Tiles && <div className="adm"><Tiles items={[
      ['Thank-yous this meeting', today.length, 'rose', Heart],
      ['People thanked', new Set(today.flatMap(t => t.to.map(r => r.user_id || r.team_role))).size, 'green', Users, 'a team counts once'],
      ['Gave thanks', new Set(today.map(t => t.from_user_id)).size, 'blue', User],
      ['Not thanked in 4 weeks', notThanked.length, 'amber', Clock],
    ]} /></div>}
    <div className="two">
      <div className="box"><h3>Add a thank-you</h3>
        <label className="lbl" htmlFor="ty-from" style={{ marginTop: 0, display: 'block' }}>Who is thanking</label>
        <select id="ty-from" className="fld" value={from} onChange={e => { setFrom(e.target.value); s.setErr('') }}>
          <option value="">Pick a person</option>
          {d.users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <div className="lbl">Thanks to</div>
        {Tiles && <div className="chips">
          {[...d.users.filter(u => u.id !== from).map(u => ['user', u.id, firstName(u.name)]), ...teams.map(k => ['team', k, TEAMS[k]])].map(([kind, id, l]) =>
            <button key={kind + id} type="button" className={'chip' + (has(kind, id) ? ' on' : '')} aria-pressed={has(kind, id)} title={label({ kind, id })}
              onClick={() => has(kind, id) ? setTo(to.filter(p => !(p.kind === kind && p.id === id))) : addTo(kind + ':' + id)}>{kind === 'user' && <Face id={id} name={l} size={22} />}{l}</button>)}
        </div>}
        {!Tiles && <div className="chips">
          {to.map(p => <button key={p.kind + p.id} type="button" className="chip on" aria-label={`Remove ${label(p)}`} onClick={() => setTo(to.filter(x => x !== p))}>{label(p)} <X size={14} strokeWidth={1.6} /></button>)}
          <select className="fld" style={{ width: 'auto', margin: 0 }} aria-label="Add a name or team" value="" onChange={e => addTo(e.target.value)}>
            <option value="">{to.length ? 'Add more' : 'Add a name or team'}</option>
            {teams.filter(k => !has('team', k)).map(k => <option key={k} value={'team:' + k}>{TEAMS[k]}</option>)}
            {d.users.filter(u => u.id !== from && !has('user', u.id)).map(u => <option key={u.id} value={'user:' + u.id}>{u.name}</option>)}
          </select>
        </div>}
        <label className="lbl" htmlFor="ty-why" style={{ display: 'block' }}>For what</label>
        <input id="ty-why" className="fld" maxLength={200} value={why} onChange={e => { setWhy(e.target.value); s.setErr('') }} placeholder="One line. Example: got the quote out in one day" />
        <p className="err" role="alert">{s.err}</p>
        <button type="button" className="btn y" style={{ width: '100%', marginTop: 6 }} disabled={s.busy} onClick={save}><Heart size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Add thank-you'}</button>
        <p className="note">One thank-you can name many people. A team counts once.</p>
      </div>
      <div className="box"><h3>Most thanked<span>{all ? 'All time' : monthName(ym)}</span></h3>
        {Tiles && <div className="chips" style={{ marginBottom: 12 }}>{[[false, 'This month'], [true, 'All time']].map(([v, l]) => <button key={l} type="button" className={'chip' + (all === v ? ' on' : '')} aria-pressed={all === v} onClick={() => setAll(v)}>{l}</button>)}</div>}
        {top.length ? top.map(x => <div key={x.k} className="pt"><div><span><Face id={byId[x.k] && x.k} name={x.label} />{x.label}</span><b className="num">{x.n}</b></div><i><em style={{ width: `${x.n / top[0].n * 100}%` }} /></i></div>)
          : <p className="note" style={{ marginTop: 0 }}>No thank-yous this month yet.</p>}
      </div>
    </div>
    <div className="two" style={{ marginTop: 16 }}>
      <div className="box"><h3>This meeting<span>{today.length}</span></h3>
        {today.length ? today.map(t => (
          <div key={t.id} className="rr" style={{ cursor: 'default', alignItems: 'flex-start', padding: '8px 4px' }}>
            <span style={{ flex: 1, fontSize: 14 }}><Face id={t.from_user_id} name={byId[t.from_user_id]?.name} /><b style={{ color: 'var(--ink)' }}>{byId[t.from_user_id]?.name || 'Former staff'}</b> thanked <b style={{ color: 'var(--ink)' }}>{t.to.map(recName).join(', ')}</b><br />"{t.reason}"</span>
            <button type="button" className="ib" aria-label="Delete" onClick={() => remove(t)}><X size={16} strokeWidth={1.6} /></button>
          </div>
        )) : <p className="emp">No thank-yous for this meeting yet.</p>}
      </div>
      <div className="box"><h3>Not thanked in 4 weeks<span>{notThanked.length}</span></h3>
        <div className="chips">
          {notThanked.map(u => <button key={u.id} type="button" className="chip" onClick={() => { if (!has('user', u.id)) setTo([...to, { kind: 'user', id: u.id }]); window.scrollTo(0, 0) }}><Plus size={14} strokeWidth={1.6} /><Face id={u.id} name={u.name} size={22} />{firstName(u.name)}</button>)}
          {!notThanked.length && <p className="note" style={{ margin: 0 }}>Everyone was thanked.</p>}
        </div>
        <p className="note">Only you see this list. A thank-you to a team counts for everyone in it. Tap a name to put it in the form.</p>
      </div>
    </div>
  </>
}

function Ones({ d, people, date, reload }) {
  const [sheet, setSheet] = useState(null) // user
  const s = useSave()
  const thisWeek = useMemo(() => {
    const m = {}
    for (const r of d.ones) if (r.meeting_date >= date && r.meeting_date <= addDays(date, 6) && !m[r.user_id]) m[r.user_id] = r
    return m
  }, [d.ones, date])
  const lastBefore = (uid) => d.ones.find(r => r.user_id === uid && r.meeting_date < date)
  const lastText = (uid) => { const r = lastBefore(uid); return r ? shortDay(r.meeting_date) : 'never' }
  const open = d.ones.filter(r => r.status === 'open')
  const byId = Object.fromEntries(d.users.map(u => [u.id, u]))
  const left = people.filter(u => !thisWeek[u.id]), done = people.length - left.length, next = left[0]

  // Same row as MondayMeetingV2.save; the meeting row is on this Monday, an existing row this week is updated in place.
  const write = (u, v) => {
    const old = thisWeek[u.id]
    return supabase.from('one_on_ones').upsert({
      user_id: u.id, meeting_date: old?.meeting_date || date, has_issue: v.has_issue,
      issue: v.has_issue ? v.issue.trim() || null : null, solution: v.has_issue ? v.solution.trim() || null : null,
      status: v.has_issue ? v.status : null,
      resolved_at: v.has_issue && v.status === 'resolved' ? (old?.resolved_at || new Date().toISOString()) : null,
      remarks: old?.remarks ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: 'user_id,meeting_date' })
  }
  const noIssue = (u) => s.run(async () => {
    must(await write(u, { has_issue: false }))
    toastSuccess(`Saved · ${u.name} · no issue`); await reload()
  })
  const solve = (r) => s.run(async () => {
    must(await supabase.from('one_on_ones').update({ status: 'resolved', resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', r.id))
    toastSuccess('Marked solved'); await reload()
  })

  const line = (u) => {
    const r = thisWeek[u.id]
    if (!r) return <span className="s2">Not met yet · last met {lastText(u.id)}</span>
    if (!r.has_issue) return <span className="s2" style={{ fontWeight: 600, color: 'var(--green-t)' }}>No issue · saved</span>
    return <span className="s2" style={{ fontWeight: 600, color: `var(--${r.status === 'open' ? 'amber' : 'green'}-t)` }}>{r.status === 'open' ? 'Issue open · ' : 'Issue solved · '}{r.issue}</span>
  }

  return <>
    {next ? (
      <section className="hero">
        <span className="eb"><span className="ld" />Next person · {done} of {people.length} met this week</span>
        <div className="hr1">
          <UserAvatar className="av2" name={next.name} userId={next.id} size={44} />
          <div className="tx"><b className="ht">{next.name} · {next.designation || 'Team'}</b><span className="hc">Last met {lastText(next.id)}. Ask how the week went. One tap if all is fine.</span></div>
          <span className="hn num">{done}<small> of {people.length}</small></span>
        </div>
        <div className="acts">
          <button type="button" className="btn y" disabled={s.busy} onClick={() => noIssue(next)}><Check size={16} strokeWidth={1.6} />No issue</button>
          <button type="button" className="btn o" onClick={() => setSheet(next)}><MessageSquare size={16} strokeWidth={1.6} />Has an issue</button>
        </div>
      </section>
    ) : (
      <section className="hero solo"><span className="eb">Done for this week</span><b className="hn num">{done} <small>of {people.length} met</small></b><span className="hc">Everyone has a one-on-one this week.</span></section>
    )}
    {s.err && <p className="err" role="alert">{s.err}</p>}
    <div className="lay">
      <div><div className="lst">
        {people.map((u, i) => (
          <div key={u.id} className="row td" style={{ '--i': i }}>
            <UserAvatar className="av2" name={u.name} userId={u.id} />
            <div className="tx"><b>{u.name}<small>{u.designation || ''}</small></b>{line(u)}</div>
            {thisWeek[u.id]
              ? <button type="button" className="btn o sm bw" onClick={() => setSheet(u)}>{thisWeek[u.id].has_issue ? 'Open' : 'Change'}</button>
              : <><button type="button" className="btn o sm" disabled={s.busy} onClick={() => noIssue(u)}><Check size={16} strokeWidth={1.6} />No issue</button>
                <button type="button" className="btn o sm" onClick={() => setSheet(u)}>Has an issue</button></>}
          </div>
        ))}
        {!people.length && <p className="emp">No team members yet.</p>}
      </div></div>
      <div className="md">
        <div className="box"><h3>Open issues<span>{open.length}</span></h3>
          {open.length ? open.map(r => (
            <div key={r.id} style={{ padding: '8px 0', borderTop: '1px solid var(--line)', fontSize: 13 }}>
              <Face id={r.user_id} name={byId[r.user_id]?.name} size={24} /><b>{byId[r.user_id]?.name || 'Former staff'}</b> · {shortDay(r.meeting_date)}<br />{r.issue}
              {r.solution && <><br /><span style={{ color: 'var(--muted)' }}>Plan: {r.solution}</span></>}
              <br /><button type="button" className="link" style={{ minHeight: 44 }} disabled={s.busy} onClick={() => solve(r)}><Check size={14} strokeWidth={1.6} /> Mark solved</button>
            </div>
          )) : <p className="note" style={{ marginTop: 0 }}>No open issues.</p>}
        </div>
        <div className="box"><p className="note" style={{ marginTop: 0 }}>Only you and the owner can see one-on-ones. The team cannot.</p></div>
      </div>
    </div>
    {sheet && <IssueSheet u={sheet} row={thisWeek[sheet.id]} last={lastBefore(sheet.id)} write={write} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); reload() }} />}
  </>
}

// MS1: the issue, what we will do, solved or not; "No issue after all" saves a no-issue row.
function IssueSheet({ u, row, last, write, onClose, onSaved }) {
  const [issue, setIssue] = useState(row?.has_issue ? row.issue || '' : '')
  const [plan, setPlan] = useState(row?.has_issue ? row.solution || '' : '')
  const [solved, setSolved] = useState(row?.has_issue && row.status === 'resolved' ? 'Solved' : 'Still open')
  const s = useSave()
  const dirty = issue !== (row?.has_issue ? row.issue || '' : '') || plan !== (row?.has_issue ? row.solution || '' : '') || solved !== (row?.has_issue && row.status === 'resolved' ? 'Solved' : 'Still open')
  const close = async () => { if (s.busy) return; if (dirty && !(await confirmDialog({ title: 'Leave without saving?', message: 'What you typed will be lost.', confirmLabel: 'Leave', danger: true }))) return; onClose() }
  const save = (has) => s.run(async () => {
    if (has && !issue.trim()) throw 'Write the issue first.'
    must(await write(u, { has_issue: has, issue, solution: plan, status: solved === 'Solved' ? 'resolved' : 'open' }))
    toastSuccess(has ? `Saved · ${u.name}` : `Saved · ${u.name} · no issue`); onSaved()
  })
  return (
    <HrSheet open onClose={close} title={`One-on-one · ${u.name}`}
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={() => save(false)}>No issue after all</button><button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={() => save(true)}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save'}</button></>}>
      <Face id={u.id} name={u.name} size={40} />
      <label className="lbl" htmlFor="oo-issue" style={{ marginTop: 0, display: 'block' }}>The issue</label>
      <textarea id="oo-issue" className="fld ta" value={issue} onChange={e => { setIssue(e.target.value); s.setErr('') }} placeholder="What is the problem?" />
      <label className="lbl" htmlFor="oo-plan" style={{ display: 'block' }}>What we will do</label>
      <textarea id="oo-plan" className="fld ta" value={plan} onChange={e => setPlan(e.target.value)} placeholder="The plan, and who does it" />
      <div className="lbl">Is it solved?</div><Chips label="Is it solved?" options={['Still open', 'Solved']} value={solved} onPick={setSolved} />
      <p className="err" role="alert">{s.err}</p>
      <p className="note">Past weeks: {last ? `last met ${shortDay(last.meeting_date)}, ${last.has_issue ? (last.status === 'open' ? 'issue still open' : 'issue solved') : 'no issue'}` : 'no earlier one-on-one'}.</p>
    </HrSheet>
  )
}
