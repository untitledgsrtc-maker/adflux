// The four pages behind the technician's Me tab, opened in place as sheets (ops_simple.html, sheets
// slips / leave / calls / work). Same reads and saves as the shared old pages, which stay unchanged
// for every other role: SalarySlipsCard, TcLeaveSheet + RepLeaveHistory, CallLogsV2, MyWorkV2.
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { buildLeaveDates } from '../../utils/leaveDates'
import { tagStationCalls, dropTapDoubles } from '../../utils/stationCalls'
import { workRpc } from '../../utils/workFinish'
import { Bi, Btn, G, Ic, Pill, Seg, Sel, Sheet, Tile, useLg } from './ui'

// brings the PDF library: load it only when the slips are opened
const SalarySlipsCard = lazy(() => import('../incentives/SalarySlipsCard')
  .catch(() => ({ default: () => <Bad retry={() => window.location.reload()} /> })))   // offline, or an old file after an update

const TZ = 'Asia/Kolkata'
const dayTxt = d => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-GB', { timeZone: TZ, day: '2-digit', month: 'short' })
const timeTxt = iso => new Date(iso).toLocaleTimeString('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' })
const durTxt = s => { s = Number(s) || 0; return s >= 60 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${s}s` }

const Wait = () => <div className="row mu"><Ic n="loader" /><G t="લોડ થાય છે · Loading" /></div>
const Bad = ({ retry }) => <div className="errrow" role="alert"><Ic n="alert" /><span style={{ flex: 1 }}><G t="લોડ ન થયું. ઇન્ટરનેટ તપાસો. · Could not load. Check the internet." /></span><Btn sm onClick={retry}><G t="ફરી · Try again" /></Btn></div>
const None = ({ t }) => <div className="mu" style={{ padding: '8px 0' }}><G t={t} /></div>
const Row = ({ icon, tone, title, sub, right }) => <div className="row" style={{ padding: '12px 0', gap: 12, minHeight: 56 }}>{icon && <Tile n={icon} tone={tone} s={36} />}
  <span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}><b>{title}</b>{sub && <div className="mu sm">{sub}</div>}</span>{right}</div>

export function SlipsSheet({ onClose }) {
  return <Sheet title={<G t="પગાર સ્લિપ · Salary slips" />} onClose={onClose}><div className="mu sm"><G t="Slip દબાવો, PDF ખૂલશે. · Press Slip to open the PDF." /></div><div className="oxslips"><Suspense fallback={<Wait />}><SalarySlipsCard /></Suspense></div></Sheet>
}

const TYPES = [['personal', 'અંગત · Personal'], ['sick', 'બીમારી · Sick'], ['vacation', 'રજા · Vacation'], ['bereavement', 'પરિવારમાં અવસાન · Bereavement'], ['other', 'બીજું · Other']]
const LSTAT = { pending: ['wa', 'બાકી · Waiting'], approved: ['ok', 'મંજૂર · Approved'], rejected: ['da', 'નામંજૂર · Rejected'], cancelled: ['n', 'રદ · Cancelled'] }

export function LeaveSheet({ uid, onClose, show }) {
  const lg = useLg()
  const [date, setDate] = useState(istTodayISO())
  const [end, setEnd] = useState('')
  const [type, setType] = useState('personal')
  const [half, setHalf] = useState(false)
  const [reason, setReason] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)   // section 47: one save per tap
  const [mine, setMine] = useState(null)
  const [bad, setBad] = useState(false)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('leaves').select('id, leave_date, leave_type, status, is_half_day, admin_note').eq('user_id', uid).order('leave_date', { ascending: false }).limit(20)
    setBad(!!error); if (!error) setMine(data || [])
  }, [uid])
  useEffect(() => { load() }, [load])

  const send = async () => {
    if (latch.current) return
    if (!date) return setErr('તારીખ પસંદ કરો. · Pick a date.')
    if (!reason.trim()) return setErr('કારણ લખો. · Write a short reason.')
    const dates = buildLeaveDates(date, end)
    if (!dates.length) return setErr('રવિવારે રજાની જરૂર નથી. · Sunday is already off. Pick a working day.')
    latch.current = true; setBusy(true); setErr('')
    let saved = 0, hard = false
    try {
      for (const d of dates) {
        const { error } = await supabase.from('leaves').insert({
          user_id: uid, leave_date: d, leave_type: type, reason: reason.trim(), status: 'pending',
          is_half_day: dates.length > 1 ? false : half, is_paid_request: false, created_by: uid,
        })
        if (!error) { saved++; continue }
        if (error.code === '23505') continue   // that day is already on leave
        hard = true; break
      }
    } catch { hard = true }
    latch.current = false; setBusy(false)
    if (saved) load()
    if (hard) return setErr(saved ? 'અમુક દિવસ જ મોકલાયા. ફરી મોકલો. · Only some days were sent. Press Send again.' : 'મોકલાયું નહીં. ફરી પ્રયત્ન કરો. · Could not send. Try again.')
    if (!saved) return setErr('આ તારીખે રજા પહેલેથી છે. · You already have leave on those dates.')
    setReason(''); setEnd('')
    show({ t: 'રજાની અરજી મોકલી · Leave request sent' })
  }

  return <Sheet title={<G t="રજા માંગો · Ask for leave" />} onClose={() => !busy && onClose()}
    footer={<Btn kind="pri" lg full icon="send" disabled={busy} onClick={send}><G t={busy ? 'મોકલાય છે · Sending' : 'મોકલો · Send'} /></Btn>}>
    <label style={{ display: 'grid', gap: 8 }}><span className="lbl"><G t="તારીખ · Date" /></span><input className="inp" type="date" min={istTodayISO()} value={date} onChange={e => setDate(e.target.value)} /></label>
    <label style={{ display: 'grid', gap: 8 }}><span className="lbl"><G t="છેલ્લો દિવસ, એકથી વધુ દિવસ હોય તો · Last day, if more than one" /></span><input className="inp" type="date" min={date} value={end} onChange={e => setEnd(e.target.value)} /></label>
    {!(end > date) && <div style={{ display: 'grid', gap: 8 }}><span className="lbl"><G t="દિવસ · Day" /></span><Seg full value={half ? 'h' : 'f'} onChange={k => setHalf(k === 'h')} opts={[['f', <G key="f" t="આખો દિવસ · Full day" />], ['h', <G key="h" t="અડધો · Half day" />]]} /></div>}
    <div style={{ display: 'grid', gap: 8 }}><span className="lbl"><G t="પ્રકાર · Type" /></span><Sel label="Leave type" value={type} onChange={setType} opts={TYPES.map(([k, t]) => [k, lg(t)])} /></div>
    <label style={{ display: 'grid', gap: 8 }}><span className="lbl"><G t="કારણ · Reason" /></span><input className="inp" maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></label>
    {/* free paid days start 1 Apr 2027 (Phase 893) */}
    <div className="mu sm">{date < '2027-04-01' ? <G t="મંજૂર થયેલી દરેક રજાનો પગાર કપાય છે. HR મંજૂર કરે છે. · Every approved leave day cuts pay. HR approves it." /> : <G t="HR મંજૂર કરે છે. · HR approves it." />}</div>
    {err && <div className="errrow" role="alert"><Ic n="alert" /><span><G t={err} /></span></div>}
    <section><span className="lbl"><G t="મારી રજા · My leaves" /></span>
      {bad ? <Bad retry={load} /> : !mine ? <Wait /> : !mine.length ? <None t="હજી કોઈ રજા નથી · No leave yet" /> : <div className="list">{mine.map(l => {
        const [tone, t] = LSTAT[l.status] || ['n', l.status]
        return <Row key={l.id} title={<span className="num">{dayTxt(l.leave_date)}</span>} sub={<><G t={l.is_half_day ? 'અડધો દિવસ · Half day' : 'આખો દિવસ · Full day'} />{l.admin_note ? ` · ${l.admin_note}` : ''}</>} right={<Pill tone={tone}>{t}</Pill>} />
      })}</div>}</section>
  </Sheet>
}

export function CallsSheet({ uid, contacts, onClose }) {
  const [day, setDay] = useState('today')
  const [rows, setRows] = useState(null)
  const [bad, setBad] = useState(false)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let off = false
    setRows(null); setBad(false)
    const d = day === 'today' ? istTodayISO() : istTodayPlusDays(-1)
    supabase.from('call_logs').select('id, call_at, direction, duration_seconds, client_phone, notes')
      .eq('user_id', uid).gte('call_at', `${d}T00:00:00+05:30`).lte('call_at', `${d}T23:59:59.999+05:30`)
      .order('call_at', { ascending: false }).limit(500)
      .then(({ data, error }) => { if (off) return; if (error) setBad(true); else setRows(tagStationCalls(dropTapDoubles(data || []), contacts)) })
    return () => { off = true }
    // contacts reload every few seconds with the page; names are matched once per open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, day, tick])
  return <Sheet title={<G t="મારા કૉલ · My calls" />} onClose={onClose}>
    <Seg full value={day} onChange={setDay} opts={[['today', <G key="t" t="આજે · Today" />], ['yday', <G key="y" t="ગઈકાલે · Yesterday" />]]} />
    {bad ? <Bad retry={() => setTick(n => n + 1)} /> : !rows ? <Wait /> : !rows.length ? <None t="કોઈ કૉલ નથી · No calls" /> : <>
      <div className="mu sm"><b className="num">{rows.length}</b> <G t="કૉલ · calls" /> · <b className="num">{rows.filter(r => r.station).length}</b> <G t="સ્ટેશનના નંબર · to station numbers" /></div>
      <div className="list">{rows.map(r => {
        const missed = r.direction === 'missed'
        return <Row key={r.id} icon="phone" tone={missed ? 'da' : r.station ? 'ok' : 'n'} title={r.station || <span className="num">{r.client_phone || '—'}</span>}
          sub={<><G t={missed ? 'ચૂકી ગયેલો · Missed' : r.direction === 'incoming' ? 'આવેલો · Incoming' : 'કરેલો · Outgoing'} />{!missed && <> · <span className="num">{durTxt(r.duration_seconds)}</span></>}</>}
          right={<span className="mu sm num" style={{ whiteSpace: 'nowrap' }}>{timeTxt(r.call_at)}</span>} />
      })}</div></>}
  </Sheet>
}

export function WorkSheet({ uid, onClose, show, onOld }) {
  const [parts, setParts] = useState(null)
  const [run, setRun] = useState(null)
  const [bad, setBad] = useState(false)
  const [busy, setBusy] = useState(false)
  const latch = useRef(false)
  const load = useCallback(async () => {
    const [p, r] = await Promise.all([
      supabase.from('work_task_parts').select('id, label, due_date, due_time, status, finished_at, postponed_until, task:work_tasks(title, due_date)')
        .eq('assignee_id', uid).or(`status.neq.finished,finished_at.gte.${istTodayPlusDays(-14)}T00:00:00+05:30`).order('due_date', { ascending: true, nullsFirst: false }).limit(300),
      supabase.from('work_time_entries').select('id, part_id, started_at, task_label').eq('user_id', uid).is('ended_at', null).maybeSingle(),
    ])
    setBad(!!(p.error || r.error))
    if (!p.error && !r.error) { setParts((p.data || []).map(x => ({ ...x, due_date: x.due_date || x.task?.due_date || null }))); setRun(r.data || null) }
  }, [uid])
  useEffect(() => { load() }, [load])
  const act = async (name, args, done) => {
    if (latch.current) return
    latch.current = true; setBusy(true)
    let error
    try { ({ error } = await workRpc(name, args)) } catch (e) { error = e }
    latch.current = false; setBusy(false)
    show(error ? { icon: 'alert', t: error.message || 'સાચવાયું નહીં · Could not save' } : { t: done })
    load()
  }
  const today = istTodayISO()
  const open = (parts || []).filter(p => p.status !== 'finished').sort((a, b) => ((a.due_date || '9999') + (a.due_time || '99')).localeCompare((b.due_date || '9999') + (b.due_time || '99')))
  const done = (parts || []).filter(p => p.status === 'finished').sort((a, b) => String(b.finished_at).localeCompare(String(a.finished_at)))
  const name = p => [p.task?.title || 'Task', p.label].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')
  const due = p => p.status === 'postponed' ? <><G t="પાછળ ધકેલ્યું · Moved to" /> {p.postponed_until ? dayTxt(p.postponed_until) : <G t="પછી · later" />}</>
    : !p.due_date ? <G t="તારીખ નથી · No due date" />
      : p.due_date === today ? <G t="આજે પૂરું કરો · Due today" />
        : <span style={p.due_date < today ? { color: 'var(--daT)' } : null}><G t={p.due_date < today ? 'મોડું, તારીખ · Late, was due' : 'તારીખ · Due'} /> {dayTxt(p.due_date)}</span>
  return <Sheet title={<G t="ઓફિસનું કામ · Work from office" />} onClose={onClose}>
    {bad && <Bad retry={load} />}
    {!bad && !parts && <Wait />}
    {run && <div className="okrow"><Ic n="clock" /><span style={{ flex: 1 }}><G t="ટાઈમર ચાલુ · Timer on since" /> <b className="num">{timeTxt(run.started_at)}</b>{run.task_label ? ` · ${run.task_label}` : ''}</span><Btn sm disabled={busy} onClick={() => act('work_clock_stop', {}, 'ટાઈમર બંધ · Timer stopped')}><G t="રોકો · Stop" /></Btn></div>}
    {parts && (open.length ? <div className="list">{open.map(p => <div key={p.id} style={{ padding: '12px 0', display: 'grid', gap: 10 }}>
      <div className="row" style={{ gap: 12 }}><Tile n="brief" tone="y" s={36} /><span style={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}><b>{name(p)}</b><div className="mu sm">{due(p)}</div></span></div>
      <div className="row" style={{ gap: 8 }}>{p.status === 'postponed' ? <Btn icon="arrow" disabled={busy} style={{ flex: 1 }} onClick={() => act('work_move_part', { p_part: p.id, p_to: 'assigned' }, 'કામ પાછું આવ્યું · Task is back')}><G t="પાછું લાવો · Bring back" /></Btn> : <>{run?.part_id !== p.id && <Btn icon="clock" disabled={busy} style={{ flex: 1 }} onClick={() => act('work_clock_start', { p_project: null, p_label: null, p_part: p.id }, 'કામ શરૂ · Started')}><G t="શરૂ કરો · Start" /></Btn>}
        <Btn kind="pri" icon="check" disabled={busy} style={{ flex: 1 }} onClick={() => act('work_finish_part', { p_part: p.id, p_note: null }, 'કામ પૂરું · Finished')}><G t="પૂરું · Done" /></Btn></>}</div></div>)}</div>
      : <div className="okrow"><Ic n="checkc" /><G t="ઓફિસનું કોઈ કામ બાકી નથી · No office work waiting" /></div>)}
    {done.length > 0 && <section><span className="lbl"><G t="છેલ્લા 14 દિવસમાં પૂરું · Finished in the last 14 days" /></span><div className="list">{done.map(p => <Row key={p.id} icon="check" tone="ok" title={name(p)} sub={<span className="num">{dayTxt(new Date(p.finished_at).toLocaleDateString('en-CA', { timeZone: TZ }))}</span>} />)}</div></section>}
    <Btn full icon="arrow" onClick={onOld}><Bi g="કલાક, કેલેન્ડર, કામ માંગો" e="Hours, calendar, ask for work" /></Btn>
  </Sheet>
}
