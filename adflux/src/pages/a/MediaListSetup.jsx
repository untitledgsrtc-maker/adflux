// Set-up > Other media list (Phase 975). The owner edits the media of the media plan here: name, photos,
// group, unit, how it is priced, details, report, benefits, steps, note, reach, sizes, on/off, and adds new
// media. Saved in media_types.plan.spec (read by utils/mediaPlan applySpecs); prices in media_rates.
// LED cities stay on City LED rates. A media used in a saved plan can be switched off, never deleted.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, Trash2, Upload } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useMediaCat } from '../../hooks/useMediaCat'
import { BUILT_IN, MEDIA, inr, picSrc } from '../../utils/mediaPlan'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { compressTo512 } from '../../components/profile/ProfilePicUploader'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { Failed, Loading, Page } from './adminUi'
import { Chips, F, Hd, I, Num } from './planUi'

const TYPES = [['month', 'A month'], ['once', 'One time'], ['day', 'A day']]
const PT = { month: 'campaign', once: 'one_time', day: 'per_day' }   // media_rates.price_type for the old quote form
const warn = t => pushToast(t, 'warning')
const lines = v => (v || '').split('\n').map(t => t.trim()).filter(Boolean)
const blank = { n: '', g: 'Outdoor', u: '', t: 'month', r: '' }

// The editable copy of one media: text boxes hold lists one item per line.
const draftOf = m => ({ n: m.n, g: m.g || '', u: m.u || '', t: m.t, s: m.s || '', rep: m.rep || '', b: (m.b || []).join('\n'), p: (m.p || []).join('\n'),
  w: m.w || '', ex: m.ex || '', q0: m.q0 ?? '', o0: m.o0 || '', rc: [0, 1, 2].map(i => m.rc?.[i] ?? ''), im: [...(m.im || [])] })
const specOf = (d, m) => ({ g: d.g.trim() || 'Other', im: d.im, u: d.u.trim() || 'piece', t: ['month', 'once', 'day'].includes(m.t) ? d.t : m.t,
  s: d.s.trim(), rep: d.rep.trim(), b: lines(d.b), p: lines(d.p), w: d.w.trim(), ex: d.ex.trim() || null, q0: d.q0 === '' ? null : Number(d.q0), o0: d.o0.trim() || null,
  rc: d.rc.every(x => x === '') ? null : d.rc.map(x => Number(x) || 0) })

