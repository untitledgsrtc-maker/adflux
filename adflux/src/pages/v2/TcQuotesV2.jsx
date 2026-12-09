// src/pages/v2/TcQuotesV2.jsx
//
// Telecaller redesign step 3 - "My quotes" (design: telecaller_minimal.html quotes()).
// New address /tc/quotes beside the current /quotes (QuotesV2, unchanged). Read-only.
// Same rows as QuotesV2 for a telecaller (no extra filter, RLS decides), same rules:
// "To collect" = QuotesV2 computeBalance 'due' sum; "Win rate" = won ₹ / sent ₹
// (Phase 277, drafts excluded). Keep identical to QuotesV2 until the switch (step 8).

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

// Copy of QuotesV2.computeBalance.
function computeBalance(q) {
  if (q.status === 'lost') return { kind: 'none' }
  const paid = (q.payments || [])
    .filter(p => p.approval_status === 'approved')
    .reduce((s, p) => s + Number(p.amount_received || 0), 0)
  if (paid === 0 && q.status !== 'won') return { kind: 'none' }
  const total = Number(q.total_amount || 0)
  const balance = Math.max(0, total - paid)
  if (balance === 0 && paid > 0) return { kind: 'paid' }
  return { kind: 'due', amount: balance }
}

const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')
const lakh = n => (n >= 100000 ? `₹${(n / 100000).toFixed(2)} L` : `₹${inr(n)}`)
const dayMonth = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const FILTERS = [['All', () => true], ['Sent', q => q.status === 'sent' || q.status === 'negotiating'], ['Won', q => q.status === 'won'], ['Lost', q => q.status === 'lost']]
const TAG = { draft: ['Draft', 't-old'], sent: ['Sent', 't-vi'], negotiating: ['Talking', 't-cb'], won: ['Won', 't-int'], lost: ['Lost', 't-ni'] }

export default function TcQuotesV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState('All')

  async function load() {
    if (!profile?.id) return
    const out = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('quotes')
        .select('id, quote_number, client_name, client_company, total_amount, status, segment, created_at, payments(amount_received, approval_status)')
        .order('created_at', { ascending: false }).range(from, from + 999)
      if (error) { setErr(error.message); return }
      out.push(...data)
      if (data.length < 1000) break
    }
    setErr(''); setRows(out)
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [profile?.id])
  useAutoRefresh(load, { enabled: !!profile?.id, userId: profile?.id })

  const stats = useMemo(() => {
    let due = 0, dueN = 0, sent = 0, won = 0
    for (const q of rows || []) {
      const amt = Number(q.total_amount) || 0
      if (q.status !== 'draft') sent += amt
      if (q.status === 'won') won += amt
      const b = computeBalance(q)
      if (b.kind === 'due' && b.amount > 0) { due += b.amount; dueN += 1 }
    }
    return { due, dueN, win: sent > 0 ? Math.round((won / sent) * 100) : 0 }
  }, [rows])

  const shown = rows ? rows.filter(FILTERS.find(x => x[0] === f)[1]) : []
  const open = q => navigate(q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/quotes/${q.id}`)

  return (
    <div className="tcn pg">
      <TcBar title="My quotes" />
      {err ? <div className="err" role="alert">Could not load quotes: {err}<button type="button" onClick={load}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : <>
          <div className="sgrid">
            <div className="stat"><span>To collect</span><b className="num">{lakh(stats.due)}</b><small>{stats.dueN} quote{stats.dueN === 1 ? '' : 's'}</small></div>
            <div className="stat"><span>Win rate</span><b className="num">{stats.win}%</b><small>of money sent</small></div>
          </div>
          <div className="chips">
            {FILTERS.map(([k, fn]) => (
              <button key={k} type="button" className={`chip${f === k ? ' on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>
                {k}<em>{inr(rows.filter(fn).length)}</em>
              </button>
            ))}
          </div>
          <div className="sh">
            <b>Latest first</b>
            <button type="button" className="add" onClick={() => navigate('/quotes/new')}><Plus size={14} strokeWidth={1.6} />New quote</button>
          </div>
          {shown.length === 0
            ? <div className="list"><div className="done"><b>No quotes here</b><span>Try another filter.</span></div></div>
            : <div className="list">{shown.slice(0, 200).map(q => {
                const [label, tone] = TAG[q.status] || [q.status, 't-old']
                return (
                  <div key={q.id} className="row tap" role="button" tabIndex={0} onClick={() => open(q)} onKeyDown={e => { if (e.key === 'Enter') open(q) }}>
                    <div className="tx"><b>{q.client_name || q.client_company || 'Client'}</b><span className="one">{q.quote_number} · {dayMonth(q.created_at)}</span></div>
                    <div className="rt"><b className="num">₹{inr(q.total_amount)}</b><span className={`tag sm ${tone}`} style={{ display: 'inline-flex', padding: '2px 8px', marginTop: 4 }}>{label}</span></div>
                  </div>
                )
              })}</div>}
          {shown.length > 200 && <p className="lead-in" style={{ marginTop: 12 }}>Showing the latest 200. Use the full Quotes page to see older ones.</p>}
        </>}
    </div>
  )
}
