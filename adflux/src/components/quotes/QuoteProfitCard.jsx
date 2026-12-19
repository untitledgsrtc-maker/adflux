// Owner-only profit on an Other Media quote (Phase 930). Cost per line comes from quote_line_costs
// (filled from the price list when the line was saved; admin-only RLS). The owner can type a different
// cost for this quote (e.g. a better vendor rate). Renders nothing for anyone but admin.
import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError } from '../v2/Toast'

const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')

export default function QuoteProfitCard({ quote, lines }) {
  const isAdmin = useAuthStore(s => s.profile?.role) === 'admin'
  const [costs, setCosts] = useState(null)   // quote_city_id -> cost_total
  const [draft, setDraft] = useState({})

  useEffect(() => {
    if (!isAdmin || !quote?.id || quote.media_type !== 'OTHER_MEDIA') return
    supabase.from('quote_line_costs').select('quote_city_id, cost_total').eq('quote_id', quote.id)
      .then(({ data, error }) => {
        if (error) { toastError(error, 'Could not load your cost.'); setCosts({}); return }
        setCosts(Object.fromEntries((data || []).map(x => [x.quote_city_id, Number(x.cost_total)])))
      })
  }, [isAdmin, quote?.id, quote?.media_type])

  if (!isAdmin || quote?.media_type !== 'OTHER_MEDIA' || costs === null) return null

  async function save(line) {
    const v = draft[line.id]
    if (v === undefined) return
    const c = v === '' ? null : Number(v)
    if (c !== null && !(c >= 0)) { toastError(null, 'Cost must be 0 or more.'); return }
    const { error } = c === null
      ? await supabase.from('quote_line_costs').delete().eq('quote_city_id', line.id)
      : await supabase.from('quote_line_costs').upsert({ quote_city_id: line.id, quote_id: quote.id, cost_total: c,
          unit_cost: Number(line.amount) > 0 ? Math.round(c * Number(line.unit_rate) / Number(line.amount)) : 0, set_by_owner: true, updated_at: new Date().toISOString() })
    if (error) { toastError(error, 'Could not save the cost.'); return }
    setCosts(cs => { const n = { ...cs }; if (c === null) delete n[line.id]; else n[line.id] = c; return n })
    setDraft(d => { const n = { ...d }; delete n[line.id]; return n })
  }

  const sell = lines.reduce((s, l) => s + (Number(l.amount) || 0), 0)
  const known = lines.filter(l => costs[l.id] !== undefined)
  const cost = known.reduce((s, l) => s + costs[l.id], 0)
  const knownSell = known.reduce((s, l) => s + (Number(l.amount) || 0), 0)
  const profit = knownSell - cost
  const box = { border: '1px solid var(--border)', borderRadius: 14, background: 'var(--surface)', padding: 16, marginTop: 16 }

  return (
    <div style={box}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
        <b style={{ fontSize: 15 }}>Profit · only you see this</b>
        <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{known.length} of {lines.length} lines have a cost</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 10, margin: '12px 0' }}>
        {[['Plan value', sell], ['Your cost', cost], ['Profit', profit]].map(([k, v]) => (
          <div key={k} style={{ background: 'var(--surface-2)', borderRadius: 10, padding: '8px 12px' }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{k}</div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 17, color: k === 'Profit' ? (v >= 0 ? 'var(--success)' : 'var(--danger)') : 'var(--text)' }}>
              ₹{inr(v)}{k === 'Profit' && knownSell > 0 ? ` · ${Math.round(profit / knownSell * 100)}%` : ''}</div>
          </div>))}
      </div>
      {lines.map(l => {
        const c = costs[l.id]
        return (
          <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0', borderTop: '1px solid var(--border)', flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <div style={{ fontWeight: 600 }}>{l.city_name}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Sell ₹{inr(l.amount)}{c !== undefined ? ` · profit ₹${inr(Number(l.amount) - c)}` : ' · no cost yet'}</div>
            </div>
            <label style={{ fontSize: 12.5, color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}>Cost ₹
              <input type="number" min="0" inputMode="numeric" aria-label={`Your cost for ${l.city_name}`} className="govt-input-cell" style={{ width: 120 }}
                value={draft[l.id] ?? (c ?? '')} placeholder="add" onChange={e => setDraft(d => ({ ...d, [l.id]: e.target.value }))} onBlur={() => save(l)} />
            </label>
          </div>)
      })}
      <p style={{ fontSize: 12.5, color: 'var(--text-muted)', margin: '8px 0 0' }}>Cost comes from "Your cost" in Master &gt; Media prices. A change here is for this quote only. Editing the quote lines resets it to the price list.</p>
    </div>
  )
}
