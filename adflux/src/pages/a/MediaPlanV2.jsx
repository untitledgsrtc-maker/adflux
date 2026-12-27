// Media plan (design _design_reference/media_plan_click.html, final 28 Dec 2026). Owner's login only for now.
// A plan is a normal Other Media quote: same number, client, lead, PDF, WhatsApp and payments. Its lines carry `plan`.
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Download, ExternalLink, FileText, Loader2, Plus, Save, Send, Tag, UserRound } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useQuotes } from '../../hooks/useQuotes'
import { useMediaCat } from '../../hooks/useMediaCat'
import { istTodayISO } from '../../utils/istDate'
import { cleanPhone } from '../../utils/phone'
import { MEDIA, amount, fromText, inr, isPlan, lowText, med, monthAt, newLine, period, planOf, plu, qtyText, rateText, span, subText, toRow, totals } from '../../utils/mediaPlan'
import { downloadQuotePDFHtml, fetchCompanyForQuote } from '../../components/quotes/QuotePDFHtml'
import { planPages } from '../../components/quotes/PlanPDF'
import { shareQuoteViaWhatsApp } from '../../utils/shareQuoteWhatsApp'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import MediaPlanForm from './MediaPlanForm'
import { Failed, Loading, Page } from './adminUi'
import { F, Hd, I, MONTHS, Pic, Sel } from './planUi'

const warn = t => pushToast(t, 'warning')
const ST = { draft: ['Draft', ''], sent: ['Sent', 'tb'], negotiating: ['Talking', 'ta'], won: ['Won', 'tg'], lost: ['Lost', 'tr'] }
const Tg = ({ s }) => <span className={'tag ' + (ST[s]?.[1] || '')}>{ST[s]?.[0] || s}</span>

export function MediaPlanList() {
  const nav = useNavigate(), [d, setD] = useState({ rows: null, error: null })
  const load = async () => {
    setD({ rows: null, error: null })
    const { data, error } = await supabase.from('quotes').select('id, quote_number, client_name, client_company, client_phone, status, total_amount, duration_months, gst_rate, quote_cities(plan)')
      .eq('media_type', 'OTHER_MEDIA').order('created_at', { ascending: false }).limit(200)
    setD({ rows: (data || []).filter(q => isPlan(q.quote_cities) || (!q.quote_cities.length && draftOf(q.id))), error })
  }
  useEffect(() => { load() }, [])
  return <Page title="Media plans" sub="Only you see this page"><div className="mpl">
    <div className="mp-hd"><span className="sp" /><button type="button" className="btn o" onClick={() => nav('/a/media-plan/prices')}><Tag {...I} />Media prices</button><button type="button" className="btn y" onClick={() => nav('/a/media-plan/new')}><Plus {...I} />New media plan</button></div>
    {d.error ? <Failed retry={load} /> : !d.rows ? <Loading /> : !d.rows.length ? <div className="card empty">No media plan yet. Tap New media plan to make the first one.</div>
      : <div className="card">{d.rows.map(q => { const p = q.quote_cities.length ? planOf(q, q.quote_cities) : draftOf(q.id); return <button type="button" className="mrow" key={q.id} onClick={() => nav(`/a/media-plan/${q.id}`)}>
        <span className="tx"><b>{p.cl || 'New client'}</b><span>{q.quote_number} · {p.lines.length} media · {span(p.st, p.mo, true)}</span></span><Tg s={q.status} /><span className="am num">{inr(q.total_amount)}</span></button> })}</div>}
  </div></Page>
}

