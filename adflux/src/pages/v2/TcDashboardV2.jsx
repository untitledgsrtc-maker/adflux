// src/pages/v2/TcDashboardV2.jsx
//
// Telecaller redesign - "Dashboard" (design: _design_reference/telecaller_minimal.html dash()).
// New address /tc/dashboard, beside the current /dashboard (unchanged). Display only.
// Every number uses the rule the current pages already use:
//   tiles + calls hero  = TelecallerV2 load() (calls >= 10s, lead-tied, not missed; my_chase_counts)
//   leaderboard         = team_leaderboard_month via utils/teamLeaderboard (same as SalesDashboard)
//   incentive card      = ProposedIncentiveCard (its own fetch)

import { useCallback, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO, istTodayPlusDays, istCurrentMonthYM } from '../../utils/istDate'
import { fetchTeamLeaderboard } from '../../utils/teamLeaderboard'
import ProposedIncentiveCard from '../../components/incentives/ProposedIncentiveCard'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))
const lakh = n => (n >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : inr(n))
const ymNext = ym => { const [y, m] = ym.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}` }
const CLOSED = '("Won","Lost","QuoteSent","Negotiating","MeetingScheduled")'
const STAGES = [['New', 'New', 'var(--v2-blue)'], ['Working', 'Follow-up', 'var(--v2-amber)'], ['QuoteSent', 'Quote sent', 'var(--tcn-violet)'], ['Nurture', 'Nurture', 'var(--v2-ink-2)'], ['Won', 'Won', 'var(--v2-green)']]

// A "real" call, same filter as TelecallerV2 + the score (>= 10s, lead-tied, not missed).
const realCalls = (q) => q.gte('duration_seconds', 10).or('direction.is.null,direction.neq.missed').not('lead_id', 'is', null)

export default function TcDashboardV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')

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
      supabase.from('follow_ups').select('lead_id, id').eq('assigned_to', uid).eq('is_done', false).gte('follow_up_date', istTodayPlusDays(-7)).lte('follow_up_date', today).limit(500),
      supabase.from('leads').select('id', head).eq('telecaller_id', uid).gte('sales_ready_at', `${weekStart}T00:00:00`),
      supabase.from('leads').select('id', head).eq('telecaller_id', uid).not('stage', 'in', CLOSED),
      supabase.rpc('my_chase_counts'),
      realCalls(supabase.from('call_logs').select('call_at', head).eq('user_id', uid).gte('call_at', monStart).lt('call_at', monEnd)),
      realCalls(supabase.from('call_logs').select('id', head).eq('user_id', uid).eq('outcome', 'connected').gte('call_at', monStart).lt('call_at', monEnd)),
      supabase.from('quotes').select('total_amount').eq('created_by', uid).neq('status', 'draft').gte('created_at', monStart).lt('created_at', monEnd),
      supabase.from('quotes').select('total_amount').eq('created_by', uid).eq('status', 'won').gte('won_at', monStart).lt('won_at', monEnd),
      fetchTeamLeaderboard(supabase, `${ym}-01`, `${ymNext(ym)}-01`),
      ...STAGES.map(([s]) => supabase.from('leads').select('id', head).eq('telecaller_id', uid).eq('stage', s)),
    ])
    const [calls, conn, tgt, cbs, worked, queue, chase, mCalls, mConn, mSent, mWon, board, ...pipe] = res
    const firstErr = [calls, conn, queue, mCalls, mSent, mWon].find(r => r.error)?.error
    if (firstErr) { setErr(firstErr.message); return }
    const chaseRow = Array.isArray(chase.data) ? chase.data[0] : chase.data
    // working days so far this month (Mon-Sat, Sunday off), for the per-day average
    let dayCount = 0
    for (let i = 1; i <= Number(today.slice(8, 10)); i++) if (new Date(`${ym}-${String(i).padStart(2, '0')}T00:00:00Z`).getUTCDay() !== 0) dayCount++
    const sum = rows => (rows || []).reduce((a, r) => a + (Number(r.total_amount) || 0), 0)
    setErr('')
    setD({
      calls: calls.count || 0,
      conn: conn.count || 0,
      target: Number(tgt.data?.min_calls) || 50,
      connAim: Number(tgt.data?.min_connect_pct) || 30,
      tiles: {
        cb: new Set((cbs.data || []).map(r => r.lead_id || r.id)).size,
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
      pipe: STAGES.map(([s, l, c], i) => [l, pipe[i].count || 0, c]),
    })
  }, [profile?.id])

  useAutoRefresh(load, { enabled: !!profile?.id, userId: profile?.id })

  const monthLabel = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const monthShort = new Date().toLocaleDateString('en-IN', { month: 'short', timeZone: 'Asia/Kolkata' })

  if (err) return <div className="tcn pg"><TcBar title="Dashboard" sub={monthLabel} /><div className="err">Could not load: {err}<button type="button" onClick={load}>Try again</button></div></div>
  if (!d) return <div className="tcn pg"><TcBar title="Dashboard" sub={monthLabel} /><div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /></div></div>

  const pct = Math.min(100, Math.round((d.calls / d.target) * 100))
  const con = d.calls ? Math.round((d.conn / d.calls) * 100) : 0
  const mCon = d.month.calls ? Math.round((d.month.conn / d.month.calls) * 100) : 0
  const tiles = [
    ['Callbacks due', d.tiles.cb, true, '/tc/followups'],
    ['Connected', d.tiles.con, false, '/tc/calls'],
    ['Worked', d.tiles.wk, false, '/tc/leads'],
    ['In queue', d.tiles.q, false, '/tc/leads'],
    ['Quote chase', d.tiles.qc, true, '/tc/quotes'],
    ['Pay chase', d.tiles.pc, true, '/tc/quotes'],
  ]
  // only people with something this month (you always shown), like the design
  const board = (d.board || []).filter(r => r.sent > 0 || r.wonPaid > 0 || r.id === profile?.id)
  const maxPipe = Math.max(1, ...d.pipe.map(p => p[1]))

  return (
    <div className="tcn pg">
      <TcBar title="Dashboard" sub={monthLabel} />
      <ProposedIncentiveCard variant="tcdash" />

      <div className="hero">
        <div className="lbl">Calls today</div>
        <div className="big"><b className="num">{d.calls}</b><span>of {d.target}</span>{d.calls > 0 && <em className={con < d.connAim ? 'low' : ''}>{con}% picked up</em>}</div>
        <div className="track"><i style={{ width: `${pct}%` }} /></div>
      </div>

      <div className="tiles">
        {tiles.map(([l, v, warn, to]) => (
          <button key={l} type="button" className={`tile${warn && v > 0 ? ' warn' : ''}`} onClick={() => navigate(to)}><b className="num">{v}</b><span>{l}</span></button>
        ))}
      </div>

      <div className="sgrid">
        <div className="stat"><span>Calls · {monthShort}</span><b className="num">{d.month.calls}</b><small>avg {d.month.perDay} a day</small></div>
        <div className="stat"><span>Picked up · {monthShort}</span><b className={`num${mCon < d.connAim ? ' amber' : ''}`}>{mCon}%</b><small>aim {d.connAim}%</small></div>
        <div className="stat"><span>Quotes sent</span><b className="num">{d.month.sent}</b><small><span className="num">{inr(d.month.sentAmt)}</span></small></div>
        <div className="stat"><span>Won</span><b className="num">{lakh(d.month.wonAmt)}</b><small>{d.month.won} {d.month.won === 1 ? 'quote' : 'quotes'}</small></div>
      </div>

      <div className="panel">
        <h3>Team leaderboard<span>{monthLabel.split(' ')[0]} · won and paid</span></h3>
        {d.board === null && <p className="muted-note">Could not load the leaderboard.</p>}
        {d.board && !board.length && <p className="muted-note">No quotes sent this month yet.</p>}
        {board.map((r, i) => (
          <div className="kv" key={r.id}>
            <span>{i + 1}. {r.id === profile?.id ? `${r.name} (you)` : r.name} · {r.sent} sent · {r.wonPaid} won</span>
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
    </div>
  )
}
