// Admin Operations (design admin_minimal.html ops()): the Ops desk, tickets and approvals in one page, with the design's title, headline, tiles and tabs.
// The desk is the working page itself. It loads the numbers once and hands them to Top, which is drawn in the page above it.
import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, Clock, Plus, Send, TriangleAlert, Wrench } from 'lucide-react'
import { setOps2Lang, useOps2Lang } from '../../components/ops2/ui'
import { setOpsLang } from '../../utils/opsStrings'
import { ChipRow, Hero, Loading, Old, Page, Tabs, Tiles } from './adminUi'

const Desk = lazy(() => import('../v2/OpsHeadApp'))
const Tickets = lazy(() => import('../v2/OpsTicketsV2'))
const LogForm = lazy(() => import('../v2/OpsLogV2'))
const VIEWS = ['today', 'faults', 'tickets', 'stations', 'team', 'reports']
const STATIONS = '/a/operations/stations' // the design has no Stations tab; the page opens from More
const LOG = '/a/operations/log' // the same Log issue form, inside the new page
// The desk's More list points at the old pages; here each opens its new page. My Performance is for technicians.
const MORE = { '/dashboard': '/a/dashboard', '/ops-log': LOG, '/ops-tickets': '/a/operations/tickets', '/my-work': '/a/team/mine', '/calls': '/a/team/calls' }
const days = (min) => min >= 2880 ? `${Math.floor(min / 1440)} days` : min >= 120 ? `${Math.floor(min / 60)} hours` : `${min} minutes`

export default function AdminOperationsV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = VIEWS.includes(t) ? t : 'today', go = (v) => nav('/a/operations/' + v)
  const [slot, setSlot] = useState(null)
  if (t === 'log') return <LogIssue back={() => go('today')} />
  return <>
    <Page title="Operations" sub="Screens at bus stands and the technicians who fix them"><div ref={setSlot} /></Page>
    {slot && <Old><div className="op"><Suspense fallback={createPortal(<Loading />, slot)}>
      <Desk nw view={tab} onView={go} top={n => createPortal(<Top n={n} tab={tab} go={go} open={nav} />, slot)} />
      {tab === 'tickets' && <TicketsIn />}
    </Suspense></div></Old>}
  </>
}

// Tickets keeps its own language setting and reads it once, so it is set first and redrawn on a change.
function TicketsIn() {
  const lang = useOps2Lang()
  setOpsLang(lang)
  return <Tickets key={lang} rowButtons />
}

// Like Tickets, the form reads its language once, so it is redrawn on a change.
function LogIssue({ back }) {
  const lang = useOps2Lang()
  setOpsLang(lang)
  return <>
    <Page title="Log issue" sub="Pick the city, the screen and what is wrong" action={<>
      <ChipRow label="Language" value={lang} onPick={setOps2Lang} items={[['en', 'English'], ['gu', 'Gujarati']]} />
      <button type="button" className="btn o" onClick={back}><ArrowLeft size={16} strokeWidth={1.6} />Operations</button>
    </>} />
    <Old><div className="op-log"><Suspense fallback={null}><LogForm key={lang} /></Suspense></div></Old>
  </>
}

function Top({ n, tab, go, open }) {
  const lang = useOps2Lang()
  const w = n.worst, off = `${n.stOff} station${n.stOff === 1 ? '' : 's'}`
  return <>
    <div className="acts-top">
      <ChipRow label="Language" value={lang} onPick={setOps2Lang} items={[['en', 'English'], ['gu', 'Gujarati']]} />
      <select className="fld" aria-label="More pages" value={tab === 'stations' ? STATIONS : ''} onChange={e => e.target.value && open(e.target.value)}>{[n.more[0], [STATIONS, 'Stations'], ...n.more.slice(1).filter(([v]) => v !== '/ops-performance')].map(([v, l]) => <option key={l} value={MORE[v] || v}>{l}</option>)}</select>
      <button type="button" className="btn o" onClick={() => open(LOG)}><Plus size={16} strokeWidth={1.6} />Log issue</button>
      <button type="button" className="btn o" onClick={n.give}><Send size={16} strokeWidth={1.6} />Give work</button>
    </div>
    {!n.onHours
      ? <Hero eb="Network uptime this month" title="Screens rest until 7 AM" text="Counted 7 AM to 9 PM." n={`${n.uptime}%`} />
      : <Hero eb={`Screens off now · ${off}`} title={w ? `${w.stName} · ${w.scr.length} screen${w.scr.length === 1 ? '' : 's'}${w.age ? ` for ${days(w.age)}` : ''}` : 'Nothing needs you right now'}
          text={w ? `${w.esc}. ${n.needN} fault${n.needN === 1 ? ' needs' : 's need'} you.` : 'No fault is late.'} n={n.offN} unit={`of ${n.totalScr}`}>
          {w && <button type="button" className="btn y" onClick={n.openWorst}><Send size={16} strokeWidth={1.6} />Give to technician</button>}
        </Hero>}
    <Tiles items={[
      ['In process', n.work, 'blue', Wrench, 'technician started', null, () => go('faults')],
      ['Fixed today', n.fixed, 'violet', Check, 'marked fixed', null, () => go('faults')],
      ['Average fix time', !n.fixHours ? 'None yet' : n.fixHours >= 48 ? `${Math.round(n.fixHours / 24)} days` : `${n.fixHours} hours`, 'amber', Clock, 'per screen, this month'],
      ['Still open', n.open, 'rose', TriangleAlert, off, null, () => go('faults')],
    ]} />
    <Tabs value={tab} onPick={go} items={[['today', 'Network'], ['faults', 'Faults', n.liveN], ['tickets', 'Tickets'], ['team', 'Technicians', n.techs], ['reports', 'Reports']]} />
  </>
}
