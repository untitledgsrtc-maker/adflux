// HR Roles and rules (design hr_simple.html rl(), checklist R1-R6). Read-only. Rule text is what the live app does today;
// live numbers (leave cut divisor, daily targets, people per group, training steps) are read from the DB. The 6 rules the
// owner decided on 13 Dec 2026 are listed with when each starts (pay rules switched on 13 Dec 2026, Phase 893).
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { RotateCw, BookOpen } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import HrFrame from '../../components/hr/HrFrame'
import { istTodayISO } from '../../utils/istDate'

const LEAVE_APR = 'From April 2027: after 12 months of work, the first 6 leave days each April-March year are free. Days after that still cut pay.'
const OFFICE_JAN = 'From January 2027 pay: first check-in after 12:00 cuts half a day. No check-in on a working day (no approved leave) cuts a full day, salary ÷ 30. Late after 10:15 cuts nothing.'
const DECIDED = [['Probation', '6 months for everyone, as the offer letter says.', 'Already so'],
  ['Paid leave', '6 free leave days a year after 12 months of work, counted April to March. Extra days cut salary ÷ 26 (sales, telecallers) or ÷ 30 (others).', 'Starts 1 April 2027'],
  ['Sales Head', "1% of all the team's sales in the month, only when they are at least 3 × the team's salaries (the head's included).", 'On now'],
  ['Training steps', 'Each role has its list of steps. Riya and the team heads can change them.', 'Loaded 16 Dec 2026'],
  ['Office and operations', 'Late after 10:15 is shown only. Half day after 12:00, absent with no check-in all day.', 'Starts with January 2027 pay'],
  ['Telecaller pay', 'Answered calls only.', 'Already so']]
const GROUPS = [ // [title, who, team_roles counted, rules(live) => rows]
  ['Sales executive', 'Sales executive, Sr. Sales Executive', ['sales'], (v) => [
    ['Daily target', `${v.meet} meetings a day (set per person)`],
    ['What counts', 'Meetings and site visits done, one per client a day. A meeting booked for later and the auto check-in do not count.'],
    ['Score', 'Meetings done ÷ target, up to 100. Sundays, holidays and full-day leave are skipped.'],
    ['Pay', "70% fixed + 30% variable. Variable is full above score 75, zero below 50, part in between. Full anyway if the month's business is 3 times the salary."],
    ['Incentive', 'Starts when sales cross 2 × salary: 5% on new clients, 2% on renewals. ₹10,000 bonus above 5 × salary.'],
    ['Travel', '₹3 a km from GPS, up to 200 km a day. Food by claim, up to ₹200 (Vadodara ₹0). Hotel up to A ₹1,100 · B ₹900 · C ₹700.'],
    ['Attendance', 'On time by 9:30. Late till 11:30. After 11:30 it is a half day. No check-in by 8:30 PM is absent.'],
    ['Leave', v.leave26, LEAVE_APR],
    ['Notice', '15 days in probation, 30 days after.']]],
  ['Sales Head', 'Leads the sales team', ['sales_manager'], () => [
    ['Score', "Half the team's average score, half the head's own 10-point checklist."],
    ['Pay', "Same as sales, plus 1% of all the team's sales in a month when they are at least 3 × the team's salaries (head included). Below that, nothing extra."],
    ['Approves', 'Leave and travel claims of the own team.'],
    ['Notice', '60 days after probation.'],
    ['Now', 'No one holds this role today. New sales and telecalling joiners report to the owner.']]],
  ['Telecaller', 'Telecaller, Telecaller Head', ['telecaller'], (v) => [
    ['Daily target', `${v.calls} answered calls a day (set per person)`],
    ['What counts', 'Calls of 10 seconds or more, tied to a lead. Missed calls do not count.'],
    ['Score', 'Calls ÷ target, up to 100. Sundays, holidays and full-day leave are skipped.'],
    ['Pay', 'Same as sales: 70 / 30, full variable above 75.'],
    ['Incentive', "Same plan, with the person's own target number."],
    ['Travel', 'Off. Only "Other" claims.'],
    ['Attendance', 'Same as sales.'],
    ['Leave', v.leave26, LEAVE_APR],
    ['On screen only', 'Connect % and qualified leads a week show on her screen but do not change pay.']]],
  ['Operations', 'Operation Execution, Operation Head', ['ops_execution', 'ops_head'], (v) => [
    ['Daily target', 'No call or meeting target'],
    ['Score', 'How much of the time the screens were running.'],
    ['Pay', 'Variable is zero at 85% running time, half at 90%, full at 95%, growing evenly in between (from December 2026). The head is scored on all screens.'],
    ['Travel', 'Not in the salary. Paid by hand.'],
    ['Leave', v.leave, LEAVE_APR],
    ['Attendance', 'No pay cut for coming late or not coming in this month.', OFFICE_JAN]]],
  ['Office team', 'Graphic Designer, Video Editor, Creative Lead, Office Boy, Accounts, HR, Office Admin', ['designer', 'video_editor', 'creative_lead', 'office_boy', 'accounts', 'hr', 'office_admin'], (v) => [
    ['Daily target', 'None. Work comes as tasks in My work.'],
    ['Score', 'Out of 100: tasks done on time 20, timer hours 50 (8 hours a working day), in by 10:15 30.'],
    ['Pay', '70 / 30. Variable is full at score 85, zero below 60, part in between.'],
    ['Travel', 'Off, except Office Boy (on).'],
    ['Timer', 'Stops by itself at 9:30 PM.'],
    ['Attendance', 'In by 10:15 counts in the score. No pay cut for coming late or not coming in this month.', OFFICE_JAN],
    ['Leave', v.leave + ' HR approves. HR, Accounts and Office Admin cannot approve their own.', LEAVE_APR]]],
  ['Agency', 'Outside agent, not on salary', ['agency'], () => [['Pay', '5% commission on each won quote. No salary, score, travel or leave.']]],
]
const mode = (xs) => { const c = {}; let best = null; for (const x of xs) if (x) { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x } return best }

