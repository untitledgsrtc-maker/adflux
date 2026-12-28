// HR Approvals (design hr_simple.html ap() / noA() / addLv(), checklist A1-A9, AS1, AS2).
// Leave saves copy LeavesAdminV2 (status flip / insert one row per day); forgotten time copies TeamWorkV2 (work_decide_time).
// Score re-count needs no client call: trg_leaves_recompute_score does it on every status change.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useState } from 'react'
import DateField from '../../components/work/DateField'
import { Check, X, Plus, AlertTriangle, RotateCw, Users } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import { supabase } from '../../lib/supabase'
import HrFrame from '../../components/hr/HrFrame'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { groupLeaves } from '../../utils/peopleWaiting'
import { leaveDates } from '../../utils/hrRules'
import { istTodayISO } from '../../utils/istDate'
import { fmtTimeIST, istHourOf } from '../../utils/workUtils'
import { Chips, useSave, must } from './CandidateSheets'

const TYPE = { personal: 'Personal', sick: 'Sick', bereavement: 'Bereavement', other: 'Other', unpaid_absent: 'Absent' }
const TYPE_KEY = { Personal: 'personal', Sick: 'sick', Bereavement: 'bereavement', Other: 'other' }
const WHY = { leave: ['Too many people off that day', 'Not enough notice', 'Talk to me first'], time: ['Time looks wrong', 'Task not finished', 'Talk to me first'] }
const rupees = (n) => '₹' + Math.round(n).toLocaleString('en-IN')
const day = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts))
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const daysText = (dates) => dates.length === 1 ? day(dates[0]) : `${day(dates[0])} to ${day(dates[dates.length - 1])}`
// Design ago: "6 hours" under a day, "1 day 3 hours" after.
const waitText = (ts) => {
  const h = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 3600000)), d = Math.floor(h / 24), r = h % 24
  const hrs = (n) => `${n} hour${n === 1 ? '' : 's'}`
  if (!d) return h ? hrs(h) : 'under an hour'
  return `${d} day${d === 1 ? '' : 's'}${r ? ' ' + hrs(r) : ''}`
}
// shortcut: today's leave decisions live in this browser (leaves has no decided_at column); add one if Done today must follow Riya across devices
// Phase 928: Leave history month list, 2 months ahead to 12 back (YYYY-MM)
const monthChoices = (today) => Array.from({ length: 15 }, (_, i) => { const d = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 + 2 - i, 1)); return d.toISOString().slice(0, 7) })
const monthLabel = (m) => new Date(m + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const doneKey = (uid, today) => `hrApprDone:${uid}:${today}`
const readDone = (k) => { try { return JSON.parse(localStorage.getItem(k) || '[]') } catch { return [] } }

async function loadAll(today) {
  const month = today.slice(0, 7) + '-01'
  const [ur, pr, mr, tr, dr, jr, sr, hr, cr] = await Promise.all([
    supabase.from('users').select('id, name, role, is_active').order('name'),
    supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at').eq('status', 'pending').order('created_at').limit(500),
    supabase.from('leaves').select('id, user_id, leave_date, status, is_half_day, leave_type, reason, is_paid_request, created_at').gte('leave_date', addDays(today, -40)).lte('leave_date', addDays(today, 60)).limit(2000),
    supabase.from('work_time_entries').select('id, user_id, project_id, task_label, note, started_at, ended_at, created_at').eq('status', 'pending').order('created_at').limit(200),
    supabase.from('work_time_entries').select('id, user_id, status, decided_by, decided_at, started_at').in('status', ['approved', 'declined']).gte('decided_at', month + 'T00:00:00+05:30').limit(2000),
    supabase.from('work_projects').select('id, name'),
    supabase.from('staff_incentive_profiles').select('user_id, monthly_salary'),
    supabase.from('holidays').select('holiday_date').eq('is_active', true).gte('holiday_date', addDays(today, -40)),
    supabase.from('salary_policy').select('unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from').order('effective_from', { ascending: false }).limit(1),
  ])
  const e = [ur, pr, mr, tr, dr, jr, sr, hr, cr].find(x => x.error)?.error
  if (e) throw e
  const p = cr.data[0]
  const divisor = p?.unpaid_divisor_new && p.unpaid_divisor_from && today.slice(0, 7) >= p.unpaid_divisor_from ? p.unpaid_divisor_new : (p?.unpaid_divisor || 26)
  return {
    users: ur.data.filter(u => u.is_active && u.role !== 'agency'), names: Object.fromEntries(ur.data.map(u => [u.id, u.name])), /* names include people who left, for Leave history */ leaves: groupLeaves(pr.data), monthLeaves: mr.data,
    times: tr.data, decided: dr.data, projects: Object.fromEntries(jr.data.map(x => [x.id, x.name])),
    salary: Object.fromEntries(sr.data.map(x => [x.user_id, Number(x.monthly_salary) || 0])), holidays: hr.data.map(x => x.holiday_date), divisor,
    // same rule as the pay engine: sales + telecaller stay on ÷ 26 (Phase 477), everyone else the live divisor
    div: ((role) => (id) => ['sales', 'telecaller'].includes(role[id]) ? 26 : divisor)(Object.fromEntries(ur.data.map(u => [u.id, u.role]))),
  }
}

export default function ApprovalsV2() {
  const me = useAuthStore(s => s.profile)
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [tab, setTab] = useState('all')
  const [sheet, setSheet] = useState(null) // { kind: 'reject', item } | { kind: 'add' }
  const [busy, setBusy] = useState(false)
  const today = istTodayISO()
  const dk = doneKey(me?.id, today)
  const [doneLv, setDoneLv] = useState(() => readDone(dk))
  useEffect(() => { setDoneLv(readDone(dk)) }, [dk])
  const keepDone = (list) => { setDoneLv(list); try { localStorage.setItem(dk, JSON.stringify(list)) } catch { /* ignore */ } }

  const [histMonth, setHistMonth] = useState(today.slice(0, 7))
  const [histWho, setHistWho] = useState('')
  const [histSt, setHistSt] = useState('all')
  const [histRows, setHistRows] = useState(null)
  const [histErr, setHistErr] = useState(null)
  useEffect(() => {
    if (tab !== 'hist') return
    let live = true
    setHistRows(null); setHistErr(null)
    const end = addDays(histMonth + '-01', 31).slice(0, 7) + '-01'
    supabase.from('leaves').select('id, user_id, leave_date, status, is_half_day, leave_type, reason, is_paid_request, created_at')
      .in('status', ['pending', 'approved', 'rejected']).gte('leave_date', histMonth + '-01').lt('leave_date', end).limit(3000)
      .then(({ data: d, error: e }) => { if (live) e ? setHistErr(e) : setHistRows(d) })
    return () => { live = false }
  }, [tab, histMonth, data])
  const load = useCallback(async () => { try { setData(await loadAll(istTodayISO())); setError(null) } catch (e) { setError(e) } }, [])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)

  const view = useMemo(() => {
    if (!data) return null
    const name = (id) => data.names[id] || 'Someone'
    const monthStr = today.slice(0, 7)
    const leaveItems = data.leaves.map(g => {
      const dates = [...g.dates].sort(), nd = dates.length * (g.is_half_day ? 0.5 : 1)
      const before = data.monthLeaves.filter(l => l.user_id === g.user_id && l.status === 'approved' && l.leave_date.slice(0, 7) === monthStr && !dates.includes(l.leave_date))
        .reduce((s, l) => s + (l.is_half_day ? 0.5 : 1), 0)
      const sal = data.salary[g.user_id]
      return {
        key: 'l' + g.ids[0], kind: 'leave', g, uid: g.user_id, name: name(g.user_id), since: g.created_at, label: 'Leave',
        line: `${daysText(dates)} · ${nd} ${nd === 1 ? 'day' : 'days'}${g.is_half_day ? ' (half)' : ''} · ${TYPE[g.leave_type] || g.leave_type}${g.reason ? ` · "${g.reason}"` : ''}`,
        pay: `Asked as ${g.is_paid_request ? 'paid' : 'unpaid'}${sal ? ` · cuts ${rupees(sal / data.div(g.user_id) * nd)} from pay` : ''}`,
        warn: before ? `Already has ${before} leave ${before === 1 ? 'day' : 'days'} this month.` : '',
        own: g.user_id === me?.id && me?.role === 'hr',
      }
    })
    const timeItems = data.times.map(t => ({
      key: 't' + t.id, kind: 'time', t, uid: t.user_id, name: name(t.user_id), since: t.created_at, label: 'Time added later',
      line: `${day(istDay(t.started_at))} · ${fmtTimeIST(t.started_at)} to ${fmtTimeIST(t.ended_at)} · ${t.task_label || data.projects[t.project_id] || t.note || 'No task'}`,
      early: istHourOf(t.started_at) < 7 ? `Starts at ${fmtTimeIST(t.started_at)}. Check it was not meant as PM.` : '',
      own: t.user_id === me?.id && me?.role === 'hr',
    }))
    const all = [...leaveItems, ...timeItems].sort((a, b) => Date.parse(a.since) - Date.parse(b.since))
    const mineTime = data.decided.filter(x => x.decided_by === me?.id && istDay(x.decided_at) === today)
      .map(x => ({ key: 'd' + x.id, uid: x.user_id, name: name(x.user_id), what: 'Forgotten time', ok: x.status === 'approved' }))
    const approvedLv = data.monthLeaves.filter(l => l.status === 'approved' && l.leave_date.slice(0, 7) === monthStr).reduce((s, l) => s + (l.is_half_day ? 0.5 : 1), 0)
    const rejected = groupLeaves(data.monthLeaves.filter(l => l.status === 'rejected' && l.leave_date.slice(0, 7) === monthStr)).length + data.decided.filter(x => x.status === 'declined').length
    // Phase 928: decided leave of the picked month (histRows), for the picked person or everyone, newest first
    const histAll = groupLeaves((histRows || []).filter(l => !histWho || l.user_id === histWho)).map(g => {
      const dates = [...g.dates].sort(), nd = dates.length * (g.is_half_day ? 0.5 : 1)
      const line = `${daysText(dates)} · ${nd} ${nd === 1 ? 'day' : 'days'}${g.is_half_day ? ' (half)' : ''} · ${TYPE[g.leave_type] || g.leave_type} · ${g.is_paid_request ? 'paid' : 'unpaid'}${g.reason ? ` · "${g.reason}"` : ''}`
      // Phase 929: a waiting leave keeps its Approve / Reject buttons here too (same decide() as the Leave tab)
      if (g.status === 'pending') return { key: 'h' + g.ids[0], kind: 'leave', g, st: 'pending', uid: g.user_id, name: name(g.user_id), first: dates[0], since: g.created_at, label: 'Leave', line, own: g.user_id === me?.id && me?.role === 'hr' }
      return {
        key: 'h' + g.ids[0], st: g.status, hist: true, ok: g.status === 'approved', uid: g.user_id, name: name(g.user_id), first: dates[0],
        label: g.status === 'approved' ? 'Approved' : 'Rejected', line, ids: g.ids,
        // Phase 960: HR can send back or delete leave of this month or later; older months may already be paid, own leave stays with the owner
        edit: dates[0].slice(0, 7) >= today.slice(0, 7) && g.user_id !== me?.id,
      }
    }).sort((a, b) => b.first.localeCompare(a.first))
    const histCount = { pending: 0, approved: 0, rejected: 0, all: histAll.length }
    for (const x of histAll) histCount[x.st]++
    const histItems = histSt === 'all' ? histAll : histAll.filter(x => x.st === histSt)
    return { all, leaveItems, timeItems, histItems, histCount, mineTime, month: { approvedLv, approvedTime: data.decided.filter(x => x.status === 'approved').length, rejected } }
  }, [data, today, me?.id, me?.role, histRows, histWho, histSt])

  async function decide(item, ok, why) {
    if (busy) return
    setBusy(true)
    try {
      if (item.kind === 'leave') {
        const r = await supabase.from('leaves').update(ok ? { status: 'approved' } : { status: 'rejected', admin_note: why || null }).in('id', item.g.ids).eq('status', 'pending').select('id')
        must(r)
        if (!r.data?.length) { toastSuccess('Already decided by someone else'); setSheet(null); load(); setBusy(false); return }
        keepDone([{ ids: r.data.map(d => d.id), uid: item.uid, name: item.name, ok }, ...doneLv])
      } else must(await supabase.rpc('work_decide_time', { p_entry: item.t.id, p_approve: ok }))
      toastSuccess(ok ? `Approved · ${item.name} gets a message` : `Rejected · ${item.name} gets a message`)
      setSheet(null); load()
    } catch (e) { toastError(e, ok ? 'Could not approve. Try again.' : 'Could not reject. Try again.') }
    setBusy(false)
  }
  async function undo(x) {
    if (busy) return
    setBusy(true)
    const { data, error: e } = await supabase.from('leaves').update({ status: 'pending', admin_note: null }).in('id', x.ids).eq('status', x.ok ? 'approved' : 'rejected').select('id')
    setBusy(false)
    if (e) return toastError(e, 'Could not undo.')
    keepDone(doneLv.filter(y => y.ids[0] !== x.ids[0]))
    toastSuccess(data?.length ? `${x.name}'s leave is waiting again` : 'Someone already changed this leave'); load()
  }

  const action = <button type="button" className="btn o" onClick={() => setSheet({ kind: 'add' })}><Plus size={16} strokeWidth={1.6} />Add leave</button>
  if (error) return <HrFrame title="Approvals" action={action}><p className="err" role="alert">Could not load approvals. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!view) return <HrFrame title="Approvals" action={action}><div className="skel" style={{ height: 150, marginBottom: 20 }} /><div className="skel" style={{ height: 260 }} /></HrFrame>

  const { all, leaveItems, timeItems, histItems, histCount, mineTime, month } = view
  const first = all.find(x => !x.own)
  const list = tab === 'lv' ? leaveItems : tab === 'wk' ? timeItems : tab === 'hist' ? histItems : all
  async function remove(x) {
    if (busy) return
    if (!(await confirmDialog({ title: 'Delete this leave?', message: `Delete ${x.name}'s leave (${x.line.split(' · ').slice(0, 2).join(', ')})? To change the date or type, delete it and use Add leave.`, confirmLabel: 'Delete', danger: true }))) return
    setBusy(true)
    const { data, error: e } = await supabase.from('leaves').delete().in('id', x.ids).eq('status', x.st).select('id')
    setBusy(false)
    if (e) return toastError(e, 'Could not delete.')
    toastSuccess(data?.length ? `${x.name}'s leave deleted` : 'Someone already changed this leave'); load()
  }
  const buttons = (x, big) => x.hist
    ? <>
      <span style={{ color: `var(--${x.ok ? 'green' : 'rose'}-t)`, fontWeight: 600 }}>{x.label}</span>
      {x.edit && <button type="button" className="btn o sm" disabled={busy} onClick={() => undo(x)}><RotateCw size={16} strokeWidth={1.6} />Send back</button>}
      {x.edit && <button type="button" className="btn o sm" disabled={busy} onClick={() => remove(x)}><X size={16} strokeWidth={1.6} />Delete</button>}
    </>
    : x.own
    ? <span className="s2">The owner decides your own {x.kind === 'leave' ? 'leave' : 'time'}.</span>
    : <>
      <button type="button" className={big ? 'btn y' : 'btn o sm'} disabled={busy} onClick={() => decide(x, true)}><Check size={16} strokeWidth={1.6} />Approve</button>
      <button type="button" className={big ? 'btn o' : 'btn o sm'} disabled={busy} onClick={() => setSheet({ kind: 'reject', item: x })}><X size={16} strokeWidth={1.6} />Reject</button>
    </>
  const done = [...doneLv.map(x => ({ ...x, what: 'Leave' })), ...mineTime]
  const monthName = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', month: 'long' }).format(new Date())

  return (
    <HrFrame title="Approvals" sub={all.length ? `${all.length} waiting · oldest first` : 'Nothing is waiting'} action={action}>
      {first ? (
        <section className="hero">
          <span className="eb"><span className="ld" />Oldest · waiting {waitText(first.since)}</span>
          <div className="hr1">
            <UserAvatar className="av2" name={first.name} userId={first.uid} size={44} />
            <div className="tx"><b className="ht">{first.label} · {first.name}</b><span className="hc">{first.line}{first.warn ? ' · ' + first.warn : ''}</span></div>
            <span className="hn num">1<small> of {all.length}</small></span>
          </div>
          <div className="acts">{buttons(first, true)}</div>
        </section>
      ) : (
        <section className="hero solo"><span className="eb">All caught up</span><b className="hn num">0 <small>waiting</small></b><span className="hc">Leave and forgotten time show up here.</span></section>
      )}

      <div className="tbar"><div className="tabs">
        {[['all', 'All', all.length], ['lv', 'Leave', leaveItems.length], ['wk', 'Forgotten time', timeItems.length], ['hist', 'Leave history', 0]].map(([k, l, n]) => (
          <button key={k} type="button" className={tab === k ? 'on' : ''} aria-pressed={tab === k} onClick={() => setTab(k)}>{l}{n ? <span className="num">{n}</span> : null}</button>
        ))}
      </div></div>
      <p className="note" style={{ margin: '0 0 12px' }}>Finished work tasks are approved by each team head in Team Work, not here. Travel claims go to Diya in Accounts. You can see them in each person's file.</p>

      {tab === 'hist' && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
        <select className="fld" style={{ width: 'auto', margin: 0 }} aria-label="Person" value={histWho} onChange={e => setHistWho(e.target.value)}>
          <option value="">Everyone</option>
          {Object.entries(data.names).sort((a, b) => a[1].localeCompare(b[1])).map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
        <select className="fld" style={{ width: 'auto', margin: 0 }} aria-label="Month" value={histMonth} onChange={e => setHistMonth(e.target.value)}>
          {monthChoices(today).map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}
        </select>
        {histRows && <div className="chips" role="group" aria-label="Status" style={{ margin: 0 }}>
          {[['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected'], ['all', 'All']].map(([k, l]) => (
            <button key={k} type="button" className={'chip' + (histSt === k ? ' on' : '')} aria-pressed={histSt === k} onClick={() => setHistSt(k)}>{l} <span className="num">{histCount[k]}</span></button>
          ))}
        </div>}
      </div>}
      <div className="lay">
        <div><div className="lst">
          {list.map((x, i) => (
            <div key={x.key} className="row td" style={{ '--i': i }}>
              <UserAvatar className="av2" name={x.name} userId={x.uid} />
              <div className="tx">
                <b>{x.name}<small>{x.hist ? 'Leave' : x.label}</small></b>
                <span className="s2">{x.line}</span>
                {x.early && <span className="s2" style={{ color: 'var(--rose-t)', fontWeight: 600 }}><AlertTriangle size={14} strokeWidth={1.6} /> {x.early}</span>}
                {x.warn && <span className="s2" style={{ color: 'var(--amber-t)', fontWeight: 600 }}><AlertTriangle size={14} strokeWidth={1.6} /> {x.warn}</span>}
                {x.pay && <span className="s2">{x.pay}</span>}
                {!x.hist && <span className="s2">waiting {waitText(x.since)}</span>}
              </div>
              {buttons(x)}
            </div>
          ))}
          {tab === 'hist' && histErr && <p className="err" role="alert">Could not load leave history. {histErr.message}</p>}
          {tab === 'hist' && !histRows && !histErr && <div className="skel" style={{ height: 120 }} />}
          {!list.length && (tab !== 'hist' || histRows) && <p className="emp">{tab === 'hist' ? 'No leave for this choice.' : 'Nothing here.'}</p>}
        </div></div>
        <div className="md">
          <div className="box"><h3>Done today<span>{done.length}</span></h3>
            {done.length ? done.map((x, i) => (
              <div key={i} className="rr" style={{ cursor: 'default' }}>
                <span style={{ flex: 1 }}><Face id={x.uid} name={x.name} size={24} /><b style={{ color: 'var(--ink)' }}>{x.name}</b> · {x.what} · <span style={{ color: `var(--${x.ok ? 'green' : 'rose'}-t)`, fontWeight: 600 }}>{x.ok ? 'Approved' : 'Rejected'}</span></span>
                {x.ids && <button type="button" className="link" style={{ minHeight: 44 }} disabled={busy} onClick={() => undo(x)}>Undo</button>}
              </div>
            )) : <p className="note" style={{ marginTop: 0 }}>What you approve or reject shows here. You can undo a leave today.</p>}
            {mineTime.length > 0 && <p className="note">Forgotten time cannot be undone here. Ask the team head to fix it in Team Work.</p>}
          </div>
          <div className="box"><h3>{monthName} so far</h3>
            {[['Leave days approved', month.approvedLv], ['Forgotten time approved', month.approvedTime], ['Rejected', month.rejected]].map(([l, v]) => <div key={l} className="pt"><div>{l}<b className="num">{v}</b></div></div>)}
            <p className="note">Until 31 March 2027 every approved leave day cuts pay by monthly salary ÷ 26 for sales and telecallers, ÷ {data.divisor} for everyone else, paid or unpaid. From 1 April 2027, 6 days a year are free after 12 months of work. Travel claims and travel days are checked by Diya in Accounts.</p>
          </div>
        </div>
      </div>

      {sheet?.kind === 'reject' && <RejectSheet item={sheet.item} busy={busy} onClose={() => setSheet(null)} onReject={why => decide(sheet.item, false, why)} />}
      {sheet?.kind === 'add' && <AddLeaveSheet data={data} me={me} onClose={() => setSheet(null)} onSaved={() => { setSheet(null); load() }} />}
    </HrFrame>
  )
}

