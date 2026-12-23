// Admin Today (design admin_minimal.html today()): one oldest-first list of everything waiting for the owner,
// 4 numbers, money / team / needs-fixing boxes. READ ONLY in this batch: every row opens the page that decides it today.
// Numbers copy AdminDashboardDesktop (collected today, % of target, to collect) and HR People (in today), so both agree.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, RotateCw, Users, IndianRupee } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import HrFrame from '../../components/hr/HrFrame'
import WaBillingBanner from '../../components/v2/WaBillingBanner'
import AiKeyBanner from '../../components/v2/AiKeyBanner'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { fetchAllPages } from '../../utils/fetchAllPages'
import { groupLeaves, prevMonthStart } from '../../utils/peopleWaiting'
import { istTodayISO, taLastClosedDate } from '../../utils/istDate'
import { thisMonth } from '../../utils/period'
import { loadPeople } from '../h/PeopleV2'

const rs = (n) => '₹' + Math.round(n || 0).toLocaleString('en-IN')
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const waitText = (ts) => {
  const h = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 3600000)), d = Math.floor(h / 24)
  return !d ? (h ? `${h} hour${h === 1 ? '' : 's'}` : 'under an hour') : `${d} day${d === 1 ? '' : 's'}`
}
const KIND_LV = { personal: 'Personal', sick: 'Sick', bereavement: 'Bereavement', other: 'Other', unpaid_absent: 'Absent' }

