// Telecaller one-screen quote form (design: qform in telecaller_minimal.html). Private quotes only.
// Saves through useQuotes.createQuote, so quote number (server trigger), lead -> QuoteSent, client sync
// and the Phase 360 price-approval rule behave exactly as in the old wizards. City rows mirror
// WizardShell.handleSave; other-media lines mirror CreateQuoteOtherMediaV2. Saves a draft and opens
// /tc/quote/:id, where sending already lives. Old wizards untouched (sales still use them).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Loader2, Copy, Pencil, Plus, X, Search } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { useQuotes } from '../../hooks/useQuotes'
import { useCities } from '../../hooks/useCities'
import { calcCampaignTotal, monthsForDays } from '../../utils/quoteDuration'
import { PRICE_FLOOR } from '../../utils/quotePriceGate'
import { istTodayISO } from '../../utils/istDate'
import { pickRate, lineAmount, optionsOf, citiesOf, UNIT_TEXT } from '../../utils/mediaPrice'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import Sheet from '../../components/tc/TcSheet'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const DUR = [[1, 'mo'], [3, 'mo'], [6, 'mo'], [12, 'mo'], [7, 'd'], [15, 'd']]
const durTxt = d => d.u === 'mo' ? `${d.n} month${d.n === 1 ? '' : 's'}` : `${d.n} day${d.n === 1 ? '' : 's'}`
const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')
const months = d => d.u === 'mo' ? d.n : monthsForDays(d.n)
const days = d => d.u === 'd' ? d.n : null
const cityAmt = (c, d) => calcCampaignTotal(c.offered_rate, c.screens, months(d), days(d))
const blankLine = () => ({ m: '', d: '', qty: 1, rate: '', opt: '', city: '', months: 1, days: 1, auto: true })
// Phase 930: a line whose media has a price list gets its rate from the matching row.
const periodTxt = (pt, l) => pt === 'campaign' ? `${l.months} month${Number(l.months) === 1 ? '' : 's'}` : pt === 'per_day' ? `${l.days} day${Number(l.days) === 1 ? '' : 's'}` : pt === 'one_time' ? 'one time' : ''

