// src/components/people/ApprovalsQueue.jsx
//
// Phase 785 - People -> Approvals, "Waiting" and "Done this month" views (design board).
// One list of pending leave + travel/expense claims with Approve / Reject on the row.
// The writes are the SAME ones LeavesAdminV2 / TaPayoutsAdminV2 make for an admin
// (direct status update + score recompute for scored roles); People is admin /
// co-owner / accounts only, so the sales-head RPC path is not needed here.
// "Effect on pay" is display only: leave = salary / day-rate divisor x days
// (Phase 184: every approved leave deducts), claim = the claimed amount.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, X, Loader2, Inbox, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import UserAvatar from '../common/UserAvatar'
import { toastError, toastSuccess } from '../v2/Toast'
import { istCurrentMonthYM } from '../../utils/istDate'

const SCORED = ['sales', 'telecaller']
const OPS = ['operation_executive', 'operation_head']   // Phase 535: their travel is paid by hand, never in salary
const KIND = { ta_override: 'Km correction', da_night: 'DA night', hotel: 'Hotel night', other: 'Expense' }
const LEAVE_TYPE = { sick: 'Sick', personal: 'Personal', vacation: 'Vacation', bereavement: 'Bereavement', other: 'Other', unpaid_absent: 'Absent, no check-in' }

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Math.abs(Number(n) || 0)))
const day = iso => new Date(iso + 'T00:00:00+05:30').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
function dateRange(dates) {
  const s = [...dates].sort()
  if (s.length === 1) return day(s[0])
  const a = day(s[0]), b = day(s[s.length - 1])
  const [ad, am] = a.split(' '), [bd, bm] = b.split(' ')
  return am === bm ? `${ad}–${bd} ${bm}` : `${a} – ${b}`
}
// Travel days older than last month are already paid; only this month and last month wait for a check.
export function prevMonthStart() {
  const [y, m] = istCurrentMonthYM().split('-').map(Number)
  const d = new Date(y, m - 2, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`
}
function monthBounds(ym) {
  const [y, m] = ym.split('-').map(Number)
  return [`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]
}

// Pending leave rows are one row per day; a range saved together is one request.
function groupLeaves(rows) {
  const g = new Map()
  for (const l of rows) {
    const k = [l.user_id, l.status, l.leave_type, l.reason || '', l.is_paid_request, l.is_half_day, String(l.created_at).slice(0, 16)].join('|')
    if (!g.has(k)) g.set(k, { ...l, ids: [], dates: [] })
    const x = g.get(k); x.ids.push(l.id); x.dates.push(l.leave_date)
  }
  return [...g.values()]
}

