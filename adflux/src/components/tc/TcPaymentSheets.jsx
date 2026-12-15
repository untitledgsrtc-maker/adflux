// Sales trial quote page: "Mark won" + "Add payment" bottom sheets (design sales_minimal.html wonSheet / paySheet).
// Private quotes only (govt quotes open /proposal). The data sent to the page is the SAME as
// WonPaymentModal.onConfirm and PaymentModal.onSave send on a private quote, so the page's existing
// saves (addPayment / updatePayment / updateQuoteStatus) are unchanged. Keep the rules identical to
// those two modals (amount checks, final-payment tick, duplicate warning, client proof).
import { useEffect, useMemo, useRef, useState } from 'react'
import { CircleCheck, Loader2, Copy, MessageCircle, Plus } from 'lucide-react'
import TcSheet from './TcSheet'
import { paymentNeedsProof, quoteHasProof, uploadPaymentProof, removePaymentProof, fetchReviewUrl, MAX_PROOF_BYTES } from '../../utils/paymentProof'
import { openWhatsApp } from '../../utils/whatsapp'
import { PAYMENT_MODES } from '../../utils/constants'
import { istTodayISO } from '../../utils/istDate'
import { useAuthStore } from '../../store/authStore'

const rupee = n => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN')
const duo = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }
const flab = { fontSize: 13, color: 'var(--tcn-muted)', margin: '-4px 0 12px' }
const who = q => q.client_company || q.client_name || 'Client'

// Amount, mode chips, date, UTR, notes, proof: the design's payFields.
function PayFields({ f, set, left, wait, needsProof, onFile, proof, setProof, proofErr, clientPhone }) {
  return (
    <>
      <label className="fl" htmlFor="pamt">Amount received</label>
      <input id="pamt" className="tin num" type="number" inputMode="numeric" min="1" value={f.amount_received}
        onChange={e => set('amount_received', e.target.value)} />
      <p style={flab}>Up to {rupee(left)} left to collect{wait > 0 ? `. ${rupee(wait)} is already waiting for admin` : ''}.</p>
      <span className="fl">How was it paid?</span>
      <div className="chips" style={{ flexWrap: 'wrap' }}>
        {PAYMENT_MODES.map(m => (
          <button key={m} type="button" className={`chip ${f.payment_mode === m ? 'on' : ''}`} aria-pressed={f.payment_mode === m} onClick={() => set('payment_mode', m)}>{m}</button>
        ))}
      </div>
      <div style={duo}>
        <div><label className="fl" htmlFor="pdate">Date received</label>
          <input id="pdate" className="tin" type="date" max={istTodayISO()} value={f.payment_date} onChange={e => set('payment_date', e.target.value)} /></div>
        <div><label className="fl" htmlFor="putr">UTR or cheque no.</label>
          <input id="putr" className="tin" placeholder="Optional" value={f.reference_number} onChange={e => set('reference_number', e.target.value)} /></div>
      </div>
      <label className="fl" htmlFor="pnote">Notes (optional)</label>
      <input id="pnote" className="tin" placeholder="e.g. Part payment, rest next week" value={f.payment_notes} onChange={e => set('payment_notes', e.target.value)} />
      {needsProof
        ? <ProofBox value={proof} onChange={setProof} clientPhone={clientPhone} error={proofErr} />
        : onFile && <p style={flab}>Client proof is already on file.</p>}
    </>
  )
}

