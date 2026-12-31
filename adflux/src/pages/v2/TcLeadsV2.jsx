// src/pages/v2/TcLeadsV2.jsx
//
// Telecaller redesign step 3 - "My leads" (design: telecaller_minimal.html leads()).
// New address /tc/leads beside the current /leads (LeadsV2, unchanged). Read-only list:
// her leads (telecaller_id = me OR assigned_to = me, same scope as LeadsV2 for a TC).
// Counts come from the server (head counts), the list is paged 50 at a time.
// Design labels -> stages: Interested = Working + hot, Follow-up = Working not hot.

import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Loader2, Search, Plus, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { formatRelative } from '../../utils/formatters'
import { fetchLeadChances, BAND_COLOR as BAND } from '../../utils/leadChances'
import TcBar from '../../components/tc/TcBar'
import TcLeadsChart from '../../components/tc/TcLeadsChart'
import TcLeadFormSheet from '../../components/tc/TcLeadFormSheet'
import { toastSuccess } from '../../components/v2/Toast'
import { isSalesNew } from '../../utils/salesTrial'
import { istTodayISO } from '../../utils/istDate'
import '../../styles/tc-new.css'

const PAGE = 50
const FILTERS = [
  ['All', q => q],
  ['New', q => q.eq('stage', 'New')],
  ['Interested', q => q.eq('stage', 'Working').eq('heat', 'hot')],
  ['Follow-up', q => q.eq('stage', 'Working').or('heat.is.null,heat.neq.hot')],
  ['Quote sent', q => q.eq('stage', 'QuoteSent')],
  ['Nurture', q => q.eq('stage', 'Nurture')],
  ['Won', q => q.eq('stage', 'Won')],
  ['Lost', q => q.eq('stage', 'Lost')],
]
// Sales trial (design sales_minimal.html leads()): plain stages + "Meeting today" (an open booking today).
const NO_ID = '00000000-0000-0000-0000-000000000000'
const SALES_FILTERS = [
  ['All', q => q],
  ['Meeting today', (q, m) => q.in('id', m.length ? m : [NO_ID])],
  ['New', q => q.eq('stage', 'New')],
  ['Interested', q => q.eq('stage', 'Working').eq('heat', 'hot')],   // owner ask 13 Dec: a hot Working lead (also counted in Working)
  ['Working', q => q.eq('stage', 'Working')],
  ['Quote sent', q => q.eq('stage', 'QuoteSent')],
  ['Nurture', q => q.eq('stage', 'Nurture')],
  ['Won', q => q.eq('stage', 'Won')],
  ['Lost', q => q.eq('stage', 'Lost')],
]
const SALES_TAG = { 'Meeting today': 't-cb', New: 't-new', Interested: 't-int', Working: 't-int', 'Quote sent': 't-vi', Nurture: 't-old', Won: 't-int', Lost: 't-ni' }
const LABEL = l => l.stage === 'Working' ? (l.heat === 'hot' ? 'Interested' : 'Follow-up')
  : l.stage === 'QuoteSent' ? 'Quote sent' : l.stage
const TAG = { New: 't-new', Interested: 't-int', 'Follow-up': 't-cb', 'Quote sent': 't-vi', Nurture: 't-old', Won: 't-int', Lost: 't-ni' }
const inr = n => Number(n || 0).toLocaleString('en-IN')
// Sales (design l.when): Today / Yesterday / 9 Dec, by IST day.
const istDay = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const dayWord = ts => {
  if (!ts) return ''
  const d = istDay(ts), t = istTodayISO()
  if (d === t) return 'Today'
  if (d === istDay(Date.parse(t + 'T12:00:00+05:30') - 864e5)) return 'Yesterday'
  return new Date(ts).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
}