export default function ApprovalsQueue({ mode = 'waiting' }) {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [rows, setRows] = useState(null)        // null = loading
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(null)        // row key being acted on
  const [rejecting, setRejecting] = useState(null)

  const load = useCallback(async () => {
    setErr('')
    const ym = istCurrentMonthYM()
    const [mStart, mEnd] = monthBounds(ym)
    const waiting = mode === 'waiting'
    const lq = supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, admin_note, created_at')
    const tq = supabase.from('ta_da_requests').select('id, user_id, claim_date, kind, claim_km, claim_amount, city, reason, status, admin_note, decided_at, created_at')
    // Daily travel days (bike km + DA) waiting for a check. Empty days are left out, like the Travel page.
    const dq = supabase.from('daily_ta').select('id, user_id, ta_date, km_traveled, total_amount, status, approved_at')
    const [lr, tr, pol, dr] = await Promise.all([
      (waiting ? lq.eq('status', 'pending') : lq.in('status', ['approved', 'rejected']).gte('leave_date', mStart).lte('leave_date', mEnd))
        .order('leave_date', { ascending: true }).limit(500),
      (waiting ? tq.eq('status', 'pending') : tq.in('status', ['approved', 'rejected']).gte('decided_at', `${mStart}T00:00:00+05:30`))
        .order('created_at', { ascending: true }).limit(200),
      supabase.from('salary_policy').select('unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from').order('effective_from', { ascending: false }).limit(1),
      (waiting ? dq.eq('status', 'pending').gte('ta_date', prevMonthStart()) : dq.eq('status', 'approved').gte('approved_at', `${mStart}T00:00:00+05:30`))
        .gt('total_amount', 0).order('ta_date', { ascending: true }).limit(1000),
    ])
    if (lr.error || tr.error || dr.error) { setErr('Could not load approvals. ' + (lr.error || tr.error || dr.error).message); setRows([]); return }
    const ids = [...new Set([...(lr.data || []), ...(tr.data || []), ...(dr.data || [])].map(r => r.user_id))]
    const [us, sip] = ids.length ? await Promise.all([
      supabase.from('users').select('id, name, role, profile_image_url').in('id', ids),
      supabase.from('staff_incentive_profiles').select('user_id, monthly_salary').in('user_id', ids),
    ]) : [{ data: [] }, { data: [] }]
    const user = Object.fromEntries((us.data || []).map(u => [u.id, u]))
    const salary = Object.fromEntries((sip.data || []).map(s => [s.user_id, Number(s.monthly_salary) || 0]))
    const p = pol.data?.[0]
    // same rule as _compute_monthly_salary_base: sales + telecaller stay on ÷ 26 (Phase 477); others ÷ new divisor from its month
    const divisor = (ym2, role) => (['sales', 'telecaller'].includes(role) ? 26 : p?.unpaid_divisor_from && p?.unpaid_divisor_new && ym2 >= p.unpaid_divisor_from ? p.unpaid_divisor_new : (p?.unpaid_divisor || 26))

    const out = []
    for (const g of groupLeaves(lr.data || [])) {
      const days = g.dates.length * (g.is_half_day ? 0.5 : 1)
      const sal = salary[g.user_id]
      const dv = divisor(g.dates[0].slice(0, 7), user[g.user_id]?.role)
      const cut = sal > 0 ? Math.round(sal / dv * days) : null
      out.push({
        key: 'l' + g.ids[0], type: 'leave', ids: g.ids, user: user[g.user_id], user_id: g.user_id, status: g.status,
        what: `Leave · ${days === 1 ? '1 day' : days === 0.5 ? 'half day' : days + ' days'}`,
        detail: [dateRange(g.dates), LEAVE_TYPE[g.leave_type] || g.leave_type, g.leave_type === 'unpaid_absent' ? null : g.reason].filter(Boolean).join(' · '),
        effect: cut == null ? { text: 'Pay cut', tone: 'neg', title: 'No salary set for this person' } : { text: '−' + inr(cut), tone: 'neg', title: `Salary ÷ ${dv} × ${days} day(s)` },
        dates: g.dates, note: g.admin_note, sort: g.dates[0],
      })
    }
    for (const r of tr.data || []) {
      const u = user[r.user_id]
      const ops = OPS.includes(u?.role)
      const effect = ops ? { text: 'Paid by hand', tone: 'muted', title: 'Operations travel is not paid through salary' }
        : r.kind === 'ta_override' ? { text: `${r.claim_km || 0} km`, tone: 'warn', title: 'Replaces the GPS km for that day. Check it against the route.' }
        : { text: '+' + inr(r.claim_amount), tone: 'pos' }
      out.push({
        key: 't' + r.id, type: 'claim', id: r.id, user: u, user_id: r.user_id, status: r.status,
        what: KIND[r.kind] || r.kind,
        detail: [day(r.claim_date), r.city, r.reason].filter(Boolean).join(' · '),
        effect, note: r.admin_note, sort: r.claim_date,
      })
    }
    const days = new Map()
    for (const d of dr.data || []) { if (!days.has(d.user_id)) days.set(d.user_id, []); days.get(d.user_id).push(d) }
    for (const [uid, list] of days) {
      const u = user[uid]
      const amt = list.reduce((a, d) => a + Number(d.total_amount || 0), 0)
      const km = list.reduce((a, d) => a + Number(d.km_traveled || 0), 0)
      out.push({
        key: 'd' + uid, type: 'days', ids: list.map(d => d.id), user: u, user_id: uid, status: 'approved',
        what: `Travel days · ${list.length} ${list.length === 1 ? 'day' : 'days'}`,
        detail: `${dateRange(list.map(d => d.ta_date))} · ${Math.round(km)} km on GPS`,
        effect: OPS.includes(u?.role) ? { text: 'Paid by hand', tone: 'muted', title: 'Operations travel is not paid through salary' } : { text: '+' + inr(amt), tone: 'pos', title: 'Bike km + DA for these days. Waiting days are already counted in pay; only rejected days are dropped.' },
        sort: list[0].ta_date,
      })
    }
    out.sort((a, b) => (a.sort < b.sort ? -1 : 1))
    setRows(out)
  }, [mode])

  useEffect(() => { load() }, [load])

  async function approve(r) {
    if (busy) return
    setBusy(r.key)
    let error
    if (r.type === 'days') {   // same write as "Approve all pending" on the Travel page
      ({ error } = await supabase.from('daily_ta').update({ status: 'approved', approved_by: profile?.id, approved_at: new Date().toISOString() }).in('id', r.ids))
    } else if (r.type === 'leave') {
      ({ error } = await supabase.from('leaves').update({ status: 'approved' }).in('id', r.ids))
      if (!error && SCORED.includes(r.user?.role)) {
        for (const d of r.dates) { try { await supabase.rpc('compute_daily_score', { p_user_id: r.user_id, p_date: d }) } catch (_) { /* trigger also recomputes */ } }
      }
    } else {
      ({ error } = await supabase.from('ta_da_requests').update({ status: 'approved', decided_at: new Date().toISOString(), decided_by: profile?.id }).eq('id', r.id))
    }
    setBusy(null)
    if (error) { toastError(error, 'Could not approve: ' + error.message); return }
    toastSuccess(`${r.what} approved for ${r.user?.name || 'this person'}.`)
    load()
  }

  async function reject(r, note) {
    setBusy(r.key)
    let error
    if (r.type === 'leave') {
      ({ error } = await supabase.from('leaves').update({ status: 'rejected', admin_note: note }).in('id', r.ids))
      if (!error && SCORED.includes(r.user?.role)) {
        for (const d of r.dates) { try { await supabase.rpc('compute_daily_score', { p_user_id: r.user_id, p_date: d }) } catch (_) { /* trigger also recomputes */ } }
      }
    } else {
      ({ error } = await supabase.from('ta_da_requests').update({ status: 'rejected', admin_note: note, decided_at: new Date().toISOString(), decided_by: profile?.id }).eq('id', r.id))
    }
    setBusy(null)
    if (error) { toastError(error, 'Could not reject: ' + error.message); return false }
    toastSuccess(`${r.what} rejected for ${r.user?.name || 'this person'}.`)
    load()
    return true
  }

  const waiting = mode === 'waiting'
  const title = waiting ? 'Waiting for you' : 'Decided this month'
  const sub = waiting ? 'Effect on pay shown on every row · Reject always asks for a reason' : 'Leave by leave date, claims by decision date'
  const counts = useMemo(() => rows ? { leave: rows.filter(r => r.type === 'leave').length, claim: rows.filter(r => r.type !== 'leave').length } : null, [rows])

  return (
    <div className="aq">
      <div className="aq-card">
        <div className="aq-ch">
          <h2>{title}{rows ? ` · ${rows.length}` : ''}</h2>
          <span>{sub}</span>
        </div>
        {err && (
          <div className="aq-err" role="alert"><AlertTriangle size={16} strokeWidth={1.6} /> {err} <button type="button" onClick={load}>Retry</button></div>
        )}
        {rows === null ? (
          <div className="aq-empty"><Loader2 size={18} strokeWidth={1.6} className="aq-spin" /> Loading…</div>
        ) : rows.length === 0 && !err ? (
          <div className="aq-empty"><Inbox size={22} strokeWidth={1.6} /> {waiting ? 'Nothing is waiting. New leave and travel requests show up here.' : 'Nothing decided yet this month.'}</div>
        ) : rows.length > 0 && (
          <>
            <div className="aq-row aq-h"><span>Who</span><span>Details</span><span className="r">Effect on pay</span><span className="r">{waiting ? '' : 'Status'}</span></div>
            {rows.map((r, i) => (
              <div key={r.key} className="aq-row aq-go" style={{ animationDelay: `${Math.min(i, 10) * 40}ms` }}>
                <span className="aq-who">
                  <UserAvatar name={r.user?.name || '?'} url={r.user?.profile_image_url} style={{ width: 32, height: 32, borderRadius: '50%', flex: 'none' }} />
                  <span><b>{r.user?.name || 'Unknown'}</b><em>{r.what}</em></span>
                </span>
                <span className="aq-muted">{r.detail}{!waiting && r.note ? ` · Note: ${r.note}` : ''}</span>
                <span className={`r aq-num ${r.effect.tone}`} title={r.effect.title}>{r.effect.text}</span>
                <span className="r aq-act">
                  {waiting ? (
                    <>
                      <button type="button" className="aq-ok" disabled={!!busy} onClick={() => approve(r)}>
                        {busy === r.key ? <Loader2 size={14} strokeWidth={1.6} className="aq-spin" /> : <Check size={14} strokeWidth={1.6} />} Approve
                      </button>
                      {r.type === 'days'
                        ? <button type="button" className="aq-no" onClick={() => navigate('/people?tab=approvals&sub=ta')}>Check days</button>
                        : <button type="button" className="aq-no" disabled={!!busy} onClick={() => setRejecting(r)}>Reject</button>}
                    </>
                  ) : (
                    <span className={`aq-chip ${r.status === 'approved' ? 's' : 'd'}`}>{r.status === 'approved' ? 'Approved' : 'Rejected'}</span>
                  )}
                </span>
              </div>
            ))}
          </>
        )}
      </div>
      {counts && rows.length > 0 && (
        <div className="aq-foot">{counts.leave} leave · {counts.claim} travel and expense. DA and hotel are paid only through an approved claim, never automatically.</div>
      )}

      {rejecting && <RejectBox row={rejecting} onClose={() => setRejecting(null)} onReject={async note => { if (await reject(rejecting, note)) setRejecting(null) }} busy={busy === rejecting.key} />}

      <style>{`
        .aq{container-type:inline-size}
        .aq-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;overflow:hidden}
        .aq-ch{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap;padding:16px 18px;border-bottom:1px solid var(--v2-line,#334155)}
        .aq-ch h2{margin:0;font:600 16px var(--v2-display,var(--font-display))}.aq-ch span{font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .aq-row{display:grid;grid-template-columns:1.6fr 2.4fr 1.1fr 1.7fr;gap:14px;align-items:center;padding:0 18px;min-height:60px;border-bottom:1px solid rgba(255,255,255,.06)}
        .aq-h{min-height:44px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8)}
        .aq-go{animation:aqRise 200ms cubic-bezier(.2,.8,.2,1) both;transition:background 120ms}.aq-go:hover{background:var(--v2-bg-2,rgba(51,65,85,.45))}
        .aq-who{display:flex;gap:12px;align-items:center;min-width:0}.aq-who b{display:block;font-weight:600}.aq-who em{font-style:normal;font-size:13px;color:var(--v2-ink-2,#94a3b8)}
        .aq-muted{color:var(--v2-ink-2,#94a3b8);font-size:14px;min-width:0;overflow-wrap:anywhere}
        .aq-row .r{text-align:right;justify-self:end}
        .aq-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap}
        .aq-num.neg{color:var(--danger,#EF4444)}.aq-num.pos{color:var(--success,#10B981)}.aq-num.warn{color:var(--warning,#F59E0B)}.aq-num.muted{color:var(--v2-ink-2,#94a3b8);font-weight:500}
        .aq-act{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
        .aq-act button{min-height:36px;padding:0 12px;border-radius:10px;font:600 13px var(--font-sans,inherit);display:inline-flex;gap:6px;align-items:center;cursor:pointer;transition:background 120ms,border-color 120ms}
        .aq-act button:disabled{opacity:.5;cursor:not-allowed}
        .aq-ok{border:1px solid rgba(16,185,129,.4);background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
        .aq-ok:hover:not(:disabled){border-color:var(--success,#10B981)}
        .aq-no{border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-1,#cbd5e1)}
        .aq-no:hover:not(:disabled){border-color:var(--danger,#EF4444);color:var(--danger,#EF4444)}
        .aq-act button:focus-visible,.aq-err button:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
        .aq-chip{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font:600 12px var(--font-sans,inherit)}
        .aq-chip::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
        .aq-chip.s{background:var(--success-soft,rgba(16,185,129,.12));color:var(--success,#10B981)}
        .aq-chip.d{background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444)}
        .aq-empty{padding:32px;text-align:center;color:var(--v2-ink-2,#94a3b8);display:flex;gap:8px;justify-content:center;align-items:center}
        .aq-err{display:flex;gap:8px;align-items:center;margin:12px 18px;padding:10px 12px;border-radius:10px;background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444);font-size:13px}
        .aq-err button{margin-left:auto;min-height:32px;padding:0 10px;border-radius:10px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer;font:600 12px var(--font-sans,inherit)}
        .aq-foot{font-size:13px;color:var(--v2-ink-2,#94a3b8);margin-top:10px}
        .aq-spin{animation:spin 1s linear infinite}
        @keyframes aqRise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
        @media (prefers-reduced-motion:reduce){.aq-go{animation:none}}
        @container (max-width:760px){
          .aq-h{display:none}
          .aq-row{grid-template-columns:1fr auto;gap:6px 12px;padding:12px 14px}
          .aq-row>.aq-muted{grid-column:1/-1;order:3}
          .aq-row>.aq-act{grid-column:1/-1;order:4;justify-content:stretch}
          .aq-act button{flex:1;justify-content:center;min-height:44px}
        }
      `}</style>
    </div>
  )
}