// Design pbox (telecaller_minimal.html payFields): same value { type, file } and limits as the
// shared PaymentProofField; one picker, the type follows the file (video = testimonial video).
function ProofBox({ value, onChange, clientPhone, error }) {
  const [url, setUrl] = useState(null)   // null = loading, '' = not set
  const [msg, setMsg] = useState('')
  const fileRef = useRef(null)
  useEffect(() => {
    let alive = true
    fetchReviewUrl().then(u => alive && setUrl(u || '')).catch(() => alive && setUrl(''))
    return () => { alive = false }
  }, [])
  async function copy() { try { await navigator.clipboard.writeText(url); setMsg('Link copied.') } catch { setMsg('Could not copy. Press and hold the link to copy it.') } }
  return (
    <div className="pbox" style={error ? { borderColor: 'var(--v2-rose)' } : undefined}>
      <b>Client proof</b>
      <span>Needed with the first payment. Ask the client for a Google review and send them the link.</span>
      {url === null ? <span>Loading the review link...</span>
        : url === '' ? <span style={{ color: 'var(--v2-rose)' }}>The review link is not set. Ask admin to add it in Master.</span>
        : <div className="plink"><span className="num">{url}</span>
            <button type="button" onClick={copy} aria-label="Copy review link"><Copy size={14} strokeWidth={1.6} />Copy</button>
            {clientPhone && <button type="button" aria-label="Send review link on WhatsApp" onClick={() => openWhatsApp(clientPhone, `Thank you for choosing us. It would mean a lot if you could leave us a quick Google review: ${url}`)}><MessageCircle size={14} strokeWidth={1.6} />Send</button>}
          </div>}
      <input ref={fileRef} type="file" accept="image/*,video/*" style={{ display: 'none' }} onChange={e => {
        const f = e.target.files?.[0]; e.target.value = ''
        if (!f) return
        if (f.size > MAX_PROOF_BYTES) { setMsg('That file is over 100 MB. Send a screenshot or a shorter video.'); return }
        setMsg(''); onChange({ type: f.type.startsWith('video/') ? 'video' : 'google_review', file: f })
      }} />
      <button type="button" className={`proof${value.file ? ' on' : ''}`} onClick={() => fileRef.current?.click()}>
        {value.file ? <><CircleCheck size={16} strokeWidth={1.6} />Proof added · tap to change</> : <><Plus size={16} strokeWidth={1.6} />Add review screenshot or video</>}
      </button>
      {(msg || error) && <span role="status" style={{ marginTop: 8, color: error ? 'var(--v2-rose)' : undefined }}>{error || msg}</span>}
    </div>
  )
}

// Copy of the WonPaymentModal private path (end date from the quote's months / days, final tick when it covers the total).
function endFrom(quote, startISO) {
  const d = new Date(startISO)
  const days = Number(quote.quote_cities?.[0]?.duration_days) || 0
  if (days > 0) d.setDate(d.getDate() + days)
  else d.setMonth(d.getMonth() + (Number(quote.duration_months) || Number(quote.gsrtc_campaign_months) || 1))
  return d.toISOString().split('T')[0]
}