export default function TcLeadsV2() {
  const navigate = useNavigate()
  const tpl = useLocation().state?.tpl || null   // from WhatsApp > Templates > Use
  const openLead = id => navigate(`/tc/lead/${id}`, tpl ? { state: { tpl } } : undefined)
  const profile = useAuthStore(s => s.profile)
  const sales = isSalesNew(profile)
  const filters = sales ? SALES_FILTERS : FILTERS
  const page = sales ? 500 : PAGE   // sales: whole list, no Show more (design)
  const [meetIds, setMeetIds] = useState(null)   // sales: lead ids with an open meeting booked today
  const [f, setF] = useState('All')
  const [q, setQ] = useState('')
  const [term, setTerm] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [rows, setRows] = useState(null)
  const [more, setMore] = useState(false)
  const [counts, setCounts] = useState({})
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [chance, setChance] = useState({})   // lead id -> buyingChance(), filled after the rows show (Phase 810)
  const [day, setDay] = useState('')   // Leads Collected bar tap: 'YYYY-MM-DD' (IST day) or ''

  useEffect(() => { const t = setTimeout(() => setTerm(q.trim()), 350); return () => clearTimeout(t) }, [q])

  const base = (sel, opts) => {
    let x = supabase.from('leads').select(sel, opts).or(`telecaller_id.eq.${profile.id},assigned_to.eq.${profile.id}`)
    const raw = term.replace(/[,()%*]/g, ' ').trim()
    const s = /^[\d\s+-]+$/.test(raw) ? raw.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '') : raw   // phone typed with spaces
    if (s) x = x.or(`name.ilike.%${s}%,company.ilike.%${s}%,phone.ilike.%${s}%`)
    if (day) {
      const next = new Date(Date.parse(day + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10)
      x = x.gte('created_at', `${day}T00:00:00+05:30`).lt('created_at', `${next}T00:00:00+05:30`)
    }
    return x
  }

  async function loadMeetIds() {
    const { data } = await supabase.from('follow_ups').select('lead_id').eq('assigned_to', profile.id).eq('is_done', false)
      .eq('follow_up_date', istTodayISO()).ilike('note', 'Meeting%').not('lead_id', 'is', null)
    const ids = [...new Set((data || []).map(r => r.lead_id))]
    setMeetIds(ids)
    return ids
  }

  async function loadCounts(m = meetIds) {
    if (!profile?.id || (sales && !m)) return
    const res = await Promise.all(filters.map(([, fn]) => fn(base('id', { count: 'exact', head: true }), m || [])))
    const c = {}
    filters.forEach(([k], i) => { c[k] = res[i].count ?? null })
    setCounts(c)
  }

  async function loadRows(from = 0, size = page, m = meetIds) {
    if (!profile?.id || (sales && !m)) return
    setBusy(true)
    const fn = filters.find(x => x[0] === f)[1]
    const { data, error } = await fn(base('id, name, company, phone, stage, heat, last_contact_at, created_at'), m || [])
      .order('last_contact_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .range(from, from + size - 1)
    setBusy(false)
    if (error) { setErr(error.message); return }
    setErr('')
    setRows(prev => (from === 0 ? data : [...(prev || []), ...data]))
    setMore((data || []).length === size)
    loadChance(data || [])
  }

  async function loadChance(list) {
    const next = await fetchLeadChances(list)
    setChance(prev => ({ ...prev, ...next }))
  }

  useEffect(() => { if (sales && profile?.id) loadMeetIds() /* eslint-disable-next-line */ }, [profile?.id, sales])
  useEffect(() => { setRows(null); loadRows(0) /* eslint-disable-next-line */ }, [profile?.id, f, term, day, meetIds])
  useEffect(() => { loadCounts() /* eslint-disable-next-line */ }, [profile?.id, term, day, meetIds])
  // Sales: a fresh meetIds array re-runs both loads through the effects above.
  useAutoRefresh(() => { if (sales) loadMeetIds(); else { loadCounts(); loadRows(0, Math.max(PAGE, rows?.length || 0)) } }, { enabled: !!profile?.id, userId: profile?.id })

  return (
    <div className="tcn pg">
      <TcBar title="My leads" />
      {tpl && <div className="tplbar" role="status"><span>Pick a lead to send <b>{tpl.name}</b></span><button type="button" onClick={() => navigate('/tc/leads', { replace: true })}>Cancel</button></div>}
      <label className="search">
        <Search size={18} strokeWidth={1.6} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name or phone" aria-label="Search leads" />
      </label>
      {!term && <TcLeadsChart day={day} onDay={setDay} sales={sales} />}
      {day && <div className="tplbar" role="status"><span>Leads added on <b>{new Date(day + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })}</b></span><button type="button" onClick={() => setDay('')}>Show all</button></div>}
      <div className="sh" style={{ marginTop: 0 }}>
        <b>Your leads</b>
        <span style={{ display: 'inline-flex', gap: 8 }}>
          {/* Phase 971 — paste rows or a CSV / Excel file, into this person's own list. */}
          <button type="button" className="add" onClick={() => navigate('/leads/upload')}><Upload size={14} strokeWidth={1.6} />Add many</button>
          <button type="button" className="add" onClick={() => setNewOpen(true)}><Plus size={14} strokeWidth={1.6} />New lead</button>
        </span>
      </div>
      <p className="lead-in">The number in the ring is the chance the lead buys, out of 100. Open a lead to see why.</p>
      <div className="chips">
        {filters.map(([k]) => (
          <button key={k} type="button" className={`chip${f === k ? ' on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>
            {k}<em>{counts[k] == null ? '' : inr(counts[k])}</em>
          </button>
        ))}
      </div>
      {err ? <div className="err" role="alert">Could not load leads: {err}<button type="button" onClick={() => { loadCounts(); loadRows(0) }}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : rows.length === 0 ? <div className="list"><div className="done"><b>No leads here</b><span>Try another filter{term ? ' or search' : ''}.</span></div></div>
        : <div className="list">
            {rows.map(l => {
              const label = !sales ? LABEL(l) : meetIds?.includes(l.id) ? 'Meeting today' : l.stage === 'Working' && l.heat === 'hot' ? 'Interested' : l.stage === 'QuoteSent' ? 'Quote sent' : l.stage
              return (
                <div key={l.id} className="row tap" role="button" tabIndex={0}
                  onClick={() => openLead(l.id)} onKeyDown={e => { if (e.key === 'Enter') openLead(l.id) }}>
                  {(() => { const c = chance[l.id]; return (
                    <span className="bc-ring sm" style={{ '--p': c?.score || 0, '--c': c ? BAND[c.band] : 'var(--v2-line)' }}
                      aria-label={c ? `Buying chance ${c.score}, ${c.band}` : 'Buying chance loading'}><b className="num">{c ? c.score : ''}</b></span>
                  ) })()}
                  <div className="tx">
                    <b className="hd"><span>{l.name || l.company || l.phone || 'Lead'}</span></b>
                    <span className={`tag sm ${(sales ? SALES_TAG : TAG)[label] || 't-old'}`}>{label}</span>
                  </div>
                  <div className="rt">{sales ? dayWord(l.last_contact_at || l.created_at) : formatRelative(l.last_contact_at || l.created_at)}</div>
                </div>
              )
            })}
            {more && !sales && <button type="button" className="more" disabled={busy} onClick={() => loadRows(rows.length)}>{busy ? 'Loading…' : 'Show more'}</button>}
          </div>}
      <TcLeadFormSheet open={newOpen} onClose={() => setNewOpen(false)} onAdded={() => { loadCounts(); loadRows(0) }} onSaved={(id, existing) => {
        setNewOpen(false)
        if (!existing && !sales) toastSuccess('Lead saved.')   // sales form shows its own toast
        navigate(`/tc/lead/${id}`)   // a new lead has no contact yet, so it would sort last in the list
      }} />
    </div>
  )
}