// AS1 Reject: reason chips by type. Leave saves the reason in admin_note (the person sees it); forgotten time has no reason field.
function RejectSheet({ item, busy, onClose, onReject }) {
  const [why, setWhy] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const go = () => { if (!why) return setErr('Pick a reason.'); onReject(note.trim() ? `${why}: ${note.trim()}` : why) }
  return (
    <HrSheet open onClose={() => !busy && onClose()} title={`Reject · ${item.name}`}
      footer={<><button type="button" className="btn o" disabled={busy} onClick={onClose}>Cancel</button><button type="button" className="btn r" style={{ flex: 1 }} disabled={busy} onClick={go}><X size={16} strokeWidth={1.6} />{busy ? 'Saving…' : 'Reject'}</button></>}>
      <p className="gd">{item.label} · {item.line}</p>
      <div className="lbl">Why?</div><Chips label="Why" options={WHY[item.kind]} value={why} onPick={v => { setWhy(v); setErr('') }} />
      <label className="lbl" htmlFor="rj-note" style={{ display: 'block' }}>Note (optional)</label>
      <input id="rj-note" className="fld" value={note} onChange={e => setNote(e.target.value)} placeholder="One line" />
      <p className="err" role="alert">{err}</p>
      <p className="note">{item.kind === 'leave' ? `${item.name} sees this reason.` : `${item.name} gets a message that the time was declined. The reason is not sent, so tell them if needed.`}</p>
    </HrSheet>
  )
}

