// Master > Media prices (Phase 930). Owner edits the Other Media price list that the quote form
// reads: per media its details (shown on the media plan PDF) and price rows by quantity.
// "Your cost" lives in media_rate_costs (admin-only RLS): only admin sees and edits it.
// Edit pattern = rest of Master: local buffer, save on blur, status line.
import { useEffect, useState } from 'react'
import { Loader2, Plus, Trash2, ChevronDown, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { confirmDialog } from '../v2/ConfirmDialog'
import { toastError, toastSuccess } from '../v2/Toast'

export const PRICE_TYPES = [
  ['campaign', 'A month (x months)'], ['one_time', 'One time'], ['per_day', 'A day'],
  ['per_second', 'A second'], ['per_sqft', 'Per sq ft'], ['package', 'Package'],
]
const GROUPS = ['Outdoor', 'Unconventional', 'Transit', 'Indoor', 'Print / TV', 'Social', 'Branding']
const cell = { padding: '6px 6px' }
const inp = { width: '100%', minWidth: 0 }
// shortcut: lowest-rate approval is not enforced yet (next step), so the column stays hidden until then.
const LOWEST_ON = false
const num = v => (v === '' || v === null || v === undefined ? null : Number(v))

export default function MediaPriceList() {
  const isAdmin = useAuthStore(s => s.profile?.role) === 'admin'
  const [media, setMedia] = useState([])
  const [rates, setRates] = useState([])
  const [costs, setCosts] = useState({})   // rate_id -> cost (admin only)
  const [open, setOpen] = useState(null)
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')

  async function load() {
    setLoading(true)
    const [m, r, c] = await Promise.all([
      supabase.from('media_types').select('*').order('display_order').order('name'),
      supabase.from('media_rates').select('*').order('display_order').order('qty_from'),
      isAdmin ? supabase.from('media_rate_costs').select('rate_id, cost') : Promise.resolve({ data: [] }),
    ])
    const e = m.error || r.error || c.error
    if (e) setErr(e.message)
    else { setErr(''); setMedia(m.data || []); setRates(r.data || []); setCosts(Object.fromEntries((c.data || []).map(x => [x.rate_id, x.cost]))) }
    setLoading(false)
  }
  useEffect(() => { load() /* eslint-disable-next-line */ }, [])

  const setM = (id, k, v) => setMedia(ms => ms.map(x => x.id === id ? { ...x, [k]: v } : x))
  const setR = (id, k, v) => setRates(rs => rs.map(x => x.id === id ? { ...x, [k]: v } : x))

  async function saveMedia(m) {
    const { error } = await supabase.from('media_types').update({
      name: (m.name || '').trim() || 'Untitled', group_name: m.group_name || null, unit_word: (m.unit_word || '').trim() || null,
      materials: (m.materials || '').trim() || null, photo_url: (m.photo_url || '').trim() || null,
      process_text: (m.process_text || '').trim() || null, report_text: (m.report_text || '').trim() || null,
      reach_text: (m.reach_text || '').trim() || null, reach_per_unit: num(m.reach_per_unit), is_active: !!m.is_active,
    }).eq('id', m.id)
    if (error) toastError(error, 'Could not save the media.')
  }

  async function saveRate(r) {
    const from = num(r.qty_from), to = num(r.qty_to), rate = num(r.rate), min = num(r.min_rate)
    if (!(from >= 1) || (to !== null && !(to > from)) || !(rate > 0) || (min !== null && !(min > 0))) {
      toastError(null, 'Check the row: quantity from 1 or more, "to" bigger than "from", rate above 0.'); return
    }
    const { error } = await supabase.from('media_rates').update({
      option_label: (r.option_label || '').trim(), city: (r.city || '').trim() || null, price_type: r.price_type,
      qty_from: from, qty_to: to, rate, min_rate: min, is_active: !!r.is_active,
    }).eq('id', r.id)
    if (error) toastError(error, 'Could not save the price row.')
  }

  async function saveCost(rateId, v) {
    const c = num(v)
    const { error } = c === null
      ? await supabase.from('media_rate_costs').delete().eq('rate_id', rateId)
      : await supabase.from('media_rate_costs').upsert({ rate_id: rateId, cost: c, updated_at: new Date().toISOString() })
    if (error) toastError(error, 'Could not save your cost.')
  }

  async function addRate(m) {
    const mine = rates.filter(x => x.media_type_id === m.id)
    const last = mine[mine.length - 1]
    const { data, error } = await supabase.from('media_rates').insert({
      media_type_id: m.id, option_label: last?.option_label || '', city: last?.city || null, price_type: last?.price_type || 'one_time',
      qty_from: 1, qty_to: null, rate: last?.rate || 1, display_order: (last?.display_order || 0) + 1,
    }).select().single()
    if (error) { toastError(error, 'Could not add a price row.'); return }
    setRates(rs => [...rs, data])
  }

  async function delRate(r) {
    if (!(await confirmDialog({ title: 'Delete this price row?', message: 'Quotes already made keep their prices.', confirmLabel: 'Delete', danger: true }))) return
    const { error } = await supabase.from('media_rates').delete().eq('id', r.id)
    if (error) { toastError(error, 'Could not delete.'); return }
    setRates(rs => rs.filter(x => x.id !== r.id))
  }

  async function addMedia() {
    const { data, error } = await supabase.from('media_types').insert({ name: 'New media', is_active: false,
      display_order: Math.max(0, ...media.map(x => x.display_order || 0)) + 10, default_hsn_sac: '998397', default_cgst_pct: 9, default_sgst_pct: 9 }).select().single()
    if (error) { toastError(error, 'Could not add media.'); return }
    setMedia(ms => [...ms, data]); setOpen(data.id)
    toastSuccess('Added, switched off. Fill it, add prices, then switch it on.')
  }

  if (loading) return <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-muted)' }}><Loader2 size={20} style={{ animation: 'spin 1s linear infinite' }} /> Loading media prices…</div>
  if (err) return <div style={{ background: 'var(--danger-soft)', border: '1px solid var(--danger)', borderRadius: 10, padding: 12, color: 'var(--danger)' }}>Could not load: {err} <button type="button" onClick={load} style={{ marginLeft: 8 }}>Try again</button></div>

  const priced = media.filter(m => rates.some(r => r.media_type_id === m.id))
  const rest = media.filter(m => !rates.some(r => r.media_type_id === m.id))
  const label = { display: 'block', fontSize: 12, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '.06em', margin: '10px 0 4px' }

  const card = m => {
    const mine = rates.filter(r => r.media_type_id === m.id)
    const isOpen = open === m.id
    return (
      <div key={m.id} style={{ border: '1px solid var(--surface-3)', borderRadius: 14, background: 'var(--surface)', marginBottom: 10, overflow: 'hidden' }}>
        <button type="button" onClick={() => setOpen(isOpen ? null : m.id)}
          style={{ width: '100%', display: 'flex', alignItems: 'center', gap: 12, padding: 12, background: 'transparent', border: 0, color: 'var(--text)', cursor: 'pointer', textAlign: 'left' }}>
          {m.photo_url ? <img src={m.photo_url} alt="" style={{ width: 64, height: 40, objectFit: 'cover', borderRadius: 8, flex: 'none' }} />
            : <span style={{ width: 64, height: 40, borderRadius: 8, background: 'var(--surface-2)', flex: 'none' }} />}
          <span style={{ flex: 1, minWidth: 0 }}>
            <b style={{ display: 'block' }}>{m.name}</b>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>{[m.group_name, mine.length ? `${mine.length} price rows` : 'No prices yet', m.is_active ? null : 'Off'].filter(Boolean).join(' · ')}</span>
          </span>
          {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        {isOpen && <div style={{ padding: '0 12px 14px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
            <div><label style={label}>Name</label><input className="govt-input-cell govt-input-cell--wide" style={inp} value={m.name || ''} onChange={e => setM(m.id, 'name', e.target.value)} onBlur={() => saveMedia(m)} /></div>
            <div><label style={label}>Group</label><select className="govt-input-cell govt-input-cell--wide" style={inp} value={m.group_name || ''} onChange={e => { const v = { ...m, group_name: e.target.value }; setM(m.id, 'group_name', e.target.value); saveMedia(v) }}>
              <option value="">Pick</option>{GROUPS.map(g => <option key={g}>{g}</option>)}</select></div>
            <div><label style={label}>Unit word (an auto, a board…)</label><input className="govt-input-cell govt-input-cell--wide" style={inp} value={m.unit_word || ''} onChange={e => setM(m.id, 'unit_word', e.target.value)} onBlur={() => saveMedia(m)} /></div>
            <div><label style={label}>Reach a day, per piece</label><input type="number" min="0" className="govt-input-cell govt-input-cell--wide" style={inp} value={m.reach_per_unit ?? ''} onChange={e => setM(m.id, 'reach_per_unit', e.target.value)} onBlur={() => saveMedia(m)} /></div>
            <div><label style={label}>Photo link</label><input className="govt-input-cell govt-input-cell--wide" style={inp} value={m.photo_url || ''} placeholder="/media/autohood.jpg" onChange={e => setM(m.id, 'photo_url', e.target.value)} onBlur={() => saveMedia(m)} /></div>
            <div><label style={label}>Shown to reps</label><label style={{ display: 'flex', gap: 8, alignItems: 'center', height: 36 }}><input type="checkbox" checked={!!m.is_active} onChange={e => { const v = { ...m, is_active: e.target.checked }; setM(m.id, 'is_active', e.target.checked); saveMedia(v) }} />{m.is_active ? 'On' : 'Off'}</label></div>
          </div>
          {[['materials', 'Size and material (PDF page 2)'], ['process_text', 'Process / timeline (PDF page 2)'], ['report_text', 'Report you give (PDF page 2)'], ['reach_text', 'Reach note (PDF page 2)']].map(([k, l]) => (
            <div key={k}><label style={label}>{l}</label><textarea rows={2} className="govt-input-cell govt-input-cell--wide" style={{ ...inp, minHeight: 52 }} value={m[k] || ''} onChange={e => setM(m.id, k, e.target.value)} onBlur={() => saveMedia(m)} /></div>
          ))}

          <label style={label}>Prices · quantity "to" is not included (100 to 500 = 100 up to 499)</label>
          <div style={{ overflowX: 'auto', border: '1px solid var(--surface-3)', borderRadius: 10 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: isAdmin ? 860 : 760 }}>
              <thead><tr style={{ background: 'var(--surface-2)', color: 'var(--text-subtle)', textAlign: 'left' }}>
                {['Size / option', 'City', 'Price is for', 'Qty from', 'Qty to', 'Rate ₹', ...(LOWEST_ON ? ['Lowest ₹'] : []), ...(isAdmin ? ['Your cost ₹'] : []), 'On', ''].map(h => <th key={h} style={{ ...cell, fontWeight: 700 }}>{h}</th>)}
              </tr></thead>
              <tbody>{mine.map(r => (
                <tr key={r.id} style={{ borderTop: '1px solid var(--surface-3)' }}>
                  <td style={cell}><input className="govt-input-cell" style={inp} value={r.option_label || ''} onChange={e => setR(r.id, 'option_label', e.target.value)} onBlur={() => saveRate(r)} /></td>
                  <td style={cell}><input className="govt-input-cell" style={inp} placeholder="Any" value={r.city || ''} onChange={e => setR(r.id, 'city', e.target.value)} onBlur={() => saveRate(r)} /></td>
                  <td style={cell}><select className="govt-input-cell" style={inp} value={r.price_type} onChange={e => { const v = { ...r, price_type: e.target.value }; setR(r.id, 'price_type', e.target.value); saveRate(v) }}>
                    {PRICE_TYPES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></td>
                  {['qty_from', 'qty_to', 'rate', ...(LOWEST_ON ? ['min_rate'] : [])].map(k => (
                    <td key={k} style={{ ...cell, width: 84 }}><input type="number" min="0" className="govt-input-cell" style={inp} placeholder={k === 'qty_to' ? 'and up' : k === 'min_rate' ? 'none' : ''}
                      value={r[k] ?? ''} onChange={e => setR(r.id, k, e.target.value)} onBlur={() => saveRate(r)} /></td>))}
                  {isAdmin && <td style={{ ...cell, width: 96 }}><input type="number" min="0" className="govt-input-cell" style={inp} placeholder="add"
                    value={costs[r.id] ?? ''} onChange={e => setCosts(c => ({ ...c, [r.id]: e.target.value }))} onBlur={e => saveCost(r.id, e.target.value)} /></td>}
                  <td style={cell}><input type="checkbox" aria-label="Price row on" checked={!!r.is_active} onChange={e => { const v = { ...r, is_active: e.target.checked }; setR(r.id, 'is_active', e.target.checked); saveRate(v) }} /></td>
                  <td style={cell}><button type="button" aria-label="Delete price row" onClick={() => delRate(r)} style={{ background: 'transparent', border: 0, color: 'var(--danger)', cursor: 'pointer', padding: 6 }}><Trash2 size={14} /></button></td>
                </tr>))}
                {!mine.length && <tr><td colSpan={(isAdmin ? 10 : 9) - (LOWEST_ON ? 0 : 1)} style={{ ...cell, color: 'var(--text-muted)', padding: 14 }}>No prices yet. Reps can still add this media as a typed line.</td></tr>}
              </tbody>
            </table>
          </div>
          <button type="button" onClick={() => addRate(m)} style={{ marginTop: 8, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--surface-3)', background: 'transparent', color: 'var(--text)', cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}><Plus size={14} />Add price row</button>
        </div>}
      </div>
    )
  }

  return (
    <div>
      <p style={{ color: 'var(--text-muted)', margin: '0 0 12px', fontSize: 14 }}>
        Reps pick these media on the quote form; the rate comes from the row that matches the quantity. Reps can still change the rate on a quote.
        {isAdmin ? ' "Your cost" is seen only by you and shows profit on each quote.' : ''}
      </p>
      {priced.map(card)}
      {rest.length > 0 && <h3 style={{ fontSize: 14, color: 'var(--text-muted)', margin: '18px 0 8px' }}>No prices yet ({rest.length})</h3>}
      {rest.map(card)}
      {isAdmin && <button type="button" onClick={addMedia} style={{ marginTop: 6, padding: '9px 14px', borderRadius: 10, border: 'none', background: 'var(--accent)', color: 'var(--accent-fg)', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}><Plus size={14} />Add media</button>}
    </div>
  )
}
