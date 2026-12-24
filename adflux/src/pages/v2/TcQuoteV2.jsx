// src/pages/v2/TcQuoteV2.jsx
//
// Telecaller redesign batch 6 - one quote (design: telecaller_minimal.html quote()).
// New address /tc/quote/:id beside the shared QuoteDetail (unchanged). Same data and the
// same saves as QuoteDetail: useQuotes / usePayments, the Phase 360 price gate, the shared
// PaymentModal / WonPaymentModal / FollowUpList, shareQuoteViaWhatsApp. The status, won and
// PDF handlers are copies of QuoteDetail's: keep them identical until the switch.
// Sales trial also gets Copy, email and the "What happened" timeline.

import { Face } from '../../components/work/Face'
import { useEffect, useRef, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { Loader2, MessageCircle, Download, Pencil, Trash2, Repeat, Contact, ChevronRight, X, CircleCheck, CreditCard, Info, Copy, Mail } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useQuotes } from '../../hooks/useQuotes'
import { usePayments } from '../../hooks/usePayments'
import { useQuoteApprovals } from '../../hooks/useQuoteApprovals'
import { quotePriceState, isSendLocked, isPriceGatedQuote, lowLines, PRICE_FLOOR } from '../../utils/quotePriceGate'
import { supabase } from '../../lib/supabase'
import { downloadQuotePDFHtml as downloadQuotePDF, uploadQuotePDFHtml as uploadQuotePDF } from '../../components/quotes/QuotePDFHtml'
import { PaymentModal } from '../../components/payments/PaymentModal'
import { PaymentHistory } from '../../components/payments/PaymentHistory'
import { WonPaymentModal } from '../../components/payments/WonPaymentModal'
import { TcWonSheet, TcPaySheet } from '../../components/tc/TcPaymentSheets'
import IncentiveForecastCard from '../../components/quotes/IncentiveForecastCard'
import { FollowUpList } from '../../components/followups/FollowUpList'
import { OpsPhotoRequestButton, OpsLivePhotos } from '../../components/ops/OpsPhotoRequest'
import { shareQuoteViaWhatsApp } from '../../utils/shareQuoteWhatsApp'
import { openExternalUrl } from '../../utils/openExternal'
import { toastError, toastSuccess, celebrate } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import Modal from '../../components/tc/TcSheet'   // bottom sheet, same props as primitives/Modal
import TcBar from '../../components/tc/TcBar'
import { quoteDurationLabel, durationShort } from '../../utils/quoteDuration'
import { isSalesNew } from '../../utils/salesTrial'
import SendEmailModal from '../../components/v2/SendEmailModal'
import '../../styles/tc-new.css'

const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')
const dayMonth = d => new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
const TAG = { draft: ['Draft', 't-old'], sent: ['Sent', 't-vi'], negotiating: ['Talking', 't-cb'], won: ['Won', 't-int'], lost: ['Lost', 't-ni'] }
const LOST_WHY = ['Price too high', 'Chose another company', 'No budget now', 'No need now', 'Could not reach them']

