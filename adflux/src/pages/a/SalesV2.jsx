// Admin Sales (design admin_minimal.html sales()): one page for leads, quotes, clients, follow-ups and renewals.
// The lists are the working pages themselves (frozen files, not edited); this page adds the top numbers and who is late.
import { Face } from '../../components/work/Face'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Check, Clock, FileText, Plus, UserRound } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { istTodayISO } from '../../utils/istDate'
import { thisMonth } from '../../utils/period'
import { loadMoney, moneyNumbers } from '../../utils/adminDashboard'
import { lateByPerson, loadSalesTop } from '../../utils/adminSales'
import { Box, ChipRow, Failed, Gh, Hero, Loading, Old, Page, Ring, Table, Tabs, Tiles, rs } from './adminUi'

const TOOLS = {
  leads: lazy(() => import('../v2/LeadsV2')),
  quotes: lazy(() => import('../v2/QuotesV2')),
  clients: lazy(() => import('../v2/ClientsV2')),
  followups: lazy(() => import('../v2/FollowUpsV2')),
  renewals: lazy(() => import('../v2/RenewalToolsV2')),
}
// The Team page's own Send a message popup, loaded only when Ask is tapped.
const MessageSheet = lazy(() => import('./TeamV2').then(m => ({ default: m.MessageSheet })))
const SHOW = [['', 'All'], ['meetings', 'Meetings'], ['quote_chase', 'Quote follow-ups'], ['payment', 'Payments']]
const who = (f) => (f.lead?.company || f.lead?.name || f.quote?.client_company || f.quote?.client_name || 'No name').replace(/[\s,]+$/, '')

export default function AdminSalesV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = TOOLS[t] ? t : 'leads'
  const [raw, setRaw] = useState(null), [top, setTop] = useState(null), [error, setError] = useState(false), [ask, setAsk] = useState(null)
  const [slot, setSlot] = useState(null) // the Leads page draws its own Export / Upload / New lead buttons in this box
  const load = useCallback(async () => {
    try { const [m, s] = await Promise.all([loadMoney(), loadSalesTop()]); setRaw(m); setTop(s); setError(false) } catch (e) { console.error('[admin sales]', e); setError(true) }
  }, [])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load, ['follow_ups'])

  const go = (v) => { nav('/a/sales/' + v); load() }, today = istTodayISO()
  const m = useMemo(() => raw && moneyNumbers(raw, thisMonth(), 'all'), [raw])
  const late = useMemo(() => (top?.fu || []).filter(f => f.follow_up_date < today), [top, today])
  const oldest = late.length ? Math.round((Date.parse(today) - Date.parse(late[0].follow_up_date)) / 86400000) : 0
  const Tool = TOOLS[tab]
  return <>
    <Page title="Sales" sub="Leads, quotes, clients, follow-ups and renewals for the whole team"
      action={tab === 'leads' ? <div className="sl-slot" ref={setSlot} /> : tab === 'quotes' && <button type="button" className="btn o phone-only" onClick={() => nav('/quotes/new')}><Plus size={16} strokeWidth={1.6} />New quote</button>}>
      {!m || !top ? (error ? <Failed retry={load} /> : <Loading />) : <>
        {late.length
          ? <Hero eb="Follow-ups late" title={late.slice(0, 3).map(who).join(', ')} text={`Oldest is ${oldest} day${oldest === 1 ? '' : 's'} late. Each one is with a sales person or telecaller.`} n={late.length} unit="late">
              <button type="button" className="btn y" onClick={() => go('followups')}>Open follow-ups</button>
            </Hero>
          : <Hero eb="Waiting for the client" title={`${m.openN} quotes sent or in talks`} text="No follow-up is late." n={rs(m.open)}><button type="button" className="btn y" onClick={() => go('quotes')}>Open quotes</button></Hero>}
        <Tiles items={[
          ['Open leads', top.openLeads.toLocaleString('en-IN'), 'blue', UserRound, 'not won, not lost', null, () => go('leads')],
          ['Open quotes', rs(m.open), 'violet', FileText, `sent and in talks · ${m.openN}`, null, () => go('quotes')],
          ['Won this month', rs(m.won), 'green', Check, `${m.wonN} quotes · by the day won`, null, () => nav('/a/sales/quotes?status=won')],
          ['To collect', rs(m.owe), 'amber', Clock, 'same number as Dashboard', null, () => nav('/a/money/collect')],
        ]} />
      </>}
      <Tabs value={tab} onPick={go} items={[['leads', 'Leads', top?.leads], ['quotes', 'Quotes', raw?.quotes.length], ['clients', 'Clients', top?.clients], ['followups', 'Follow-ups', top?.fu.length], ['renewals', 'Renewals', top?.ending]]} />
      {tab === 'followups' && top && <LatePeople fu={top.fu} people={top.people} today={today} />}
      {ask && <Suspense fallback={null}><MessageSheet open to={ask} onClose={() => setAsk(null)} /></Suspense>}
    </Page>
    <Old><div className={'sl-' + tab}><Suspense fallback={null}><Tool {...(tab === 'renewals' ? { onAsk: setAsk } : tab === 'leads' ? { headSlot: slot } : {})} /></Suspense></div></Old>
  </>
}

// The follow-up list itself does not say whose it is, so pick a person here; it uses the list's own ?rep= and ?filter=.
function LatePeople({ fu, people, today }) {
  const [q, setQ] = useSearchParams(), rep = q.get('rep') || ''
  const set = (k, v) => { const n = new URLSearchParams(q); v ? n.set(k, v) : n.delete(k); setQ(n, { replace: true }) }
  const rows = lateByPerson(fu, today)
  const name = (id) => people[id] || 'No one'
  const late = rows.reduce((s, r) => s + r.late, 0), ok = fu.length ? Math.round((fu.length - late) / fu.length * 100) : 100
  return <>
    <div className="dg h">
      <div className="box fu-ring"><Ring pct={ok} label="On track" /><div><small>On track</small><b className="num">{fu.length} follow-ups</b><span>{late} overdue · {fu.length - late} coming up</span></div></div>
      <Box title="Show"><ChipRow label="Kind of follow-up" value={q.get('filter') || ''} onPick={v => set('filter', v)} items={SHOW} /></Box>
    </div>
    <Gh title="By person" n={rows.length} note="tap a person to see only their list" />
    <Table head={['Person', '>Late', '>Due today', '>Next 7 days']} empty="No follow-ups are open." rows={rows.map(r => ({
      key: r.id || 'none', onClick: r.id ? () => set('rep', rep === r.id ? '' : r.id) : undefined,
      cells: [<b><Face id={r.id} name={name(r.id)} size={28} />{name(r.id)}{rep === r.id ? ' · showing' : ''}</b>, r.late, r.today, r.next],
    }))} />
    {rep && <div className="ban"><span>Showing {name(rep)} only.</span><button type="button" className="btn o sm" onClick={() => set('rep', '')}>Show everyone</button></div>}
  </>
}