function Editor({ m, id, plan, sizes, groups, onSaved }) {
  const [d, setD] = useState(() => draftOf(m)), [busy, setBusy] = useState(false), [size, setSize] = useState({ o: '', r: '' })
  const up = (k, v) => setD(o => ({ ...o, [k]: v }))
  const custom = !BUILT_IN.has(m.n)   // built-in media can be hidden, not deleted
  const pricedType = ['month', 'once', 'day'].includes(m.t)

  async function save() {
    if (!d.n.trim()) return warn('Type the media name')
    if (d.rc.some(x => x !== '' && !(Number(x) >= 0))) return warn('Reach must be a number')
    setBusy(true)
    const { data, error } = await supabase.from('media_types').update({ name: d.n.trim(), plan: { ...plan, spec: specOf(d, m) } }).eq('id', id).select('id')
    setBusy(false)
    if (error || !data?.length) return toastError(error, error?.code === '23505' ? 'Another media already has this name.' : 'Did not save. Try again.')
    toastSuccess(`${d.n.trim()} saved. New plans use it now.`); onSaved()
  }
  async function toggle() {
    const { error } = await supabase.from('media_types').update({ plan: { ...plan, off: !plan.off } }).eq('id', id)
    if (error) return toastError(error, 'Did not save.')
    toastSuccess(plan.off ? `${m.n} is back in the media plan.` : `${m.n} is hidden from new plans. Saved plans keep it.`); onSaved()
  }
  async function photo(e) {
    const f = e.target.files?.[0]; e.target.value = ''
    if (!f) return
    if (d.im.length >= 2) return warn('Two photos at most. Remove one first.')
    setBusy(true)
    try {
      const { file: blob } = await compressTo512(f)
      const path = `media/${id}-${Date.now()}.jpg`
      const { error } = await supabase.storage.from('company-assets').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
      if (error) throw error
      up('im', [...d.im, supabase.storage.from('company-assets').getPublicUrl(path).data.publicUrl])
      toastSuccess('Photo added. Tap Save to keep it.')
    } catch (err) { toastError(err, 'Photo did not upload.') } finally { setBusy(false) }
  }
  async function addSize() {
    const r = Number(size.r)
    if (!(r > 0)) return warn('Type a list price above zero')
    const { error } = await supabase.from('media_rates').insert({ media_type_id: id, option_label: size.o.trim(), qty_from: 1, rate: r, min_rate: Math.round(r * 0.9), price_type: PT[d.t] || 'one_time' })
    if (error) return toastError(error, 'Size did not save.')
    toastSuccess(`${size.o.trim() || 'Price'} added at ${inr(r)}. Change quantity prices in Media prices.`); setSize({ o: '', r: '' }); onSaved()
  }
  async function delSize(o) {
    if (!(await confirmDialog({ title: `Remove ${o || 'this price'}?`, message: 'New plans cannot pick it. Plans already made keep their price.', confirmLabel: 'Remove', danger: true }))) return
    const { error } = await supabase.from('media_rates').delete().eq('media_type_id', id).eq('option_label', o)
    if (error) return toastError(error, 'Did not remove.')
    onSaved()
  }
  async function del() {
    const { count, error: e1 } = await supabase.from('quote_cities').select('id', { count: 'exact', head: true }).or(`media_type_id.eq.${id},city_name.eq.${m.n}`)
    if (e1) return toastError(e1, 'Could not check.')
    if (count) return warn(`${m.n} is in ${count} saved quote line${count === 1 ? '' : 's'}. Hide it instead.`)
    if (!(await confirmDialog({ title: `Delete ${m.n}?`, message: 'It and its prices are removed for good.', confirmLabel: 'Delete', danger: true }))) return
    const { error } = await supabase.from('media_types').delete().eq('id', id)
    if (error) return toastError(error, 'Did not delete.')
    toastSuccess(`${m.n} deleted.`); onSaved()
  }

  const ta = (k, t, rows = 2, ph = '') => <F id={`e-${k}`} t={t}><textarea className="in" id={`e-${k}`} rows={rows} placeholder={ph} value={d[k]} onChange={e => up(k, e.target.value)} /></F>
  return <div className="card">
    <div className="shots duo">{d.im.map((k, i) => <div key={k} style={{ position: 'relative' }}><img src={picSrc(k)} alt="" />
      <button type="button" className="ib" style={{ position: 'absolute', top: 6, right: 6 }} aria-label="Remove photo" onClick={() => up('im', d.im.filter((_, j) => j !== i))}><Trash2 {...I} /></button></div>)}
      {d.im.length < 2 && <label className="btn o" style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}><Upload {...I} />Add photo<input type="file" accept="image/*" hidden onChange={photo} disabled={busy} /></label>}</div>
    <div className="g2">
      <F id="e-n" t="Name"><input className="in" id="e-n" value={d.n} onChange={e => up('n', e.target.value)} /></F>
      <F id="e-g" t="Group"><input className="in" id="e-g" list="e-groups" value={d.g} onChange={e => up('g', e.target.value)} /><datalist id="e-groups">{groups.map(g => <option key={g} value={g} />)}</datalist></F>
      <F id="e-u" t="Counted as (one ...)"><input className="in" id="e-u" placeholder="auto, board, van" value={d.u} onChange={e => up('u', e.target.value)} /></F>
      <Num id="e-q0" t="Usual quantity" v={d.q0} on={v => up('q0', v)} />
    </div>
    {pricedType ? <Chips t="Price is for" list={TYPES} v={d.t} on={v => up('t', v)} /> : <div className="nt">Priced as a package / ad money: change it in Media prices.</div>}
    {ta('s', 'Size, material and what is included', 3)}
    {ta('rep', 'Report the client gets', 2)}
    {ta('b', 'Why it works, one point on each line', 3)}
    {ta('p', 'Steps, one on each line (blank = our usual 5 steps)', 3)}
    {ta('w', 'Note in small print', 2)}
    {'each' in plan && <F id="e-ex" t="Name of the one-time charge (amount is in Prices)"><input className="in" id="e-ex" placeholder="printing" value={d.ex} onChange={e => up('ex', e.target.value)} /></F>}
    <span className="lb">Reach a day for one {d.u || 'piece'} (blank = not shown)</span>
    <div className="g2">{['Big city', 'Medium city', 'Small town'].map((t, i) => <Num key={t} id={`e-rc${i}`} t={t} v={d.rc[i]} on={v => up('rc', d.rc.map((x, j) => j === i ? v : x))} />)}</div>
    {pricedType && <>
      <span className="lb">Sizes and starting price</span>
      {sizes.length ? sizes.map(([o, a]) => <div className="kv" key={o || '-'}><span>{o || 'Standard'} · from {inr(a[0].r)}{a.length > 1 ? ` · ${a.length} quantity prices` : ''}</span>
        <button type="button" className="ib" aria-label={`Remove ${o || 'standard'} price`} onClick={() => delSize(o)}><Trash2 {...I} /></button></div>) : <div className="nt">No price yet, so reps cannot add it to a plan.</div>}
      <div className="g2"><F id="e-so" t="New size (blank = standard)"><input className="in" id="e-so" placeholder="9 x 6 ft" value={size.o} onChange={e => setSize({ ...size, o: e.target.value })} /></F>
        <Num id="e-sr" t={`List price ${TYPES.find(x => x[0] === d.t)?.[1].toLowerCase() || ''} (₹)`} v={size.r} on={v => setSize({ ...size, r: v })} /></div>
      <button type="button" className="btn o" onClick={addSize}><Plus {...I} />Add this price</button>
    </>}
    <div className="two" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
      <button type="button" className="btn y" disabled={busy} onClick={save}>Save</button>
      <button type="button" className="btn o" onClick={toggle}>{plan.off ? 'Show in media plan' : 'Hide from new plans'}</button>
      {custom && <button type="button" className="btn o" style={{ color: 'var(--danger)' }} onClick={del}><Trash2 {...I} />Delete</button>}
    </div>
  </div>
}

