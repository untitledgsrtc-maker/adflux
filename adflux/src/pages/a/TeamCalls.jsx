// Team > Calls (design admin_minimal.html b_calls()): everyone's calls, or one person's. Read only, same call_logs rows as CallLogsV2.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CheckCircle2, PhoneIncoming, PhoneMissed, PhoneOutgoing, Play, Plus } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import CallInsightNote from '../../components/calls/CallInsightNote'
import RecordingPlayer from '../../components/calls/RecordingPlayer'
import HrSheet from '../../components/hr/HrSheet'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { supabase } from '../../lib/supabase'
import { istDayOf, istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import { cleanPhone } from '../../utils/phone'
import { callStats, cleanCalls, findCalls, isTap, secText, typeOf } from '../../utils/teamCalls'
import { Bar, Box, ChipRow, Failed, Loading, Table, Tiles } from './adminUi'

const RANGES = [['today', 'Today'], ['yday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month'], ['pick', 'Pick dates']]
const TYPES = [['outgoing', 'Outgoing', 'blue'], ['incoming', 'Incoming', 'green'], ['missed', 'Missed', 'rose']]
const COLS = 'id, user_id, call_at, direction, duration_seconds, client_phone, lead_id, notes, recording_url, lead:lead_id(id, name)'
const PAGE = 1000, MAX = 40 // shortcut: newest 40,000 rows at most (Dec 2026 passed 17,000 by the 23rd, taps included), move the counts to the database past that
const first = (n) => (n || '').split(' ')[0]
const when = (iso) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', ...(istDayOf(iso) === istTodayISO() ? {} : { day: 'numeric', month: 'short' }) })

async function readCalls(from, to) {
  const lo = `${from}T00:00:00+05:30`, hi = `${to}T23:59:59.999+05:30`
  const page = (i, opt) => supabase.from('call_logs').select(COLS, opt).gte('call_at', lo).lte('call_at', hi)
    .order('call_at', { ascending: false }).order('id').range(i * PAGE, (i + 1) * PAGE - 1)
  const [p0, us, ns] = await Promise.all([page(0, { count: 'exact' }),
    supabase.from('users').select('id, name, profile_image_url'),
    supabase.from('call_insights').select('call_id, user_id, status, customer_mood, service_score, complaint, complaint_text').eq('status', 'done').gte('call_at', lo).lte('call_at', hi).limit(PAGE)])
  if (p0.error || us.error) throw p0.error || us.error
  const more = Math.min(MAX, Math.ceil((p0.count || 0) / PAGE)) - 1
  const rest = more > 0 ? await Promise.all(Array.from({ length: more }, (_, i) => page(i + 1))) : []
  const bad = rest.find(r => r.error); if (bad) throw bad.error
  // a call logged while the pages load can repeat a row
  const rows = [...new Map([p0, ...rest].flatMap(r => r.data).map(r => [r.id, r])).values()]
  return { rows: cleanCalls(rows), users: new Map(us.data.map(u => [u.id, u])), notes: ns.error ? null : ns.data, cut: (p0.count || 0) > MAX * PAGE }
}

export default function TeamCalls({ userId, onPick }) {
  const nav = useNavigate(), today = istTodayISO()
  const [range, setRange] = useState('today'), [from, setFrom] = useState(today), [to, setTo] = useState(today)
  const [d, setD] = useState(null), [error, setError] = useState(false), [type, setType] = useState('all'), [q, setQ] = useState(''), [show, setShow] = useState(100), [open, setOpen] = useState(null), [mood, setMood] = useState('')
  const [a, b] = range === 'pick' ? [from, to] : { today: [today, today], yday: [istTodayPlusDays(-1), istTodayPlusDays(-1)], week: [istTodayPlusDays(-6), today], month: [today.slice(0, 8) + '01', today] }[range]
  const wrong = !a || !b || a > b, seq = useRef(0)
  const load = useCallback(async () => {
    if (wrong) return
    const n = ++seq.current
    try { const r = await readCalls(a, b); if (n === seq.current) { setD(r); setError(false) } }
    catch (e) { console.error('[team calls]', e); if (n === seq.current) setError(true) }
  }, [a, b, wrong])
  useEffect(() => { setD(null); setError(false); setShow(100); load() }, [load])
  useQuietRefresh(load)

  const mine = useMemo(() => (d?.rows || []).filter(r => !userId || r.user_id === userId), [d, userId])
  const note = useMemo(() => new Map((d?.notes || []).map(n => [n.call_id, n])), [d])
  const list = useMemo(() => findCalls(mine, type, q).filter(r => !mood || (mood === 'complaint' ? note.get(r.id)?.complaint : note.get(r.id)?.customer_mood === 'unhappy')), [mine, type, q, mood, note])
  const name = (id) => d?.users.get(id)?.name || 'Former staff'
  const who = d ? [...new Set([...d.rows.map(r => r.user_id), userId].filter(Boolean))].sort((x, y) => name(x).localeCompare(name(y))) : []
  const s = callStats(mine), notes = d?.notes?.filter(n => !userId || n.user_id === userId)
  const pickType = (t) => { setType(type === t ? 'all' : t); setShow(100) }

  return <>
    <ChipRow label="Which days" items={RANGES} value={range} onPick={setRange} />
    {range === 'pick' && <div className="tm-row tc-dates">
      <label>From <input className="fld" type="date" max={today} value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label>To <input className="fld" type="date" max={today} value={to} onChange={e => setTo(e.target.value)} /></label>
      {wrong && <span className="err" role="alert">From must be before To.</span>}
    </div>}
    {wrong ? null : !d ? (error ? <Failed retry={load} /> : <Loading />) : <>
      {error && <Failed retry={load} />}
      <ChipRow label="Whose calls" items={[['', 'Everyone'], ...who.map(id => [id, <><Face id={id} name={name(id)} size={22} />{first(name(id))}</>])]} value={userId || ''} onPick={onPick} />
      <Tiles items={[
        ['Outgoing', s.outgoing.n, 'blue', PhoneOutgoing, secText(s.outgoing.sec), null, () => pickType('outgoing')],
        ['Incoming', s.incoming.n, 'green', PhoneIncoming, secText(s.incoming.sec), null, () => pickType('incoming')],
        ['Missed', s.missed.n, 'rose', PhoneMissed, 'not picked up', null, () => pickType('missed')],
        ['Answered', `${s.answered} of ${s.total}`, 'violet', CheckCircle2, '10 seconds or longer, on a lead'],
      ]} />
      <div className="dg c2">
        <Box title="Calls by type" side="tap a part to filter"><Ring s={s} type={type} onPick={pickType} onClear={() => setType('all')} /></Box>
        <Box title="Service score" side="from AI notes on recorded calls"><Service notes={notes} mood={mood} onMood={v => { setMood(mood === v ? '' : v); setShow(100) }} /></Box>
      </div>
      <div className="tc-find">
        <input className="fld" type="search" placeholder="Search name or phone" aria-label="Search name or phone" value={q} onChange={e => { setQ(e.target.value); setShow(100) }} />
        <ChipRow label="Type" items={[['all', 'All'], ...TYPES.map(([v, l]) => [v, l])]} value={type} onPick={v => { setType(v); setShow(100) }} />
      </div>
      <Table head={['When', 'Person', 'Lead', 'Phone', 'Type', '>Length', '']} empty={mine.length ? 'No calls match. Clear the filters.' : 'No calls in these days.'}
        rows={list.slice(0, show).map(r => {
          const tap = isTap(r), t = TYPES.find(x => x[0] === typeOf(r)) || TYPES[0], fade = tap ? 'tc-fade' : undefined
          return { key: r.id, cells: [
            <span className={fade}>{when(r.call_at)}</span>,
            <span className={'tc-who ' + (fade || '')}><UserAvatar name={name(r.user_id)} url={d.users.get(r.user_id)?.profile_image_url} size={28} />{first(name(r.user_id))}</span>,
            r.lead_id ? <Link className={'link ' + (fade || '')} to={`/leads/${r.lead_id}`}>{r.lead?.name || 'Open lead'}</Link> : <span className="tc-fade">No lead</span>,
            !r.client_phone ? '' : r.lead_id ? <Link className={'link ' + (fade || '')} to={`/leads/${r.lead_id}`}>{r.client_phone}</Link> : <a className="link" href={`tel:+${cleanPhone(r.client_phone)}`}>{r.client_phone}</a>,
            <><span className={'tag t-' + (tap ? 'grey' : t[2] === 'rose' ? 'red' : t[2])}>{tap ? 'Tap only' : t[1]}</span>{note.get(r.id)?.complaint ? <> <span className="tag t-red">Complaint</span></> : note.get(r.id)?.customer_mood === 'unhappy' && <> <span className="tag t-amber">Unhappy</span></>}</>,
            tap || t[0] === 'missed' ? '' : secText(r.duration_seconds),
            <span className="tc-acts">
              {r.recording_url && <button type="button" className="btn o sm" onClick={() => setOpen(r)}><Play size={16} strokeWidth={1.6} />Play</button>}
              {!r.lead_id && r.client_phone && <button type="button" className="btn o sm" onClick={() => nav(`/leads/new?phone=${encodeURIComponent(r.client_phone)}`)}><Plus size={16} strokeWidth={1.6} />Add lead</button>}
            </span>,
          ] }
        })} />
      {list.length > show && <button type="button" className="btn o w" onClick={() => setShow(show + 200)}>Show more · {list.length - show} left</button>}
      {d.cut && <p className="note">Only the newest 40,000 rows are counted. Pick fewer days for the full count.</p>}
      <p className="note">Faded rows: the person tapped Call but no call was made. They are kept as proof and never count.</p>
    </>}
    <CallSheet call={open} who={open && name(open.user_id)} onClose={() => setOpen(null)} onLead={id => nav('/leads/' + id)} />
  </>
}

function Ring({ s, type, onPick, onClear }) {
  const C = 2 * Math.PI * 40; let off = 0
  return <div className="tc-ring">
    <svg viewBox="0 0 100 100" style={{ width: 140, height: 140 }} aria-hidden="true">
      <circle cx="50" cy="50" r="40" fill="none" style={{ stroke: 'var(--line)', strokeWidth: 14 }} />
      {TYPES.map(([k, , col]) => {
        const len = s.total ? s[k].n / s.total * C : 0, at = off; off += len
        return len > 0 && <circle key={k} cx="50" cy="50" r="40" fill="none" transform="rotate(-90 50 50)" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-at}
          style={{ stroke: `var(--${col})`, strokeWidth: type === k ? 18 : 14, strokeLinecap: 'butt', cursor: 'pointer' }} onClick={() => onPick(k)} />
      })}
      <text x="50" y="56" textAnchor="middle">{s.total}</text>
    </svg>
    <div>
      {TYPES.map(([k, l, col]) => <button key={k} type="button" className={type === k ? 'on' : ''} aria-pressed={type === k} onClick={() => onPick(k)}><i style={{ background: `var(--${col})` }} />{l}<b className="num">{s[k].n}</b></button>)}
      {type !== 'all' && <button type="button" className="btn o sm" onClick={onClear}>Clear filter</button>}
    </div>
  </div>
}