export default function TcQuoteFormV2() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const profile = useAuthStore(s => s.profile)
  const { createQuote, updateQuote } = useQuotes()
  const editOf = state?.editOf || null, renewOf = state?.renewalOf || null   // Edit / Renew from the quote page
  const { activeCities, fetchCities } = useCities()
  const pre = state?.prefill || {}
  const [who, setWho] = useState({ client_name: pre.client_name || '', client_company: pre.client_company || '', client_phone: pre.client_phone || '',
    client_email: pre.client_email || '', client_gst: '', client_address: pre.client_address || '' })
  const [rev, setRev] = useState('new')
  const [kind, setKind] = useState('led')
  const [dur, setDur] = useState({ n: 1, u: 'mo' })
  const [cities, setCities] = useState([])
  const [lines, setLines] = useState([blankLine()])
  const [media, setMedia] = useState([])
  const [cat, setCat] = useState({})   // media name -> { id, unit, rates[] } (Phase 930 price list)
  const [gst, setGst] = useState(true)
  const [note, setNote] = useState('')
  const [find, setFind] = useState('')
  const [sheet, setSheet] = useState(null)   // 'who' | 'days' | 'bulk' | {city: i}
  const [draft, setDraft] = useState({})
  const [sheetErr, setSheetErr] = useState('')
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState(false)
  const [base, setBase] = useState(null)   // quote being edited / renewed
  const busyRef = useRef(false)   // section 47 latch: one tap = one quote

  useEffect(() => { fetchCities() /* eslint-disable-next-line */ }, [])
  const copiedRef = useRef(false)   // copy once, never over lines the rep already edited
  useEffect(() => { const from = editOf || renewOf || state?.copyFrom; if (from && profile?.id && !copiedRef.current) { copiedRef.current = true; copyLast(from, editOf ? 'edit' : renewOf ? 'renew' : null) } /* eslint-disable-next-line */ }, [profile?.id])
  useEffect(() => {
    Promise.all([
      supabase.from('media_types').select('id, name, unit_word').eq('is_active', true).order('display_order'),
      supabase.from('media_rates').select('*').eq('is_active', true).order('display_order').order('qty_from'),
    ]).then(([m, r]) => {
      const rows = r.data || [], c = {}
      for (const x of m.data || []) { const rs = rows.filter(y => y.media_type_id === x.id); if (rs.length) c[x.name] = { id: x.id, unit: x.unit_word || 'piece', rates: rs } }
      setCat(c)
      setMedia([...Object.keys(c), ...(m.data || []).map(x => x.name).filter(n => !c[n])])   // priced media first
    })
  }, [])
  // Copy / edit: once the price list is in, a saved priced line gets its size + city back and keeps only its area text.
  useEffect(() => {
    if (!Object.keys(cat).length || !lines.some(l => l._rid)) return
    setLines(ls => ls.map(l => {
      if (!l._rid) return l
      const { _rid, ...rest } = l
      const r = cat[l.m]?.rates.find(y => y.id === _rid)
      if (!r) return { ...rest, auto: false }
      const area = (l.d || '').split(' · ').filter(p => p !== r.option_label && p !== r.city && p !== periodTxt(r.price_type, l)).join(' · ')
      return { ...rest, opt: r.option_label || '', city: r.city || '', d: area }
    }))
  }, [cat, lines])
  // Row a priced line uses now (null for typed lines or a combination with no price row).
  const rowOf = l => cat[l.m] ? pickRate(cat[l.m].rates, { option: l.opt, city: l.city, qty: l.qty }) : null
  const amtOf = l => { const r = rowOf(l); return r ? lineAmount({ qty: l.qty, rate: l.rate, priceType: r.price_type, months: l.months, days: l.days }) : (Number(l.qty) || 0) * (Number(l.rate) || 0) }
  const lowOf = () => false   // shortcut: lowest-rate approval for other media comes in the next step (DB gate first)

  const sub = kind === 'led' ? cities.reduce((s, c) => s + cityAmt(c, dur), 0)
    : lines.reduce((s, x) => s + amtOf(x), 0)
  const gstAmt = gst ? Math.round(sub * 0.18) : 0
  const held = kind === 'led' ? cities.some(c => Number(c.offered_rate) < PRICE_FLOOR) : lines.some(lowOf)
  const picked = new Set(cities.map(c => c.city.id))
  const left = useMemo(() => activeCities.filter(c => !picked.has(c.id) && (!find || c.name.toLowerCase().includes(find.toLowerCase()))),
    [activeCities, cities, find])   // eslint-disable-line react-hooks/exhaustive-deps

  function addCity(city) {
    setCities(cs => [...cs, { city, screens: city.screens || 1, listed_rate: city.monthly_rate || 0, offered_rate: city.offer_rate || 0,
      slot_seconds: 10, slots_per_day: 100 }])
    setFind('')
  }
  const close = () => { setSheet(null); setSheetErr('') }
  const openSheet = (s, d = {}) => { setDraft(d); setSheetErr(''); setSheet(s) }
  // A priced line follows its price row until the rep types a rate (auto false).
  const setLine = (i, p) => setLines(ls => ls.map((x, j) => {
    if (j !== i) return x
    let n = { ...x, ...p }
    if (p.m !== undefined && p.m !== x.m) {
      const c = cat[p.m], opts = c ? optionsOf(c.rates) : []
      n = { ...n, opt: opts[0] || '', city: c ? (citiesOf(c.rates, opts[0] || '')[0] || '') : '', auto: true }
    }
    if (p.opt !== undefined && cat[n.m]) n.city = citiesOf(cat[n.m].rates, n.opt).includes(n.city) ? n.city : (citiesOf(cat[n.m].rates, n.opt)[0] || '')
    if (p.rate !== undefined) n.auto = false
    if (n.auto && cat[n.m]) { const r = pickRate(cat[n.m].rates, { option: n.opt, city: n.city, qty: n.qty }); n.rate = r ? r.rate : '' }
    return n
  }))

  // fromId: copy that quote (Copy on the quote page, sales trial); none: the rep's last quote.
  // mode 'edit' / 'renew' (WizardShell edit/renewal): also loads the client, note and type.
  async function copyLast(fromId, mode = null) {
    if (copying || !profile?.id) return
    setCopying(true)
    try {
      let q = supabase.from('quotes').select(mode ? '*, quote_cities(*)' : 'media_type, gst_rate, quote_cities(*)')
      q = fromId ? q.eq('id', fromId) : q.eq('created_by', profile.id).neq('status', 'lost').eq('segment', 'PRIVATE').order('created_at', { ascending: false }).limit(1)
      const { data, error } = await q.maybeSingle()
      if (error) throw error
      const rows = data?.quote_cities || []
      if (mode && !data) { toastError(null, 'Could not open the quote. It may not be yours.'); return }
      if (mode && data) {
        setBase(data)
        setWho({ client_name: data.client_name || '', client_company: data.client_company || '', client_phone: data.client_phone || '',
          client_email: data.client_email || '', client_gst: data.client_gst || '', client_address: data.client_address || '' })
        setNote(data.client_notes || '')
        setRev(mode === 'renew' ? 'renewal' : (data.revenue_type || 'new'))
      }
      if (!rows.length) { if (!mode) toastError(null, 'No earlier quote to copy.'); return }
      if (data.media_type === 'OTHER_MEDIA') {
        setKind('other')
        setLines(rows.map(r => {
          const base = { ...blankLine(), m: r.city_name || '', d: r.description || '', qty: r.qty || 1, rate: r.unit_rate || r.offered_rate || '', auto: false }
          if (!r.media_rate_id) return base
          // priced line: description was saved as "option · city · area · period"; keep only the area part
          return { ...base, months: r.duration_months || 1, days: r.duration_days || 1, auto: Number(r.unit_rate) === Number(r.listed_rate), _rid: r.media_rate_id }
        }))
      } else {
        setKind('led')
        const r0 = rows[0]
        setDur(r0.duration_days ? { n: r0.duration_days, u: 'd' } : { n: r0.duration_months || 1, u: 'mo' })
        setCities(rows.map(r => ({ city: { id: r.city_id, name: r.city_name, grade: r.grade, impressions_month: r.impressions_month, impressions_day: r.impressions_day },
          screens: r.screens || 1, listed_rate: Number(r.listed_rate) || 0, offered_rate: Number(r.offered_rate || r.listed_rate) || 0,
          slot_seconds: Number(r.slot_seconds) || 10, slots_per_day: Number(r.slots_per_day) || 100,
          ...(mode === 'edit' ? { override_reason: r.override_reason || null, slots_override_reason: r.slots_override_reason || null } : {}) })))
      }
      if (data.gst_rate !== null && data.gst_rate !== undefined) setGst(Number(data.gst_rate) > 0)
      if (!mode) toastSuccess(fromId ? 'Copied. Check the prices, then save.' : 'Copied from your last quote. Check the prices.')
    } catch (e) { toastError(e, mode ? 'Could not open the quote.' : 'Could not copy the last quote.') }
    finally { setCopying(false) }
  }

  function saveCity(i) {
    const n = k => Number(draft[k])
    if (![n('screens'), n('slots_per_day'), n('slot_seconds')].every(Number.isInteger)) { setSheetErr('Screens, ad length and ads a day must be whole numbers.'); return }
    if (!(n('screens') >= 1 && n('offered_rate') >= 1 && n('slots_per_day') >= 1)) { setSheetErr('Screens, price and ads a day must be 1 or more.'); return }
    if (!(n('slot_seconds') >= 1 && n('slot_seconds') <= 300)) { setSheetErr('Ad length must be 1 to 300 seconds.'); return }
    setCities(cs => cs.map((c, j) => j === i ? { ...c, screens: n('screens'), offered_rate: n('offered_rate'), slot_seconds: n('slot_seconds'), slots_per_day: n('slots_per_day') } : c))
    close()
  }
  function saveBulk() {
    const v = k => draft[k] === '' || draft[k] === undefined ? null : Number(draft[k])
    const rate = v('rate'), sec = v('sec'), spd = v('spd')
    if ([sec, spd].some(x => x !== null && !Number.isInteger(x))) { setSheetErr('Ad length and ads a day must be whole numbers.'); return }
    if ([rate, spd].some(x => x !== null && !(x >= 1)) || (sec !== null && !(sec >= 1 && sec <= 300))) { setSheetErr('Use numbers of 1 or more (ad length up to 300).'); return }
    setCities(cs => cs.map(c => ({ ...c, ...(rate ? { offered_rate: rate } : {}), ...(sec ? { slot_seconds: sec } : {}), ...(spd ? { slots_per_day: spd } : {}) })))
    close()
  }
  function saveDays() {
    const n = Number(draft.n)
    if (!(Number.isInteger(n) && n >= 1 && n <= 365)) { setSheetErr('Type whole days from 1 to 365.'); return }
    setDur({ n, u: 'd' }); close()
  }
  function saveWho() {
    if (!draft.client_name?.trim()) { setSheetErr('Add the contact name.'); return }
    if ((draft.client_phone || '').replace(/\D/g, '').length < 10) { setSheetErr('Phone must have 10 digits.'); return }
    setWho(draft); close()
  }

  async function save() {
    if (busyRef.current) return
    if (!who.client_name.trim() || (who.client_phone || '').replace(/\D/g, '').length < 10) { toastError(null, 'Add the client name and a 10-digit phone (tap Edit).'); return }
    if (kind === 'led' && !cities.length) { toastError(null, 'Add at least one city.'); return }
    if (kind === 'other' && lines.some(x => !Number.isInteger(Number(x.qty)))) { toastError(null, 'Quantity must be a whole number.'); return }
    if (kind === 'other' && lines.some(x => !x.m.trim() || (!cat[x.m] && !x.d.trim()) || !(Number(x.qty) > 0) || !(Number(x.rate) > 0))) {
      toastError(null, 'Fill media, what, quantity and rate on every line, or remove the line.'); return
    }
    if (kind === 'other' && lines.some(x => cat[x.m] && !rowOf(x))) { toastError(null, 'One line has a size or city with no price. Pick another, or type it as a separate line.'); return }
    if (kind === 'other' && lines.some(x => { const r = rowOf(x); return r && ((r.price_type === 'campaign' && !(Number.isInteger(Number(x.months)) && x.months >= 1 && x.months <= 36))
      || (r.price_type === 'per_day' && !(Number.isInteger(Number(x.days)) && x.days >= 1 && x.days <= 365))) })) { toastError(null, 'Months must be 1 to 36 and days 1 to 365, whole numbers.'); return }
    busyRef.current = true; setBusy(true)
    try {
      const head = { ...Object.fromEntries(Object.entries(who).map(([k, v]) => [k, (v || '').trim() || null])), client_notes: note.trim() || null,
        revenue_type: rev, status: 'draft', subtotal: sub, gst_rate: gst ? 0.18 : 0, gst_amount: gstAmt, total_amount: sub + gstAmt,
        segment: 'PRIVATE', lead_id: pre.lead_id || null }   // renewal: no lead, as WizardShell (createQuote would move a Won lead back to QuoteSent)
      const rows = kind === 'led'
        ? cities.map(c => ({ city_id: c.city.id, city_name: c.city.name, screens: c.screens, grade: c.city.grade, listed_rate: c.listed_rate,
            offered_rate: c.offered_rate, override_reason: c.override_reason || null, campaign_total: cityAmt(c, dur), duration_months: months(dur), duration_days: days(dur),
            impressions_month: Number(c.city.impressions_month) || 0, impressions_day: Number(c.city.impressions_day) || 0,
            slot_seconds: Number(c.slot_seconds) || 10, slots_per_day: Number(c.slots_per_day) || 100, slots_override_reason: c.slots_override_reason || null }))
        : lines.map(l => { const amt = amtOf(l), r = rowOf(l)
            // ad length / ads a day are LED fields: left to their defaults (the table refuses 0)
            const base = { ref_kind: 'FREE_TEXT', city_id: null, city_name: l.m.trim(), qty: Number(l.qty) || 1, unit_rate: Number(l.rate) || 0,
              amount: amt, screens: 0, grade: null, offered_rate: Number(l.rate) || 0, campaign_total: amt, duration_months: 1 }
            if (!r) return { ...base, description: l.d.trim(), listed_rate: Number(l.rate) || 0 }
            return { ...base, description: [r.option_label, r.city, l.d.trim(), periodTxt(r.price_type, l)].filter(Boolean).join(' · '),
              listed_rate: Number(r.rate), media_type_id: r.media_type_id, media_rate_id: r.id, price_type: r.price_type,
              duration_months: r.price_type === 'campaign' ? Number(l.months) : 1, duration_days: r.price_type === 'per_day' ? Number(l.days) : null } })
      const payload = kind === 'led' ? { ...head, duration_months: months(dur), media_type: 'LED_OTHER' }
        : { ...head, duration_months: 1, media_type: 'OTHER_MEDIA', ...(editOf ? {} : { proposal_date: istTodayISO() }) }   // edit keeps the original date
      if (editOf) {
        if (!base || copying) { toastError(null, 'The quote is still loading. Try again.'); return }
        // WizardShell edit order: content first with the status and owner unchanged, then replace the lines.
        const { status: _s, lead_id: _l, ...content } = payload
        const { error: uErr } = await updateQuote(editOf, content)
        if (uErr) { toastError(uErr, 'Could not save the quote.'); return }
        const { error: dErr } = await supabase.from('quote_cities').delete().eq('quote_id', editOf)
        if (dErr) { toastError(dErr, 'Quote saved, but the old lines could not be replaced.'); return }
        const { error: iErr } = await supabase.from('quote_cities').insert(rows.map(x => ({ ...x, quote_id: editOf })))
        if (iErr) { toastError(iErr, 'Quote saved, but the lines did not save. Open Edit again.'); return }
        toastSuccess(held ? (kind === 'led' ? `Saved. A price is below ₹${PRICE_FLOOR} a screen, so admin must approve before you can send it.` : 'Saved. A rate is below the lowest rate, so admin must approve before you can send it.') : 'Changes saved.')
        navigate(`/tc/quote/${editOf}`, { replace: true }); return
      }
      const { data, error } = await createQuote(payload, rows)
      if (error) { toastError(error, 'Could not save the quote.'); return }
      toastSuccess(held ? (kind === 'led' ? `Saved. A price is below ₹${PRICE_FLOOR} a screen, so admin must approve before you can send it.` : 'Saved. A rate is below the lowest rate, so admin must approve before you can send it.') : `Quote ${data?.quote_number || ''} saved as draft.`.replace('  ', ' '))
      navigate(`/tc/quote/${data.id}`, { replace: true })
    } finally { busyRef.current = false; setBusy(false) }
  }

  const city = typeof sheet === 'object' && sheet ? cities[sheet.city] : null
  const num = (k, label, extra = {}) => (
    <div><label className="fl" htmlFor={`qf-${k}`}>{label}</label>
      <input id={`qf-${k}`} className="tin" type="number" inputMode="numeric" min="1" value={draft[k] ?? ''} onChange={e => setDraft(x => ({ ...x, [k]: e.target.value }))} {...extra} /></div>)

  return (
    <div className="tcn tcq">
      <TcBar title={editOf ? `Edit ${base?.quote_number || 'quote'}` : renewOf ? 'Renewal quote' : 'New quote'} sub={who.client_company || who.client_name || 'Private client'} back={['/tc/quotes', 'Back to Quotes']} backToHistory />
      {!editOf && !renewOf && <button type="button" className="linkbtn" disabled={copying} onClick={() => copyLast()}>
        {copying ? <Loader2 size={14} strokeWidth={1.6} className="spin" /> : <Copy size={14} strokeWidth={1.6} />}Copy from your last quote</button>}

      <div className="sh"><b>1 · Who</b></div>
      <div className="list"><div className="row">
        <div className="tx"><b>{who.client_company || who.client_name || 'No client yet'}</b>
          <span>{[who.client_name, who.client_phone, who.client_gst && `GST ${who.client_gst}`].filter(Boolean).join(' · ') || 'Add the client details'}</span></div>
        <button type="button" className="add" onClick={() => openSheet('who', { ...who })}><Pencil size={14} strokeWidth={1.6} />Edit</button>
      </div></div>
      <div className="seg" role="group" aria-label="New client or renewal" style={{ marginTop: 10 }}>
        {[['new', 'New client'], ['renewal', 'Renewal']].map(([v, t]) => <button key={v} type="button" className={rev === v ? 'on' : ''} aria-pressed={rev === v} onClick={() => setRev(v)}>{t}</button>)}
      </div>

      <div className="sh"><b>2 · What</b></div>
      <div className="seg" role="group" aria-label="Kind of media">
        {[['led', 'LED screens'], ['other', 'Other media']].map(([v, t]) => <button key={v} type="button" className={kind === v ? 'on' : ''} aria-pressed={kind === v} onClick={() => setKind(v)}>{t}</button>)}
      </div>

      {kind === 'led' ? <>
        <span className="fl">How long</span>
        <div className="chips" style={{ flexWrap: 'wrap' }}>
          {DUR.map(([n, u]) => { const on = dur.n === n && dur.u === u
            return <button key={n + u} type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={() => setDur({ n, u })}>{durTxt({ n, u })}</button> })}
          {DUR.some(([n, u]) => dur.n === n && dur.u === u)
            ? <button type="button" className="chip" onClick={() => openSheet('days', { n: '' })}><Plus size={14} strokeWidth={1.6} />Other days</button>
            : <button type="button" className="chip on" aria-pressed="true" onClick={() => openSheet('days', { n: dur.u === 'd' ? dur.n : '' })}>{durTxt(dur)}<Pencil size={14} strokeWidth={1.6} /></button>}
        </div>
        <span className="fl">Cities {cities.length > 0 && <span style={{ color: 'var(--tcn-muted)' }}>· tap a city to change screens or price</span>}</span>
        {cities.length > 0 && <div className="list" style={{ marginBottom: 8 }}>{cities.map((c, i) => (
          <button key={c.city.id} type="button" className="row tap" style={{ width: '100%', textAlign: 'left' }}
            onClick={() => openSheet({ city: i }, { screens: c.screens, offered_rate: c.offered_rate, slot_seconds: c.slot_seconds, slots_per_day: c.slots_per_day })}>
            <div className="tx"><b>{c.city.name}</b><span>{c.screens} screens × ₹{inr(c.offered_rate)} × {durTxt(dur)} · {c.slot_seconds} sec, {c.slots_per_day} a day
              {Number(c.offered_rate) < PRICE_FLOOR && <span style={{ color: 'var(--v2-amber)' }}> · needs approval</span>}</span></div>
            <b className="num">₹{inr(cityAmt(c, dur))}</b>
          </button>))}</div>}
        {cities.length > 1 && <button type="button" className="sec" style={{ width: '100%', marginBottom: 10 }} onClick={() => openSheet('bulk', {})}><Pencil size={14} strokeWidth={1.6} />Change price for all cities</button>}
        {activeCities.length > 12 && <div className="search" style={{ marginBottom: 8 }}><Search size={16} strokeWidth={1.6} />
          <input value={find} onChange={e => setFind(e.target.value)} placeholder="Find a city" aria-label="Find a city" /></div>}
        <div className="chips" style={{ flexWrap: 'wrap' }}>
          {left.slice(0, 40).map(c => <button key={c.id} type="button" className="chip" aria-label={`Add ${c.name}`} onClick={() => addCity(c)}><Plus size={14} strokeWidth={1.6} />{c.name}</button>)}
          {!activeCities.length && <span className="fl">Loading cities…</span>}
        </div>
      </> : <>
        <div className="list" style={{ marginBottom: 8 }}>{lines.map((x, i) => { const c = cat[x.m], r = c ? rowOf(x) : null, opts = c ? optionsOf(c.rates) : [], cts = c ? citiesOf(c.rates, x.opt) : []
          return (
          <div key={i} className="row" style={{ display: 'block' }}>
            <div style={{ display: 'flex', gap: 8 }}>
              <select className="tin" style={{ flex: 1 }} aria-label={`Media, line ${i + 1}`} value={x.m} onChange={e => setLine(i, { m: e.target.value })}>
                <option value="">Pick the media</option>{(x.m && !media.includes(x.m) ? [x.m, ...media] : media).map(m => <option key={m} value={m}>{m}{cat[m] ? '' : ' (type the price)'}</option>)}</select>
              {lines.length > 1 && <button type="button" className="add" style={{ minHeight: 50 }} aria-label={`Remove line ${i + 1}`} onClick={() => setLines(ls => ls.filter((_, j) => j !== i))}><X size={16} strokeWidth={1.6} /></button>}
            </div>
            {c ? <>
              {(opts.length > 1 || opts[0]) && <div className="chips" style={{ flexWrap: 'wrap', marginTop: 8 }}>{opts.map(o => <button key={o} type="button" className={`chip${x.opt === o ? ' on' : ''}`} aria-pressed={x.opt === o} onClick={() => setLine(i, { opt: o })}>{o || 'Standard'}</button>)}</div>}
              {cts.length > 0 && <div className="chips" style={{ flexWrap: 'wrap' }}>{cts.map(o => <button key={o} type="button" className={`chip${x.city === o ? ' on' : ''}`} aria-pressed={x.city === o} onClick={() => setLine(i, { city: o })}>{o}</button>)}</div>}
              <div style={{ display: 'flex', gap: 8 }}>
                <div style={{ flex: 1 }}><label className="fl" htmlFor={`ql-q${i}`}>{r?.price_type === 'per_second' ? 'Seconds' : `How many (${c.unit})`}</label>
                  <input id={`ql-q${i}`} className="tin" type="number" inputMode="numeric" min="1" value={x.qty} onChange={e => setLine(i, { qty: e.target.value })} /></div>
                {r?.price_type === 'campaign' && <div style={{ flex: 1 }}><label className="fl" htmlFor={`ql-m${i}`}>Months</label>
                  <input id={`ql-m${i}`} className="tin" type="number" inputMode="numeric" min="1" value={x.months} onChange={e => setLine(i, { months: e.target.value })} /></div>}
                {r?.price_type === 'per_day' && <div style={{ flex: 1 }}><label className="fl" htmlFor={`ql-d${i}`}>Days</label>
                  <input id={`ql-d${i}`} className="tin" type="number" inputMode="numeric" min="1" value={x.days} onChange={e => setLine(i, { days: e.target.value })} /></div>}
                <div style={{ flex: 1 }}><label className="fl" htmlFor={`ql-r${i}`}>Rate ₹ {r ? UNIT_TEXT[r.price_type] : ''}</label>
                  <input id={`ql-r${i}`} className="tin" type="number" inputMode="numeric" min="1" value={x.rate} onChange={e => setLine(i, { rate: e.target.value })} /></div>
              </div>
              <input className="tin" placeholder="Area / place (optional)" aria-label={`Area, line ${i + 1}`} value={x.d} onChange={e => setLine(i, { d: e.target.value })} />
              <p className="tcl-sub" style={{ margin: '6px 0 0', color: lowOf(x) ? 'var(--v2-amber)' : undefined }}>
                {!r ? 'No price for this size or city. Pick another.'
                  : lowOf(x) ? `Below the lowest rate ₹${inr(r.min_rate)}: admin must approve.`
                  : `Price list: ₹${inr(r.rate)} ${UNIT_TEXT[r.price_type]} for ${r.qty_to ? `${r.qty_from} to ${r.qty_to - 1}` : `${r.qty_from} or more`}`}
                {r && <b className="num" style={{ float: 'right' }}>₹{inr(amtOf(x))}</b>}</p>
            </> : <>
              <input className="tin" placeholder="What exactly: paper, size, place, dates" aria-label={`Description, line ${i + 1}`} value={x.d} onChange={e => setLine(i, { d: e.target.value })} />
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="tin" type="number" inputMode="numeric" min="1" placeholder="Quantity" aria-label={`Quantity, line ${i + 1}`} value={x.qty} onChange={e => setLine(i, { qty: e.target.value })} />
                <input className="tin" type="number" inputMode="numeric" min="1" placeholder="Rate ₹" aria-label={`Rate in rupees, line ${i + 1}`} value={x.rate} onChange={e => setLine(i, { rate: e.target.value })} />
              </div>
            </>}
          </div>) })}</div>
        <button type="button" className="sec" style={{ width: '100%', marginBottom: 10 }} onClick={() => setLines(ls => [...ls, blankLine()])}><Plus size={14} strokeWidth={1.6} />Add a line</button>
      </>}

      <button type="button" className="row tap list" role="switch" aria-checked={gst} style={{ width: '100%', textAlign: 'left', margin: '6px 0 10px' }} onClick={() => setGst(g => !g)}>
        <b style={{ flex: 1 }}>Add GST 18%</b><span className={`switch${gst ? ' on' : ''}`} aria-hidden="true" /></button>
      <label className="fl" htmlFor="qf-note">Note on the quote <span style={{ color: 'var(--tcn-muted)' }}>· optional</span></label>
      <input id="qf-note" className="tin" placeholder="Special terms, e.g. campaign starts 1 January" value={note} onChange={e => setNote(e.target.value)} />

      <div className="sh"><b>3 · Save</b></div>
      <div className="panel">
        <div className="kv"><span>Before GST</span><b className="num">₹{inr(sub)}</b></div>
        {gst && <div className="kv"><span>GST 18%</span><b className="num">₹{inr(gstAmt)}</b></div>}
        <div className="kv total"><span>Total</span><b className="num">₹{inr(sub + gstAmt)}</b></div>
      </div>
      {held && <p className="tcl-sub" style={{ color: 'var(--v2-amber)', margin: '0 0 10px' }}>{kind === 'led' ? `A price is below ₹${PRICE_FLOOR} a screen.` : 'A rate is below the lowest rate in the price list.'} Admin must approve it before you can send the quote.</p>}
      <button type="button" className="cta" disabled={busy} onClick={save}>
        {busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : held ? 'Save and ask for approval' : 'Save and preview'}</button>

      <Sheet open={sheet === 'who'} onClose={close} title="Client details">
        <div className="tcn tcl-sheet">
          {[['client_company', 'Company', 'text'], ['client_name', 'Contact name', 'text'], ['client_phone', 'Phone', 'tel'], ['client_email', 'Email', 'email'],
            ['client_gst', 'GST number', 'text'], ['client_address', 'Address', 'text']].map(([k, l, t]) => (
            <div key={k}><label className="fl" htmlFor={`qw-${k}`}>{l}</label>
              <input id={`qw-${k}`} className="tin" type={t} inputMode={t === 'tel' ? 'tel' : undefined} value={draft[k] || ''} onChange={e => setDraft(x => ({ ...x, [k]: e.target.value }))} /></div>))}
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" onClick={saveWho}>Save</button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'days'} onClose={close} title="How many days?">
        <div className="tcn tcl-sheet">
          {num('n', 'Days, 1 to 365', { max: 365, placeholder: 'e.g. 45' })}
          <p className="tcl-sub">Price is worked out per day: the monthly price ÷ 30 × days.</p>
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" onClick={saveDays}>Use these days</button>
        </div>
      </Sheet>
      <Sheet open={sheet === 'bulk'} onClose={close} title={`Change all ${cities.length} cities`}>
        <div className="tcn tcl-sheet">
          <p className="tcl-sub">Leave a box empty to keep each city as it is.</p>
          {num('rate', 'Price a screen a month (₹)', { placeholder: 'No change' })}
          {num('sec', 'Ad length (seconds)', { max: 300, placeholder: 'No change' })}
          {num('spd', 'Ads a day on each screen', { placeholder: 'No change' })}
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" onClick={saveBulk}>Apply to all cities</button>
        </div>
      </Sheet>
      <Sheet open={!!city} onClose={close} title={city?.city.name || ''}>
        {city && <div className="tcn tcl-sheet">
          <p className="tcl-sub">List price ₹{inr(city.listed_rate)} a screen a month</p>
          {num('screens', 'Screens')}
          {num('offered_rate', 'Price a screen a month (₹)')}
          {Number(draft.offered_rate) < PRICE_FLOOR && <p className="tcl-sub" style={{ color: 'var(--v2-amber)' }}>Below ₹{PRICE_FLOOR} a screen: admin must approve before you can send the quote.</p>}
          <div><span className="fl">Ad length</span><div className="chips" style={{ flexWrap: 'wrap' }}>
            {[10, 15, 20, 30].map(s => <button key={s} type="button" className={`chip${Number(draft.slot_seconds) === s ? ' on' : ''}`} aria-pressed={Number(draft.slot_seconds) === s} onClick={() => setDraft(x => ({ ...x, slot_seconds: s }))}>{s} sec</button>)}
          </div></div>
          {num('slot_seconds', 'Other length (seconds)', { max: 300 })}
          {num('slots_per_day', 'Ads a day on each screen')}
          <p className="tcl-sub">Ad length and ads a day are printed on the quote. They do not change the price.</p>
          {sheetErr && <p className="tcl-err" role="alert">{sheetErr}</p>}
          <button type="button" className="cta" onClick={() => saveCity(sheet.city)}>Save</button>
          <button type="button" className="linkbtn" style={{ color: 'var(--v2-rose)' }} onClick={() => { setCities(cs => cs.filter((_, j) => j !== sheet.city)); close() }}>Remove {city.city.name}</button>
        </div>}
      </Sheet>
    </div>
  )
}
