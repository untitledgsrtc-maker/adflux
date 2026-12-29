// src/pages/v2/TcQuotesV2.jsx
//
// Telecaller redesign step 3 - "My quotes" (design: telecaller_minimal.html quotes()).
// New address /tc/quotes beside the current /quotes (QuotesV2, unchanged). Read-only.
// Same rows as QuotesV2 for a telecaller (no extra filter, RLS decides), same rules:
// "To collect" = QuotesV2 computeBalance 'due' sum; "Win rate" = won ₹ / sent ₹
// (Phase 277, drafts excluded). Keep identical to QuotesV2 until the switch (step 8).
// Batch 6: search, Buying chance ring per row, Paid / due line, rows open /tc/quote/:id.

import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Plus, Search, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import TcBar from '../../components/tc/TcBar'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import { isSalesNew } from '../../utils/salesTrial'
import Sheet from '../../components/tc/TcSheet'
import { toastError } from '../../components/v2/Toast'
import TcLeadFormSheet from '../../components/tc/TcLeadFormSheet'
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
// Sales trial (design sales_minimal.html quotes()): one chip per status.
const SALES_FILTERS = [['All', () => true], ['Draft', q => q.status === 'draft'], ['Sent', q => q.status === 'sent'], ['Talking', q => q.status === 'negotiating'], ['Won', q => q.status === 'won'], ['Lost', q => q.status === 'lost']]
const paidOf = q => (q.payments || []).filter(p => p.approval_status === 'approved').reduce((s, p) => s + Number(p.amount_received || 0), 0)
const TAG = { draft: ['Draft', 't-old'], sent: ['Sent', 't-vi'], negotiating: ['Talking', 't-cb'], won: ['Won', 't-int'], lost: ['Lost', 't-ni'] }

