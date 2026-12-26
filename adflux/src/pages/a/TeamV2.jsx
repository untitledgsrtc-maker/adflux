// Admin Team (design admin_minimal.html team()): who is in, what each person did, evening, office work, Monday meeting, calls.
// Card numbers: utils/adminTeam.js (same rules as the old TeamDashboardV2). The other tabs show the working tool itself.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Bell, Check, ChevronRight, FileText, IndianRupee, MapPin, MessageCircle, MoreHorizontal, Phone, Send, Users } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import HrSheet from '../../components/hr/HrSheet'
import AdminPushModal from '../../components/v2/AdminPushModal'
import LiveFieldMap from '../../components/ops/LiveFieldMap'
import { PeriodPicker } from '../../components/v2/PeriodPicker'
import { toastSuccess } from '../../components/v2/Toast'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import useRemind from '../../hooks/useRemind'
import { fetchTeamLeaderboard } from '../../utils/teamLeaderboard'
import { presetToday, thisMonth } from '../../utils/period'
import { openWhatsApp } from '../../utils/whatsapp'
import { loadMeetingPins, loadTeam } from '../../utils/adminTeam'
import { loadMonthTarget } from '../../utils/adminDashboard'
import { loadPeople } from '../h/PeopleV2'
import { Footer, must, useSave } from '../h/CandidateSheets'
import CoachTeamV2 from '../v2/CoachTeamV2'
import TeamWorkV2 from '../v2/TeamWorkV2'
import MyWorkV2 from '../v2/MyWorkV2'
import OfficeTodayV2 from '../o/OfficeTodayV2'
import OfficeHoursV2 from '../o/OfficeHoursV2'
import TeamCalls from './TeamCalls'
import { workUi } from './WorkNew'
import MondayV2 from '../h/MondayV2'
import { VOICE_TYPING } from '../../utils/voiceTyping'
import { Page, Old, periodText, Loading, Failed, Hero, Tiles, Tabs, ChipRow, Gh, Box, Kv, Bar, Ring, Table, rs } from './adminUi'

const TABS = [['now', 'Now'], ['evening', 'Evening'], ['work', 'Office work'], ['mine', 'My work'], ['monday', 'Monday meeting'], ['calls', 'Calls']]
const MINE = [['work', 'My work'], ['asked', 'Asked by me'], ['hours', 'My hours'], ['calendar', 'Calendar']]
const ROLE = { sales: 'Sales', sales_manager: 'Sales Head', telecaller: 'Telecaller' }
const TODAY = { not: ['Not in yet', 'amber'], leave: ['On leave', 'grey'], off: ['Off today', 'grey'], in: ['In', 'green'], late: ['In, late', 'amber'], out: ['Out', 'grey'] }
const first = (n) => (n || '').split(' ')[0]
const clock = (ts) => ts ? new Date(ts).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : ''
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`
const ago = (ts) => { const m = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago` }
const badPhone = (p) => p && p.status !== 'ok'
const phoneText = (p) => p.status === 'needs_fix' ? p.fix_text : p.status === 'old_app' ? 'Still on the old app. Install the new app.' : p.status === 'no_app' ? 'The new app is not installed yet.' : 'Set up right'
const Tag = ({ c, children }) => <span className={'tag t-' + c}>{children}</span>
const Wait = ({ v, children }) => v === undefined ? <div className="skel" style={{ height: 60 }} /> : v === null ? <p className="err">Could not load this box. It tries again in 5 minutes.</p> : children(v)