function Client({ p, set, locked, saved }) {
  const [hand, setHand] = useState(false), [q, setQ] = useState(''), [hits, setHits] = useState(null)
  const t = q.replace(/[,()%*\\"]/g, ' ').trim()
  useEffect(() => {
    if (t.length < 2) { setHits(null); return }
    let live = true
    const id = setTimeout(async () => {
      const dg = cleanPhone(t), { data, error } = await supabase.from('leads').select('id, name, company, phone, city, stage').eq('segment', 'PRIVATE')
        .or([`name.ilike.%${t}%`, `company.ilike.%${t}%`, dg.length > 3 && `phone.ilike.%${dg}%`].filter(Boolean).join(',')).order('created_at', { ascending: false }).limit(4)
      if (!live) return
      if (error) toastError(error, 'Could not search the leads.')
      setHits(data || [])
    }, 300)
    return () => { live = false; clearTimeout(id) }
  }, [t])
  // A Won lead stays Won: the plan takes the client details but not the lead (same as a renewal quote).
  const pick = h => { set({ cl: h.company || h.name || '', person: h.company ? h.name || '' : '', ph: h.phone || '', place: h.city || '', lead_id: h.stage === 'Won' ? null : h.id }); setQ(''); setHand(false) }
  if (p.cl && !hand) return <div className="mrow flat"><span className="tx"><b>{p.cl}</b><span>{[p.person, p.ph, p.place].filter(Boolean).join(' · ') || 'No mobile yet'}</span></span>{!locked && <button type="button" className="btn o sm" onClick={() => { setHand(true) }}>Change</button>}</div>
  // A saved plan keeps its lead: the lead already points to this quote.
  if (hand || saved) return <><div className="g3">{[['cl', 'Client'], ['ph', 'Mobile'], ['place', 'City']].map(([k, l]) => <F key={k} id={`c-${k}`} t={l}><input className="in" id={`c-${k}`} inputMode={k === 'ph' ? 'tel' : undefined} value={p[k]} onChange={e => set({ [k]: e.target.value })} /></F>)}</div>
    <div className="chips">{!saved && <button type="button" className="chip" onClick={() => { set({ cl: '', person: '', ph: '', place: '', lead_id: null }); setHand(false) }}><UserRound {...I} />Pick from my leads</button>}{p.cl && <button type="button" className="chip" onClick={() => setHand(false)}>Done</button>}</div></>
  return <><F id="c-find" t="Pick the lead"><input className="in" id="c-find" value={q} placeholder="Search name or mobile" autoComplete="off" onChange={e => setQ(e.target.value)} /></F>
    {hits?.map(h => <button type="button" className="mrow" key={h.id} onClick={() => pick(h)}><span className="tx"><b>{h.company || h.name}</b><span>{[h.company && h.name, h.phone, h.city, h.stage].filter(Boolean).join(' · ')}</span></span></button>)}
    {hits && !hits.length && <div className="mu pad">No lead with that name or number.</div>}
    <div className="chips"><button type="button" className="chip" onClick={() => { set({ cl: '' }); setHand(true) }}><Plus {...I} />New client</button></div></>
}

function AddMedia({ cat, back, pick }) {
  const [q, setQ] = useState(''), L = MEDIA.filter(m => (m.led ? Object.keys(cat.led).length : cat.x[m.n]) && m.n.toLowerCase().includes(q.trim().toLowerCase()))
  return <><Hd back={back} label="Back to the plan" /><div className="f"><input className="in" value={q} placeholder="Search media" aria-label="Search media" onChange={e => setQ(e.target.value)} /></div>
    <div className="cat">{L.map(m => <button type="button" className="mc" key={m.n} onClick={() => pick(m.n)}><Pic m={m} c="p" /><span className="b"><b>{m.n}</b><span>{fromText(m.n, cat)}</span></span></button>)}</div>
    {!L.length && <div className="card empty">No media with that name.</div>}</>
}

function Preview({ quote, rows, back, save, busy }) {
  const box = useRef(null), [pages, setPages] = useState(null), [err, setErr] = useState(''), [k, setK] = useState(1), [n, setN] = useState(0)
  useEffect(() => {
    let live = true
    setErr(''); setPages(null)
    fetchCompanyForQuote(quote).then(c => planPages(quote, rows, c)).then(x => live && setPages(x)).catch(e => live && setErr(e?.message || 'Could not make the PDF.'))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- made once when the page opens; the plan cannot change here
  }, [n])
  useEffect(() => {
    const ro = new ResizeObserver(() => box.current && setK(Math.min(1, box.current.clientWidth / 1123)))
    ro.observe(box.current)
    return () => ro.disconnect()
  }, [])
  return <><Hd back={back} label="Back to the plan"><button type="button" className="btn y" disabled={!!busy || !pages} onClick={save}>{busy ? <Loader2 {...I} className="spin" /> : <Download {...I} />}Save PDF</button></Hd>
    <div ref={box} className="pw">{err ? <div className="ban bad" role="alert"><span>{err}</span><button type="button" className="btn o sm" onClick={() => setN(n + 1)}>Try again</button></div>
      : !pages ? <Loading /> : pages.map((x, i) => <div key={i} className="pgw" style={{ width: 1123 * k, height: 794 * k }}><div style={{ transform: `scale(${k})`, transformOrigin: '0 0' }}>{x}</div></div>)}</div></>
}

// Unsaved work survives the menu and the browser Back button; it stays in this tab only.
const draftKey = id => `media-plan-draft:${id}`
// base = the line ids it was made from. Lines get new ids on every save, so a plan saved on another phone drops the old draft.
const draftOf = (id, rows = []) => {
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey(id))), ids = rows.map(x => x.id)
    return d && (d.base.length ? d.base.every(x => ids.includes(x)) : !ids.length) ? d.p : null
  } catch { return null }
}
const blank = (pre) => ({ cl: pre.client_company || pre.client_name || '', person: pre.client_company ? pre.client_name || '' : '', ph: pre.client_phone || '', place: pre.city || '', lead_id: pre.lead_id || null,
  st: istTodayISO().slice(0, 7), mo: 3, gst: true, lines: [] })

