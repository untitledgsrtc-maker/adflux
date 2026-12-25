// Admin People (design admin_minimal.html people()): team, monthly pay, approvals, profit, settings and hiring in one page.
// The tools are the working pages themselves; this page adds the frame, the top numbers and which month is still unpaid.
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { CheckCircle2, Gauge, Sun, Users } from 'lucide-react'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { loadPeopleTop } from '../../utils/adminPeople'
import PeopleSide from './PeopleSide'
import { ChipRow, Failed, Hero, Loading, Old, Page, Tabs, Tiles, rs } from './adminUi'

const Queue = lazy(() => import('../../components/people/ApprovalsQueue'))
const TOOLS = {
  team: lazy(() => import('../v2/TeamV2')),
  pay: lazy(() => import('../v2/SalaryAdminV2')),
  approvals: {
    waiting: () => <Queue mode="waiting" />,
    leave: lazy(() => import('../v2/LeavesAdminV2')),
    ta: lazy(() => import('../v2/TaPayoutsAdminV2')),
    done: () => <Queue mode="done" />,
  },
  profit: lazy(() => import('../v2/EmployeeProfitV2')),
  settings: {
    overview: lazy(() => import('../../components/people/SettingsOverview')),
    incentives: lazy(() => import('../v2/IncentivesV2')),
    assign: lazy(() => import('../v2/TeamManagerAssignV2')),
  },
  hiring: lazy(() => import('../h/HiringV2')),
}
const LIVE = ['leaves', 'ta_da_requests', 'salary_payouts']
const monthName = (ym) => new Date(ym + '-01T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' })

export default function AdminPeopleV2() {
  const nav = useNavigate(), { tab: t } = useParams(), [q] = useSearchParams(), tab = TOOLS[t] ? t : 'team'
  const [d, setD] = useState(null), [error, setError] = useState(false)
  const load = useCallback(async () => {
    try { setD(await loadPeopleTop()); setError(false) } catch (e) { console.error('[admin people]', e); setError(true) }
  }, [])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load, LIVE)

  const go = (v, s) => nav('/a/people/' + v + (s ? '?sub=' + s : ''))
  const subs = { approvals: [['waiting', 'Waiting', d?.wait.total], ['leave', 'Leave', d?.wait.leave], ['ta', 'Travel', d && d.wait.claims + d.wait.travel], ['done', 'Done this month']],
    settings: [['overview', 'Overview'], ['incentives', 'Incentives'], ['assign', 'Reporting lines']] }[tab]
  const want = q.get('sub') === 'travel' ? 'ta' : q.get('sub')
  const sub = subs && (subs.find(s => s[0] === want) || subs[0])[0]
  const Tool = subs ? TOOLS[tab][sub] : TOOLS[tab]
  const month = tab === 'pay' && /^\d{4}-\d\d$/.test(q.get('month') || '') ? q.get('month') : undefined
  return <>
    <Page title="People" sub={`${d ? d.people + ' people' : 'Your team'} · Untitled Adflux and Untitled Advertising`}>
      {tab !== 'hiring' && (!d ? (error ? <Failed retry={load} /> : <Loading />) : <>
        {d.left.n
          ? <Hero eb={`${monthName(d.last)} pay`} title={`${d.left.n} ${d.left.n === 1 ? 'person' : 'people'} still to pay`} text="Salary, incentive and travel together. One Pay button." n={rs(d.left.amount)}>
              <button type="button" className="btn y" onClick={() => nav('/a/people/pay?month=' + d.last)}>Open Monthly pay</button>
            </Hero>
          : <Hero eb="In today" title={`${d.inToday} of ${d.due} people started work`} text={`${monthName(d.last)} pay is done.`} n={d.inToday} unit={`of ${d.due}`}>
              <button type="button" className="btn y" onClick={() => nav('/a/team')}>Open Team</button>
            </Hero>}
        {tab !== 'pay' && <Tiles items={[
          ['People working', d.people, 'blue', Users, 'can log in now', null, () => go('team')],
          ['In today', `${d.inToday} of ${d.due}`, 'green', Sun, 'started the day', null, () => nav('/a/team')],
          ['Waiting for you', d.wait.total, 'violet', CheckCircle2, 'leave, claims, travel days', null, () => go('approvals')],
          ['Average score', d.score == null ? 'None yet' : d.score + '%', 'amber', Gauge, 'sales and telecallers, this month'],
        ]} />}
      </>)}
      <Tabs value={tab} onPick={v => go(v)} items={[['team', 'Team', d?.people], ['pay', 'Monthly pay'], ['approvals', 'Approvals', d?.wait.total], ['profit', 'Profitability'], ['settings', 'Settings'], ['hiring', 'Hiring']]} />
      <div className="chips-acts">
        {subs && <ChipRow label="Show" value={sub} onPick={v => go(tab, v)} items={subs.map(([v, l, n]) => [v, n ? `${l} ${n}` : l])} />}
        {tab === 'settings' && <div className="acts-top"><button type="button" className="btn o" onClick={() => nav('/h/roles')}>Roles and rules</button><button type="button" className="btn o" onClick={() => nav('/hr/new-user')}>Add person</button></div>}
      </div>
    </Page>
    <div className={tab === 'team' ? 'pl-split' : undefined}>
      <Old><div className={'pl-' + tab}><Suspense fallback={null}><Tool key={tab + sub + month} embedded startMonth={month} chips /></Suspense></div></Old>
      {tab === 'team' && <aside className="hrn"><div className="adm tm-side"><PeopleSide /></div></aside>}
    </div>
  </>
}