export default function AdminTeamV2() {
  const nav = useNavigate(), { tab: raw, userId } = useParams()
  const tab = TABS.some(t => t[0] === raw) ? raw : 'now'
  const [msg, setMsg] = useState(false), [more, setMore] = useState(false), [period, setPeriod] = useState(presetToday), [fix, setFix] = useState(false)
  return <>
    <Page title="Team" sub="Who is in, what they did, office work and the Monday meeting" action={<>
      {tab === 'now' && <PeriodPicker period={period} onChange={setPeriod} />}
      <button type="button" className="btn o" onClick={() => setMsg(true)}><Send size={16} strokeWidth={1.6} />Send a message</button>
      <button type="button" className="btn o" onClick={() => setMore(true)}><MoreHorizontal size={16} strokeWidth={1.6} />More</button>
    </>}>
      {tab === 'now'
        ? <Now {...{ nav, period, fix, setFix }} tabs={<Tabs items={TABS} value={tab} onPick={v => nav('/a/team/' + v)} />} />
        : <Tabs items={TABS} value={tab} onPick={v => nav('/a/team/' + v)} />}
      {tab === 'calls' && <TeamCalls userId={userId} onPick={id => nav('/a/team/calls' + (id ? '/' + id : ''))} />}
      <MessageSheet open={msg} onClose={() => setMsg(false)} />
      <HrSheet open={more} onClose={() => setMore(false)} title="More for the team" footer={<button type="button" className="btn o" onClick={() => setMore(false)}>Close</button>}>
        {[['Give leads to others', 'Pick leads and choose the new person', () => nav('/a/sales')],
          ['Who reports to whom', 'Move people between managers', () => nav('/a/people/settings?sub=assign')],
          ...(VOICE_TYPING ? [['Voice notes', 'Notes from sales and telecallers', () => nav('/voice/evening')]] : []),
          ['Phone setup', 'Location, alerts and app version for each phone', () => { nav('/a/team/now'); setFix(true) }]].map(([t, d, go]) =>
          <button key={t} type="button" className="upr tap" onClick={() => { setMore(false); go() }}><span className="tx"><b>{t}</b><span>{d}</span></span><ChevronRight size={16} strokeWidth={1.6} /></button>)}
      </HrSheet>
    </Page>
    {tab === 'evening' && <Old><CoachTeamV2 plain /></Old>}
    {tab === 'work' && <Old><TeamWorkV2 ui={workUi} /></Old>}
    {tab === 'mine' && <Mine />}
    {tab === 'monday' && <Old><MondayV2 Tiles={Tiles} /></Old>}
  </>
}

// The office team's own Today and My hours pages, plus the two lists only the old My Work page has.
function Mine() {
  const [sp, setSp] = useSearchParams()
  const v = MINE.some(m => m[0] === sp.get('tab')) ? sp.get('tab') : 'work'
  return <>
    <div className="hrn"><div className="adm"><ChipRow label="My work" items={MINE} value={v} onPick={k => setSp(k === 'work' ? {} : { tab: k }, { replace: true })} /></div></div>
    <Old>{v === 'work' ? <OfficeTodayV2 embedded /> : v === 'hours' ? <OfficeHoursV2 embedded /> : <MyWorkV2 key={v} only={v} />}</Old>
  </>
}