export default function TcQuoteV2() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { isAdmin, profile } = useAuth()
  const { fetchQuoteById, updateQuoteStatus, currentQuote } = useQuotes()
  const { payments: hookPayments, loading: paymentsLoading, totalPaid: hookTotalPaid, hasFinalPayment: hookHasFinal, fetchPayments, addPayment, updatePayment, deletePayment } = usePayments(id)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [payOpen, setPayOpen] = useState(false)
  const [editPay, setEditPay] = useState(null)
  const [wonOpen, setWonOpen] = useState(false)
  const [lostOpen, setLostOpen] = useState(false)
  const [why, setWhy] = useState('')
  const [whyErr, setWhyErr] = useState('')
  const [opsKey, setOpsKey] = useState(0)
  const busyRef = useRef(false)   // §47 latch: one status save per tap
  // design quote page (sales_minimal + telecaller_minimal quote()): sales trial reps and, from Phase 863, telecallers
  const sales = isSalesNew(profile) || profile?.team_role === 'telecaller'
  const [mail, setMail] = useState(null)        // sales: { pdfUrl, ref } while the email box is open
  const [lostWhyTxt, setLostWhyTxt] = useState('')

  useEffect(() => { setLoading(true); fetchQuoteById(id).finally(() => setLoading(false)) }, [id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (id) fetchPayments() }, [id, fetchPayments])

  const quote = currentQuote && (String(currentQuote.id).toLowerCase() === String(id).toLowerCase() || currentQuote.quote_number === id) ? currentQuote : null
  // Government quotes have their own page (same rule as QuoteDetail).
  useEffect(() => { if (quote?.segment === 'GOVERNMENT') navigate(`/proposal/${quote.id}`, { replace: true }) }, [quote?.segment, quote?.id, navigate])

  // Sales: the Lost panel shows the reason saved by saveLost (a lead history note).
  useEffect(() => {
    if (!sales || quote?.status !== 'lost' || !quote?.lead_id) return
    supabase.from('lead_activities').select('notes').eq('lead_id', quote.lead_id).eq('activity_type', 'note')
      .like('notes', `Quote ${quote.quote_number || ''} lost · %`).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => setLostWhyTxt((data?.[0]?.notes || '').split(' lost · ')[1] || ''))
  }, [sales, quote?.status, quote?.lead_id, quote?.quote_number])

  // Sales: "What happened" sent date = first WhatsApp / email logged for this quote (quotes has no sent_at).
  const [sentAt, setSentAt] = useState(null)
  useEffect(() => {
    if (!sales || !quote?.lead_id || !quote?.quote_number || quote.status === 'draft') return
    supabase.from('lead_activities').select('created_at').eq('lead_id', quote.lead_id).in('activity_type', ['whatsapp', 'email'])
      .like('notes', `%proposal ${quote.quote_number}%`).order('created_at').limit(1)
      .then(({ data }) => setSentAt(data?.[0]?.created_at || null))
  }, [sales, quote?.lead_id, quote?.quote_number, quote?.status])

  const viewOnly = quote?.view_only === true
  const payments = viewOnly ? (quote.payments || []) : hookPayments
  const totalPaid = viewOnly ? payments.filter(p => p.approval_status === 'approved').reduce((s, p) => s + (p.amount_received || 0), 0) : hookTotalPaid
  const hasFinal = viewOnly ? payments.some(p => p.is_final_payment && p.approval_status === 'approved') : hookHasFinal
  const cities = quote?.quote_cities || []

  // Phase 360 price gate, as QuoteDetail: unknown or waiting = send locked.
  const priceRead = !!quote?.id && isPriceGatedQuote(quote) && Object.keys(lowLines(cities)).length > 0
  const { approvals, loading: priceChecking, error: priceErr, reload: reloadPrice } = useQuoteApprovals(priceRead ? quote.id : null)
  const priceState = quotePriceState({ quote, cities, approvals, role: profile?.role })
  const priceUnknown = priceRead && profile?.role !== 'admin' && (priceChecking || !!priceErr)
  const sendLocked = isSendLocked(priceState) || priceUnknown

  async function logTouch(activityType, notes) {
    if (!quote?.lead_id) return
    const { error } = await supabase.from('lead_activities').insert([{ lead_id: quote.lead_id, activity_type: activityType, outcome: null, notes, created_by: profile?.id || null }])
    if (error) console.warn('[tc-quote] activity log failed:', error.message)
  }

  async function setStatus(status, msg) {
    if (busyRef.current) return
    busyRef.current = true; setBusy(true)
    try {
      const { error } = await updateQuoteStatus(quote.id, status)
      if (error) { toastError(error, 'Could not change the quote.'); return false }
      if (status === 'sent') celebrate({
        kind: 'sheet', title: 'Quote sent',
        detail: `${quote.quote_number || ''} · ₹${inr(quote.total_amount)} · ${quote.client_name || quote.client_company || 'Client'}`,
        action: quote.lead_id ? { label: 'Open lead', onClick: () => navigate(`/tc/lead/${quote.lead_id}`) } : null,
      })
      else toastSuccess(msg)
      await fetchQuoteById(id)   // updateQuoteStatus does not refresh currentQuote; the buttons follow its status
      return true
    } finally { busyRef.current = false; setBusy(false) }
  }

  async function saveLost() {
    if (!why) { setWhyErr('Pick a reason.'); return }
    const ok = await setStatus('lost', `Marked lost: ${why}.`)
    if (!ok) return
    // quotes has no reason field: the reason goes on the lead's history as a note.
    setLostWhyTxt(why)
    logTouch('note', `Quote ${quote.quote_number || ''} lost · ${why}`)
    setLostOpen(false); setWhy('')
  }

  // Copy of QuoteDetail.handleWonWithPayment.
  async function saveWon(paymentData) {
    setWonOpen(false)
    if (busyRef.current) return
    busyRef.current = true; setBusy(true)
    try {
      const hasPayment = paymentData && paymentData.amount_received > 0
      if (hasPayment) {
        const { campaign_start_date: _s, campaign_end_date: _e, is_final: _f, ...fields } = paymentData
        const r = await addPayment({ ...fields, is_final_payment: paymentData.is_final })
        if (r?.error) { toastError(r.error, `Payment could not be saved: ${r.error.message}`); return }
      }
      const { error } = await updateQuoteStatus(quote.id, 'won', {
        status: 'won', campaign_start_date: paymentData.campaign_start_date, campaign_end_date: paymentData.campaign_end_date,
      })
      if (error) { toastError(error, 'Could not mark won.'); return }
      celebrate({ kind: 'won', title: 'Deal won', amount: `₹${inr(quote.total_amount)}`, detail: `${quote.client_name || quote.client_company || 'Client'}${hasPayment && !isAdmin ? ' · payment sent to admin for approval' : ''}` })
      fetchPayments(); fetchQuoteById(id)
    } finally { busyRef.current = false; setBusy(false) }
  }

  // Copy of QuoteDetail.handleDownloadPDF: on the app, share the PDF file; on the web, download it.
  async function onPdf() {
    if (sendLocked) { toastError(new Error('locked'), 'Waiting for admin to approve the price.'); return }
    setBusy(true)
    try {
      if (window?.Capacitor?.isNativePlatform?.()) {
        const url = await uploadQuotePDF(quote, cities)
        if (!url) throw new Error('PDF upload returned no URL')
        try {
          const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')])
          const res = await fetch(url)
          if (!res.ok) throw new Error('PDF fetch failed: ' + res.status)
          const bytes = new Uint8Array(await (await res.blob()).arrayBuffer())
          let bin = ''
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
          const ref = String(quote.quote_number || quote.ref_number || quote.id || 'quote').replace(/[^A-Za-z0-9_-]/g, '_')
          const path = `pdfs/quote-${ref}.pdf`   // pdfs/ is the folder FileProvider shares (Phase 102.I.1)
          await Filesystem.writeFile({ path, data: btoa(bin), directory: Directory.Cache, recursive: true })
          const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache })
          const shared = await Share.share({ title: `Quote ${quote.quote_number || ''}`.trim(), text: `Quote ${quote.quote_number || ''}`.trim(), files: [uri], dialogTitle: 'Share quote PDF' })
          // Sharing the PDF to a client counts as sending it (Aarti / Rima shared drafts this way, 15 Dec 2026).
          const via = /whatsapp/i.test(shared?.activityType || '') ? 'whatsapp' : 'note'
          logTouch(via, `Quote PDF ${quote.quote_number || ''} shared from the app${shared?.activityType ? ' · ' + shared.activityType : ''}`)
          if (quote.status === 'draft') { setBusy(false); await setStatus('sent', 'PDF shared. Marked as sent.') }
        } catch (e) {
          if (/cancel/i.test(e?.message || String(e))) return
          openExternalUrl(url)
        }
        return
      }
      await downloadQuotePDF(quote, cities)   // Phase 930: Other Media = media plan, same file WhatsApp sends
    } catch (e) {
      toastError(e, 'PDF could not be made: ' + (e?.message || String(e)))
    } finally { setBusy(false) }
  }

  async function onWhatsApp(opts) {
    if (sendLocked) { toastError(new Error('locked'), 'Waiting for admin to approve the price.'); return }
    setBusy(true)
    try {
      const r = await shareQuoteViaWhatsApp(quote, cities, {
        onStatus: s => {
          if (s.type === 'attach_failed') toastError(new Error(s.message), s.message + ' Please screenshot this.')
          else if (s.type === 'upload_failed' || s.type === 'download_failed') toastError(s.error, s.message)
          else if (s.type === 'downloaded_local') toastSuccess(s.message)
        },
      })
      if (r.method === 'cancelled') return false
      logTouch('whatsapp', `WhatsApp · proposal ${r.ref || ''}${r.method === 'attach' ? ' · PDF attached' : (r.pdfUrl ? ' · PDF link sent' : '')}`)
      // Shown on return from WhatsApp; a first send from draft gets the Quote sent sheet instead.
      if (!opts?.quiet) toastSuccess(`Quote shared on WhatsApp with ${quote.client_name || quote.client_company || 'the client'}.`)
      return true
    } finally { setBusy(false) }
  }

  // Sales: one tap sends on WhatsApp and marks a draft as sent (design: no separate Mark as sent).
  const sendRef = useRef(false)   // §47 latch: one send per tap
  async function sendWa() {
    if (sendRef.current) return
    sendRef.current = true
    try {
      const sent = await onWhatsApp({ quiet: quote.status === 'draft' })
      if (sent && quote.status === 'draft') await setStatus('sent', 'Sent on WhatsApp. Marked as sent.')
    } finally { sendRef.current = false }
  }
  // Sales: email from the app, same as QuoteDetail.handleEmail (Resend, PDF link attached).
  async function openMail() {
    if (sendLocked) { toastError(new Error('locked'), 'Waiting for admin to approve the price.'); return }
    if (sendRef.current) return
    sendRef.current = true; setBusy(true)
    let pdfUrl = ''
    try { pdfUrl = (await uploadQuotePDF(quote, cities)) || '' }
    catch (e) { toastError(e, 'PDF upload failed. You can still send the email without it.') }
    finally { setBusy(false); sendRef.current = false }
    setMail({ pdfUrl, ref: quote.quote_number || quote.ref_number || '' })
  }

  async function deleteDraft() {
    const ok = await confirmDialog({ title: `Delete draft ${quote.quote_number || ''}?`.replace(' ?', '?'), message: 'Only drafts can be deleted. This cannot be undone.', confirmLabel: 'Delete draft', cancelLabel: 'Cancel', danger: true })
    if (!ok) return
    const { error } = await supabase.from('quotes').delete().eq('id', quote.id)
    if (error) { toastError(error, 'Could not delete the draft.'); return }
    toastSuccess('Draft deleted.')
    navigate('/tc/quotes')
  }

  const back = ['/tc/quotes', 'Back to My quotes']
  if (loading) return <div className="tcn pg"><TcBar title="Quote" back={back} backToHistory /><div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div></div>
  if (!quote) return <div className="tcn pg"><TcBar title="Quote" back={back} backToHistory /><div className="list"><div className="done"><b>Quote not found</b><span>It may be deleted, or it is not yours.</span></div></div></div>

  const [label, tone] = TAG[quote.status] || [quote.status, 't-old']
  const name = quote.client_name || quote.client_company || 'Client'
  const waiting = payments.filter(p => p.approval_status === 'pending').reduce((s, p) => s + Number(p.amount_received || 0), 0)
  const left = Math.max(0, Number(quote.total_amount || 0) - totalPaid - waiting)
  const canPay = !viewOnly && quote.status !== 'lost' && !hasFinal
  const gst = quote.gst_rate != null ? Number(quote.gst_rate) : 0.18
  const edit = () => navigate('/tc/quote/new', { state: { editOf: quote.id } })   // one-screen form, edit mode (private quotes only reach this page)

  return (
    <div className="tcn pg">
      <TcBar title={quote.quote_number || 'Quote'} sub={name} back={back} backToHistory />

      <div className="panel">
        <div className="kv"><span>{quoteDurationLabel(quote.quote_cities, quote.duration_months)} · {dayMonth(quote.created_at)}</span><span className={`tag sm ${tone}`}>{label}</span></div>
        {sales ? <b className="num" style={{ display: 'block', fontSize: 26, marginTop: 4 }}>₹{inr(quote.total_amount)}</b>
          : <div className="kv total"><span>Total incl. GST</span><b className="num">₹{inr(quote.total_amount)}</b></div>}
        {/* owner 15 Dec 2026: client details at the top, not in a fold at the bottom */}
        {sales && [['Company', quote.client_company], ['Phone', quote.client_phone], ['Email', quote.client_email], ['Address', quote.client_address], ['GSTIN', quote.client_gst]]
          .filter(([, v]) => v).map(([k, v]) => <div key={k} className="kv"><span>{k}</span><b style={{ fontFamily: 'inherit', fontSize: 14, overflowWrap: 'anywhere', textAlign: 'right' }}>{v}</b></div>)}
      </div>

      {viewOnly && <div className="info"><Info size={16} strokeWidth={1.6} /><span><Face id={quote.created_by} name={quote.sales_person_name} size={20} />Created by {quote.sales_person_name || 'another team member'}. This lead is yours now: you can view and send this quote, not change it.</span></div>}
      {priceRead && priceErr && profile?.role !== 'admin' && (
        <div className="err" role="alert">Could not check whether this price is approved, so sending is paused.<button type="button" onClick={() => reloadPrice()}>Try again</button></div>
      )}
      {isSendLocked(priceState) && (
        <div className="info"><Info size={16} strokeWidth={1.6} /><span>
          {priceState.state === 'pending'
            ? `Waiting for admin approval: the lowest price is ₹${inr(priceState.minRate)} per screen, below the ₹${PRICE_FLOOR} minimum. WhatsApp and PDF unlock once it is approved.`
            : `Price not approved: ₹${inr(priceState.minRate)} per screen is below the ₹${PRICE_FLOOR} minimum.${priceState.rejected?.decision_note ? ` Admin said: "${priceState.rejected.decision_note}".` : ''} ${viewOnly ? 'The creator or admin has to change the price.' : 'Edit the price and save to ask again.'}`}
        </span></div>
      )}


      <div className="lacts">
        {!sales && <button type="button" disabled={busy || sendLocked} onClick={onWhatsApp}><MessageCircle size={16} strokeWidth={1.6} />WhatsApp</button>}
        <button type="button" disabled={busy || sendLocked} onClick={onPdf}>{busy ? <Loader2 size={16} strokeWidth={1.6} className="spin" /> : <Download size={16} strokeWidth={1.6} />}PDF</button>
        {!viewOnly && quote.status !== 'lost' && <button type="button" disabled={busy} onClick={edit}><Pencil size={16} strokeWidth={1.6} />Edit</button>}
        {sales && <button type="button" disabled={busy} onClick={() => navigate('/tc/quote/new', { state: { copyFrom: quote.id, prefill: {
          client_name: quote.client_name || '', client_company: quote.client_company || '', client_phone: quote.client_phone || '',
          client_email: quote.client_email || '', client_address: quote.client_address || '', lead_id: quote.lead_id || null } } })}><Copy size={16} strokeWidth={1.6} />Copy</button>}
      </div>

      {sales && <>
        {quote.status === 'draft' && !sendLocked && <>
          <button type="button" className="cta" disabled={busy} onClick={sendWa}><MessageCircle size={18} strokeWidth={1.6} />Send on WhatsApp</button>
          <button type="button" className="linkbtn" disabled={busy} onClick={openMail}><Mail size={16} strokeWidth={1.6} />Send by email instead</button>
        </>}
        {!viewOnly && quote.status === 'draft' && <>
          <p className="lead-in" style={{ fontSize: 13, margin: '8px 0 0' }}>Send the quote first. Then you can mark it won.</p>
          <button type="button" className="linkbtn" onClick={() => setLostOpen(true)}><X size={16} strokeWidth={1.6} />Mark lost</button>
          <button type="button" className="linkbtn" onClick={deleteDraft}><Trash2 size={16} strokeWidth={1.6} />Delete draft</button>
        </>}
        {(quote.status === 'sent' || quote.status === 'negotiating') && <>
          {!viewOnly && <div className="tcl-duo">
            <button type="button" className="sec" disabled={busy} onClick={() => setLostOpen(true)}><X size={16} strokeWidth={1.6} />Mark lost</button>
            <button type="button" className="cta" style={{ height: 46, fontSize: 15 }} disabled={busy} onClick={() => setWonOpen(true)}><CircleCheck size={16} strokeWidth={1.6} />Mark won</button>
          </div>}
          {!viewOnly && quote.status === 'sent' && <button type="button" className="linkbtn" disabled={busy} onClick={() => setStatus('negotiating', 'Marked as talking.')}><MessageCircle size={16} strokeWidth={1.6} />Client is discussing the price</button>}
          <div className="tcl-duo" style={{ marginTop: 12 }}>
            <button type="button" className="sec" disabled={busy || sendLocked} onClick={onWhatsApp}><MessageCircle size={16} strokeWidth={1.6} />Send again</button>
            <button type="button" className="sec" disabled={busy || sendLocked} onClick={openMail}><Mail size={16} strokeWidth={1.6} />Email</button>
          </div>
        </>}
        {quote.status === 'lost' && <>
          <div className="panel" style={{ marginTop: 12 }}>
            <h3>Lost<span>{lostWhyTxt || 'No reason saved'}</span></h3>
            <p className="lead-in" style={{ margin: 0 }}>The lead moved to Lost. Its open follow-ups are closed.</p>
          </div>
          {!viewOnly && <button type="button" className="sec" style={{ width: '100%' }} disabled={busy} onClick={() => setStatus('negotiating', 'Reopened. The client is talking again.')}>Client is talking again, reopen</button>}
        </>}
      </>}

      {/* What to do next, by status (design qFlow) */}
      {!sales && !viewOnly && quote.status === 'draft' && <>
        {!sendLocked && <button type="button" className="cta" disabled={busy} onClick={() => setStatus('sent', 'Marked as sent.')}><CircleCheck size={18} strokeWidth={1.6} />Mark as sent</button>}
        <p className="lead-in" style={{ fontSize: 13, margin: '8px 0 0' }}>Send the quote first. Then you can mark it won.</p>
        <button type="button" className="linkbtn" onClick={() => setLostOpen(true)}><X size={16} strokeWidth={1.6} />Mark lost</button>
        <button type="button" className="linkbtn" onClick={deleteDraft}><Trash2 size={16} strokeWidth={1.6} />Delete draft</button>
      </>}
      {!sales && !viewOnly && (quote.status === 'sent' || quote.status === 'negotiating') && <>
        <div className="tcl-duo">
          <button type="button" className="sec" disabled={busy} onClick={() => setLostOpen(true)}><X size={16} strokeWidth={1.6} />Mark lost</button>
          <button type="button" className="cta" style={{ height: 46, fontSize: 15 }} disabled={busy} onClick={() => setWonOpen(true)}><CircleCheck size={16} strokeWidth={1.6} />Mark won</button>
        </div>
        {quote.status === 'sent' && <button type="button" className="linkbtn" disabled={busy} onClick={() => setStatus('negotiating', 'Marked as talking.')}>Client is talking about it</button>}
      </>}
      {!sales && !viewOnly && quote.status === 'lost' && (
        <button type="button" className="sec" style={{ width: '100%' }} disabled={busy} onClick={() => setStatus('negotiating', 'Reopened. The client is talking again.')}>Client is talking again, reopen</button>
      )}

      {(quote.status === 'won' || payments.length > 0) && (
        <div className="panel" style={{ marginTop: 14 }}>
          <h3>Payment<span>{hasFinal ? 'Fully paid' : left === 0 ? 'All recorded, waiting for admin' : `₹${inr(left)} left to collect`}</span></h3>
          {sales && Number(quote.total_amount) > 0 && <div className="pymbar" aria-hidden="true"><i style={{ width: `${Math.min(100, totalPaid / quote.total_amount * 100)}%` }} /><i className="w" style={{ width: `${Math.min(100, waiting / quote.total_amount * 100)}%` }} /></div>}
          {quote.campaign_start_date && <div className="kv"><span>Campaign</span><b>{dayMonth(quote.campaign_start_date)} to {quote.campaign_end_date ? dayMonth(quote.campaign_end_date) : '-'}</b></div>}
          <div className="kv"><span>Quote total</span><b className="num">₹{inr(quote.total_amount)}</b></div>
          <div className="kv"><span>Approved</span><b className="num" style={{ color: 'var(--v2-green)' }}>₹{inr(totalPaid)}</b></div>
          {waiting > 0 && <div className="kv"><span>Waiting for admin</span><b className="num" style={{ color: 'var(--v2-amber)' }}>₹{inr(waiting)}</b></div>}
          <div className="kv"><span>Left to collect</span><b className="num">₹{inr(left)}</b></div>
          {canPay && <button type="button" className="cta" style={{ marginTop: 12 }} onClick={() => { fetchPayments(); setPayOpen(true) }}><CreditCard size={18} strokeWidth={1.6} />Add payment</button>}
          {sales && hasFinal && <p className="lead-in" style={{ margin: '10px 0 0' }}>Fully paid. Payment reminders are closed.</p>}
          {!sales && quote.status === 'won' && !hasFinal && !viewOnly && <button type="button" className="linkbtn" onClick={() => setLostOpen(true)}><X size={16} strokeWidth={1.6} />Not happening, mark lost</button>}
        </div>
      )}
      {payments.length > 0 && (
        <PaymentHistory payments={payments} loading={paymentsLoading}
          onEdit={viewOnly ? undefined : (p => setEditPay(p))}
          onDelete={viewOnly ? undefined : async pid => { const { error } = await deletePayment(pid); if (error) toastError(error, 'Could not delete the payment.'); else fetchPayments() }} />
      )}

      {!viewOnly && <IncentiveForecastCard quote={quote} compact={sales} />}
      <OpsLivePhotos quote={quote} profile={profile} refreshKey={opsKey} />
      {!viewOnly && <OpsPhotoRequestButton quote={quote} profile={profile} onRequested={() => setOpsKey(k => k + 1)} />}
      {quote.status === 'won' && !viewOnly && (
        <button type="button" className="sec" style={{ width: '100%', margin: '12px 0' }} onClick={() => navigate('/tc/quote/new', { state: { renewalOf: quote.id } })}><Repeat size={16} strokeWidth={1.6} />Create renewal quote</button>
      )}
      {sales && (
        <details className="ldet">
          <summary>Campaign details<span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span></summary>
          <div className="kv"><span>Duration</span><b>{quoteDurationLabel(quote.quote_cities, quote.duration_months)}</b></div>
          <div className="kv"><span>Type</span><b>{quote.revenue_type === 'renewal' ? 'Renewal' : 'New'}</b></div>
          <div className="kv"><span>Prepared by</span><b><Face id={quote.created_by} name={quote.sales_person_name} size={24} />{quote.created_by === profile?.id ? `${profile?.name || 'You'} (you)` : (quote.sales_person_name || '-')}</b></div>
          {cities.length > 0 && <>
            <div className="sh" style={{ marginTop: 10 }}><b>{quote.media_type === 'OTHER_MEDIA' ? 'Lines' : 'Cities'}</b></div>
            <div className="list">{cities.map((c, i) => {
              const off = Number(c.offered_rate) || 0, lst = Number(c.listed_rate) || 0
              return (
                <div key={i} className="row"><div className="tx"><b>{c.city_name}{quote.media_type === 'OTHER_MEDIA' ? '' : ` · ${c.screens} screen${c.screens === 1 ? '' : 's'}`}</b>
                  <span>{quote.media_type === 'OTHER_MEDIA' ? (c.description || '') : `${lst && lst !== off ? `List ₹${inr(lst)} · offered ₹${inr(off)}` : `₹${inr(off)}`} a screen · ${durationShort(c)}`}</span></div>
                  <b className="num">₹{inr(c.campaign_total)}</b></div>)
            })}</div>
            <div className="kv"><span>Subtotal</span><b className="num">₹{inr(quote.subtotal)}</b></div>
            <div className="kv"><span>{gst > 0 ? `GST ${Math.round(gst * 100)}%` : 'No GST'}</span><b className="num">{gst > 0 ? `₹${inr(quote.gst_amount)}` : '-'}</b></div>
          </>}
          {quote.client_notes && <p className="lead-in" style={{ margin: '10px 0 0' }}>{quote.client_notes}</p>}
        </details>
      )}
      {!sales && <>
      <div className="sh" style={{ marginTop: 16 }}><b>Client</b></div>
      <div className="panel">
        {[['Company', quote.client_company], ['Phone', quote.client_phone], ['Email', quote.client_email], ['Address', quote.client_address], ['GSTIN', quote.client_gst]]
          .filter(([, v]) => v).map(([k, v]) => <div key={k} className="kv"><span>{k}</span><b style={{ fontFamily: 'inherit', fontSize: 14, overflowWrap: 'anywhere' }}>{v}</b></div>)}
        {quote.client_notes && <p className="lead-in" style={{ margin: '10px 0 0' }}>{quote.client_notes}</p>}
      </div>

      {cities.length > 0 && <>
        <div className="sh"><b>What is in it</b></div>
        <div className="panel">
          {cities.map((c, i) => (
            <div key={i} className="kv"><span>{c.city_name} · {c.screens} screen{c.screens === 1 ? '' : 's'} · {durationShort(c)}</span><b className="num">₹{inr(c.campaign_total)}</b></div>
          ))}
          <div className="kv"><span>Subtotal</span><b className="num">₹{inr(quote.subtotal)}</b></div>
          <div className="kv"><span>{gst > 0 ? `GST ${Math.round(gst * 100)}%` : 'No GST'}</span><b className="num">{gst > 0 ? `₹${inr(quote.gst_amount)}` : '-'}</b></div>
          <div className="kv total"><span>Total</span><b className="num">₹{inr(quote.total_amount)}</b></div>
        </div>
      </>}
      </>}

      {/* FollowUpList draws its own "Follow-ups" header */}
      {!viewOnly && quote.status !== 'draft' && <div className="panel"><FollowUpList quoteId={quote.id} assignedTo={quote.created_by} clean={sales} /></div>}

      {sales && (
        <div className="panel">
          <h3>What happened</h3>
          <div className="kv"><span>Quote made</span><b>{dayMonth(quote.created_at)}</b></div>
          <div className="kv"><span>Sent to the client</span><b>{quote.status === 'draft' ? 'Not yet' : sentAt ? dayMonth(sentAt) : 'Done'}</b></div>
          {quote.status === 'lost'
            ? <div className="kv"><span>Lost</span><b>{quote.lost_at ? dayMonth(quote.lost_at) : 'Done'}</b></div>
            : <div className="kv"><span>Won</span><b>{quote.status === 'won' ? (quote.won_at ? dayMonth(quote.won_at) : 'Done') : 'Waiting for the client'}</b></div>}
          {quote.status === 'won' && <div className="kv"><span>Fully paid</span><b>{hasFinal ? 'Done' : `₹${inr(left)} to collect`}</b></div>}
        </div>
      )}

      {quote.lead_id && (
        <div className="list menu">
          <button type="button" className="row tap mrow" style={{ width: '100%' }} onClick={() => navigate(`/tc/lead/${quote.lead_id}`)}>
            <span className="mic"><Contact size={18} strokeWidth={1.6} /></span><b>Open lead · {name}</b><span className="chev"><ChevronRight size={18} strokeWidth={1.6} /></span>
          </button>
        </div>
      )}

      <Modal open={lostOpen} onClose={() => !busy && setLostOpen(false)} title="Mark lost" size="sm">
        <div className="tcn tcl-sheet">
          <p className="tcl-sub">{name} · {quote.quote_number}</p>
          <div className="fl">Why was it lost?</div>
          <div role="radiogroup" aria-label="Why was it lost?">
            {LOST_WHY.map(w => (
              <button key={w} type="button" role="radio" aria-checked={why === w} className={`lpick${why === w ? ' on' : ''}`} onClick={() => { setWhy(w); setWhyErr('') }}>{w}</button>
            ))}
          </div>
          {whyErr && <p className="tcl-err" role="alert">{whyErr}</p>}
          <button type="button" className="cta danger" disabled={busy} onClick={saveLost}>{busy ? <Loader2 size={18} strokeWidth={1.6} className="spin" /> : 'Mark lost'}</button>
          <p className="lead-in" style={{ fontSize: 12, textAlign: 'center', margin: 0 }}>The lead moves to Lost.</p>
        </div>
      </Modal>

      {sales && mail && (
        <SendEmailModal open kind="quote" title="Send email"
          defaultTo={(quote.client_email || '').trim()} defaultSubject={`Quotation ${mail.ref} from Untitled Adflux`}
          defaultBody={`Dear ${quote.client_name || 'Sir/Madam'},\n\nPlease find our quotation ${mail.ref}.\nTotal: Rs. ${inr(quote.total_amount)}\n\nRegards,\n${profile?.name || ''}\nUntitled Adflux Pvt Ltd`}
          pdfUrl={mail.pdfUrl} pdfName={`quotation-${mail.ref || 'untitled'}.pdf`} relatedId={quote.id}
          onClose={() => setMail(null)}
          onSent={() => { logTouch('email', `Email · proposal ${mail.ref} · sent from app${mail.pdfUrl ? ' · PDF attached' : ''}`); if (quote.status === 'draft') setStatus('sent', 'Email sent. Marked as sent.') }} />
      )}
      {/* Sales trial + telecallers: design sheets (same saves). Others keep the old pop-ups. */}
      {sales && payOpen && (
        <TcPaySheet quote={quote} totalPaid={totalPaid} existingPayments={payments} onClose={msg => { setPayOpen(false); if (typeof msg === 'string') celebrate({ kind: 'pop', title: 'Payment added', detail: msg }) }}
          onSave={async data => { const r = await addPayment(data); if (!r.error) { fetchPayments(); fetchQuoteById(id) } return r }} />
      )}
      {sales && editPay && (
        <TcPaySheet quote={quote} totalPaid={totalPaid - (editPay.amount_received || 0)} existingPayments={payments.filter(p => p.id !== editPay.id)}
          initialPayment={editPay} onClose={msg => { setEditPay(null); if (typeof msg === 'string') toastSuccess(msg) }}
          onSave={async data => { const r = await updatePayment(editPay.id, data); if (!r.error) { fetchPayments(); fetchQuoteById(id) } return r }} />
      )}
      {sales && wonOpen && (
        <TcWonSheet quote={quote} totalPaid={totalPaid}
          hasProof={(hookPayments || []).some(p => p.proof_path && p.approval_status !== 'rejected')}
          onConfirm={saveWon} onClose={() => setWonOpen(false)} />
      )}
      {!sales && payOpen && (
        <PaymentModal quote={quote} totalPaid={totalPaid} existingPayments={payments} onClose={() => setPayOpen(false)}
          onSave={async data => { const r = await addPayment(data); if (!r.error) { fetchPayments(); fetchQuoteById(id); celebrate({ kind: 'pop', title: 'Payment added', detail: `₹${inr(data?.amount_received)}` }) } return r }} />
      )}
      {!sales && editPay && (
        <PaymentModal quote={quote} totalPaid={totalPaid - (editPay.amount_received || 0)} existingPayments={payments.filter(p => p.id !== editPay.id)}
          initialPayment={editPay} onClose={() => setEditPay(null)}
          onSave={async data => { const r = await updatePayment(editPay.id, data); if (!r.error) { fetchPayments(); fetchQuoteById(id) } return r }} />
      )}
      {!sales && wonOpen && (
        <WonPaymentModal quote={quote} totalPaid={totalPaid}
          hasProof={(hookPayments || []).some(p => p.proof_path && p.approval_status !== 'rejected')}
          onConfirm={saveWon} onClose={() => setWonOpen(false)} />
      )}
    </div>
  )
}