export default function TcQuotesV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [f, setF] = useState('All')
  const [term, setTerm] = useState('')
  const [chance, setChance] = useState({})
  const sales = isSalesNew(profile)
  const design = sales || profile?.team_role === 'telecaller'   // Phase 863: telecaller design has the same chips + client picker
  const FL = design ? SALES_FILTERS : FILTERS
  const [pick, setPick] = useState(null)   // sales: 'Quote for which client?' sheet, null | 'loading' | leads[]
  const [pickSeg, setPickSeg] = useState(null)   // 'GOVERNMENT' when opened from Govt quote: only Govt leads, new client saved as Govt
  const [newClient, setNewClient] = useState(false)   // design newClientQ: mobile checked first, the quote gets a lead

  async function load() {
    if (!profile?.id) return
    const out = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase.from('quotes')
        .select('id, lead_id, quote_number, client_name, client_company, total_amount, status, segment, created_at, payments(amount_received, approval_status)')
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
    const pct = sent > 0 ? (won / sent) * 100 : 0
    // a small win (14,160 of 33 lakh = 0.4%) must not read as 0%
    return { due, dueN, win: pct > 0 && pct < 1 ? '<1' : Math.round(pct) }
  }, [rows])

  const t = term.trim().toLowerCase()
  const shown = rows ? rows.filter(FL.find(x => x[0] === f)[1])
    .filter(q => !t || [q.client_name, q.client_company, q.quote_number].some(v => (v || '').toLowerCase().includes(t))) : []
  const open = q => navigate(q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/tc/quote/${q.id}`)

  // Ring for the open rows on screen (lookup takes 200 ids max); won / lost rows need no lookup.
  const page = shown.slice(0, 200)
  const leadKey = [...new Set(page.filter(q => q.status !== 'won' && q.status !== 'lost').map(q => q.lead_id).filter(Boolean))].join(',')
  useEffect(() => {
    if (!leadKey) return
    let live = true
    const stage = {}
    for (const q of page) if (q.lead_id && !stage[q.lead_id] && q.status !== 'won' && q.status !== 'lost') stage[q.lead_id] = 'QuoteSent'
    fetchLeadChances(Object.entries(stage).map(([id, st]) => ({ id, stage: st }))).then(c => { if (live) setChance(p => ({ ...p, ...c })) })
    return () => { live = false }
  }, [leadKey, rows]) // eslint-disable-line react-hooks/exhaustive-deps

  async function openPick(seg = null) {
    setPickSeg(seg); setPick('loading')
    let q = supabase.from('leads').select('id, name, company, phone, email, notes, stage, segment')
      .or(`assigned_to.eq.${profile.id},telecaller_id.eq.${profile.id}`).not('stage', 'in', '(Won,Lost)')
    if (seg) q = q.eq('segment', seg)
    const { data, error } = await q.order('updated_at', { ascending: false }).limit(200)
    if (error) { setPick(null); setErr(error.message); return }
    setPick(data || [])
  }
  async function quoteForId(id) {
    setNewClient(false)
    const { data, error } = await supabase.from('leads').select('id, name, company, phone, email, notes, stage, segment').eq('id', id).maybeSingle()
    if (error || !data) { toastError(error, 'Could not open the new lead. Find it on Leads.'); return }
    quoteFor(data)
  }
  function quoteFor(l) {
    setPick(null)
    if (l === null && design) { setNewClient(true); return }
    if (!l) { navigate(profile?.segment_access === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new'); return }
    navigate(l.segment === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new', { state: { prefill: {
      client_name: l.name, client_company: l.company || '', client_phone: l.phone || '', client_email: l.email || '',
      client_address: '', client_notes: l.notes || '', lead_id: l.id, segment: l.segment,
    } } })
  }

  return (
    <div className="tcn pg">
      <TcBar title="My quotes" />
      {design && pick !== null && (
        <Sheet open onClose={() => setPick(null)} title={pickSeg === 'GOVERNMENT' ? 'Govt quote for which client?' : 'Quote for which client?'}>
          <div className="tcn tcl-sheet">
            <button type="button" className="sec" style={{ width: '100%', marginBottom: 12 }} onClick={() => quoteFor(null)}><Plus size={16} strokeWidth={1.6} />New client, not in my leads</button>
            {pick === 'loading' ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
              : pick.length === 0 ? <p className="lead-in">No open leads. Use New client.</p>
              : <div className="list">{pick.map(l => (
                  <button key={l.id} type="button" className="row tap" style={{ width: '100%', textAlign: 'left' }} onClick={() => quoteFor(l)}>
                    <div className="tx"><b>{l.name || l.company || 'Lead'}</b><span className="one">{l.company && l.name ? `${l.company} · ` : ''}{l.stage === 'QuoteSent' ? 'Quote sent' : l.stage}</span></div>
                    <span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
                  </button>))}</div>}
          </div>
        </Sheet>
      )}
      {newClient && <TcLeadFormSheet open segment={pickSeg} onClose={() => setNewClient(false)} onSaved={id => quoteForId(id)} />}
      {err ? <div className="err" role="alert">Could not load quotes: {err}<button type="button" onClick={load}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : <>
          <div className="sgrid">
            <div className="stat"><span>To collect</span><b className="num">{sales ? `₹${inr(stats.due)}` : lakh(stats.due)}</b><small>{stats.dueN} quote{stats.dueN === 1 ? '' : 's'}</small></div>
            <div className="stat"><span>Win rate</span><b className="num">{stats.win}%</b><small>of money sent</small></div>
          </div>
          <label className="search">
            <Search size={18} strokeWidth={1.6} />
            <input value={term} onChange={e => setTerm(e.target.value)} placeholder="Search client or quote number" aria-label="Search quotes" />
          </label>
          <div className="chips">
            {FL.map(([k, fn]) => (
              <button key={k} type="button" className={`chip${f === k ? ' on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>
                {k}<em>{inr(rows.filter(fn).length)}</em>
              </button>
            ))}
          </div>
          <div className="sh">
            <b>Latest first</b>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button type="button" className="add" onClick={() => design ? openPick(null) : navigate(profile?.segment_access === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new')}><Plus size={14} strokeWidth={1.6} />New quote</button>
            {/* ALL access: New quote (or New client) opens the Private form, so Govt needs its own way in */}
            {profile?.segment_access === 'ALL' && <button type="button" className="add" onClick={() => design ? openPick('GOVERNMENT') : navigate('/quotes/new/government')}><Plus size={14} strokeWidth={1.6} />Govt quote</button>}
            </div>
          </div>
          {shown.length === 0
            ? <div className="list"><div className="done"><b>No quotes here</b><span>Try another filter or search.</span></div></div>
            : <div className="list">{page.map(q => {
                const [label, tone] = TAG[q.status] || [q.status, 't-old']
                // design: a won quote reads 100, a lost one 0 (the shared score has no Won rule)
                const c = q.status === 'won' ? { score: 100, band: 'Hot' } : q.status === 'lost' ? { score: 0, band: 'Cold' } : (q.lead_id ? chance[q.lead_id] : null)
                const b = q.status === 'won' ? computeBalance(q) : null
                return (
                  <div key={q.id} className="row tap" role="button" tabIndex={0} onClick={() => open(q)} onKeyDown={e => { if (e.key === 'Enter') open(q) }}>
                    <span className="bc-ring xs" style={{ '--p': c?.score || 0, '--c': c ? BAND_COLOR[c.band] : 'var(--v2-line)' }} aria-label={c ? `Buying chance ${c.score}` : 'Buying chance not known'}><b className="num">{c ? c.score : '-'}</b></span>
                    <div className="tx"><b>{q.client_name || q.client_company || 'Client'}</b><span className="one">{q.quote_number} · {dayMonth(q.created_at)}</span>
                      {b && b.kind !== 'none' && <span className="one" style={{ color: b.kind === 'paid' ? 'var(--v2-green)' : 'var(--v2-amber)' }}>{b.kind === 'paid' ? 'Paid' : `${design && paidOf(q) > 0 ? 'Partial, ' : ''}₹${inr(b.amount)} due`}</span>}</div>
                    <div className="rt"><b className="num">₹{inr(q.total_amount)}</b><span className={`tag sm ${tone}`} style={{ display: 'inline-flex', padding: '2px 8px', marginTop: 4 }}>{label}</span></div>
                  </div>
                )
              })}</div>}
          {shown.length > 200 && <p className="lead-in" style={{ marginTop: 12 }}>Showing the latest 200. Use the full Quotes page to see older ones.</p>}
        </>}
    </div>
  )
}