function Now({ nav, period, fix, setFix, tabs }) {
  const me = useAuthStore(s => s.profile)
  const [d, setD] = useState(null), [error, setError] = useState(null), [here, setHere] = useState(), [target, setTarget] = useState(), [top, setTop] = useState()
  const [show, setShow] = useState('all'), [alertTo, setAlertTo] = useState(null), [bigMap, setBigMap] = useState(false)
  const run = useRef(0)
  const load = useCallback(async () => {
    const id = ++run.current
    const box = (set) => [v => set(v ?? null), () => set(o => o ?? null)]
    loadPeople(me?.id).then(r => ({ off: r.offToday, list: r.people.filter(p => p.is_active) })).then(...box(setHere))
    loadMonthTarget().then(...box(setTarget))
    const m = thisMonth(); fetchTeamLeaderboard(supabase, m.startIso, m.endIso).then(...box(setTop))
    try { const r = await loadTeam(period); if (id === run.current) { setD(r); setError(null) } } catch (e) { if (id === run.current) setError(e) }
  }, [me?.id, period])
  useEffect(() => { setD(null); load() }, [load])
  useQuietRefresh(load)

  const [remind, busy] = useRemind(load)
  const live = useMemo(() => (d?.cards || []).filter(c => !c.tc && c.ping && c.state === 'in').map(c => ({ id: c.id, name: c.name, profile_image_url: c.photo })), [d])
  const pings = useMemo(() => Object.fromEntries((d?.cards || []).filter(c => c.ping).map(c => [c.id, c.ping])), [d])
  const active = useMemo(() => new Set(live.map(u => u.id)), [live])

  const st = here ? Object.fromEntries(here.list.map(p => [p.id, p.today])) : {}
  const due = here ? here.list.filter(p => p.today !== 'leave' && p.today !== 'off') : [], notIn = due.filter(p => p.today === 'not')
  const phone = Object.fromEntries((d?.phones || []).map(p => [p.user_id, p]))
  const keep = (id) => show === 'all' || (show === 'not' && st[id] === 'not') || (show === 'leave' && st[id] === 'leave') || (show === 'phone' && badPhone(phone[id]))
  const hero = here === undefined ? <div className="skel" style={{ height: 130, marginBottom: 20 }} />
    : here === null ? <Failed retry={load} />
    : here.off ? <Hero eb="Off today" n={due.length - notIn.length} unit="working" text="Sunday or a holiday. Nobody is expected in." />
    : notIn.length ? <Hero eb={`Not in yet · ${clock(Date.now())}`} title={notIn.map(p => first(p.name)).join(', ')} text="No check-in and no office time started today." n={notIn.length} unit={notIn.length === 1 ? 'person' : 'people'}>
        <span className="face-row">{notIn.map(p => <Face key={p.id} id={p.id} name={p.name} size={32} />)}</span>
        <button type="button" className="btn y" disabled={busy} onClick={() => remind(notIn.map(p => p.id))}><Bell size={16} strokeWidth={1.6} />Remind {people(notIn.length)}</button>
        <button type="button" className="btn o" onClick={() => nav('/a/sales')}>Give leads to others</button>
      </Hero>
    : <Hero eb="Everyone is in" n={due.length} unit={`of ${due.length}`} text="All checked in or started office time." />
  if (error && !d) return <>{hero}{tabs}<Failed retry={load} /></>
  if (!d) return <>{hero}{tabs}<Loading /></>

  const ids = new Set(d.cards.map(c => c.id)), cards = d.cards.filter(c => keep(c.id)), inn = d.cards.filter(c => c.state === 'in').length, notCheck = d.cards.filter(c => c.state === 'not').length
  const office = (here?.list || []).filter(p => !ids.has(p.id) && keep(p.id))
  // a phone that sends location has a map day; the rest have hours, score and tasks
  const dayOf = (id) => phone[id] ? '/admin/gps/' + id : '/work-profile?user=' + id
  const bad = d.phones.filter(badPhone), per = periodText(period)
  return <>
    {error && <Failed retry={load} />}
    {hero}
    <Tiles items={[
      ['Reps active now', `${inn} of ${d.cards.length}`, 'green', Users, `${notCheck} not checked in`],
      [`Calls · ${per}`, d.cards.reduce((s, c) => s + c.calls, 0), 'blue', Phone, '10 seconds or longer'],
      [`New leads · ${per}`, d.leads, 'violet', FileText, 'not counting uploads'],
      [`Won · ${per}`, rs(d.won), 'amber', IndianRupee, `${d.wonN} ${d.wonN === 1 ? 'quote' : 'quotes'}, by the day it was won`],
    ]} />
    {tabs}
    <ChipRow label="Show" value={show} onPick={setShow} items={[['all', 'All'], ['not', 'Not in yet'], ['leave', 'On leave'], ['phone', 'Phone problem']]} />
    <div className="dg h">
      <div>
        <section className="grp"><Gh title="Sales and telecallers" n={cards.length} note="tap a box for the map and day, a number for its list" />
          {cards.length ? <div className="tm-cards">{cards.map(c => <Card key={c.id} c={c} onLeave={st[c.id] === 'leave'} {...{ nav, per }} onAlert={() => setAlertTo(c)} />)}</div> : <div className="lst"><p className="emp">No one in this list.</p></div>}
        </section>
        <section className="grp"><Gh title="Office and operations" n={office.length} />
          <Wait v={here}>{() => <Table head={['Person', 'Today', '']} empty="No one in this list." rows={office.map(p => ({ key: p.id, onClick: () => nav(dayOf(p.id)), cells: [
            <span key="n" className="tm-who"><UserAvatar name={p.name} url={p.profile_image_url} userId={p.id} size={36} /><span className="tx"><b>{p.name}</b><small>{p.designation || p.role}</small></span></span>,
            <Tag key="t" c={(TODAY[p.today] || TODAY.not)[1]}>{(TODAY[p.today] || TODAY.not)[0]}{p.checkIn ? ' ' + clock(p.checkIn) : ''}</Tag>,
            <button key="b" type="button" className="btn o sm" onClick={e => { e.stopPropagation(); nav(dayOf(p.id)) }}>{phone[p.id] ? 'Open day' : 'Open profile'}</button>] }))} />}</Wait>
        </section>
      </div>
      <div className="tm-side">
        <Box title="Map" side={`${live.length} on the map`}>
          {live.length ? <><LiveFieldMap users={live} pingByUser={pings} activeIds={active} height={220} /><MapKey /></> : <p className="emp">Nobody is sending a location right now.</p>}
          <p className="note">Tap a photo to see who it is. Telecallers and office staff are not on the map.</p>
          <button type="button" className="btn o w" onClick={() => setBigMap(true)}>Open map with all meetings</button>
        </Box>
        <Box title="Sales target" side="this month"><Wait v={target}>{t => t.target ? <div className="tm-target"><Ring pct={Math.min(100, Math.round(t.got / t.target * 100))} label="Collected" /><p><b className="num">{rs(t.got)}</b> of {rs(t.target)} collected.<br />{t.left} {t.left === 1 ? 'day' : 'days'} left.</p></div> : <p className="emp">No target set.</p>}</Wait></Box>
        <Box title="Top 5 this month" side="by money collected"><Wait v={top}>{l => { const t = [...l].filter(r => r.wonPaidAmt > 0).sort((a, b) => b.wonPaidAmt - a.wonPaidAmt).slice(0, 5); return t.length ? <Kv rows={t.map(r => [<><Face id={r.id} name={r.name} size={24} />{r.name}</>, rs(r.wonPaidAmt)])} /> : <p className="emp">No paid quotes this month yet.</p> }}</Wait></Box>
        <Box title="Phone set-up" side={`${d.phones.length} phones`}>
          {bad.slice(0, 5).map(p => <div key={p.user_id} className="upr"><Face id={p.user_id} name={p.name} size={36} /><div className="tx"><b>{p.name}</b><span>{phoneText(p)}</span></div><button type="button" className="btn o sm" onClick={() => setFix(true)}>Fix</button></div>)}
          <p className="note">{bad.length ? `${d.phones.length - bad.length} phones are set up right.` : 'Every phone is set up right.'}</p>
          <button type="button" className="btn o w" onClick={() => setFix(true)}>See every phone</button>
        </Box>
      </div>
    </div>
    <HrSheet open={bigMap} onClose={() => setBigMap(false)} title="Team and meetings map" footer={<button type="button" className="btn o" onClick={() => setBigMap(false)}>Close</button>}>
      <BigMap users={live} pingByUser={pings} activeIds={active} />
    </HrSheet>
    <AdminPushModal target={alertTo} onClose={() => setAlertTo(null)} />
    <HrSheet open={fix} onClose={() => setFix(false)} title="Phone setup" footer={<button type="button" className="btn o" onClick={() => setFix(false)}>Close</button>}>
      <p className="note">{bad.length} of {d.phones.length} phones need a fix.</p>
      {[...bad, ...d.phones.filter(p => !badPhone(p))].map(p => <div key={p.user_id} className="upr">
        <Face id={p.user_id} name={p.name} size={36} /><div className="tx"><b>{p.name}</b><span>{phoneText(p)}</span><br /><span>{[[p.brand, p.model].filter(Boolean).join(' '), p.last_upload_at && `last sent ${ago(p.last_upload_at)}`, p.queue_len > 0 && `${p.queue_len} waiting to send`, p.recorder_files_found === 'no' && 'no call recordings'].filter(Boolean).join(' · ')}</span></div>
        {badPhone(p) ? <button type="button" className="btn o sm" onClick={() => openWhatsApp(d.wa[p.user_id] || '', `Please fix your phone for the Untitled OS app:\n${phoneText(p)}`)}><Send size={16} strokeWidth={1.6} />Send fix steps</button> : <Tag c="green">OK</Tag>}
      </div>)}
    </HrSheet>
  </>
}

