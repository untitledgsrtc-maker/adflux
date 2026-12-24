// src/pages/v2/TcDashboardV2.jsx
//
// Telecaller redesign - "Dashboard" (design: _design_reference/telecaller_minimal.html dash()).
// New address /tc/dashboard, beside the current /dashboard (unchanged). Display only.
// Every number uses the rule the current pages already use:
//   tiles + calls hero  = TelecallerV2 load() (calls >= 10s, lead-tied, not missed; my_chase_counts)
//   leaderboard         = team_leaderboard_month via utils/teamLeaderboard (same as SalesDashboard)
//   incentive card      = ProposedIncentiveCard (its own fetch)

import { Face } from '../../components/work/Face'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Phone, ChevronRight, MapPin } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO, istCurrentMonthYM } from '../../utils/istDate'
import { fetchTeamLeaderboard } from '../../utils/teamLeaderboard'
import ProposedIncentiveCard from '../../components/incentives/ProposedIncentiveCard'
import TcBar from '../../components/tc/TcBar'
import Modal from '../../components/tc/TcSheet'   // bottom sheet, same props as primitives/Modal
import useTcCallChain from '../../hooks/useTcCallChain'
import { isSalesNew } from '../../utils/salesTrial'
import '../../styles/tc-new.css'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
const lakh = n => (n >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : inr(n))
const ymNext = ym => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
const CLOSED = '("Won","Lost","QuoteSent","Negotiating","MeetingScheduled")'
const STAGES = [['New', 'New', 'var(--v2-blue)'], ['Working', 'Follow-up', 'var(--v2-amber)'], ['QuoteSent', 'Quote sent', 'var(--tcn-violet)'], ['Nurture', 'Nurture', 'var(--v2-ink-2)'], ['Won', 'Won', 'var(--v2-green)']]

// A "real" call, same filter as TelecallerV2 + the score (>= 10s, lead-tied, not missed).
const realCalls = (q) => q.gte('duration_seconds', 10).or('direction.is.null,direction.neq.missed').not('lead_id', 'is', null)