export default function MediaPlanV2() {
  const { id } = useParams(), nav = useNavigate(), loc = useLocation(), [sp, setSp] = useSearchParams(), step = sp.get('s') || 'plan'
  const { cat, error, reload } = useMediaCat(), { createQuote, updateQuote, updateQuoteStatus, fetchQuoteById } = useQuotes()
  const [p, setP] = useState(null), [q0, setQ0] = useState(null), [bad, setBad] = useState(false), [dirty, setDirty] = useState(false), [ed, setEd] = useState(null), [busy, setBusy] = useState('')
  const lock = useRef(false), isNew = id === 'new', loaded = useRef(null), latest = useRef(null)   // loaded: the plan on screen, so a first save does not read it back

  async function load() {
    setBad(false)
    if (isNew) { loaded.current = 'new'; setQ0(null); const d = loc.state?.prefill ? null : draftOf(id); setP(d || blank(loc.state?.prefill || {})); setDirty(!!d); return }
    setP(null)
    const { data, error: e } = await fetchQuoteById(id)
    const d = !data || ['won', 'lost'].includes(data.status) ? null : draftOf(id, data.quote_cities)
    if (e || !data || (!d && !isPlan(data.quote_cities))) { setBad(true); return }
    const np = d || planOf(data, data.quote_cities), half = !d && !['won', 'lost'].includes(data.status) && totals(np).t !== Number(data.total_amount)
    loaded.current = id; setQ0(data); setP(np); setDirty(!!d || half)
    if (half) warn('The last save did not finish. Check the media and the total, then tap Save.')
  }
  useEffect(() => { if (loaded.current !== id) load() /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [id])
  latest.current = p
  useEffect(() => { if (dirty && p) sessionStorage.setItem(draftKey(id), JSON.stringify({ p, base: (q0?.quote_cities || []).map(x => x.id).filter(Boolean) })) }, [dirty, p, id, q0])
  useEffect(() => {
    if (!dirty) return
    const f = e => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [dirty])

  if (error || bad) return <Page title="Media plan"><div className="mpl"><Hd back={() => nav('/a/media-plan')} label="Back to media plans" /><Failed retry={error ? reload : load} /></div></Page>
  if (!cat || !p) return <Page title="Media plan"><div className="mpl"><Loading /></div></Page>

  const status = q0?.status || 'draft', locked = status === 'won' || status === 'lost', t = totals(p), none = !p.lines.length
  const go = s => setSp(s ? { s } : {}), back = () => nav(-1), set = x => { setP(o => ({ ...o, ...x })); setDirty(true) }
  const low = p.lines.filter(l => lowText(l, cat)).length
  const [y0, m0] = p.st < istTodayISO().slice(0, 7) ? p.st.split('-').map(Number) : istTodayISO().split('-').map(Number)
  const starts = Array.from({ length: 12 }, (_, i) => { const v = `${y0 + Math.floor((m0 - 1 + i) / 12)}-${String((m0 - 1 + i) % 12 + 1).padStart(2, '0')}`, z = monthAt(v, 0); return [v, `${z.m} ${z.y}`] })
  const starts1 = starts.some(z => z[0] === p.st) ? starts : [[p.st, span(p.st, 1, true)], ...starts]
  const head = () => ({ ...(p.person ? { client_company: p.cl.trim(), client_name: p.person.trim() } : { client_name: p.cl.trim(), client_company: null }), client_phone: p.ph.trim() || null,
    subtotal: t.s, gst_rate: p.gst ? 0.18 : 0, gst_amount: t.g, total_amount: t.t, duration_months: p.mo, segment: 'PRIVATE', media_type: 'OTHER_MEDIA' })
  const rows = () => p.lines.map((l, i) => toRow(l, p, cat, i))

  // Saves when something changed. Returns { quote, rows } or null (already told why).
  async function saveNow(sending) {
    if (!p.cl.trim()) { warn('Pick the client first'); return null }
    if (none) { warn('Add media first'); return null }
    if (q0 && !dirty) return { quote: q0, rows: q0.quote_cities }
    if (q0) {
      const { data: now, error: e0 } = await supabase.from('quotes').select('status').eq('id', q0.id).maybeSingle()
      if (e0 || !now) { toastError(e0, 'Could not save the plan.'); return null }
      if (now.status === 'won' || now.status === 'lost') { warn(`This plan is already ${now.status}. Your changes are not saved.`); sessionStorage.removeItem(draftKey(id)); await load(); return null }
      if (now.status !== 'draft' && !sending && !await confirmDialog({ title: 'Client has the old plan', message: 'Save the changes? Then tap Send again, so the client gets the new plan.', confirmLabel: 'Save' })) return null
    }
    const r = rows()
    let quote = { ...q0, ...head(), quote_cities: r }
    if (!q0) {
      // Lines go in below, not through createQuote: if they fail, Save again continues on this quote instead of making a second one.
      const { data, error: e } = await createQuote({ ...head(), revenue_type: 'new', status: 'draft', proposal_date: istTodayISO(), lead_id: p.lead_id }, [])
      if (e || !data) { toastError(e, 'Could not save the plan.'); return null }
      quote = { ...data, quote_cities: r }
      sessionStorage.removeItem(draftKey(id))
      loaded.current = data.id; setQ0(quote); nav(`/a/media-plan/${data.id}${loc.search}`, { replace: true })
    }
    // New lines first, old ones out after: a dropped connection can never leave the plan without media.
    const { data: ins, error: e1 } = await supabase.from('quote_cities').insert(r.map(x => ({ ...x, quote_id: quote.id }))).select('id')
    if (e1 || !ins?.length) { console.error(e1); toastError(null, 'The media did not save. Stay on this page and tap Save again.'); return null }
    if (q0) {
      const { error: e2 } = await supabase.from('quote_cities').delete().eq('quote_id', q0.id).not('id', 'in', `(${ins.map(x => x.id).join(',')})`)
      const { error: e3 } = e2 ? {} : await updateQuote(q0.id, head())
      if (e2 || e3) { console.error(e2 || e3); toastError(null, 'The plan is only half saved. Stay on this page and tap Save again.'); return null }
    }
    quote = { ...quote, quote_cities: r.map((x, i) => ({ ...x, id: ins[i].id })) }
    setQ0(quote)
    if (latest.current === p) { setDirty(false); sessionStorage.removeItem(draftKey(quote.id)) }   // changed while saving = still not saved
    return { quote, rows: r }
  }
  const run = (name, fn) => async () => {
    if (lock.current) return
    lock.current = true; setBusy(name)
    try { await fn() } catch (e) { toastError(e, e?.message || 'Something went wrong. Try again.') } finally { lock.current = false; setBusy('') }
  }
  const save = run('save', async () => { const s = await saveNow(); if (s) toastSuccess(`Saved. ${s.quote.quote_number || ''}`) })
  const pdf = run('pdf', async () => { const s = locked ? { quote: q0, rows: q0.quote_cities } : await saveNow(); if (s) await downloadQuotePDFHtml(s.quote, s.rows) })
  const send = run('send', async () => {
    if (cleanPhone(p.ph).length < 10) return warn('Type the client mobile first')
    const s = await saveNow(true)
    if (!s) return
    const r = await shareQuoteViaWhatsApp(s.quote, s.rows, { onStatus: x => {
      if (x.type === 'attach_failed') toastError(new Error(x.message), x.message)
      else if (x.type === 'upload_failed' || x.type === 'download_failed') toastError(x.error, x.message)
      else if (x.type === 'downloaded_local') toastSuccess(x.message)
    } })
    if (r.method === 'cancelled' || s.quote.status !== 'draft') return
    const { error: e } = await updateQuoteStatus(s.quote.id, 'sent')
    if (e) return toastError(e, 'WhatsApp opened, but the plan could not be marked as sent.')
    setQ0(z => ({ ...z, status: 'sent' })); toastSuccess('WhatsApp opened. Plan marked as sent.')
  })
  const leave = async to => {
    if (dirty && !await confirmDialog({ title: 'Leave without saving?', message: 'The changes in this plan are not saved.', confirmLabel: 'Leave', danger: true })) return
    sessionStorage.removeItem(draftKey(id)); nav(to)
  }
  const open = (i, l) => { setEd({ i, l }); go('form') }
  const put = l => { set({ lines: ed.i === null ? [...p.lines, l] : p.lines.map((z, i) => i === ed.i ? l : z) }); nav(ed.i === null ? -2 : -1) }
  const spin = (n, Icon) => busy === n ? <Loader2 {...I} className="spin" /> : <Icon {...I} />

  if (step === 'add' && !locked) return <Page title="Add media" sub={p.cl}><div className="mpl"><AddMedia cat={cat} back={back} pick={n => open(null, newLine(n, cat, p))} /></div></Page>
  if (step === 'form' && ed && !locked) return <Page title={ed.l.m} sub={ed.i === null ? 'Add to plan' : 'Change this line'}><div className="mpl"><MediaPlanForm key={ed.i} ed={ed} cat={cat} back={back} onSave={put}
    onRemove={() => { set({ lines: p.lines.filter((_, i) => i !== ed.i) }); toastSuccess('Removed'); back() }} /></div></Page>
  if (step === 'pdf' && !none) return <Page title="Plan for the client" sub={[q0?.quote_number, p.cl || 'New client'].filter(Boolean).join(' · ')}><div className="mpl"><Preview quote={{ ...q0, ...head() }} rows={rows()} back={back} save={pdf} busy={busy} /></div></Page>

  return <Page title="Media plan" sub={q0?.quote_number || 'New plan'}><div className="mpl">
    <Hd back={() => leave('/a/media-plan')} label="Back to media plans" tag={<Tg s={status} />}>{q0 && <button type="button" className="btn o" onClick={() => leave(`/quotes/${q0.id}`)}><ExternalLink {...I} />Quote page</button>}</Hd>
    {locked && <div className="nt">This plan is {status}, so it cannot be changed here.</div>}
    <div className={'two' + (none ? ' solo' : '')}><div>
      <div className="card"><h2>Client and dates</h2><Client p={p} set={set} locked={locked} saved={!!q0} />
        <fieldset disabled={locked} className="g2"><Sel id="st" t="Starts in" v={p.st} on={v => set({ st: v })} list={starts1} /><Sel id="mo" t="Months" v={p.mo} on={v => set({ mo: +v, lines: p.lines.map(l => ({ ...l, mo: +v })) })} list={MONTHS} /></fieldset></div>
      {none ? <div className="card empty">No media yet. Add LED cities, other media or social media.</div> : <div className="card"><h2>Media</h2>
        {p.lines.map((l, i) => { const x = lowText(l, cat); return <button type="button" className="mrow lrow" key={i} disabled={locked} onClick={() => open(i, l)}><Pic m={med(l.m)} c="th" /><span className="tx"><b>{l.m} · {qtyText(l)}</b><span>{subText(l)}</span><span>{rateText(l)} · {period(l, p.st)}</span>{x && <span className="tag ta">{x}</span>}</span><span className="am num">{inr(amount(l))}</span></button> })}</div>}
      {!locked && <button type="button" className="btn o dk" onClick={() => go('add')}><Plus {...I} />Add media</button>}
    </div>
    {!none && <div className="side"><div className="card"><h2>Total</h2><div className="kv"><span>Subtotal</span><b className="num">{inr(t.s)}</b></div>
      <div className="kv"><label><input type="checkbox" checked={p.gst} disabled={locked} onChange={e => set({ gst: e.target.checked })} /> GST 18%</label><b className="num">{inr(t.g)}</b></div><div className="kv t"><span>Total</span><b className="num">{inr(t.t)}</b></div>
      {low > 0 && !locked && <div className="nt a mt">{plu(low, 'price')} below your lowest or not in your list.</div>}
      <div className="acts"><button type="button" className="btn o dk" onClick={() => go('pdf')}><FileText {...I} />See the plan PDF</button>
        {!locked && <button type="button" className="btn o" disabled={!!busy || (q0 && !dirty)} onClick={save}>{spin('save', Save)}{q0 && !dirty ? 'Saved' : 'Save plan'}</button>}
        {!locked && <button type="button" className="btn y" disabled={!!busy} onClick={send}>{spin('send', Send)}{status === 'draft' ? 'Send to client' : 'Send again'}</button>}</div></div></div>}</div>
    <div className="bar">{!none && <><span className="am"><small>Total</small>{inr(t.t)}</span><button type="button" className="btn o" onClick={() => go('pdf')}>PDF</button></>}
      {!locked && <button type="button" className={'btn ' + (none ? 'y all' : 'o')} onClick={() => go('add')}><Plus {...I} />Add media</button>}</div>
  </div></Page>
}