export function TcWonSheet({ quote, totalPaid = 0, hasProof = false, onConfirm, onClose }) {
  const isAdmin = useAuthStore(s => s.profile?.role) === 'admin'
  const total = Number(quote.total_amount) || 0
  const left = Math.max(0, total - (Number(totalPaid) || 0))
  const start0 = quote.campaign_start_date || istTodayISO()
  const [now, setNow] = useState(false)   // "Payment received?" Not yet / Yes
  const [f, setF] = useState({
    campaign_start_date: start0, campaign_end_date: quote.campaign_end_date || endFrom(quote, start0),
    amount_received: '', payment_mode: 'UPI', payment_date: istTodayISO(), reference_number: '', payment_notes: '',
  })
  const [proof, setProof] = useState({ type: 'google_review', file: null })
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const amt = now ? Number(f.amount_received) || 0 : 0
  const needsProof = now && !isAdmin && !hasProof
  const set = (k, v) => { setErr(''); setF(x => k === 'campaign_start_date' && v ? { ...x, [k]: v, campaign_end_date: endFrom(quote, v) } : { ...x, [k]: v }) }
  const pickNow = v => { setErr(''); setNow(v); if (v && !f.amount_received && left > 0) setF(x => ({ ...x, amount_received: String(left) })) }

  async function save() {
    if (busyRef.current) return
    if (!f.campaign_start_date || !f.campaign_end_date) return setErr('Pick when the campaign starts and ends.')
    if (f.campaign_end_date < f.campaign_start_date) return setErr('The end date is before the start date.')
    if (now) {
      if (amt <= 0) return setErr('Enter the amount received.')
      if (amt > left + 0.5) return setErr(`That is more than the ${rupee(left)} left to collect.`)
      if (!f.payment_date || f.payment_date > istTodayISO()) return setErr('Pick the date the money came in. It cannot be in the future.')
      if (needsProof && !proof.file) return setErr('Add the client proof (Google review screenshot or video) first.')
    }
    busyRef.current = true; setBusy(true)
    let proofFields = {}
    if (needsProof) {
      try { proofFields = { proof_type: proof.type, proof_path: await uploadPaymentProof(quote.id, proof.file) } }
      catch (e) { setErr(`Could not upload the proof: ${e?.message || 'please try again'}`); busyRef.current = false; setBusy(false); return }
    }
    // Same shape as WonPaymentModal.onConfirm on a private quote (no payment = amount blank).
    onConfirm({
      amount_received: now ? String(amt) : '', payment_mode: f.payment_mode, payment_date: f.payment_date,
      payment_notes: f.payment_notes, ...(now && f.reference_number.trim() ? { reference_number: f.reference_number.trim() } : {}),
      is_final: now && total > 0 && amt + (Number(totalPaid) || 0) >= total,
      campaign_start_date: f.campaign_start_date, campaign_end_date: f.campaign_end_date,
      tds_amount: null, ...proofFields,
    })
  }

  return (
    <TcSheet open title="Mark won" onClose={() => !busy && onClose?.()}>
      <p className="lead-in">{who(quote)} · {quote.quote_number || quote.ref_number} · {rupee(total)}</p>
      <div style={duo}>
        <div><label className="fl" htmlFor="cs">Campaign starts</label>
          <input id="cs" className="tin" type="date" value={f.campaign_start_date} onChange={e => set('campaign_start_date', e.target.value)} /></div>
        <div><label className="fl" htmlFor="ce">Campaign ends</label>
          <input id="ce" className="tin" type="date" min={f.campaign_start_date} value={f.campaign_end_date} onChange={e => set('campaign_end_date', e.target.value)} /></div>
      </div>
      <span className="fl">Payment received?</span>
      <div className="seg">
        <button type="button" className={now ? '' : 'on'} aria-pressed={!now} onClick={() => pickNow(false)}>Not yet</button>
        <button type="button" className={now ? 'on' : ''} aria-pressed={now} onClick={() => pickNow(true)}>Yes, record it</button>
      </div>
      {now
        ? <PayFields f={f} set={set} left={left} wait={0} needsProof={needsProof} onFile={hasProof} proof={proof} setProof={v => { setProof(v); setErr('') }} clientPhone={quote.client_phone} />
        : <p style={flab}>We remind you to collect on day 7, 15 and 30.</p>}
      {err && <p className="tcl-err" role="alert">{err}</p>}
      <button type="button" className="cta" style={{ marginTop: 14 }} disabled={busy} onClick={save}>
        {busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : <><CircleCheck size={16} strokeWidth={1.6} />Mark won</>}
      </button>
    </TcSheet>
  )
}