// ---- tile pop-ups (design: tileSheet). Each list uses the same rule as its tile count. ----
const LEAD_COLS = 'id, name, phone, email, notes, company, city, segment, stage, source, heat, last_contact_at, do_not_call, wa_opt_out'
const SHOW = 5
const dayLabel = iso => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const timeLabel = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}` }
const istTime = ts => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' }).toUpperCase()
const istDay = ts => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts))
async function leadsById(ids) {
  const u = [...new Set(ids.filter(Boolean))]
  if (!u.length) return {}
  const { data } = await supabase.from('leads').select(LEAD_COLS).in('id', u)
  return Object.fromEntries((data || []).map(l => [l.id, l]))
}
// Returns { rows: [{ key, name, sub, lead?, quoteId? }], error }
async function sheetRows(k, uid, own = 'telecaller_id') {
  const today = istTodayISO()
  if (k === 'cb') {
    const { data, error } = await supabase.from('follow_ups').select('id, follow_up_date, follow_up_time, lead_id, quote_id')
      .eq('assigned_to', uid).eq('is_done', false).lte('follow_up_date', today)
      .order('follow_up_date', { ascending: true }).order('follow_up_time', { ascending: true, nullsFirst: true }).limit(1000)
    const L = await leadsById((data || []).map(f => f.lead_id))
    // payment follow-ups carry a quote, not a lead: name them by the client
    const qIds = [...new Set((data || []).filter(f => !f.lead_id && f.quote_id).map(f => f.quote_id))]
    const Q = qIds.length ? Object.fromEntries(((await supabase.from('quotes').select('id, client_name, client_company').in('id', qIds)).data || []).map(q => [q.id, q])) : {}
    const seen = new Set(); const rows = []
    for (const f of data || []) {
      const id = f.lead_id || f.quote_id || f.id   // one per lead / quote, as the Follow-ups page
      if (seen.has(id)) continue; seen.add(id)
      const late = f.follow_up_date < today
      rows.push({ key: f.id, name: L[f.lead_id]?.name || Q[f.quote_id]?.client_name || Q[f.quote_id]?.client_company || 'Payment follow-up', lead: L[f.lead_id], quoteId: f.lead_id ? null : f.quote_id, sub: `Due ${late ? dayLabel(f.follow_up_date) : ''}${late && f.follow_up_time ? ', ' : ''}${timeLabel(f.follow_up_time) || (late ? '' : 'today')}${late ? ' · late' : ''}` })
    }
    return { rows: rows.slice(0, SHOW), error }
  }
  if (k === 'n') {
    const { data, error } = await supabase.from('leads').select(LEAD_COLS).eq(own, uid).eq('stage', 'New').order('created_at', { ascending: false }).limit(SHOW)
    return { error, rows: (data || []).map(l => ({ key: l.id, name: l.name || 'Lead', lead: l, sub: l.last_contact_at ? `Last call ${dayLabel(istDay(l.last_contact_at))}` : 'New · not called' })) }
  }
  if (k === 'con') {
    let cq = realCalls(supabase.from('call_logs').select('id, call_at, duration_seconds, lead_id')).eq('user_id', uid)
    if (own === 'telecaller_id') cq = cq.eq('outcome', 'connected')
    const { data, error } = await cq.gte('call_at', `${today}T00:00:00+05:30`).order('call_at', { ascending: false }).limit(SHOW)
    const L = await leadsById((data || []).map(c => c.lead_id))
    return { error, rows: (data || []).map(c => ({ key: c.id, name: L[c.lead_id]?.name || 'Lead', lead: L[c.lead_id], sub: `Today ${istTime(c.call_at)} · ${Math.max(1, Math.round((c.duration_seconds || 0) / 60))} min` })) }
  }
  if (k === 'wk' || k === 'q') {
    let q = supabase.from('leads').select(`${LEAD_COLS}, sales_ready_at`).eq(own, uid)
    if (k === 'wk') {
      const t = new Date(today + 'T00:00:00Z'); const dow = t.getUTCDay(); t.setUTCDate(t.getUTCDate() + (dow === 0 ? -6 : 1 - dow))
      q = q.gte('sales_ready_at', `${t.toISOString().slice(0, 10)}T00:00:00`).order('sales_ready_at', { ascending: false })
    } else {
      q = q.not('stage', 'in', CLOSED).order('last_contact_at', { ascending: true, nullsFirst: true })
    }
    const { data, error } = await q.limit(SHOW)
    return { error, rows: (data || []).map(l => ({ key: l.id, name: l.name || 'Lead', lead: l,
      sub: k === 'wk' ? `Handed over ${dayLabel(istDay(l.sales_ready_at))}` : l.last_contact_at ? `Last call ${dayLabel(istDay(l.last_contact_at))}` : 'New · not called' })) }
  }
  if (k === 'qc') {
    const { data, error } = await supabase.from('quotes').select('id, client_name, client_company, total_amount, updated_at, lead_id, segment')
      .eq('created_by', uid).eq('status', 'sent').lt('updated_at', new Date(Date.now() - 3 * 864e5).toISOString()).order('updated_at', { ascending: true }).limit(SHOW)
    const L = await leadsById((data || []).map(r => r.lead_id))
    return { error, rows: (data || []).map(r => ({ key: r.id, quoteId: r.id, govt: r.segment === 'GOVERNMENT', name: r.client_name || r.client_company || 'Quote', lead: L[r.lead_id], sub: `${inr(r.total_amount)} · sent ${dayLabel(istDay(r.updated_at))}` })) }
  }
  // pc: won, money still owed (same rule as my_chase_counts: approved or not-yet-reviewed payments count)
  const { data, error } = await supabase.from('quotes').select('id, client_name, client_company, total_amount, won_at, lead_id, segment, payments(amount_received, approval_status)')
    .eq('created_by', uid).eq('status', 'won').gt('total_amount', 0).order('won_at', { ascending: false, nullsFirst: false }).limit(500)
  const owe = (data || []).map(r => ({ r, paid: (r.payments || []).filter(p => !p.approval_status || p.approval_status === 'approved').reduce((a, p) => a + (Number(p.amount_received) || 0), 0) }))
    .filter(x => x.paid < Number(x.r.total_amount)).slice(0, SHOW)
  const L = await leadsById(owe.map(x => x.r.lead_id))
  return { error, rows: owe.map(({ r, paid }) => ({ key: r.id, quoteId: r.id, govt: r.segment === 'GOVERNMENT', name: r.client_name || r.client_company || 'Quote', lead: L[r.lead_id], sub: `${inr(r.total_amount)} won · ${paid > 0 ? 'part paid' : 'not paid'}` })) }
}

export default function TcDashboardV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  // sales mode (new sales pages): meetings lead, own leads = assigned_to; telecallers unchanged
  const sales = isSalesNew(profile)
  const own = sales ? 'assigned_to' : 'telecaller_id'
  const home = sales ? '/s/today' : '/tc/today'
  const [d, setD] = useState(null)
  const hasData = useRef(false)   // load() is memoised, so read 'already loaded' from a ref
  const [err, setErr] = useState('')
  const [sheet, setSheet] = useState(null)   // { k, label, n, to, rows|null, error }
  const { quickLogCall, callModals } = useTcCallChain({ onSaved: () => load() })

  async function openTile(k, label, n, to) {
    setSheet({ k, label, n, to, rows: null })
    const r = await sheetRows(k, profile.id, own)
    setSheet(cur => (cur?.k === k ? { ...cur, rows: r.rows, error: r.error?.message } : cur))
  }

  const load = useCallback(async () => {
    const uid = profile?.id
    if (!uid) return
    const today = istTodayISO()
    const ym = istCurrentMonthYM()
    const dayStart = `${today}T00:00:00+05:30`
    const monStart = `${ym}-01T00:00:00+05:30`
    const monEnd = `${ymNext(ym)}-01T00:00:00+05:30`
    const head = { count: 'exact', head: true }
    // Monday of this IST week, same as TelecallerV2 "Worked" (handed over this week)
    const t = new Date(today + 'T00:00:00Z'); const dow = t.getUTCDay(); t.setUTCDate(t.getUTCDate() + (dow === 0 ? -6 : 1 - dow))
    const weekStart = t.toISOString().slice(0, 10)

    const res = await Promise.all([
      realCalls(supabase.from('call_logs').select('id', head).eq('user_id', uid).gte('call_at', dayStart)),
      realCalls(supabase.from('call_logs').select('id', head).eq('user_id', uid).eq('outcome', 'connected').gte('call_at', dayStart)),
      supabase.from('daily_targets').select('min_calls, min_connect_pct').eq('user_id', uid).is('effective_to', null).maybeSingle(),
      // same rule as the Follow-ups Today tab (all overdue + today, one per lead / quote), where 'See all' lands
      supabase.from('follow_ups').select('lead_id, quote_id, id').eq('assigned_to', uid).eq('is_done', false).lte('follow_up_date', today).limit(1000),
      // sales: this month's meeting days (score's own count) instead of 'worked'; new leads instead of the queue
      sales ? supabase.from('daily_performance').select('work_date, meetings_done, meetings_target').eq('user_id', uid).eq('is_excluded', false).gte('work_date', `${ym}-01`).order('work_date')
        : supabase.from('leads').select('id', head).eq('telecaller_id', uid).gte('sales_ready_at', `${weekStart}T00:00:00`),
      sales ? supabase.from('leads').select('id', head).eq('assigned_to', uid).eq('stage', 'New')
        : supabase.from('leads').select('id', head).eq('telecaller_id', uid).not('stage', 'in', CLOSED),
      supabase.rpc('my_chase_counts'),
      realCalls(supabase.from('call_logs').select('call_at', head).eq('user_id', uid).gte('call_at', monStart).lt('call_at', monEnd)),
      realCalls(supabase.from('call_logs').select('id', head).eq('user_id', uid).eq('outcome', 'connected').gte('call_at', monStart).lt('call_at', monEnd)),
      supabase.from('quotes').select('total_amount').eq('created_by', uid).neq('status', 'draft').gte('created_at', monStart).lt('created_at', monEnd),
      supabase.from('quotes').select('total_amount').eq('created_by', uid).eq('status', 'won').gte('won_at', monStart).lt('won_at', monEnd),
      fetchTeamLeaderboard(supabase, `${ym}-01`, `${ymNext(ym)}-01`),
      sales ? supabase.from('daily_ta').select('km_traveled').eq('user_id', uid).eq('ta_date', today).maybeSingle() : Promise.resolve({ data: null }),
      ...STAGES.map(([s]) => supabase.from('leads').select('id', head).eq(own, uid).eq('stage', s)),
    ])
    const [calls, conn, tgt, cbs, worked, queue, chase, mCalls, mConn, mSent, mWon, board, ta, ...pipe] = res
    const firstErr = [calls, conn, queue, mCalls, mSent, mWon].find(r => r.error)?.error
    if (firstErr) { if (!hasData.current) setErr(firstErr.message); return }   // keep the last numbers on a failed refresh
    const chaseRow = Array.isArray(chase.data) ? chase.data[0] : chase.data
    // working days so far this month (Mon-Sat, Sunday off), for the per-day average
    let dayCount = 0
    for (let i = 1; i <= Number(today.slice(8, 10)); i++) if (new Date(`${ym}-${String(i).padStart(2, '0')}T00:00:00Z`).getUTCDay() !== 0) dayCount++
    const mRows = sales ? (worked.data || []) : []
    const mToday = mRows.find(r => r.work_date === today)
    const mTotal = mRows.reduce((a, r) => a + (Number(r.meetings_done) || 0), 0)
    const sum = rows => (rows || []).reduce((a, r) => a + (Number(r.total_amount) || 0), 0)
    setErr(''); hasData.current = true
    setD({
      calls: calls.count || 0,
      conn: conn.count || 0,
      target: Number(tgt.data?.min_calls) || 50,
      connAim: Number(tgt.data?.min_connect_pct) || 30,
      meet: { done: Number(mToday?.meetings_done) || 0, target: Number(mToday?.meetings_target) || Number(mRows[mRows.length - 1]?.meetings_target) || 5,
        month: mTotal, perDay: mRows.length ? Math.round(mTotal / mRows.length * 10) / 10 : 0 },
      tiles: {
        cb: new Set((cbs.data || []).map(r => r.lead_id || r.quote_id || r.id)).size,
        con: conn.count || 0,
        wk: worked.count || 0,
        q: queue.count || 0,
        qc: chaseRow?.quote_chase || 0,
        pc: chaseRow?.pay_chase || 0,
      },
      month: {
        calls: mCalls.count || 0,
        perDay: dayCount ? Math.round((mCalls.count || 0) / dayCount) : 0,
        conn: mConn.count || 0,
        sent: (mSent.data || []).length,
        sentAmt: sum(mSent.data),
        won: (mWon.data || []).length,
        wonAmt: sum(mWon.data),
      },
      board,
      km: Number(ta.data?.km_traveled) || 0,
      pipe: STAGES.map(([s, l, c], i) => [l, pipe[i].count || 0, c]),
    })
  }, [profile?.id, sales])

  useEffect(() => { load() }, [load])   // first load; useAutoRefresh only refreshes on focus / own activity
  useAutoRefresh(load, { enabled: !!profile?.id, userId: profile?.id })

  const monthLabel = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const monthShort = new Date().toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })

  if (err) return <div className={`tcn pg${sales ? ' tcn-sales' : ''}`}><TcBar title="Dashboard" sub={monthLabel} /><div className="err">Could not load: {err}<button type="button" onClick={load}>Try again</button></div></div>
  if (!d) return <div className={`tcn pg${sales ? ' tcn-sales' : ''}`}><TcBar title="Dashboard" sub={monthLabel} /><div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /></div></div>

  const pct = Math.min(100, Math.round((d.calls / d.target) * 100))
  const con = d.calls ? Math.round((d.conn / d.calls) * 100) : 0
  const mCon = d.month.calls ? Math.round((d.month.conn / d.month.calls) * 100) : 0
  const tiles = sales ? [
    ['m', 'Meetings today', `${d.meet.done} / ${d.meet.target}`, false, '/s/route'],
    ['cb', 'Follow-ups due', d.tiles.cb, true, '/follow-ups'],
    ['con', 'Calls', d.calls, false, '/tc/calls'],
    ['n', 'New leads', d.tiles.q, false, '/tc/leads'],
    ['qc', 'Quote chase', d.tiles.qc, true, '/tc/quotes'],
    ['pc', 'Pay chase', d.tiles.pc, true, '/tc/quotes'],
  ] : [
    ['cb', 'Callbacks due', d.tiles.cb, true, '/tc/followups'],
    ['con', 'Connected', d.tiles.con, false, '/tc/calls'],
    ['wk', 'Worked', d.tiles.wk, false, '/tc/calls'],
    ['q', 'In queue', d.tiles.q, false, '/tc/leads'],
    ['qc', 'Quote chase', d.tiles.qc, true, '/tc/quotes'],
    ['pc', 'Pay chase', d.tiles.pc, true, '/tc/quotes'],
  ]
  // only people with something this month (you always shown), like the design
  const board = (d.board || []).filter(r => r.sent > 0 || r.wonPaid > 0 || r.id === profile?.id)
  const maxPipe = Math.max(1, ...d.pipe.map(p => p[1]))

  return (
    <div className={`tcn pg${sales ? ' tcn-sales' : ''}`}>
      <TcBar title="Dashboard" sub={monthLabel} back={[home, 'Back to Today']} />
      {/* Forecast / Pending / Earned card (design dash()). The app frame hides its own card on /tc for the sales trial (Phase 852), so it shows here for both. */}
      <ProposedIncentiveCard variant="tcdash" />

      {sales ? <div className="hero">
        <div className="lbl">Meetings today</div>
        <div className="big"><b className="num">{d.meet.done}</b><span>of {d.meet.target}</span><em>{d.km.toFixed(1)} km today</em></div>
        <div className="track"><i style={{ width: `${Math.min(100, Math.round(d.meet.done / d.meet.target * 100))}%` }} /></div>
      </div> : <div className="hero">
        <div className="lbl">Calls today</div>
        <div className="big"><b className="num">{d.calls}</b><span>of {d.target}</span>{d.calls > 0 && <em className={con < d.connAim ? 'low' : ''}>{con}% picked up</em>}</div>
        <div className="track"><i style={{ width: `${pct}%` }} /></div>
      </div>}

      <div className="tiles">
        {tiles.map(([k, l, v, warn, to]) => (
          <button key={k} type="button" className={`tile${warn && v > 0 ? ' warn' : ''}`} onClick={() => k === 'm' ? navigate(to) : openTile(k, l, v, to)}><b className="num">{v}</b><span>{l}</span></button>
        ))}
      </div>

      <div className="sgrid">
        {sales && <div className="stat"><span>Meetings · {monthShort}</span><b className="num">{d.meet.month}</b><small>avg {d.meet.perDay} a day</small></div>}
        <div className="stat"><span>Calls · {monthShort}</span><b className="num">{d.month.calls}</b><small>{sales ? `${mCon}% picked up` : `avg ${d.month.perDay} a day`}</small></div>
        {!sales && <div className="stat"><span>Picked up · {monthShort}</span><b className={`num${mCon < d.connAim ? ' amber' : ''}`}>{mCon}%</b><small>aim {d.connAim}%</small></div>}
        <div className="stat"><span>Quotes sent</span><b className="num">{d.month.sent}</b><small><span className="num">{inr(d.month.sentAmt)}</span></small></div>
        <div className="stat"><span>Won</span><b className="num">{lakh(d.month.wonAmt)}</b><small>{d.month.won} {d.month.won === 1 ? 'quote' : 'quotes'}</small></div>
      </div>

      {sales && <button type="button" className="sec" style={{ width: '100%', margin: '12px 0' }} onClick={() => navigate('/s/route')}><MapPin size={16} strokeWidth={1.6} />Today's route</button>}

      <div className="panel">
        <h3>Team leaderboard<span>{monthLabel.split(' ')[0]} · won and paid</span></h3>
        {d.board === null && <p className="muted-note">Could not load the leaderboard.</p>}
        {d.board && !board.length && <p className="muted-note">No quotes sent this month yet.</p>}
        {board.map((r, i) => (
          <div className="kv" key={r.id}>
            {sales ? <span><b>{i + 1}. <Face id={r.id} name={r.name} size={24} />{r.id === profile?.id ? `${r.name} (you)` : r.name}</b><br /><small>{r.sent} sent · {r.wonPaid} won</small></span>
              : <span>{i + 1}. <Face id={r.id} name={r.name} size={24} />{r.id === profile?.id ? `${r.name} (you)` : r.name} · {r.sent} sent · {r.wonPaid} won</span>}
            <b className="num">{inr(r.wonPaidAmt)}</b>
          </div>
        ))}
      </div>

      <div className="panel">
        <h3>Lead pipeline<span>your leads</span></h3>
        {d.pipe.map(([l, v, c]) => (
          <div className="kv" key={l}>
            <span>{l}</span>
            <b className="num pbar"><i style={{ width: `${Math.max(6, Math.round((v / maxPipe) * 90))}px`, background: c }} />{v}</b>
          </div>
        ))}
      </div>

      <Modal open={!!sheet} onClose={() => setSheet(null)} title={sheet ? `${sheet.label} · ${sheet.n}` : ''} size="sm">
        <div className="tcn">
          {sheet?.error ? <div className="err" role="alert">Could not load: {sheet.error}<button type="button" onClick={() => openTile(sheet.k, sheet.label, sheet.n, sheet.to)}>Try again</button></div>
            : !sheet?.rows ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /></div>
            : !sheet.rows.length ? <div className="done"><b>Nothing here</b><span>Nothing in this list right now.</span></div>
            : <div className="list">{sheet.rows.map(r => {
                const to = r.lead ? `/tc/lead/${r.lead.id}` : r.quoteId ? `/${r.govt ? 'proposal' : 'quotes'}/${r.quoteId}` : null
                const open = () => { if (!to) return; setSheet(null); navigate(to) }
                return (
                  <div key={r.key} className="row tap" role="button" tabIndex={0} onClick={open} onKeyDown={e => { if (e.key === 'Enter') open() }}>
                    <div className="tx"><b>{r.name}</b><span className="one">{r.sub}</span></div>
                    {r.lead
                      ? <button type="button" className="callmini" aria-label={`Call ${r.name}`} onClick={e => { e.stopPropagation(); setSheet(null); quickLogCall(r.lead) }}><Phone size={18} strokeWidth={1.6} /></button>
                      : to && <ChevronRight size={18} strokeWidth={1.6} aria-hidden="true" />}
                  </div>
                )
              })}</div>}
          {sheet?.rows && sheet.n > sheet.rows.length && (
            <button type="button" className="viewall" style={{ marginTop: 12 }} onClick={() => { const to = sheet.to; setSheet(null); navigate(to) }}>See all {sheet.n}</button>
          )}
        </div>
      </Modal>
      {callModals}
    </div>
  )
}
