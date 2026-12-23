// Admin Operations (design admin_minimal.html ops()): the Ops desk, tickets and approvals in one page, with the design's title and tabs.
// The desk is the working page itself; it already shows the screens-off card and its numbers from one load.
import { lazy, Suspense } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { Old, Page, Tabs } from './adminUi'

const Desk = lazy(() => import('../v2/OpsHeadApp'))
const Tickets = lazy(() => import('../v2/OpsTicketsV2'))
const TABS = [['today', 'Network'], ['faults', 'Faults'], ['tickets', 'Tickets'], ['stations', 'Stations'], ['team', 'Technicians'], ['reports', 'Reports']]

export default function AdminOperationsV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = TABS.some(x => x[0] === t) ? t : 'today', go = (v) => nav('/a/operations/' + v)
  return <>
    <Page title="Operations" sub="Screens at bus stands and the technicians who fix them" action={<button type="button" className="btn o" onClick={() => nav('/ops-log')}><Plus size={16} strokeWidth={1.6} />Log issue</button>}>
      <Tabs value={tab} onPick={go} items={TABS} />
    </Page>
    <Old><div className="op"><Suspense fallback={null}>{tab === 'tickets' ? <Tickets /> : <Desk nw view={tab} onView={go} />}</Suspense></div></Old>
  </>
}
