// Admin Today (design admin_minimal.html today()): one oldest-first list of everything waiting for the owner,
// 4 numbers, money / team / needs-fixing boxes. Approve, reject and Later work here (ApprovalRows).
// Numbers copy AdminDashboardDesktop (collected today, % of target, to collect) and HR People (in today), so both agree.
import { Face, People } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Bell, Check, Clock, IndianRupee, LayoutGrid, Users } from 'lucide-react'
import WaBillingBanner from '../../components/v2/WaBillingBanner'
import AiKeyBanner from '../../components/v2/AiKeyBanner'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import useRemind from '../../hooks/useRemind'
import { fetchAllPages } from '../../utils/fetchAllPages'
import { loadApprovals } from '../../utils/adminApprovals'
import { istTodayISO } from '../../utils/istDate'
import { thisMonth } from '../../utils/period'
import { loadPeople } from '../h/PeopleV2'
import { ApprovalRow, ApprovalSheet } from './ApprovalRows'
import { Page, Loading, Failed, Hero, Tiles, Gh, Box, Kv, Bar, rs, waitText } from './adminUi'

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
// shortcut: Later is kept in this browser for today only; add a column if it must follow the owner across devices
const laterKey = () => 'adminLater:' + istTodayISO()
const readLater = () => { try { return JSON.parse(localStorage.getItem(laterKey()) || '[]') } catch { return [] } }

