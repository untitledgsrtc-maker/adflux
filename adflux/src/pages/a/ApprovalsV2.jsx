// Admin Approvals (design ap()): payments, prices, leave, travel and tracking in one list + 12 months of history.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Calendar, Check, FileText, IndianRupee, MapPin, RotateCw } from 'lucide-react'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import ProofLink from '../../components/payments/ProofLink'
import ChangeRequestApprovals from '../../components/hr/ChangeRequestApprovals'
import LeavingLeadsApprovals from '../../components/hr/LeavingLeadsApprovals'
import { loadApprovals, loadHistory, shortDay, dayText } from '../../utils/adminApprovals'
import { ApprovalRow, ApprovalSheet } from './ApprovalRows'
import { Page, Loading, Failed, Hero, Tiles, Tabs, Gh, Table, rs, waitText } from './adminUi'

const SUB = 'Payments, prices, leave, travel and tracking in one place'
const TAB = ['money', 'people', 'track', 'done']

export default function AdminApprovalsV2() {
  const go = useNavigate()
  const [params, setParams] = useSearchParams()
  const [items, setItems] = useState(null), [failed, setFailed] = useState(false), [ask, setAsk] = useState(null)
  const load = useCallback(() => loadApprovals().then(d => { setItems(d); setFailed(false) }).catch(e => { console.error('[admin approvals]', e); setFailed(true) }), [])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load)
  const refresh = <button type="button" className="btn o" onClick={load}><RotateCw size={16} strokeWidth={1.6} />Refresh</button>
  if (failed && !items) return <Page title="Approvals" sub={SUB}><Failed retry={load} /></Page>
  if (!items) return <Page title="Approvals" sub={SUB}><Loading /></Page>

  const of = (g) => items.filter(x => x.g === g)
  const pay = items.filter(x => x.kind === 'Payment'), sum = pay.reduce((s, x) => s + x.amt, 0), first = pay[0]
  // no tab in the address: open the first one that has something
  const tab = TAB.includes(params.get('tab')) ? params.get('tab') : ['money', 'people', 'track'].find(g => of(g).length) || 'money'
  const list = tab === 'done' ? [] : of(tab), clean = list.filter(x => !x.w && !x.open && !['App locked', 'Quote price'].includes(x.kind) && (x.kind !== 'Payment' || x.row.proof_path)) // a price or a payment without proof is looked at one by one
  const askOne = (x, yes) => setAsk({ x, yes })
  return (
    <Page title="Approvals" sub={SUB} action={refresh}>
      {failed && <Failed retry={load} />}
      {first
        ? <Hero eb={`Payments waiting · oldest ${waitText(first.since)}`} title={`${pay.length} payment${pay.length === 1 ? '' : 's'} from clients`} text={`Oldest: ${first.who} · ${rs(first.amt)}`} n={rs(sum)}><button type="button" className="btn y" onClick={() => askOne(first, true)}><Check size={16} strokeWidth={1.6} />Approve oldest</button></Hero>
        : <Hero eb="Payments" n="0" unit="waiting" text="Every client payment is approved." />}
      <Tiles items={[
        ['Payments waiting', rs(sum), 'green', IndianRupee, `${pay.length} payment${pay.length === 1 ? '' : 's'}`],
        ['Prices waiting', of('money').length - pay.length, 'amber', FileText, 'quotes below ₹600 a screen'],
        ['Leave, travel, time', of('people').length, 'violet', Calendar, 'leave, claims, offers, time'],
        ['Tracking', of('track').length, 'rose', MapPin, 'locks, location, check-in'],
      ]} />
      <ChangeRequestApprovals />
      <LeavingLeadsApprovals />
      <Tabs value={tab} onPick={t => setParams({ tab: t }, { replace: true })} items={[['money', 'Money', of('money').length], ['people', 'People', of('people').length], ['track', 'Tracking', of('track').length], ['done', 'History']]} />
      {tab === 'done' ? <History /> : <>
        <section className="grp">
          <Gh title="Waiting" n={list.length} note="Reject asks for a reason" />
          <div className="lst">{list.length ? list.map((x, i) => <ApprovalRow key={x.key} x={x} i={i} ask={askOne} />) : <p className="emp">Nothing to approve.</p>}</div>
          {clean.length > 1 && <button type="button" className="btn o" style={{ marginTop: 12 }} onClick={() => setAsk({ many: clean })}><Check size={16} strokeWidth={1.6} />Approve {clean.length} without a warning</button>}
        </section>
        {tab === 'money' && pay.length > 0 && <section className="grp">
          <Gh title="Payment details" note="check the proof before you approve" />
          <Table head={['Client', 'Quote', 'Mode', 'Reference', 'Paid on', 'Added by', '>Amount', 'Proof']} rows={pay.map(x => ({ key: x.key, cells: [
            <><b>{x.who}</b>{x.row.is_final_payment && <> <span className="tag t-green">Final</span></>}{x.row.quotes?.client_company && <small>{x.row.quotes.client_company}</small>}{x.row.payment_notes?.trim().length > 1 && <small>“{x.row.payment_notes.trim()}”</small>}</>,
            x.to ? <button type="button" className="lnk" onClick={() => go(x.to)}>{x.toLabel || 'Open'}</button> : 'No quote',
            x.row.payment_mode || 'Not set', x.row.reference_number || 'None', dayText(x.row.payment_date), <><Face id={x.uid} name={x.by} size={24} />{x.by}</>, rs(x.amt),
            x.row.proof_path ? <ProofLink payment={x.row} /> : 'No proof added'] }))} />
        </section>}
      </>}
      <ApprovalSheet ask={ask} onClose={() => setAsk(null)} onDone={load} />
    </Page>
  )
}

function History() {
  const go = useNavigate()
  const [months, setMonths] = useState(null), [failed, setFailed] = useState(false), [all, setAll] = useState(false)
  const load = useCallback(() => { setFailed(false); loadHistory().then(setMonths).catch(e => { console.error('[admin approvals history]', e); setFailed(true) }) }, [])
  useEffect(() => { load() }, [load])
  if (failed) return <Failed retry={load} />
  if (!months) return <Loading />
  if (!months.length) return <div className="lst"><p className="emp">Nothing decided in the last 12 months.</p></div>
  return <>
    {(all ? months : months.slice(0, 3)).map(m => <section key={m.m} className="grp">
      <Gh title={m.label} n={`${m.ok} approved`} note={m.pay ? `payments ${rs(m.pay)}` : ''} />
      <Table head={['Who', 'What', 'Details', 'Quote', 'Mode', 'Result', 'When']} rows={m.list.map(x => ({ key: x.key, cells: [
        <b><Face id={x.uid} name={x.who} size={28} />{x.who}</b>, <>{x.what}{x.final && <> <span className="tag t-green">Final</span></>}</>, x.line,
        x.to ? <button type="button" className="lnk" onClick={() => go(x.to)}>{x.toLabel || 'Open'}</button> : '', x.mode || '',
        <><span className={'tag ' + (x.yes ? 't-green' : 't-red')}>{x.yes ? 'Approved' : 'Rejected'}</span>{!x.yes && x.why && <small>{x.why}</small>}</>, <span className="nw">{shortDay(x.on + 'T12:00:00Z')}</span>] }))} />
    </section>)}
    <p className="note">The last 12 months are kept. Payments sit in the month they were paid, leave in the month of the day off. {months.length > 3 && <button type="button" className="lnk" onClick={() => setAll(!all)}>{all ? 'Show 3 months only' : 'Show all 12 months'}</button>}</p>
  </>
}