export default function MediaListSetup() {
  const nav = useNavigate(), { cat, error, reload } = useMediaCat()
  const [pick, setPick] = useState(null), [nu, setNu] = useState(null), [busy, setBusy] = useState(false)
  const list = cat ? MEDIA.filter(m => !m.led && cat.id[m.n]) : []
  useEffect(() => { if (cat && !pick && list.length) setPick(list[0].n) }, [cat])   // eslint-disable-line react-hooks/exhaustive-deps
  const groups = [...new Set(list.map(m => m.g))]

  async function add() {
    const r = Number(nu.r)
    if (!nu.n.trim() || !nu.u.trim() || !(r > 0)) return warn('Type the name, what one is counted as, and a list price')
    if (cat.id[nu.n.trim()] || MEDIA.some(m => m.n.toLowerCase() === nu.n.trim().toLowerCase())) return warn('This media is already in the list')
    setBusy(true)
    const spec = { g: nu.g.trim() || 'Other', im: [], u: nu.u.trim(), t: nu.t, s: '', rep: 'Photos', b: [], p: [], w: '', q0: null, o0: null, rc: null }
    const { data, error: e1 } = await supabase.from('media_types').insert({ name: nu.n.trim(), is_active: false, display_order: 500, default_hsn_sac: '998397', default_cgst_pct: 9, default_sgst_pct: 9, plan: { spec } }).select('id').single()
    if (e1) { setBusy(false); return toastError(e1, 'Media did not save.') }
    const { error: e2 } = await supabase.from('media_rates').insert({ media_type_id: data.id, option_label: '', qty_from: 1, rate: r, min_rate: Math.round(r * 0.9), price_type: PT[nu.t] })
    setBusy(false)
    if (e2) toastError(e2, 'Media saved, but the price did not. Add it below.')
    else toastSuccess(`${nu.n.trim()} added to the media plan. Add photos and details below.`)
    const n = nu.n.trim(); setNu(null); await reload(); setPick(n)
  }

  const m = pick && MEDIA.find(x => x.n === pick)
  return <Page title="Other media list" sub="Media in the media plan: details, photos, sizes, on or off"><div className="mpl">
    <Hd back={() => nav('/a/setup')} label="Back to Set-up"><button type="button" className="btn o" onClick={() => nav('/a/media-plan/prices')}>Prices</button><button type="button" className="btn y" onClick={() => setNu({ ...blank })}><Plus {...I} />New media</button></Hd>
    {error ? <Failed retry={reload} /> : !cat ? <Loading /> : <>
      {nu && <div className="card"><h2>New media</h2>
        <div className="g2">
          <F id="n-n" t="Name"><input className="in" id="n-n" value={nu.n} onChange={e => setNu({ ...nu, n: e.target.value })} placeholder="Auto miking" /></F>
          <F id="n-g" t="Group"><input className="in" id="n-g" list="n-groups" value={nu.g} onChange={e => setNu({ ...nu, g: e.target.value })} /><datalist id="n-groups">{groups.map(g => <option key={g} value={g} />)}</datalist></F>
          <F id="n-u" t="Counted as (one ...)"><input className="in" id="n-u" value={nu.u} onChange={e => setNu({ ...nu, u: e.target.value })} placeholder="auto" /></F>
          <Num id="n-r" t="List price (₹)" v={nu.r} on={v => setNu({ ...nu, r: v })} />
        </div>
        <Chips t="Price is for" list={TYPES} v={nu.t} on={v => setNu({ ...nu, t: v })} />
        <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><button type="button" className="btn y" disabled={busy} onClick={add}>Add media</button><button type="button" className="btn o" onClick={() => setNu(null)}>Cancel</button></div>
      </div>}
      <div className="chips" role="group" aria-label="Media">{list.map(x => <button type="button" key={x.n} className={'chip' + (pick === x.n ? ' on' : '')} aria-pressed={pick === x.n} onClick={() => setPick(x.n)}>{x.n}{x.off ? ' (hidden)' : ''}</button>)}</div>
      {m && cat.id[m.n] && <Editor key={m.n + JSON.stringify(cat.x[m.n]?.spec || {}) + (cat.x[m.n]?.off ? 1 : 0)} m={m} id={cat.id[m.n]} plan={cat.x[m.n] || {}} groups={groups}
        sizes={Object.entries(cat.opt[m.n] || {})} onSaved={async () => { const keep = m.n; await reload(); setPick(p => p === keep ? keep : p) }} />}
      <div className="nt">LED screens are set in City LED rates. Quantity prices and lowest prices: tap Prices.</div>
    </>}
  </div></Page>
}