// LiveFieldMap centres itself on Vadodara up to 0.8 s after it opens. Here everyone is known at once, so the pins wait
// for that: then the map fits all of them, and the photos have loaded.
const NOBODY = new Set()
function BigMap({ activeIds, ...rest }) {
  const [ready, setReady] = useState(false), [pins, setPins] = useState()
  useEffect(() => { const t = setTimeout(() => setReady(true), 1500); return () => clearTimeout(t) }, [])
  useEffect(() => { loadMeetingPins().then(setPins, () => setPins(null)) }, [])
  return <>
    <LiveFieldMap {...rest} activeIds={ready ? activeIds : NOBODY} meetings={ready && pins ? pins : undefined} height="min(60vh, 520px)" />
    <p className="note" style={{ marginTop: 12 }}><b>People now</b>, ring colour</p><MapKey />
    <p className="note" style={{ marginTop: 12 }}><b>Meetings, last 90 days</b>{pins ? ` · ${pins.length} pins` : pins === null ? '' : ' · loading'}</p>
    {pins === null ? <p className="err">Could not load the meetings. Close the map and open it again.</p>
      : <div className="tm-key">{[['green', 'Good'], ['amber', 'Maybe'], ['rose', 'Lost'], ['blue', 'No result saved']].map(([c, t]) => <span key={c}><i style={{ background: `var(--${c})` }} />{t}</span>)}</div>}
    <p className="note" style={{ marginTop: 12 }}>Tap a pin to see the client, the person and the date. Meetings without a location are not here.</p>
  </>
}

