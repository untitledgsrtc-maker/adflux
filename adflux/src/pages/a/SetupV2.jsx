// Admin Set-up (design admin_minimal.html setup()): every master list in groups; Open shows the working list itself.
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, CalendarDays, Lock, MapPin, MessageCircle, UserRound } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { istTodayISO } from '../../utils/istDate'
import { addDays } from '../../utils/adminDashboard'
import { shortDay } from '../../utils/adminApprovals'
import { Failed, Gh, Hero, Loading, Old, Page, Tiles } from './adminUi'

const Master = lazy(() => import('../v2/MasterV2'))
const MediaList = lazy(() => import('./MediaListSetup'))   // Phase 975: own page (title, back button)
const PAGES = { cities: lazy(() => import('../v2/CitiesV2')), auto: lazy(() => import('../v2/AutoDistrictsV2')), gsrtc: lazy(() => import('../v2/GsrtcStationsV2')) }
// address -> title, one line about it. Keys not in PAGES are the Master page's own tab names.
const GROUPS = [
  ['Company', { companies: ['Company, bank and letterhead', 'name, address, tax number, bank account, files'], signers: ['Who can sign', 'people who sign government proposals'] }],
  ['Rates', { cities: ['City LED rates', 'screens and price in each city'], auto: ['Auto districts', 'share of autos in each district'], gsrtc: ['GSRTC stations', 'bus stands and screens'],
    media: ['Government media', 'auto hood and GSRTC LED'], media_types: ['Other media list', 'media in the media plan: details, photos, sizes, on or off'], media_prices: ['Media prices', 'price by quantity, and your own cost'] }],
  ['Letters', { attachments: ['Government attachments', 'auto hood and GSRTC LED lists'], documents: ['Letter wording', 'active and draft versions'] }],
  ['Messages', { templates: ['Customer messages', 'sent by stage, switch each on or off'], wa_templates: ['Quick WhatsApp replies', 'telecallers pick these'], call_scripts: ['Call scripts', 'shown on the next-call card'] }],
  ['People rules', { designations: ['Job titles', 'login, team, incentive, daily targets'], holidays: ['Holidays', 'check-in, scores and follow-ups read this'] }],
  ['Pay and scores', { performance: ['Scores and pay', 'fixed part and part by score'], incentives: ['Incentive set-up', 'targets, rates, what if'] }],
  ['Clear old files', { maintenance: ['Old quote files', 'deletes files for good, rarely needed'] }],
]
const ALL = Object.assign({}, ...GROUPS.map(g => g[1]))

async function loadTop() {
  const today = istTodayISO()
  const r = await Promise.all([
    supabase.from('holidays').select('name, holiday_date').eq('is_active', true).gte('holiday_date', today).order('holiday_date').limit(1),
    supabase.from('cities').select('is_active, monthly_rate, offer_rate'),
    supabase.from('message_templates').select('name, is_active'),
    supabase.from('users').select('id', { count: 'exact', head: true }).eq('is_active', true).eq('signing_authority', true),
  ])
  for (const x of r) if (x.error) throw x.error
  const c = r[1].data.filter(x => Number(x.offer_rate || x.monthly_rate) > 0), off = r[2].data.filter(x => !x.is_active), h = r[0].data[0]
  return { h, soon: !!h && h.holiday_date <= addDays(today, 42), on: c.filter(x => x.is_active).length, cities: c.length, off, signers: r[3].count }
}

export default function AdminSetupV2() {
  const nav = useNavigate(), { tab } = useParams(), item = ALL[tab]
  const [d, setD] = useState(null), [error, setError] = useState(false)
  const load = useCallback(async () => { try { setD(await loadTop()); setError(false) } catch (e) { console.error('[admin setup]', e); setError(true) } }, [])
  useEffect(() => { if (!item) load() }, [item, load])
  const [word, setWord] = useState('') // old files: the buttons stay off until DELETE is typed
  useEffect(() => { setWord('') }, [tab])
  if (tab === 'incentives') return <Navigate to="/a/people/settings?sub=incentives" replace />
  if (tab === 'media_types') return <Suspense fallback={<Loading />}><MediaList /></Suspense>
  const open = (k) => nav(k === 'incentives' ? '/a/people/settings?sub=incentives' : '/a/setup/' + k)
  if (item) {
    const Tool = PAGES[tab]
    return <>
      <Page title={item[0]} sub={item[1]} action={<button type="button" className="btn o" onClick={() => nav('/a/setup')}><ArrowLeft size={16} strokeWidth={1.6} />Set-up</button>} />
      {tab === 'maintenance' && <label className="del-word">Files are deleted for good. Type DELETE to switch the buttons on.<input className="fld" value={word} onChange={e => setWord(e.target.value)} placeholder="DELETE" autoComplete="off" /></label>}
      <Old><fieldset className={'su ' + tab} disabled={tab === 'maintenance' && word.trim() !== 'DELETE'}><Suspense fallback={null}>{Tool ? <Tool /> : <Master key={tab} only={tab} />}</Suspense></fieldset></Old>
    </>
  }
  return (
    <Page title="Set-up" sub="Rarely needed. Changes here affect new quotes and letters, never ones already sent.">
      <div className="ban"><Lock size={16} strokeWidth={1.6} /><span>Only you and Vishal can change these lists. Vishal uses the old Master page for now.</span></div>
      {!d ? (error ? <Failed retry={load} /> : <Loading />) : <>
        {!d.soon && <Hero eb="Check this" title="No holiday is set for the next 6 weeks" text="Check-in, scores and follow-up dates all read the holiday list." n={0} unit="holidays"><button type="button" className="btn y" onClick={() => open('holidays')}>Add holidays</button></Hero>}
        <Tiles items={[
          ['Next holiday', d.h ? shortDay(d.h.holiday_date) : 'None set', 'violet', CalendarDays, d.h?.name || 'add the next one', null, () => open('holidays')],
          ['Cities switched on', d.on, 'blue', MapPin, `of ${d.cities} cities with a rate`, null, () => open('cities')],
          ['Messages switched off', d.off.length, 'amber', MessageCircle, d.off[0]?.name || 'all are on', null, () => open('templates')],
          ['People who can sign', d.signers, 'green', UserRound, 'government proposals', null, () => open('signers')],
        ]} />
      </>}
      <div className="dg c2">{GROUPS.map(([h, list]) => <section className="grp" key={h}>
        <Gh title={h} n={Object.keys(list).length} />
        <div className="lst">{Object.entries(list).map(([k, [l, s]]) => <div className="row" key={k}><div className="tx"><b>{l}</b><span>{s}</span></div><button type="button" className="btn o sm" aria-label={'Open ' + l} onClick={() => open(k)}>Open</button></div>)}</div>
      </section>)}</div>
    </Page>
  )
}
