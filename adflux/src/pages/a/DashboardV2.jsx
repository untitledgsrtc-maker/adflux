// Admin Dashboard (design admin_minimal.html dash()): how the company is doing. Numbers: utils/adminDashboard.js,
// the same rules as the old AdminDashboardDesktop.
import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Bell, Check, Clock, FileText, IndianRupee, MapPin, Phone, Send, Users } from 'lucide-react'
import WaBillingBanner from '../../components/v2/WaBillingBanner'
import AiKeyBanner from '../../components/v2/AiKeyBanner'
import { PeriodPicker } from '../../components/v2/PeriodPicker'
import { HeadChecklistAdmin } from '../../components/manager/HeadChecklistCard'
import { fetchTeamTarget, teamTotals } from '../../components/manager/TeamTargetCard'
import LiveFieldMap from '../../components/ops/LiveFieldMap'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import useRemind from '../../hooks/useRemind'
import { loadApprovals } from '../../utils/adminApprovals'
import { fetchTeamLeaderboard } from '../../utils/teamLeaderboard'
import { istTodayISO } from '../../utils/istDate'
import { thisMonth } from '../../utils/period'
import { addDays, dayTotals, inSeg, leadFunnel, loadIncentive, loadMoney, loadPayOut, loadPipeline, loadScreens, loadTeamDay, moneyNumbers, privateCollected, weekNumbers } from '../../utils/adminDashboard'
import { loadPeople } from '../h/PeopleV2'
import { Page, Loading, Failed, Hero, Tiles, Tabs, Gh, Box, Kv, Bar, Table, rs } from './adminUi'