async function loadToday() {
  const today = istTodayISO(), p = thisMonth()
  const [qr, pa, pp, qp, lk, lv, tr, td, wt, sp, st, ur] = await Promise.all([
    fetchAllPages((f, t) => supabase.from('quotes').select('id, quote_number, client_name, status, total_amount, updated_at, created_at').order('id').range(f, t)),
    fetchAllPages((f, t) => supabase.from('payments').select('id, quote_id, amount_received, payment_date').eq('approval_status', 'approved').order('id').range(f, t)),
    supabase.from('payments').select('id, quote_id, amount_received, created_at, received_by').eq('approval_status', 'pending').order('created_at'),
    supabase.from('quote_price_approvals').select('id, quote_id, requested_by, created_at').eq('status', 'pending').order('created_at').limit(200),
    supabase.from('app_locks').select('id, user_id, locked_at').is('unlocked_at', null),
    supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at').eq('status', 'pending').limit(500),
    supabase.from('ta_da_requests').select('id, user_id, kind, claim_amount, created_at').eq('status', 'pending').limit(500),
    supabase.from('daily_ta').select('user_id, ta_date').eq('status', 'pending').gt('total_amount', 0).gte('ta_date', prevMonthStart()).lte('ta_date', taLastClosedDate()).limit(1000),
    supabase.from('work_time_entries').select('id, user_id, started_at, created_at').eq('status', 'pending').limit(200),
    supabase.from('staff_incentive_profiles').select('monthly_salary, sales_multiplier').eq('is_active', true),
    supabase.from('incentive_settings').select('default_multiplier').maybeSingle(),
    supabase.from('users').select('id, name'),
  ])
  const e = [qr, pa, pp, qp, lk, lv, tr, td, wt, sp, st, ur].find(x => x.error)?.error
  if (e) throw e
  const name = Object.fromEntries(ur.data.map(u => [u.id, u.name]))
  const quote = Object.fromEntries(qr.data.map(q => [q.id, q]))
  const qLabel = (id) => { const q = quote[id]; return q ? `${q.client_name || 'Client'} · ${q.quote_number || ''}` : 'Quote' }

  // to-do list: same rows the Approvals and People badges count, plus forgotten time; each opens today's page for it
  const items = [
    ...pp.data.map(x => ({ key: 'p' + x.id, uid: x.received_by, who: name[x.received_by] || 'Someone', what: 'Payment', amt: Number(x.amount_received) || 0, line: qLabel(x.quote_id), since: x.created_at, to: '/pending-approvals' })),
    ...qp.data.map(x => ({ key: 'q' + x.id, uid: x.requested_by, who: name[x.requested_by] || 'Someone', what: 'Quote price', line: qLabel(x.quote_id) + ' · below the lowest price', since: x.created_at, to: '/pending-approvals' })),
    ...lk.data.map(x => ({ key: 'k' + x.id, uid: x.user_id, who: name[x.user_id] || 'Someone', what: 'App locked', line: 'Phone location was off too often', since: x.locked_at, to: '/pending-approvals' })),
    ...groupLeaves(lv.data).map(g => {
      const ds = [...g.dates].sort(), n = ds.length * (g.is_half_day ? 0.5 : 1)
      return { key: 'l' + g.ids[0], uid: g.user_id, who: name[g.user_id] || 'Someone', what: 'Leave', line: `${n} ${n === 1 ? 'day' : 'days'} from ${ds[0]} · ${KIND_LV[g.leave_type] || g.leave_type} · ${g.is_paid_request ? 'paid' : 'unpaid'}`, since: g.created_at, to: '/people?tab=leaves' }
    }),
    ...tr.data.map(x => ({ key: 'c' + x.id, uid: x.user_id, who: name[x.user_id] || 'Someone', what: 'Travel claim', amt: Number(x.claim_amount) || 0, line: x.kind ? `${x.kind} claim` : 'Claim', since: x.created_at, to: '/people?tab=ta' })),
    ...Object.entries(td.data.reduce((m, r) => { (m[r.user_id] ||= []).push(r.ta_date); return m }, {})).map(([uid, ds]) => {
      const first = ds.sort()[0]
      return { key: 'd' + uid, uid, who: name[uid] || 'Someone', what: 'Travel days', line: `${ds.length} ${ds.length === 1 ? 'day' : 'days'} to check`, since: first + 'T00:00:00+05:30', to: '/people?tab=ta' }
    }),
    ...wt.data.map(x => ({ key: 't' + x.id, uid: x.user_id, who: name[x.user_id] || 'Someone', what: 'Forgotten time', line: 'Time added later, waiting for the head', since: x.created_at, to: '/team-work' })),
  ].sort((a, b) => Date.parse(a.since) - Date.parse(b.since))

  // money: approved payments by payment_date (AdminDashboardDesktop todayCollected / revenue)
  const sumFrom = (from, to) => pa.data.filter(x => (x.payment_date || '') >= from && (x.payment_date || '') < to).reduce((s, x) => s + Number(x.amount_received || 0), 0)
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7 // Monday = 0
  const money = { today: sumFrom(today, addDays(today, 1)), week: sumFrom(addDays(today, -dow), addDays(today, 1)), month: sumFrom(p.startIso, p.endIso) }
  const mult = Number(st.data?.default_multiplier ?? 5)
  const target = sp.data.reduce((s, x) => s + (Number(x.monthly_salary) || 0) * Number(x.sales_multiplier ?? mult), 0)
  // to collect: same per-quote clamp as AdminDashboardDesktop outstanding
  const paid = {}; for (const x of pa.data) paid[x.quote_id] = (paid[x.quote_id] || 0) + Number(x.amount_received || 0)
  const cut45 = new Date(Date.now() - 45 * 86400000).toISOString()
  let toCollect = 0, old45 = 0
  for (const q of qr.data) {
    if (q.status === 'lost') continue
    const pd = paid[q.id] || 0
    if (q.status !== 'won' && pd <= 0) continue
    toCollect += Math.max(0, Number(q.total_amount || 0) - pd)
    if (q.status === 'won' && (q.updated_at || q.created_at || '') <= cut45 && pd < Number(q.total_amount || 0)) old45++
  }
  return { items, money, target, toCollect, old45 }
}