function Service({ notes, mood, onMood }) {
  if (!notes) return <p className="err">Could not load the AI notes.</p>
  const sc = notes.map(n => n.service_score).filter(v => v != null), avg = sc.reduce((x, y) => x + y, 0) / sc.length
  const bad = notes.filter(n => n.complaint)
  if (!sc.length) return <p className="note">{notes.length ? `${notes.length} AI ${notes.length === 1 ? 'note' : 'notes'} in these days, none with a service score.` : 'No recorded call has an AI note in these days.'}</p>
  return <>
    <Bar label={`Score · ${sc.length} recorded ${sc.length === 1 ? 'call' : 'calls'}`} value={`${avg.toFixed(1)} / 5`} pct={avg / 5 * 100} />
    <div className="fc wrap">{[['unhappy', 'Unhappy customers', notes.filter(n => n.customer_mood === 'unhappy').length], ['complaint', 'Complaints', bad.length]].map(([k, l, n]) =>
      <button key={k} type="button" className={'chip' + (mood === k ? ' on' : '')} aria-pressed={mood === k} onClick={() => onMood(k)}>{l}<span className="num">{n}</span></button>)}</div>
    {bad[0]?.complaint_text && <p className="note">{bad[0].complaint_text}</p>}
  </>
}

function CallSheet({ call, who, onClose, onLead }) {
  const [note, setNote] = useState(), id = call?.id
  const read = useCallback(async () => {
    if (!id) return
    const { data, error } = await supabase.from('call_insights')
      .select('call_id, status, summary, client_said, objections, offer_explained, next_step, coaching, worth_listening, transcript, error, customer_mood, mood_reason, service_score, complaint, complaint_text')
      .eq('call_id', id).maybeSingle()
    // the saved error is the provider's raw reply; say the common one in plain words
    if (/insufficient_quota|no credits/i.test(data?.error || '')) data.error = 'the OpenAI account has no credit left. Add credit, then tap Write AI note.'
    setNote(error ? null : data || {})
  }, [id])
  useEffect(() => { setNote(undefined); read() }, [read])
  return <HrSheet open={!!call} onClose={onClose} title={call ? `${call.lead?.name || call.client_phone || 'Call'} · ${when(call.call_at)}` : ''}
    footer={<><button type="button" className="btn o" onClick={onClose}>Close</button>{call?.lead_id && <button type="button" className="btn o" onClick={() => onLead(call.lead_id)}>Open lead</button>}</>}>
    {call && <>
      <p className="note" style={{ marginTop: 0 }}><Face id={call.user_id} name={who} size={28} />{who} · {typeOf(call)} · {secText(call.duration_seconds)}</p>
      <RecordingPlayer key={id} path={call.recording_url} />
      <div className="lbl">What the call was about</div>
      {note === undefined ? <div className="skel" style={{ height: 60 }} /> : note === null ? <p className="err">Could not load the AI note.</p>
        : !note.call_id && !(call.duration_seconds >= 30) ? <p className="note">No AI note. Calls under 30 seconds do not get one.</p>
        : <CallInsightNote key={id} callId={id} durationSeconds={call.duration_seconds} note={note.call_id ? note : undefined} onChanged={read} canWrite />}
      <p className="note">Written by AI from the recording. A pointer only, never used for pay.</p>
    </>}
  </HrSheet>
}