async function loadRules() {
  const [pr, ur, tr, or] = await Promise.all([
    supabase.from('salary_policy').select('unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from').order('effective_from', { ascending: false }).limit(1),
    supabase.from('users').select('id, team_role').eq('is_active', true),
    supabase.from('daily_targets').select('user_id, min_meetings, min_calls'),
    supabase.from('onboarding_templates').select('role, kind'),
  ])
  const e = [pr, ur, tr, or].find(x => x.error)?.error
  if (e) throw e
  const today = istTodayISO(), p = pr.data[0]
  const divisor = p?.unpaid_divisor_new && p.unpaid_divisor_from && today.slice(0, 7) >= p.unpaid_divisor_from ? p.unpaid_divisor_new : (p?.unpaid_divisor || 26)
  const team = Object.fromEntries(ur.data.map(u => [u.id, u.team_role]))
  const tgt = tr.data.filter(t => team[t.user_id])
  return {
    count: (roles) => ur.data.filter(u => roles.includes(u.team_role)).length,
    v: {
      leave: `Every approved leave day cuts salary ÷ ${divisor}, paid or unpaid.`,
      leave26: 'Every approved leave day cuts salary ÷ 26, paid or unpaid.', // pay engine keeps sales + telecaller on ÷ 26 (Phase 477)
      leaveAll: `Every approved leave day cuts salary, paid or unpaid: ÷ 26 for sales and telecallers, ÷ ${divisor} for everyone else.`,
      meet: mode(tgt.filter(t => team[t.user_id] === 'sales').map(t => t.min_meetings)) || 5,
      calls: mode(tgt.filter(t => team[t.user_id] === 'telecaller').map(t => t.min_calls)) || 50,
    },
    steps: [...new Set(or.data.filter(t => (t.kind || 'joining') === 'joining').map(t => t.role).filter(Boolean))],
  }
}

export default function RolesV2() {
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(() => loadRules().then(x => { setD(x); setError(null) }, setError), [])
  useEffect(() => { load() }, [load])

  const sub = `${GROUPS.length} role groups · the rules the app uses for score and pay`
  if (error) return <HrFrame title="Roles and rules" sub={sub}><p className="err" role="alert">Could not load. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!d) return <HrFrame title="Roles and rules" sub={sub}><div className="skel" style={{ height: 120, marginBottom: 16 }} /><div className="skel" style={{ height: 360 }} /></HrFrame>
  const row = ([a, b, later], i) => (
    <div key={a + i} style={{ alignItems: 'flex-start' }}><span style={{ minWidth: 96 }}>{a}</span>
      <b style={{ fontWeight: 500 }}>{b}{later && <small style={{ display: 'block', color: 'var(--amber-t)', marginTop: 4, fontSize: 12 }}>{later}</small>}</b></div>
  )
  return (
    <HrFrame title="Roles and rules" sub={sub}
      action={<button type="button" className="btn o" onClick={() => navigate('/hr/onboarding/templates')}><BookOpen size={16} strokeWidth={1.6} />Training steps by role</button>}>
      <section className="hero solo"><span className="eb">All rules settled</span><b className="hn num">0 <small>open questions</small></b>
        <span className="hc">The owner decided the last {DECIDED.length} on 13 Dec 2026. The pay rules are switched on; each starts on the date shown.</span></section>
      <div className="box" style={{ marginBottom: 16 }}><h3>Decided by the owner<span>13 Dec 2026</span></h3>
        <div className="tl">{DECIDED.map(row)}</div></div>
      <div className="box" style={{ marginBottom: 16 }}><h3>For everyone</h3><div className="tl">
        {[['Salary', 'Typed for each person. No role has a default salary.'], ['New joiner', 'First month paid by days from the joining date.'],
          ['Probation', '6 months, as the offer letter says. HR sets the end date in the person file.'],
          ['Leave', d.v.leaveAll, LEAVE_APR],
          ['Training', d.steps.length ? `Every new joiner gets the list for their job (${d.steps.length} lists: ${d.steps.map(r => r.replace(/_/g, ' ')).join(', ')}). Edit them in Training steps by role.` : 'No role has steps written yet.'],
          ['Days off', 'Sundays and the holiday list.']].map(row)}</div></div>
      <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,420px),1fr))' }}>
        {GROUPS.map(([t, who, roles, rules]) => (
          <div key={t} className="box"><h3>{t}</h3><p className="note" style={{ marginTop: 0 }}>{who} · {d.count(roles)} working now</p>
            <div className="tl">{rules(d.v).map(row)}</div></div>
        ))}
      </div>
      <p className="note">Only the owner changes these rules. A change applies from the next month. Pay for a month is worked out on or after the 1st of the next month.</p>
    </HrFrame>
  )
}
