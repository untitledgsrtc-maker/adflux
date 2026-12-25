// Right side of admin People > Team (design admin_minimal.html d2_hr): what waits for HR today, offers by step, and who has checked in.
// Read only: every button opens the page where the work is done.
import { People } from '../../components/work/Face'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Send } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { loadApprovals } from '../../utils/adminApprovals'
import { checkInToday, offerSteps } from '../../utils/adminPeople'
import { istTodayISO } from '../../utils/istDate'
import UserAvatar from '../../components/common/UserAvatar'
import { Bar, Box, Failed, waitText } from './adminUi'

const BTN = { Leave: ['Check leave', 'leave'], 'Travel claim': ['Check claim', 'ta'], 'Travel days': ['Check days', 'ta'], 'Forgotten time': ['Open', null] }
const LIVE = ['leaves', 'ta_da_requests', 'hr_offers', 'work_sessions']

async function load() {
  const today = istTodayISO()
  const [items, ...rs] = await Promise.all([
    loadApprovals(),
    supabase.from('users').select('id, name, role, profile_image_url').eq('is_active', true).neq('role', 'agency').order('name'),
    supabase.from('work_sessions').select('user_id, check_in_at, evening_summary_sent_at').eq('work_date', today),
    supabase.from('work_time_entries').select('user_id').gte('started_at', today + 'T00:00:00+05:30'),
    supabase.from('leaves').select('user_id, is_half_day').eq('leave_date', today).eq('status', 'approved'),
    supabase.from('work_report_shares').select('user_id').eq('work_date', today),
    supabase.from('hr_day_reports').select('user_id').eq('report_date', today),
    supabase.from('hr_offers').select('candidate_id, status, converted_user_id, created_at').not('candidate_id', 'is', null).order('created_at', { ascending: false }).limit(2000),
  ])
  for (const r of rs) if (r.error) throw r.error
  const [users, sessions, timers, leaves, shares, reports, offers] = rs.map(r => r.data)
  return { todo: items.filter(x => x.g === 'people'), photo: Object.fromEntries(users.map(u => [u.id, u.profile_image_url])),
    day: checkInToday({ users, sessions, timers, leaves, sent: [...shares, ...reports] }), steps: offerSteps(offers) }
}

export default function PeopleSide() {
  const nav = useNavigate(), [d, setD] = useState(null), [error, setError] = useState(false), [all, setAll] = useState(false)
  const run = useCallback(async () => { try { setD(await load()); setError(false) } catch (e) { console.error('[admin people side]', e); setError(true) } }, [])
  useEffect(() => { run() }, [run])
  useQuietRefresh(run, LIVE)
  if (!d) return error ? <Failed retry={run} /> : <div className="skel" style={{ height: 320 }} role="status" aria-label="Loading" />
  const { todo, day } = d, pct = (n) => day.of ? n / day.of * 100 : 0
  return <>
    <Box title="HR · to do today" side="oldest first">
      {todo.length ? (all ? todo : todo.slice(0, 4)).map(x => { const [label, sub] = BTN[x.kind] || ['Open', null]; return (
        <div key={x.key} className="upr"><UserAvatar name={x.who} url={d.photo[x.uid]} userId={x.uid} style={{ width: 32, height: 32, borderRadius: '50%', flex: 'none' }} />
          <div className="tx"><b>{x.who}</b><span>{x.kind} · {waitText(x.since)}</span></div>
          <button type="button" className="btn o sm" onClick={() => nav(x.open || (sub ? '/a/people/approvals?sub=' + sub : '/a/approvals?tab=people'))}>{x.openLabel || label}</button></div>) })
        : <p className="emp"><CheckCircle2 size={16} strokeWidth={1.6} /> All caught up. Nothing waiting.</p>}
      {todo.length > 4 && <button type="button" className="btn o sm w" onClick={() => setAll(v => !v)}>{all ? 'Show less' : `Show all ${todo.length}`}</button>}
    </Box>
    <Box title="Hiring" side="offers">
      <div className="fc wrap">{d.steps.map(([l, n]) => <button key={l} type="button" className="chip" onClick={() => nav('/a/people/hiring')}>{l}<span className="num">{n}</span></button>)}</div>
      <button type="button" className="btn o w" onClick={() => nav('/a/people/hiring?add=selected')}><Send size={16} strokeWidth={1.6} />Send an offer</button>
    </Box>
    <Box title="Check-in" side="today">
      <Bar label="Started work" value={`${day.inn} of ${day.of}`} pct={pct(day.inn)} />
      <Bar label="Evening report" value={`${day.sent} of ${day.of}`} pct={pct(day.sent)} />
      {day.notIn.length > 0 && <div className="note">Not yet:<People ids={day.notIn.map(u => u.id)} nameOf={id => day.notIn.find(u => u.id === id).name} /></div>}
      {day.onLeave.length > 0 && <div className="note">On leave:<People ids={day.onLeave.map(u => u.id)} nameOf={id => day.onLeave.find(u => u.id === id).name} /></div>}
    </Box>
  </>
}