// AS2 Add leave for one or many people: saved as approved, one row per day (same insert as LeavesAdminV2.handleSave).
export function AddLeaveSheet({ data, me, onClose, onSaved, who: whoFirst }) { // whoFirst: pre-picked person (People > Today > Mark leave)
  const today = istTodayISO()
  const people = data.users.filter(u => !(u.id === me?.id && me?.role === 'hr')) // HR cannot add approved leave for herself (DB refuses)
  const [many, setMany] = useState(false)
  const [who, setWho] = useState(whoFirst ? [whoFirst] : [])
  const [when, setWhen] = useState('Today')
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState('')
  const [len, setLen] = useState('Full day')
  const [type, setType] = useState('Personal')
  const [paid, setPaid] = useState('')
  const [reason, setReason] = useState('')
  const s = useSave()
  const start = when === 'Yesterday' ? addDays(today, -1) : when === 'Tomorrow' ? addDays(today, 1) : when === 'Today' ? today : from
  const end = when === 'Pick dates' ? to : ''
  const plan = who.map(id => {
    const have = data.monthLeaves.filter(l => l.user_id === id && l.status !== 'rejected').map(l => l.leave_date)
    return { id, ...leaveDates(start, end, { holidays: data.holidays, existing: have }) }
  })
  const range = plan.some(p => p.ok.length > 1)
  const pick = (id) => { setWho(many ? (who.includes(id) ? who.filter(x => x !== id) : [...who, id]) : [id]); s.setErr('') }

  const save = () => s.run(async () => {
    if (!who.length) throw 'Pick a person.'
    if (when === 'Pick dates' && !from) throw 'Pick the first day.'
    if (start < addDays(today, -40) || (end && end > addDays(start, 30))) throw 'Pick days within the last 40 days, and at most 31 days at once.'
    if (!paid) throw 'Pick Paid or Unpaid.'
    if (!plan.some(p => p.ok.length)) throw 'No working days to save. Sundays, holidays and days already on leave are left out.'
    let saved = 0, collided = 0
    for (const p of plan) for (const d of p.ok) {
      const { error } = await supabase.from('leaves').insert({
        user_id: p.id, leave_date: d, leave_type: TYPE_KEY[type], reason: reason.trim() || null, status: 'approved',
        is_half_day: range ? false : len === 'Half day', is_paid_request: paid === 'Paid', created_by: me?.id,
      })
      if (!error) saved++
      else if (error.code === '23505') collided++ // already has leave that day: skip, a retry never doubles a day
      else throw error
    }
    if (!saved) throw 'Those dates already have leave.'
    toastSuccess(`Leave saved · ${saved} ${saved === 1 ? 'day' : 'days'}${collided ? ` · ${collided} already had leave` : ''}`)
    onSaved()
  })

  const name = (id) => data.names[id]
  const sal = who.length === 1 ? data.salary[who[0]] : 0
  return (
    <HrSheet open onClose={() => !s.busy && onClose()} title="Add leave for someone"
      footer={<><button type="button" className="btn o" disabled={s.busy} onClick={onClose}>Cancel</button><button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}><Check size={16} strokeWidth={1.6} />{s.busy ? 'Saving…' : 'Save leave'}</button></>}>
      <div className="lbl">Who</div>
      {many ? <div className="chips" role="group" aria-label="Who">
        {people.map(u => <button key={u.id} type="button" className={'chip' + (who.includes(u.id) ? ' on' : '')} aria-pressed={who.includes(u.id)} onClick={() => pick(u.id)}>{u.name}</button>)}
      </div> : <select className="fld" aria-label="Who" value={who[0] || ''} onChange={e => pick(e.target.value)}>
        <option value="">Pick a person</option>
        {people.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
      </select>}
      {sal > 0 && <p className="note">Each leave day cuts {rupees(sal / data.div(who[0]))} from {name(who[0])}'s pay.</p>}
      <div className="lbl">Which day</div><Chips label="Which day" options={['Yesterday', 'Today', 'Tomorrow', 'Pick dates']} value={when} onPick={setWhen} />
      {when === 'Pick dates' && <div style={{ display: 'flex', gap: 8 }}>
        <DateField className="fld" aria-label="From" value={from} min={addDays(today, -40)} max={addDays(today, 60)} onChange={e => setFrom(e.target.value)} />
        <DateField className="fld" aria-label="To (optional)" value={to} min={from} max={from ? addDays(from, 30) : undefined} onChange={e => setTo(e.target.value)} />
      </div>}
      {!range && <><div className="lbl">How long</div><Chips label="How long" options={['Full day', 'Half day']} value={len} onPick={setLen} /></>}
      <div className="lbl">Type</div><Chips label="Type" options={Object.keys(TYPE_KEY)} value={type} onPick={setType} />
      <div className="lbl">Pay</div><Chips label="Pay" options={['Paid', 'Unpaid']} value={paid} onPick={v => { setPaid(v); s.setErr('') }} />
      <label className="lbl" htmlFor="lv-reason" style={{ display: 'block' }}>Reason (optional)</label>
      <input id="lv-reason" className="fld" value={reason} onChange={e => setReason(e.target.value)} placeholder="One line, only you and the owner see it" />
      {plan.map(p => (p.ok.length || p.skipped.length) ? (
        <p key={p.id} className="note">{who.length > 1 ? name(p.id) + ': ' : ''}{p.ok.length ? `saves ${p.ok.length} ${p.ok.length === 1 ? 'day' : 'days'}` : 'nothing to save'}{p.skipped.length ? ` · left out ${p.skipped.map(x => `${day(x.date)} (${x.why.toLowerCase()})`).join(', ')}` : ''}</p>
      ) : null)}
      <p className="err" role="alert">{s.err}</p>
      <p className="note">Use this when someone tells you by phone or WhatsApp, even after the day. It is saved as approved. Right now every leave day cuts pay, paid or unpaid.</p>
      <button type="button" className="btn o" style={{ width: '100%', marginTop: 8 }} onClick={() => { setMany(!many); setWho(who.slice(0, 1)) }}><Users size={16} strokeWidth={1.6} />{many ? 'One person only' : 'Same leave for many people'}</button>
    </HrSheet>
  )
}