// Copy of the PaymentModal private path. existingPayments / totalPaid come from the page exactly as for PaymentModal
// (on edit, without the row being edited).
export function TcPaySheet({ quote, totalPaid = 0, existingPayments = [], initialPayment = null, onSave, onClose }) {
  const isAdmin = useAuthStore(s => s.profile?.role) === 'admin'
  const isEdit = !!initialPayment
  const total = Number(quote?.total_amount) || 0
  const balance = total - (Number(totalPaid) || 0)
  const pending = useMemo(() => existingPayments.filter(p => p.approval_status === 'pending').reduce((s, p) => s + (p.amount_received || 0), 0), [existingPayments])
  const outstanding = Math.max(0, balance - pending)
  const left = isEdit ? Math.max(0, balance) : outstanding
  const needsProof = paymentNeedsProof({ quote, existingPayments, isEdit, isAdmin })
  const [f, setF] = useState(() => initialPayment ? {
    amount_received: String(initialPayment.amount_received ?? ''), payment_mode: initialPayment.payment_mode || 'UPI',
    payment_date: initialPayment.payment_date || istTodayISO(), reference_number: initialPayment.reference_number || '', payment_notes: initialPayment.payment_notes || '',
  } : { amount_received: outstanding > 0 ? String(outstanding) : '', payment_mode: 'UPI', payment_date: istTodayISO(), reference_number: '', payment_notes: '' })
  const [proof, setProof] = useState({ type: 'google_review', file: null })
  const [err, setErr] = useState('')
  const [dupOk, setDupOk] = useState(false)
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  const set = (k, v) => { setErr(''); setDupOk(false); setF(x => ({ ...x, [k]: v })) }
  const amt = parseFloat(f.amount_received)

  async function save() {
    if (busyRef.current) return
    if (!f.amount_received || isNaN(amt) || amt <= 0) return setErr('Enter the amount received.')
    if (amt > balance + 0.5) return setErr(`That is more than the ${rupee(balance)} balance.`)
    if (!isEdit && pending > 0 && amt > outstanding + 0.5) return setErr(`${rupee(pending)} is already waiting for admin. Only ${rupee(outstanding)} is left to collect.`)
    if (!f.payment_date) return setErr('Pick the date the money came in.')
    if (f.payment_date > istTodayISO() && !(isEdit && f.payment_date === initialPayment?.payment_date)) return setErr('The date cannot be in the future.')
    if (needsProof && !proof.file) return setErr('Add the client proof (Google review screenshot or video) first.')
    const dup = existingPayments.find(p => Math.abs((p.amount_received || 0) - amt) < 0.5 && p.payment_date === f.payment_date)
    if (dup && !dupOk) { setDupOk(true); return setErr(`${rupee(amt)} on this date is already recorded. Tap again only if this is a second payment.`) }
    busyRef.current = true; setBusy(true)
    let proofFields = {}
    if (needsProof) {
      try { proofFields = { proof_type: proof.type, proof_path: await uploadPaymentProof(quote.id, proof.file) } }
      catch (e) { setErr(`Could not upload the proof: ${e?.message || 'please try again'}`); busyRef.current = false; setBusy(false); return }
    }
    // Same shape as PaymentModal.onSave on a private quote.
    const { error } = await onSave({
      amount_received: amt, payment_mode: f.payment_mode, payment_date: f.payment_date,
      reference_number: f.reference_number.trim(), payment_notes: f.payment_notes,
      is_final_payment: total > 0 && Math.abs(amt - balance) < 1, tds_amount: null, ...proofFields,
    }) || {}
    busyRef.current = false; setBusy(false)
    if (error) { if (proofFields.proof_path) removePaymentProof(proofFields.proof_path); return setErr(error.message || 'Could not save the payment.') }
    onClose?.(isAdmin ? 'Payment saved.' : isEdit ? 'Payment updated. Still waiting for admin.' : 'Sent to admin. It counts once approved.')
  }

  return (
    <TcSheet open title={isEdit ? 'Edit payment' : 'Add payment'} onClose={() => !busy && onClose?.()}>
      <p className="lead-in">{who(quote)} · {quote.quote_number || quote.ref_number}</p>
      {!isEdit && balance <= 0
        ? <p className="lead-in">This quote is fully paid. No more payments can be added.</p>
        : <>
          <PayFields f={f} set={set} left={left} wait={isEdit ? 0 : pending} needsProof={needsProof} onFile={quoteHasProof(existingPayments)} proof={proof} setProof={v => { setProof(v); setErr('') }} clientPhone={quote.client_phone} />
          {err && <p className="tcl-err" role="alert">{err}</p>}
          <button type="button" className="cta" style={{ marginTop: 14 }} disabled={busy} onClick={save}>
            {busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : isEdit ? 'Save changes' : isAdmin ? 'Save payment' : 'Send to admin'}
          </button>
          {!isAdmin && <p className="lead-in" style={{ fontSize: 12, textAlign: 'center', margin: '8px 0 0' }}>It counts once admin approves it.</p>}
        </>}
    </TcSheet>
  )
}