// ring colours of LiveFieldMap
const MapKey = () => <div className="tm-key">{[['green', 'Seen in 5 min'], ['amber', '5 to 30 min'], ['rose', 'Over 30 min']].map(([c, t]) => <span key={c}><i style={{ background: `var(--${c})` }} />{t}</span>)}</div>

const Tile = ({ label, value, tone, onClick }) => <button type="button" className="tm-ti" onClick={onClick}><b className={'num' + (tone ? ' ' + tone : '')}>{value}</b>{label}</button>

function Card({ c, onLeave, per, nav, onAlert }) {
  const leads = `/a/sales/leads?rep=${c.id}`, fus = `/a/sales/followups?rep=${c.id}`, track = `/admin/gps/${c.id}`, calls = `/a/team/calls/${c.id}`
  const rate = c.calls ? Math.round(c.conn / c.calls * 100) : null
  const pct = c.tc ? c.calls / c.callT * 100 : c.meet / c.meetT * 100
  const tag = c.state === 'in' ? [c.tc ? 'Working' : 'In the field', 'green'] : c.state === 'out' ? ['Out ' + clock(c.outAt), 'grey'] : onLeave ? ['On leave', 'grey'] : ['Not in', 'amber']
  // same lines as the old Team page's WhatsApp summary
  const share = () => openWhatsApp(c.wa || '', [`*${c.name} · ${per}*`, c.tc ? `Calls: ${c.calls}/${c.callT}` : `Meetings: ${c.meet}/${c.meetT}`, c.tc ? `Qualified: ${c.qual}` : `New leads: ${c.leads}/${c.leadT}`,
    `Follow-ups done: ${c.fuDone}/${c.fuAll}`, `Overdue follow-ups: ${c.late}`, c.tc ? null : `Quote chase: ${c.qChase} · Payment chase: ${c.pChase}`,
    `This month: ${c.quotes[0]} quotes (${rs(c.quotes[1])}) · ${c.won[0]} won (${rs(c.won[1])})`].filter(Boolean).join('\n'))
  // The whole box opens the person's map and day, like the old Team page. Buttons inside keep their own job; keyboard users have View track.
  return (
    <div className={'box tm-card' + (c.state === 'in' ? ' live' : '')} onClick={e => { if (!e.target.closest('button')) nav(track) }}>
      <div className="tm-ch"><UserAvatar name={c.name} url={c.photo} userId={c.id} size={44} /><div className="tx"><b>{c.name}</b><span>{ROLE[c.team_role] || c.team_role}{c.city ? ' · ' + c.city : ''}</span></div><Tag c={tag[1]}>{tag[0]}</Tag>
        <button type="button" className="icbtn" onClick={share} aria-label={`WhatsApp ${c.name} a summary`} title={c.wa ? 'Send this summary on WhatsApp' : 'No WhatsApp number saved. Pick the chat in WhatsApp.'}><MessageCircle size={18} strokeWidth={1.6} /></button></div>
      <div className="tm-pills"><Tag c="blue">{c.quotes[0]} quotes · {rs(c.quotes[1])}</Tag><Tag c="green">{c.won[0]} won · {rs(c.won[1])}</Tag>{c.none > 0 && <Tag c="amber">{c.none} no outcome</Tag>}</div>
      <div className="tm-tis">
        {c.tc ? <><Tile label={`Calls · ${c.conn} connected`} value={`${c.calls} of ${c.callT}`} onClick={() => nav(calls)} /><Tile label="Late follow-ups" value={c.late} tone={c.late && 'bad'} onClick={() => nav(fus)} /><Tile label="Qualified" value={c.qual} onClick={() => nav(leads + '&stage=working')} />
          <Tile label="Follow-ups today" value={`${c.fuDone} of ${c.fuAll}`} onClick={() => nav(fus)} /><Tile label="Connect rate" value={rate == null ? '—' : rate + '%'} onClick={() => nav(track)} /><Tile label="Call-backs due" value={c.back} onClick={() => nav(fus)} /></>
          : <><Tile label="Meetings" value={`${c.meet} of ${c.meetT}`} onClick={() => nav(track)} /><Tile label="New leads" value={`${c.leads} of ${c.leadT}`} onClick={() => nav(leads)} /><Tile label="Late follow-ups" value={c.late} tone={c.late && 'bad'} onClick={() => nav(fus)} />
          <Tile label="Follow-ups today" value={`${c.fuDone} of ${c.fuAll}`} onClick={() => nav(fus)} /><Tile label="Quote chase" value={c.qChase} onClick={() => nav(`/a/sales/quotes?rep=${c.id}&status=sent`)} /><Tile label="Payment chase" value={c.pChase} onClick={() => nav(`/a/sales/quotes?rep=${c.id}&status=won`)} /></>}
      </div>
      <div className="tm-pills">{!c.tc && <Tag c={c.gps ? 'green' : 'red'}>{c.gps ? 'GPS on' : 'GPS off'}</Tag>}<Tag c={c.online ? 'green' : 'red'}>{c.online ? 'Online' : 'Offline'}</Tag>
        <button type="button" className={'tag tm-tap t-' + (c.alerts ? 'green' : 'red')} onClick={onAlert} title={`Send an alert to ${c.name}`}>{c.alerts ? 'Alerts on' : 'Alerts off'}</button>
        <Tag c={c.app === 'web' ? 'amber' : 'grey'}>{c.app === 'web' ? 'Browser, not the app' : `App ${c.app || 'not known'}`}</Tag></div>
      <Bar label={`${c.tc ? 'Calls' : 'Meetings'} · ${per}`} value={Math.round(pct) + '%'} pct={pct} />
      <p className="note">{c.tc ? '' : c.ping ? `Last location ${ago(c.ping.captured_at)} · ` : 'No location yet · '}Leads: {c.leads}</p>
      <div className="tm-acts"><button type="button" className="btn o sm" onClick={() => nav(track)}><MapPin size={16} strokeWidth={1.6} />{c.tc ? 'Open day' : 'View track'}</button><button type="button" className="btn o sm" onClick={() => nav(calls)}><Phone size={16} strokeWidth={1.6} />Calls and recordings</button></div>
    </div>
  )
}