async function loadToday() {
  const today = istTodayISO(), p = thisMonth()
  const [items, ...res] = await Promise.all([
    loadApprovals(),
    fetchAllPages((f, t) => supabase.from('quotes').select('id, status, segment, total_amount, updated_at, created_at').order('id').range(f, t)),
    fetchAllPages((f, t) => supabase.from('payments').select('id, quote_id, amount_received, payment_date').eq('approval_status', 'approved').order('id').range(f, t)),
    supabase.from('staff_incentive_profiles').select('monthly_salary, sales_multiplier, who:user_id(is_active)').eq('is_active', true),
    supabase.from('incentive_settings').select('default_multiplier').maybeSingle(),
  ])
  const e = res.find(x => x.error)?.error
  if (e) throw e
  const [qr, pa, sp, st] = res

  // money: approved payments by payment_date (AdminDashboardDesktop todayCollected / revenue)
  const sumFrom = (from, to) => pa.data.filter(x => (x.payment_date || '') >= from && (x.payment_date || '') < to).reduce((s, x) => s + Number(x.amount_received || 0), 0)
  const dow = (new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7 // Monday = 0
  const money = { today: sumFrom(today, addDays(today, 1)), week: sumFrom(addDays(today, -dow), addDays(today, 1)), month: sumFrom(p.startIso, p.endIso) }
  const gov = new Set(qr.data.filter(q => q.segment === 'GOVERNMENT').map(q => q.id)) // the sales target is for private money only
  money.monthPrivate = pa.data.filter(x => (x.payment_date || '') >= p.startIso && (x.payment_date || '') < p.endIso && !gov.has(x.quote_id)).reduce((s, x) => s + Number(x.amount_received || 0), 0)
  const mult = Number(st.data?.default_multiplier ?? 5)
  const target = sp.data.filter(x => x.who?.is_active !== false).reduce((s, x) => s + (Number(x.monthly_salary) || 0) * Number(x.sales_multiplier ?? mult), 0)
  // to collect: same rule as moneyNumbers (utils/adminDashboard)
  const paid = {}; for (const x of pa.data) paid[x.quote_id] = (paid[x.quote_id] || 0) + Number(x.amount_received || 0)
  const cut45 = new Date(Date.now() - 45 * 86400000).toISOString()
  let toCollect = 0, old45 = 0
  for (const q of qr.data) {
    if (q.status !== 'won') continue // won quotes only, the same total as Dashboard and Money > To collect
    const pd = paid[q.id] || 0
    toCollect += Math.max(0, Number(q.total_amount || 0) - pd)
    if ((q.updated_at || q.created_at || '') <= cut45 && pd < Number(q.total_amount || 0)) old45++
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
      setTeam({ in: w.length - notIn.length, of: w.length, notIn: notIn.map(x => x.name.split(' ')[0]), ids: notIn.map(x => x.id), off: d.offToday })
    }).catch(() => setTeam(t => t || { failed: true }))
  }, [me?.id])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load)
  const [remind, reminding] = useRemind(load)

  const [ask, setAsk] = useState(null), [later, setLater] = useState(readLater)
  const moveLater = (k) => { const l = [...later.filter(x => x !== k), k]; setLater(l); try { localStorage.setItem(laterKey(), JSON.stringify(l)) } catch { /* private window: lasts until reload */ } }

  const dateLine = useMemo(() => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date()), [])
  if (error && !data) return <Page title="Today" sub={dateLine}><Failed retry={load} /></Page>
  if (!data) return <Page title="Today" sub={dateLine}><Loading /></Page>

  const { money, target, toCollect, old45 } = data
  const items = [...data.items].sort((a, b) => later.indexOf(a.key) - later.indexOf(b.key)) // not moved = -1, so they stay on top, oldest first
  const f = items[0], pct = target > 0 ? Math.round(money.monthPrivate / target * 100) : 0
  const askOne = (x, yes) => setAsk({ x, yes })
  return (
    <Page title="Today" sub={`${dateLine} · ${items.length ? `${items.length} thing${items.length === 1 ? '' : 's'} to do, oldest first` : 'nothing waiting'}`}>
      {error && <Failed retry={load} />}
      {f
        ? <Hero eb={`Do this first · waiting ${waitText(f.since)}`} face={f.g !== 'money' && <Face id={f.uid} name={f.who} size={32} />} title={`${f.kind} · ${f.who}${f.amt ? ' · ' + rs(f.amt) : ''}`} text={f.w || f.line} n="1" unit={`of ${items.length}`}>
          {f.open ? <button type="button" className="btn y" onClick={() => navigate(f.open)}><ArrowRight size={16} strokeWidth={1.6} />{f.openLabel}</button>
            : <button type="button" className="btn y" onClick={() => askOne(f, true)}><Check size={16} strokeWidth={1.6} />{f.yes}</button>}
          {items.length > 1 && <button type="button" className="btn o" onClick={() => moveLater(f.key)}><Clock size={16} strokeWidth={1.6} />Later</button>}
        </Hero>
        : <Hero eb="All caught up" n="0" unit="waiting" text="New payments, leave and claims show up here." />}
      <Tiles items={[
        ['Collected today', rs(money.today), 'green', IndianRupee, 'approved payments'],
        ['This month of target', target ? pct + '%' : 'Not set', 'blue', LayoutGrid, target ? `${rs(money.monthPrivate)} of ${rs(target)}, private` : 'no salaries set', target ? pct : null],
        ['To collect', rs(toCollect), 'amber', Clock, old45 ? `${old45} older than 45 days` : 'none older than 45 days', null, () => navigate('/a/money/collect')],
        ['In today', team ? (team.failed ? 'Could not load' : `${team.in} of ${team.of}`) : '…', 'violet', Users, team && !team.failed ? (team.off ? 'Off today' : team.notIn.length ? `${team.notIn.length} not in yet` : 'Everyone is in') : '', null, () => navigate('/a/team')],
      ]} />
      <div className="lay">
        <div><section className="grp">
          <Gh title="To do" n={items.length} note="oldest on top" />
          <div className="lst">
            {items.slice(0, 8).map((x, i) => <ApprovalRow key={x.key} x={x} i={i} ask={askOne} />)}
            {items.length > 8 && <button type="button" className="more" onClick={() => navigate('/a/approvals')}>See all {items.length}</button>}
            {!items.length && <p className="emp">Nothing waiting. New payments, leave and claims show up here.</p>}
          </div>
        </section></div>
        <div className="md">
          <Box title="Money" side="collected">
            <Kv rows={[['Today', rs(money.today)], ['This week', rs(money.week)], ['This month', rs(money.month)]]} />
            <button type="button" className="btn o w" onClick={() => navigate('/a/money')}>Open Money</button>
          </Box>
          <Box title="Team now" side="today">
            {!team ? <div className="skel" style={{ height: 40 }} /> : team.failed ? <p className="err">Could not load who is in.</p> : <>
              <Bar label="In today" value={`${team.in} of ${team.of}`} pct={team.of ? team.in / team.of * 100 : 0} />
              <div className="note">{team.off ? 'Sunday or a holiday, nobody is expected in.' : team.notIn.length ? <>Not yet:<People ids={team.ids || []} nameOf={id => team.notIn[team.ids.indexOf(id)] || ''} /></> : 'Everyone is in.'}</div>
            </>}
            {team && !team.failed && !team.off && team.ids.length > 0 && <button type="button" className="btn o w" disabled={reminding} onClick={() => remind(team.ids)}><Bell size={16} strokeWidth={1.6} />Remind {team.ids.length} {team.ids.length === 1 ? 'person' : 'people'}</button>}
            <button type="button" className="btn o w" onClick={() => navigate('/a/team')}>Open Team</button>
          </Box>
          <WaBillingBanner />
          <AiKeyBanner />
        </div>
      </div>
      <ApprovalSheet ask={ask} onClose={() => setAsk(null)} onDone={load} />
    </Page>
  )
}
