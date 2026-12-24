// Admin Money (design admin_minimal.html money()): profit, accounts, collections, bank work, reminders, partners and cost per lead.
// Bank tools are the working Finance page itself; this page adds the frame, the top card and the To collect list.
import { Face } from '../../components/work/Face'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { IndianRupee, TrendingDown, TrendingUp, Wallet } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { thisMonth } from '../../utils/period'
import { loadMoney, moneyNumbers } from '../../utils/adminDashboard'
import { ChipRow, Failed, Gh, Hero, Loading, Old, Page, Table, Tabs, Tiles, rs } from './adminUi'

const Finance = lazy(() => import('../v2/FinanceV2'))
const Split = lazy(() => import('../v2/FinanceRevSplit'))
const Agency = lazy(() => import('../v2/AgencyCommissionAdminV2'))
const Cost = lazy(() => import('../v2/LeadCostReportV2'))
// new tab -> the old Finance page's own tab name
const FIN = { profit: 'pnl', home: 'home', reconcile: 'reconcile', import: 'import', register: 'register', reminders: 'tasks' }
const TABS = [['profit', 'Profit'], ['home', 'Accounts'], ['collect', 'To collect'], ['reconcile', 'Reconcile'], ['import', 'Import'], ['register', 'Register'], ['reminders', 'Reminders'], ['partners', 'Partners'], ['cost', 'Cost per lead']]
const num = (v) => Number(v) || 0
const must = (r) => { if (r.error) throw r.error; return r }

export default function AdminMoneyV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = TABS.some(x => x[0] === t) ? t : 'profit'
  const [raw, setRaw] = useState(null), [tasks, setTasks] = useState(null), [pnl, setPnl] = useState(null), [error, setError] = useState(false)
  const load = useCallback(async () => {
    try {
      const [m, k, p] = await Promise.all([loadMoney(),
        supabase.from('finance_tasks').select('id', { count: 'exact', head: true }).eq('is_active', true).neq('status', 'done').then(must),
        supabase.rpc('finance_pnl_summary', { p_from: null, p_to: null, p_segment: null, p_media: null }).then(must)])
      setRaw(m); setTasks(k.count); setPnl(x => x?.picked ? x : { d: p.data, label: 'All time' }); setError(false)
    } catch (e) { console.error('[admin money]', e); setError(true) }
  }, [])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load)
  // The Profit tab has its own date, side and media filters: the card on top follows them.
  const onPnl = useCallback((d, label) => setPnl({ d, label, picked: true }), [])
  const go = (v) => { if (v !== 'profit') setPnl(x => x && { ...x, picked: false }); nav('/a/money/' + v); load() }
  const m = useMemo(() => raw && moneyNumbers(raw, thisMonth(), 'all'), [raw])
  const due = useMemo(() => m ? [...m.due].sort((a, b) => b.age - a.age) : [], [m])

  const d = pnl?.d || {}, income = num(d.income), profit = num(d.business_profit ?? d.operating_profit), cost = income - profit
  const cash = d.net_cash != null ? num(d.net_cash) : num(d.total_in) - num(d.total_out)
  const fin = FIN[tab]
  return <>
    <Page title="Money" sub="You see everything. Accounts sees bank work only. Vishal sees government only.">
      {!m || !pnl ? (error ? <Failed retry={load} /> : <Loading />) : tab === 'collect'
        ? <Hero eb="To collect · now" title={due.length ? `Oldest is ${due[0].client_company || due[0].client_name} · ${due[0].age} days` : 'Nothing to collect'} text={`${due.length} won quotes not fully paid`} n={rs(due.reduce((s, q) => s + q.bal, 0))} />
        : <>
          <Hero eb={`Profit · ${pnl.label}`} bad={profit < 0} title={profit < 0 ? 'Costs are more than income' : 'Income minus costs'} text={`Income ${rs(income)} · Costs ${rs(cost)}`} n={rs(profit)} />
          <Tiles items={[
            ['Income', rs(income), 'blue', TrendingUp, 'won deals, before GST'],
            ['Costs', rs(cost), 'rose', TrendingDown, 'media, salary, office'],
            ['Profit', rs(profit), profit < 0 ? 'rose' : 'green', IndianRupee, income ? `${Math.round(profit / income * 100)}% of income` : 'no income yet'],
            ['Cash in minus out', rs(cash), 'violet', Wallet, 'from the bank'],
          ]} />
        </>}
      <Tabs value={tab} onPick={go} items={TABS.map(([v, l]) => [v, l, v === 'collect' ? (m ? due.length : null) : v === 'reminders' ? tasks : null])} />
      {tab === 'collect' && m && <Collect due={due} nav={nav} />}
    </Page>
    {tab !== 'collect' && <Old><div className={'mo-' + tab}><Suspense fallback={null}>
      {fin && <Finance view={fin} onView={v => go(Object.keys(FIN).find(k => FIN[k] === v))} onPnl={onPnl} />}
      {tab === 'partners' && <><Split /><div className="hrn"><div className="adm"><Gh title="Agency payouts" note="commission to outside agencies" /></div></div><Agency /></>}
      {tab === 'cost' && <Cost />}
    </Suspense></div></Old>}
  </>
}

const AGES = [['', 'All'], ['a', 'Under 30 days'], ['b', '30 to 60'], ['c', 'Over 60']]
const ageOf = (n) => n < 30 ? 'a' : n < 60 ? 'b' : 'c'
function Collect({ due, nav }) {
  const [age, setAge] = useState(''), list = due.filter(q => !age || ageOf(q.age) === age)
  return <>
    <Gh title="To collect" n={list.length} note="days since the quote last changed, oldest first" />
    <ChipRow label="How old" value={age} onPick={setAge} items={AGES} />
    <Table head={['Client', 'Quote no', 'Person', 'Waiting', '>Amount']} empty="Nothing to collect." rows={list.length ? [...list.map(q => ({
      key: q.id, onClick: () => nav((q.segment === 'GOVERNMENT' ? '/proposal/' : '/quotes/') + q.id),
      cells: [<b>{q.client_company || q.client_name}</b>, q.quote_number, q.sales_person_name ? <span className="nw"><Face id={q.created_by} name={q.sales_person_name} size={24} />{q.sales_person_name}</span> : 'No one', <span className={'tag ' + { a: 't-grey', b: 't-amber', c: 't-red' }[ageOf(q.age)]}>{q.age} days</span>, rs(q.bal)],
    })), { key: 'total', tot: true, cells: ['Total', '', '', '', rs(list.reduce((s, q) => s + q.bal, 0))] }] : []} />
  </>
}