export default function AdminTodayV2() {
  const navigate = useNavigate()
  const me = useAuthStore(s => s.profile)
  const [data, setData] = useState(null)
  const [team, setTeam] = useState(null) // { in, of, notIn: [names], off } from HR People, loads after the list
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try { setData(await loadToday()); setError(null) } catch (e) { setError(e) }
    loadPeople(me?.id).then(d => {
      const w = d.people.filter(x => x.is_active && x.today !== 'leave' && x.today !== 'off')
      const notIn = w.filter(x => x.today === 'not')
      setTeam({ in: w.length - notIn.length, of: w.length, notIn: notIn.map(x => x.name.split(' ')[0]), off: d.offToday })
    }).catch(() => setTeam(t => t || { failed: true }))
  }, [me?.id])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load)

  const dateLine = useMemo(() => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), [])
  if (error) return <HrFrame title="Today" sub={dateLine} eye="Admin" meTo="/my-offer"><p className="err" role="alert">Could not load Today. {error.message}</p><button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Retry</button></HrFrame>
  if (!data) return <HrFrame title="Today" sub={dateLine} eye="Admin" meTo="/my-offer"><div className="skel" style={{ height: 150, marginBottom: 20 }} /><div className="skel" style={{ height: 300 }} /></HrFrame>

  const { items, money, target, toCollect, old45 } = data
  const f = items[0], pct = target > 0 ? Math.round(money.month / target * 100) : 0
  const tiles = [
    ['Collected today', rs(money.today), 'approved payments'],
    ['This month of target', target ? pct + '%' : 'Not set', target ? `${rs(money.month)} of ${rs(target)}` : 'no salaries set', Math.min(100, pct)],
    ['To collect', rs(toCollect), old45 ? `${old45} older than 45 days` : 'none older than 45 days'],
    ['In today', team ? (team.failed ? 'Could not load' : `${team.in} of ${team.of}`) : '…', team && !team.failed ? (team.off ? 'Off today' : team.notIn.length ? `${team.notIn.length} not in yet` : 'Everyone is in') : ''],
  ]
  return (
    <HrFrame title="Today" sub={`${dateLine} · ${items.length ? `${items.length} things to do, oldest first` : 'nothing waiting'}`} eye="Admin" meTo="/my-offer">
      {f ? (
        <section className="hero">
          <span className="eb"><span className="ld" />Do this first · waiting {waitText(f.since)}</span>
          <div className="hr1">
            <UserAvatar className="av2" name={f.who} userId={f.uid} size={44} />
            <div className="tx"><b className="ht">{f.what} · {f.who}{f.amt ? ' · ' + rs(f.amt) : ''}</b><span className="hc">{f.line}</span></div>
            <span className="hn num">1<small> of {items.length}</small></span>
          </div>
          <div className="acts"><button type="button" className="btn y" onClick={() => navigate(f.to)}><ArrowRight size={16} strokeWidth={1.6} />Open to decide</button></div>
        </section>
      ) : (
        <section className="hero solo"><span className="eb">All caught up</span><b className="hn num">0 <small>waiting</small></b><span className="hc">New payments, leave and claims show up here.</span></section>
      )}

      <div className="tiles">
        {tiles.map(([l, v, s, bar]) => (
          <div key={l} className="tile"><span>{l}</span><b className="num">{v}</b><small>{s}</small>{bar != null && <div className="bar"><i style={{ width: bar + '%' }} /></div>}</div>
        ))}
      </div>

      <div className="lay">
        <div><section className="grp">
          <div className="gh"><h2>To do</h2><span className="c num">{items.length}</span><span className="sp" /><span className="gd">oldest on top</span></div>
          <div className="lst">
            {items.slice(0, 12).map((x, i) => (
              <div key={x.key} className="row td" style={{ '--i': i }}>
                <UserAvatar className="av2" name={x.who} userId={x.uid} />
                <div className="tx"><b>{x.who}<small>{x.what}</small></b><span className="s2">{x.amt ? rs(x.amt) + ' · ' : ''}{x.line}</span><span className="s2">waiting {waitText(x.since)}</span></div>
                <button type="button" className="btn o sm" onClick={() => navigate(x.to)}>Open</button>
              </div>
            ))}
            {items.length > 12 && <button type="button" className="more" onClick={() => navigate('/pending-approvals')}>{items.length - 12} more · open Approvals</button>}
            {!items.length && <p className="emp">Nothing waiting. New payments, leave and claims show up here.</p>}
          </div>
        </section></div>
        <div className="md">
          <div className="box"><h3>Money<span>collected</span></h3>
            {[['Today', money.today], ['This week', money.week], ['This month', money.month]].map(([l, v]) => <div key={l} className="kv"><span>{l}</span><b className="num">{rs(v)}</b></div>)}
            <button type="button" className="btn o" style={{ width: '100%', marginTop: 12 }} onClick={() => navigate('/finance')}><IndianRupee size={16} strokeWidth={1.6} />Open Money</button>
          </div>
          <div className="box"><h3>Team now<span>today</span></h3>
            {!team ? <div className="skel" style={{ height: 40 }} /> : team.failed ? <p className="err">Could not load who is in.</p> : <>
              <div className="pt"><div>In today<b className="num">{team.in} of {team.of}</b></div><i><em style={{ width: (team.of ? team.in / team.of * 100 : 0) + '%' }} /></i></div>
              <p className="note">{team.off ? 'Sunday or a holiday, nobody is expected in.' : team.notIn.length ? 'Not yet: ' + team.notIn.join(', ') : 'Everyone is in.'}</p>
            </>}
            <button type="button" className="btn o" style={{ width: '100%', marginTop: 10 }} onClick={() => navigate('/team-dashboard')}><Users size={16} strokeWidth={1.6} />Open Team Live</button>
          </div>
          <WaBillingBanner />
          <AiKeyBanner />
        </div>
      </div>
    </HrFrame>
  )
}