function useStaff(on) {
  const [l, setL] = useState()
  useEffect(() => { if (on) supabase.from('users').select('id, name, role, team_role, designation, profile_image_url').eq('is_active', true).neq('role', 'agency').order('name').then(({ data, error }) => setL(error ? null : data)) }, [on])
  return l
}

const GROUPS = [['Everyone', () => true], ['Sales', p => p.team_role === 'sales' || p.team_role === 'sales_manager'], ['Telecallers', p => p.team_role === 'telecaller'], ['Office and operations', p => !['sales', 'sales_manager', 'telecaller'].includes(p.team_role)]]
// Same two steps as AdminPushModal, for more than one person: save in admin_messages (bell + /messages), then the phone alert.
// `to` = { id, text }: opens with that person picked and the text typed (Ask on Sales > Renewals). Nothing is sent until Send is tapped.
export function MessageSheet({ open, onClose, to }) {
  const me = useAuthStore(s => s.profile), staff = useStaff(open), s = useSave()
  const [pick, setPick] = useState([]), [title, setTitle] = useState(''), [body, setBody] = useState(''), [sent, setSent] = useState([])
  useEffect(() => {
    if (!open) return
    setPick(to?.id ? [to.id] : []); setBody(to?.text || ''); setTitle(`Message from ${first(me?.name)}`)
    supabase.from('admin_messages').select('title, body, created_at, read_at').eq('sender_id', me?.id).order('created_at', { ascending: false }).limit(100).then(({ data }) => {
      const m = new Map(); for (const r of data || []) { const k = [r.title, r.body, r.created_at].join('|'), g = m.get(k) || { ...r, k, n: 0, read: 0 }; g.n++; if (r.read_at) g.read++; m.set(k, g) }
      setSent([...m.values()].slice(0, 5))
    })
  }, [open, me?.id, me?.name, to?.id, to?.text])
  const all = (staff || []).filter(p => p.id !== me?.id), ids = pick.filter(i => all.some(p => p.id === i))
  const save = () => s.run(async () => {
    if (!ids.length) throw 'Pick who gets the message.'
    if (!body.trim()) throw 'Type a message first.'
    const t = title.trim() || 'Message', b = body.trim()
    must(await supabase.from('admin_messages').insert(ids.map(id => ({ recipient_id: id, sender_id: me.id, title: t, body: b, url: '/messages' }))))
    const tag = `admin-msg-${Date.now()}`
    const res = await Promise.allSettled(ids.map(id => supabase.functions.invoke('notify-rep', { body: { user_id: id, title: t, body: b, url: '/messages', tag, require_interaction: true } })))
    const rang = res.filter(r => r.status === 'fulfilled' && Number(r.value.data?.sent) > 0).length
    toastSuccess(`Sent to ${people(ids.length)}. ${rang} ${rang === 1 ? 'phone' : 'phones'} alerted, the rest see it in the app.`)
    onClose()
  })
  return (
    <HrSheet open={open} onClose={() => !s.busy && onClose()} title="Send a message" footer={<Footer busy={s.busy} onCancel={onClose} onSave={save} label={ids.length ? `Send to ${people(ids.length)}` : 'Send'} />}>
      <div className="lbl">Who gets it</div>
      <Wait v={staff}>{() => <><div className="chips">{GROUPS.map(([l, f]) => <button key={l} type="button" className="chip" onClick={() => setPick(all.filter(f).map(p => p.id))}>{l}</button>)}</div>
        <div className="d-names">{all.map(p => <button key={p.id} type="button" className={'d-pill' + (pick.includes(p.id) ? ' on' : '')} aria-pressed={pick.includes(p.id)} onClick={() => setPick(l => l.includes(p.id) ? l.filter(i => i !== p.id) : [...l, p.id])}>{pick.includes(p.id) && <Check size={14} strokeWidth={1.6} />}<Face id={p.id} name={p.name} size={22} />{first(p.name)}</button>)}</div></>}</Wait>
      <div className="lbl">Title</div><input className="fld" maxLength={80} value={title} onChange={e => setTitle(e.target.value)} aria-label="Title" />
      <div className="lbl">Message</div><textarea className="fld" rows={3} maxLength={300} value={body} onChange={e => setBody(e.target.value)} placeholder="Type the message" aria-label="Message" />
      <p className="err" role="alert">{s.err}</p>
      {sent.length > 0 && <><div className="lbl">Sent before</div>{sent.map(m => <div key={m.k} className="upr"><div className="tx"><b>{m.body || m.title}</b><span>{new Date(m.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div><Tag c={m.read === m.n ? 'green' : 'amber'}>Read {m.read} of {m.n}</Tag></div>)}</>}
    </HrSheet>
  )
}