const SIDES = [['all', 'All'], ['private', 'Private'], ['gov', 'Government']]
const pc = (a, b) => b ? Math.min(100, Math.round(a / b * 100)) : 0
const first = (n) => (n || '').split(' ')[0]
const who = (q) => q.client_company || q.client_name || 'Client'
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`
const lakh = (v) => (v / 100000).toFixed(v < 100000 ? 2 : 1)
const daysTo = (d) => Math.round((Date.parse(d) - Date.parse(istTodayISO())) / 86400000)
const STAGE = { New: ['New', 'blue'], Working: ['Working', 'amber'], QuoteSent: ['Quote sent', 'violet'], Nurture: ['Nurture', 'line-2'], Won: ['Won', 'green'], Lost: ['Lost', 'rose'] }
const Tag = ({ c, children }) => <span className={'tag t-' + c}>{children}</span>
const Go = ({ to, children }) => { const nav = useNavigate(); return <button type="button" className="btn o w" onClick={() => nav(to)}>{children}</button> }
// a small box that loads its own numbers: undefined = loading, null = failed
const Wait = ({ v, children }) => v === undefined ? <div className="skel" style={{ height: 60 }} /> : v === null ? <p className="err">Could not load this box. It tries again in 5 minutes.</p> : children(v)

export default function AdminDashboardV2() {
  const nav = useNavigate(), me = useAuthStore(s => s.profile)
  const [seg, setSeg] = useState('all'), [period, setPeriod] = useState(thisMonth), [tab, setTab] = useState('money')
  const [raw, setRaw] = useState(null), [error, setError] = useState(null), [tick, setTick] = useState(0)
  const [x, setX] = useState({}) // the smaller boxes, each on its own so one failure does not blank the page
  const put = useCallback((k, p) => p.then(v => setX(o => ({ ...o, [k]: v ?? null }))).catch(e => { console.warn('[admin dashboard]', k, e?.message); setX(o => ({ ...o, [k]: o[k] ?? null })) }), [])
  const load = useCallback(async () => {
    put('wait', loadApprovals()); put('team', loadTeamDay()); put('target', fetchTeamTarget()); put('screens', loadScreens())
    put('here', loadPeople(me?.id).then(d => { const w = d.people.filter(p => p.is_active && p.today !== 'leave' && p.today !== 'off'); return { of: w.length, inn: w.filter(p => p.today !== 'not').length, off: d.offToday } }))
    put('check', supabase.rpc('work_daily_checkin').then(r => { if (r.error) throw r.error; return r.data }))
    try { const d = await loadMoney(); setRaw(d); setError(null); setTick(t => t + 1); put('pay', loadPayOut(d)) } catch (e) { setError(e) }
  }, [put, me?.id])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load)

  const n = useMemo(() => raw && moneyNumbers(raw, period, seg), [raw, period, seg])
  const week = useMemo(() => raw && weekNumbers(raw.pays), [raw])
  const run = useRef(0)
  useEffect(() => {
    if (!raw) return
    const id = ++run.current, only = (p) => p.then(v => id === run.current ? v : Promise.reject(new Error('older answer')))
    if (tab === 'money') put('inc', only(loadIncentive(raw, period.monthKeys)))
    if (tab === 'team') { put('lead', only(fetchTeamLeaderboard(supabase, period.startIso, period.endIso))); put('brief', supabase.from('push_log').select('user_id').like('tag', 'morning-checkin-' + istTodayISO() + '%').then(r => { if (r.error) throw r.error; return new Set(r.data.map(d => d.user_id)).size })) }
    if (tab === 'pipe') put('pipe', only(loadPipeline(period, seg)))
  }, [tab, tick, period, tab === 'pipe' ? seg : '', put]) // eslint-disable-line react-hooks/exhaustive-deps

  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(new Date()))
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  const sub = `Good ${hour < 12 ? 'morning' : hour < 17 ? 'afternoon' : 'evening'}, ${first(me?.name)} · ${day} · ${period.label} · ${seg === 'all' ? 'whole company' : seg === 'gov' ? 'Government only' : 'Private only'}`
  const action = <><div className="segs" role="group" aria-label="Which side">{SIDES.map(([v, l]) => <button key={v} type="button" className={seg === v ? 'on' : ''} aria-pressed={seg === v} onClick={() => setSeg(v)}>{l}</button>)}</div><PeriodPicker period={period} onChange={setPeriod} /></>
  if (!raw) return <Page title="Dashboard" sub={sub} action={action}>{error ? <Failed retry={load} /> : <Loading />}</Page>

  const today = istTodayISO(), left = daysTo(period.endIso), gap = n.target - n.gotPrivate, goal = seg === 'gov' ? 0 : n.target, govGot = n.got - n.gotPrivate // the target is for private sales only
  const heroText = (gap <= 0 ? `Target reached. ${rs(-gap)} above it.` : left > 0 && period.startIso <= today ? `${plural(left, 'day')} left. ${rs(gap)} still to reach the target.` : `${rs(gap)} short of the target.`) + (govGot > 0 ? ` Government money is not counted here: ${rs(govGot)} more, ${rs(n.got)} in all.` : '') + ' Counts approved payments only.'
  const wait = x.wait, price = (wait || []).filter(i => i.kind === 'Quote price').length
  const T = x.team && dayTotals(x.team.rows), live = x.team ? x.team.live.filter(u => seg === 'all' || inSeg(seg, u.segment)) : []
  const H = x.here
  const dayTile = (l, k, col, Icon, s) => [l, T ? T[k][1] ? `${T[k][0]} of ${T[k][1]}` : String(T[k][0]) : x.team === null ? 'Could not load' : '…', col, Icon, s, T && T[k][1] ? pc(...T[k]) : null]
  const openQ = (q) => nav((q.segment === 'GOVERNMENT' ? '/proposal/' : '/quotes/') + q.id)
  const mx = Math.max(1, ...week.days)
  return (
    <Page title="Dashboard" sub={sub} action={action}>
      {error && <Failed retry={load} />}
      <WaBillingBanner /><AiKeyBanner />
      {price > 0 && <div className="ban"><AlertTriangle size={18} strokeWidth={1.6} /><span>{price === 1 ? '1 quote price is' : `${price} quote prices are`} below the lowest rate and waiting for you.</span><button type="button" className="btn o sm" onClick={() => nav('/a/approvals')}>Open Approvals</button></div>}
      <div className="dg h">
        <Hero eb={`${goal ? 'Private collected' : 'Collected'} · ${period.label}`} title={goal ? `${rs(n.gotPrivate)} of ${rs(goal)} target` : null} text={goal ? heroText : `${seg === 'gov' ? 'Government has no sales target.' : 'No target set.'} Counts approved payments only.`} n={goal ? Math.round(n.gotPrivate / goal * 100) : rs(n.got)} unit={goal ? '%' : ''}>
          <button type="button" className="btn y" onClick={() => nav('/a/money/collect')}><IndianRupee size={16} strokeWidth={1.6} />Open Money</button>
          <button type="button" className="btn o" onClick={() => nav('/a/sales')}>Open Sales</button>
        </Hero>
        <Box title="Waiting for you" side={wait?.length}>
          <Wait v={wait}>{l => l.length ? [['money', 'Money'], ['people', 'Leave, travel, time'], ['track', 'Phone and location']].map(([g, t]) => [g, t, l.filter(i => i.g === g).length]).filter(r => r[2]).map(([g, t, c]) => <button key={g} type="button" className="upr tap" onClick={() => nav('/a/approvals?tab=' + g)}><span className="tx"><b>{t}</b></span><b className="num">{c}</b></button>) : <p className="emp">All clear. Nothing waits for you.</p>}</Wait>
          <button type="button" className="btn o w" onClick={() => nav('/a/approvals')}><Check size={16} strokeWidth={1.6} />Open Approvals</button>
        </Box>
      </div>
      <Tiles items={[
        ['Collected today', rs(n.today), 'green', IndianRupee, 'approved payments'],
        [`Won · ${period.label}`, rs(n.won), 'blue', Check, `${plural(n.wonN, 'quote')} · by the day won`],
        ['Open quotes', rs(n.open), 'violet', FileText, `sent or in talks · ${n.openN}`],
        ['To collect', rs(n.owe), 'amber', Clock, `won, not fully paid · ${n.old45} over 45 days`],
      ]} />
      <Tiles items={[
        ['In today', H ? `${H.inn} of ${H.of}` : H === null ? 'Could not load' : '…', 'green', Users, H ? (H.off ? 'Off today' : H.of > H.inn ? `${H.of - H.inn} not in yet` : 'Everyone is in') : '', H ? pc(H.inn, H.of) : null],
        dayTile('Calls today', 'calls', 'blue', Phone, '10 sec or longer · target of people in'),
        dayTile('Meetings today', 'meet', 'violet', MapPin, 'done, not planned'),
        dayTile('Quotes sent today', 'quotes', 'amber', Send, '2 a day for each person in'),
      ]} />
      <div className="dg c3">
        <Box title="Collected each day" side="this week · all sides">
          <div className="bars">{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, i) => <div key={d}><em>{week.days[i] ? `₹${lakh(week.days[i])} L` : ''}</em><i className={week.days[i] ? 'full' : ''} style={{ height: (week.days[i] ? Math.max(6, week.days[i] / mx * 100) : 3) + '%' }} /><span>{d}</span></div>)}</div>
          <p className="note">{week.now === week.prev ? 'Same as the same days last week.' : `${week.now > week.prev ? 'Up' : 'Down'} ${rs(Math.abs(week.now - week.prev))} on the same days last week.`}</p>
        </Box>
        <Box title="In the field now" side={x.team ? `${live.length} live` : ''}>
          <Wait v={x.team}>{() => live.length ? <>
            <LiveFieldMap users={live} pingByUser={Object.fromEntries(live.map(u => [u.id, u]))} activeIds={new Set(live.map(u => u.id))} height={170} />
            <div className="d-names">{live.slice(0, 5).map(u => <button key={u.id} type="button" className="d-pill" onClick={() => nav('/admin/gps/' + u.id)}><Face id={u.id} name={u.name} size={22} />{first(u.name)}</button>)}{live.length > 5 && <span className="note">+{live.length - 5} more</span>}</div>
          </> : <p className="emp">Nobody is sending a location right now.</p>}</Wait>
          <p className="note">Sent a location in the last hour and not checked out.</p>
          <Go to="/a/team">Open map</Go>
        </Box>
        <TargetBox rows={x.target} />
      </div>
      <div className="dg c3">
        <HeadBox />
        <Box title="Screens" side="operations">
          <Wait v={x.screens}>{s => <><div className="sc"><b>{s.off}</b><span>of {s.total} off</span></div><p className="note">{s.off ? `${plural(s.stations, 'station')} ${s.stations === 1 ? 'has' : 'have'} a screen off.${s.oldest ? ` Oldest: ${s.oldest.name}, ${plural(s.oldest.days, 'day')}.` : ''}` : 'Every screen is on.'}</p></>}</Wait>
          <Go to="/a/operations">Open Operations</Go>
        </Box>
        <Box title="To pay out" side="this month">
          <Wait v={x.pay}>{p => <Kv rows={[['Salaries', rs(p.salaries)], ['Agency commission', rs(p.agency)], ['Vishal share', <button key="v" type="button" className="lnk" onClick={() => nav('/a/money/collect')}>See in Money</button>]]} />}</Wait>
          <Go to="/a/people/pay">Open Monthly pay</Go>
        </Box>
      </div>
      <Tabs items={[['money', 'Money'], ['team', 'Team'], ['pipe', 'Pipeline']]} value={tab} onPick={setTab} />
      {tab === 'money' && <MoneyTab {...{ n, period, openQ, nav }} inc={x.inc} names={x.check} />}
      {tab === 'team' && <TeamTab {...{ x, raw, period, hour, load }} />}
      {tab === 'pipe' && <PipeTab {...{ n, raw, period, openQ, nav, today }} d={x.pipe} />}
      <HiringNote nav={nav} />
    </Page>
  )
}

function TargetBox({ rows }) {
  const heads = useMemo(() => { const m = new Map(); for (const r of rows || []) m.set(r.head_id, [...(m.get(r.head_id) || []), r]); return [...m.values()] }, [rows])
  return (
    <Box title="Sales team target" side="this month">
      <Wait v={rows}>{() => heads.length ? heads.map(l => {
        const t = teamTotals(l), h = l.find(r => r.is_head)
        return <div key={l[0].head_id}>
          <div className="sc"><b>{t.pct}%</b><span>{h && <Face id={h.user_id} name={h.name} size={24} />}{h ? first(h.name) + "'s team · " : ''}{rs(t.achieved)} of {rs(t.target)}</span></div>
          <p className="note">{t.perDay ? `${rs(t.perDay)} needed each working day, ${plural(t.daysLeft, 'day')} left. ` : ''}{t.achieved >= t.shouldBe ? 'On pace.' : `${rs(t.shouldBe - t.achieved)} behind.`}</p>
          {[...l].sort((a, b) => b.achieved - a.achieved).map(r => <Bar key={r.user_id} label={<span><Face id={r.user_id} name={r.name} size={24} />{first(r.name)}</span>} value={`${rs(r.achieved)} of ${rs(r.target)}`} pct={pc(Number(r.achieved), Number(r.target))} />)}
        </div>
      }) : <p className="emp">No Sales Head right now, so there is no team target to show.</p>}</Wait>
    </Box>
  )
}

function HeadBox() {
  const [n, setN] = useState()
  useEffect(() => { supabase.from('users').select('id', { count: 'exact', head: true }).eq('team_role', 'sales_manager').eq('is_active', true).then(({ count, error }) => setN(error ? null : count)) }, [])
  return <Box title="Sales Head checklist" side="today"><Wait v={n}>{c => c ? <HeadChecklistAdmin /> : <p className="note">No Sales Head right now. When you make someone Sales Head, their 10 daily steps show here, from check-in by 9:45 to the WhatsApp report at 8:00.</p>}</Wait></Box>
}

const Rows = ({ items, max }) => items.map(([l, v, col, show]) => <Bar key={l} label={l} value={show ?? v} pct={max ? v / max * 100 : 0} colour={`var(--${col})`} />)

function MoneyTab({ n, period, openQ, nav, inc, names }) {
  const six = n.six, top = Math.max(1, ...six.flatMap(m => [m.won, m.got])), W = six.reduce((s, m) => s + m.won, 0), G = six.reduce((s, m) => s + m.got, 0)
  const stale = n.due.filter(q => q.age >= 60).sort((a, b) => b.age - a.age).slice(0, 8), big = Math.max(...n.ages)
  const mon = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('en-IN', { month: 'short' })
  return <>
    <div className="dg c2">
      <Box title="Cash to collect by age" side={`${n.old45} over 45 days`}>
        <div className="sc"><b>{rs(n.ages.reduce((a, b) => a + b, 0))}</b><span>won, not fully paid</span></div>
        <Rows max={big} items={[['Under 30 days', n.ages[0], 'green', rs(n.ages[0])], ['30 to 60 days', n.ages[1], 'amber', rs(n.ages[1])], ['Over 60 days', n.ages[2], 'rose', rs(n.ages[2])]]} />
        <Go to="/a/money/collect">Chase</Go>
      </Box>
      <Box title="Won and received" side="last 6 months · ₹ lakh">
        <div className="bars">{six.map(m => <div key={m.m}><em>{lakh(m.won)} · {lakh(m.got)}</em><div className="pair"><i className="today" style={{ height: m.won / top * 100 + '%' }} /><i className="full" style={{ height: m.got / top * 100 + '%' }} /></div><span>{mon(m.m)}</span></div>)}</div>
        <Kv rows={[['Won', rs(W)], ['Received', rs(G)], ['Collected', W ? Math.round(G / W * 100) + '%' : '0%']]} />
        <p className="note">Blue is won, green is received.</p>
      </Box>
      <Box title="Quote stages" side="open quotes and this period">
        <Rows max={Math.max(...n.stages)} items={[['Draft', n.stages[0], 'line-2'], ['Sent', n.stages[1], 'blue'], ['In talks', n.stages[2], 'amber'], [`Won · ${period.label}`, n.stages[3], 'green'], [`Lost · ${period.label}`, n.stages[4], 'rose']]} />
        <p className="note">Draft, sent and in talks are every open quote. Won and lost follow the period.</p>
      </Box>
      <Box title="Incentive to pay" side="if the month ended today">
        <Wait v={inc}>{i => <><div className="sc"><b>{rs(i.total)}</b><span>for {i.of} sales staff</span></div><Kv rows={[['Above target', `${i.above} of ${i.of}`], ['Biggest', i.top ? <><Face id={i.top.uid} name={(names || []).find(c => c.id === i.top.uid)?.name} size={24} />{first((names || []).find(c => c.id === i.top.uid)?.name) || 'One person'} · {rs(i.top.inc)}</> : 'Nobody yet']]} /></>}</Wait>
        <Go to="/a/people/settings?sub=incentives">Open incentives</Go>
      </Box>
      <Box title="Biggest money to collect" side="top 6">
        {n.due.slice(0, 6).map(q => <button key={q.id} type="button" className="upr tap" onClick={() => openQ(q)}><span className="tx"><b>{who(q)} {q.segment === 'GOVERNMENT' && <Tag c="violet">Govt</Tag>}</b><span>{q.quote_number} · <Face id={q.created_by} name={q.sales_person_name} size={20} />{first(q.sales_person_name)} · {plural(q.age, 'day')}</span></span><b className="num">{rs(q.bal)}</b></button>)}
        {!n.due.length && <p className="emp">Nothing to collect.</p>}
        <Go to="/a/money/collect">Open all</Go>
      </Box>
      <Box title="Campaigns ending in 30 days" side={`renewal worth ${rs(n.ending.reduce((s, q) => s + Number(q.total_amount || 0), 0))}`}>
        {n.ending.slice(0, 6).map(q => { const d = daysTo(q.campaign_end_date); return <button key={q.id} type="button" className="upr tap" onClick={() => openQ(q)}><span className="tx"><b>{who(q)} · {rs(q.total_amount)}</b><span>Ends {d ? `in ${plural(d, 'day')}` : 'today'} · <Face id={q.created_by} name={q.sales_person_name} size={20} />{first(q.sales_person_name)}</span></span><Tag c={d <= 3 ? 'red' : d <= 14 ? 'amber' : 'grey'}>{d ? plural(d, 'day') : 'Today'}</Tag></button> })}
        {!n.ending.length && <p className="emp">No campaign ends in the next 30 days.</p>}
        <Go to="/a/sales/renewals">Open Renewals · {n.ending.length}</Go>
      </Box>
    </div>
    <section className="grp"><Gh title="Won but not paid for 60 days or more" note="chase these first" />
      <Table head={['Quote', 'Client', 'Person', '>Age', '>Balance', '']} empty="Nothing older than 60 days." rows={stale.map(q => ({ key: q.id, cells: [<span key="n" className="nw">{q.quote_number}</span>, <b key="c">{who(q)}</b>, <span key="p" className="nw"><Face id={q.created_by} name={q.sales_person_name} size={24} />{first(q.sales_person_name)}</span>, plural(q.age, 'day'), rs(q.bal), <button key="b" type="button" className="btn o sm" onClick={() => openQ(q)}>Open quote</button>] }))} />
    </section>
  </>
}

function TeamTab({ x, raw, period, hour, load }) {
  const got = useMemo(() => { const q = Object.fromEntries(raw.quotes.map(v => [v.id, v])); return privateCollected(raw.pays.filter(v => (v.payment_date || '') >= period.startIso && (v.payment_date || '') < period.endIso).map(v => [q[v.quote_id], v.amount_received])) }, [raw, period])
  const [pick, setPick] = useState([])
  const c = x.check || [], not = c.filter(p => !p.said_hi), hi = c.length - not.length, shared = c.filter(p => p.shared).length
  const [remind, busy] = useRemind(() => { setPick([]); load() })
  const rows = x.team?.rows.filter(r => r.role !== 'agency') || []
  return <>
    <div className="dg c2">
      <Box title="Check-in" side="today"><Wait v={x.check}>{() => <>
        <Bar label="Morning hi" value={`${hi} of ${c.length}`} pct={pc(hi, c.length)} />
        {not.length ? <><p className="note">Not yet. Tap names to pick:</p><div className="d-names">{not.map(p => <button key={p.id} type="button" className={'d-pill' + (pick.includes(p.id) ? ' on' : '')} aria-pressed={pick.includes(p.id)} onClick={() => setPick(l => l.includes(p.id) ? l.filter(i => i !== p.id) : [...l, p.id])}><Face id={p.id} name={p.name} size={22} />{first(p.name)}</button>)}</div></> : <p className="note">Everyone said morning hi.</p>}
        <Bar label="Evening report" value={`${shared} of ${c.length}`} pct={pc(shared, c.length)} />
        {hour < 19 && <p className="note">Opens at 7 PM.</p>}
        {not.length > 0 && <div className="two" style={{ marginTop: 12 }}>{pick.length > 0 && <button type="button" className="btn y" disabled={busy} onClick={() => remind(pick)}><Bell size={16} strokeWidth={1.6} />Remind {pick.length} picked</button>}<button type="button" className="btn o" disabled={busy} onClick={() => remind(not.map(p => p.id))}><Bell size={16} strokeWidth={1.6} />Remind all not yet</button></div>}
      </>}</Wait><Go to="/a/team/work">Open Team work</Go></Box>
      <Box title="Morning brief" side="today 9:30 AM"><Wait v={x.brief}>{b => <><div className="sc"><b>{b}</b><span>{b === 1 ? 'person' : 'people'} sent</span></div><p className="note">{b ? 'This counts what was sent. The app is not told whether each phone showed it.' : 'Nothing sent yet today.'}</p></>}</Wait></Box>
    </div>
    <section className="grp"><Gh title="Sales and telecallers today" note={`${rows.filter(r => r.inn).length} of ${rows.length} in`} />
      <Wait v={x.team}>{() => <Table head={['Person', 'Today', '>Calls', '>Meetings', '>Leads', '>Quotes']} empty="No sales or telecalling staff." rows={rows.map(r => ({ key: r.id, cells: [<b key="n"><Face id={r.id} name={r.name} size={28} />{r.name}</b>, <Tag key="t" c={r.inn ? 'green' : 'amber'}>{r.inn ? 'In' : 'Not in'}</Tag>, r.callT ? `${r.calls} of ${r.callT}` : r.calls, r.meetT ? `${r.meet} of ${r.meetT}` : '—', r.leads, r.quotes] }))} />}</Wait>
      <p className="note">Office staff are on the Team page.</p></section>
    <section className="grp"><Gh title={`Who brought money · ${period.label}`} note="won and paid quotes" />
      <Wait v={x.lead}>{l => <Table head={['#', 'Person', '>Sent', '>Won and paid', '>Private collected', 'Turned into money']} empty="No paid quotes this period yet." rows={l.filter(r => r.sent || r.wonPaid || got[r.id]).sort((a, b) => (got[b.id] || 0) - (got[a.id] || 0)).map((r, i) => ({ key: r.id, cells: [i + 1, <b key="n"><Face id={r.id} name={r.name} size={28} />{r.name}</b>, r.sent, r.wonPaid, rs(got[r.id] || 0), r.conv == null ? '—' : <Bar key="b" label={r.conv + '%'} pct={r.conv} />] }))} />}</Wait>
      <p className="note">Private collected = approved money received in this period, whenever the quote was won. Turned into money = won and paid out of quotes sent, all sides.</p></section>
  </>
}

function PipeTab({ n, raw, period, openQ, nav, today, d }) {
  const funnel = useMemo(() => d && leadFunnel(d.fresh, raw), [d, raw])
  return <>
    <div className="dg c2">
      <Box title="Leads now, by stage" side="all open and closed"><Wait v={d}>{p => <Rows max={Math.max(...p.stages.map(s => s.n))} items={p.stages.map(s => [STAGE[s.s][0], s.n, STAGE[s.s][1], s.n.toLocaleString('en-IN') + (s.worth ? ' · ' + rs(s.worth) : '')])} />}</Wait><Go to="/a/sales">Open leads</Go></Box>
      <Box title="Leads to money" side={period.label}><Wait v={d}>{() => <Rows max={funnel[0][1]} items={funnel} />}</Wait><p className="note">Counts leads added in this period only.</p></Box>
      <Box title="Hot leads" side="this week"><Wait v={d}>{p => p.hot.length ? p.hot.map(l => <div key={l.id} className="upr"><div className="tx"><b>{l.company || l.name}</b><span>{l.n} updates in 7 days</span></div><button type="button" className="btn o sm" onClick={() => nav('/leads/' + l.id)}>Open</button></div>) : <p className="emp">No busy leads this week.</p>}</Wait><Go to="/a/sales">All leads</Go></Box>
      <Box title="Where leads come from" side="last 90 days"><Wait v={d}>{p => <Table head={['From', '>Leads', '>Won', '>Won %']} rows={[...p.sources].sort((a, b) => b.total - a.total).slice(0, 8).map(r => { const w = r.total ? Math.round(r.won / r.total * 100) : 0; return { key: r.source || 'none', cells: [<b key="s">{r.source || 'Not set'}</b>, r.total, r.won, <Tag key="t" c={w >= 15 ? 'green' : 'grey'}>{w}%</Tag>] } })} />}</Wait><p className="note">Green = 15% or more of leads won. All sides.</p></Box>
    </div>
    <section className="grp"><Gh title="Campaigns running now" n={n.running.length} />
      <div className="dg c3">{n.running.slice(0, 6).map(q => {
        const to = daysTo(q.campaign_end_date), soon = q.campaign_start_date > today, all = Math.max(1, (Date.parse(q.campaign_end_date) - Date.parse(q.campaign_start_date || addDays(q.campaign_end_date, -30))) / 86400000)
        return <button key={q.id} type="button" className="box" style={{ textAlign: 'left', color: 'inherit' }} onClick={() => openQ(q)}><h3>{who(q)}<span><Tag c={soon ? 'blue' : to <= 7 ? 'red' : 'green'}>{soon ? 'Soon' : to <= 7 ? 'Ending' : 'Running'}</Tag> {q.segment === 'GOVERNMENT' && <Tag c="violet">Govt</Tag>}</span></h3><Bar label={soon ? 'Not started' : to ? `${plural(to, 'day')} left` : 'Ends today'} value={rs(q.total_amount)} pct={soon ? 0 : 100 - to / all * 100} /></button>
      })}</div>
      {!n.running.length && <p className="emp">No campaigns running right now.</p>}</section>
  </>
}

function HiringNote({ nav }) {
  const [t, setT] = useState('')
  useEffect(() => {
    Promise.all([supabase.from('hr_candidates').select('id', { count: 'exact', head: true }).eq('stage', 'applied'), supabase.from('hr_offers').select('id', { count: 'exact', head: true }).eq('status', 'accepted').is('converted_user_id', null)])
      .then(([a, b]) => { if (!a.error && !b.error) setT(`${plural(a.count, 'candidate')} waiting for a call, ${plural(b.count, 'offer')} accepted with no login yet. `) })
  }, [])
  return <p className="note">Hiring: {t}<button type="button" className="lnk" style={{ fontSize: 12 }} onClick={() => nav('/a/people/hiring')}>Open HR</button></p>
}