function RejectBox({ row, onClose, onReject, busy }) {
  const [note, setNote] = useState('')
  const ok = note.trim().length >= 3
  return (
    <div role="dialog" aria-modal="true" aria-label="Reject request" onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(2,6,23,.6)', display: 'grid', placeItems: 'center', padding: 16 }}>
      <div onClick={e => e.stopPropagation()} style={{ width: '100%', maxWidth: 440, background: 'var(--v2-bg-1, var(--surface))', border: '1px solid var(--v2-line, var(--border))', borderRadius: 14, padding: 20 }}>
        <div style={{ font: '600 16px var(--v2-display, var(--font-display))' }}>Reject {row.what.toLowerCase()} for {row.user?.name || 'this person'}?</div>
        <div style={{ fontSize: 13, color: 'var(--v2-ink-2, #94a3b8)', margin: '6px 0 12px' }}>{row.detail}</div>
        <label htmlFor="aq-reason" style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Reason (they will see this)</label>
        <textarea id="aq-reason" autoFocus value={note} onChange={e => setNote(e.target.value)} rows={3}
          style={{ width: '100%', boxSizing: 'border-box', padding: 10, borderRadius: 10, border: '1px solid var(--v2-line, #475569)', background: 'var(--v2-bg-2, #334155)', color: 'var(--v2-ink-0, #f1f5f9)', font: '14px var(--font-sans, inherit)', resize: 'vertical' }} />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14 }}>
          <button type="button" onClick={onClose} style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, border: '1px solid var(--v2-line, #475569)', background: 'transparent', color: 'var(--v2-ink-0, #f1f5f9)', font: '600 13px var(--font-sans, inherit)', cursor: 'pointer' }}>Cancel</button>
          <button type="button" disabled={!ok || busy} onClick={() => onReject(note.trim())}
            style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, border: 0, background: 'var(--danger, #EF4444)', color: 'var(--v2-ink-0, #f1f5f9)', font: '600 13px var(--font-sans, inherit)', cursor: ok && !busy ? 'pointer' : 'not-allowed', opacity: ok && !busy ? 1 : 0.5 }}>
            {busy ? 'Rejecting…' : 'Reject'}
          </button>
        </div>
      </div>
    </div>
  )
}
