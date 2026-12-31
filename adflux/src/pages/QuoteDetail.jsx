// src/pages/QuoteDetail.jsx
import { Face } from '../components/work/Face'
import { useEffect, useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, Download, MessageCircle, ChevronDown,
  Building2, Phone, Mail, MapPin, FileText, Calendar,
  CheckCircle, CreditCard, X, Pencil, Trash2, Info, UserRound
} from 'lucide-react'
import { useAuth } from '../hooks/useAuth'
import { useQuotes } from '../hooks/useQuotes'
import { usePayments } from '../hooks/usePayments'
// Phase 360 - a price below Rs 600/screen must be approved before the quote can
// be sent. The database enforces it; this page mirrors it (locks + a plain note).
import { useQuoteApprovals } from '../hooks/useQuoteApprovals'
import { quotePriceState, isSendLocked, isPriceGatedQuote, lowLines, PRICE_FLOOR } from '../utils/quotePriceGate'
import { supabase } from '../lib/supabase'
import { QuoteStatusBadge } from '../components/quotes/QuoteStatusBadge'
// Phase 34Z.25 — switched to HTML/CSS renderer (html2canvas + jsPDF).
// The @react-pdf/renderer path kept failing on font resolution in
// production builds despite Phase 34Z.22-24 fixes. Owner directive
// (14 May 2026): "take data from pdf genratore from govet proposal
// genrates." Same pattern as GovtProposalDetailV2 combined-pdf path.
import {
  downloadQuotePDFHtml as downloadQuotePDF,
  uploadQuotePDFHtml   as uploadQuotePDF,
} from '../components/quotes/QuotePDFHtml'
// Phase 15 — ENIL-style PDF for Other Media quotes (newspaper, hoarding,
// cinema, …). Routed in handleDownloadPDF based on quote.media_type so
// the existing private LED PDF stays untouched.
import { PaymentModal } from '../components/payments/PaymentModal'
import { PaymentHistory } from '../components/payments/PaymentHistory'
import { PaymentSummary } from '../components/payments/PaymentSummary'
import IncentiveForecastCard from '../components/quotes/IncentiveForecastCard'
import QuoteProfitCard from '../components/quotes/QuoteProfitCard'
import QuoteWorkCard from '../components/quotes/QuoteWorkCard'
import { setPendingEditOf, setPendingRenewalOf } from '../lib/quoteIntent'
import { openExternalUrl, openEmail } from '../utils/openExternal'
import { shareEmailDirect } from '../utils/shareDirect'
import { shareQuoteViaWhatsApp } from '../utils/shareQuoteWhatsApp'
// Phase 102.I (2026-05-29) — native PDF share via Capacitor Share + Filesystem.
// Lazy-imported on demand inside handleDownloadPDF so the web bundle
// doesn't pay the plugin size cost. Web build falls through to the
// existing blob-download path.
import { WonPaymentModal } from '../components/payments/WonPaymentModal'
import { toastError } from '../components/v2/Toast'
import { quoteDurationLabel, durationShort } from '../utils/quoteDuration'
import SendEmailModal from '../components/v2/SendEmailModal'
import { confirmDialog } from '../components/v2/ConfirmDialog'
import { STATUS_COLOR_VARS as STATUS_COLORS } from '../utils/constants'
import { FollowUpList } from '../components/followups/FollowUpList'
// Phase 230 — Operations module: request a live screen photo + read it back.
import { OpsPhotoRequestButton, OpsLivePhotos } from '../components/ops/OpsPhotoRequest'
import { formatCurrency, formatDate, formatPhone, todayISO } from '../utils/formatters'
import { STATUS_LABELS } from '../utils/constants'

// Phase 344 - true when the loaded quote is the one the URL asks for (uuid, any case,
// or quote_number). Stops a stale store entry from rendering/redirecting for a different id.
const sameQuote = (q, ref) => !!q && (String(q.id).toLowerCase() === String(ref).toLowerCase() || q.quote_number === ref)

function getAllowedTransitions(quote, hasFinalPayment) {
  // Won-with-no-final-payment is the "client said yes, never paid"
  // case. Allow rep to back it out to negotiating/sent (still chasing)
  // OR mark it lost (gave up). Adding 'lost' here is what stops stale
  // won quotes from sitting in the forecast forever — once a rep
  // accepts the deal isn't going to settle, they can close the loop.
  // Won-WITH-final-payment stays locked: the money cleared, the rep
  // earned the incentive, no take-backs.
  if (quote.status === 'won' && !hasFinalPayment) {
    return ['negotiating', 'sent', 'lost']
  }
  const BASE = {
    draft:       ['sent', 'lost'],
    sent:        ['negotiating', 'won', 'lost'],
    negotiating: ['won', 'lost', 'sent'],
    won:         [],
    lost:        ['negotiating'],
  }
  return BASE[quote.status] || []
}

const TABS = [
  { key: 'overview',  label: 'Overview' },
  { key: 'payments',  label: 'Payments' },
  { key: 'followups', label: 'Follow-ups' },
]

// Phase 34g — was a local hex-table (#64b5f6, #ffb74d, #81c784,
// #ef9a9a — off-brand Material Design palette). Switched to the
// single shared map STATUS_COLOR_VARS in utils/constants.js so brand
// changes propagate automatically. Import is at the top of the file.

// Phase 239 — writeQuotePdfToCache + the whole WhatsApp share cascade moved to
// the shared util `src/utils/shareQuoteWhatsApp.js`, called by BOTH this page
// AND the post-create Step4Send screen. ONE definition (§71) — the attach logic
// used to live only here, so Step4Send's button sent a link-only share (owner
// report 16 Jul). handleWhatsApp below now calls shareQuoteViaWhatsApp.

export default function QuoteDetail() {
  const { id } = useParams()
  const navigate = useNavigate()

  const { isAdmin, profile } = useAuth()
  const { fetchQuoteById, updateQuoteStatus, currentQuote } = useQuotes()

  // Phase 30C — auto-log every WhatsApp / Email click on the quote
  // detail page as a lead_activity entry, so admin sees a touch
  // history per lead without each rep manually opening the activity
  // modal first. Only inserts when the quote is linked to a lead
  // (Phase 14 lead_id column) — older quotes without lead_id silently
  // skip the log to avoid NOT NULL violations.
  async function logQuoteTouch(activityType, notes) {
    if (!currentQuote?.lead_id) return
    try {
      await supabase.from('lead_activities').insert([{
        lead_id:       currentQuote.lead_id,
        activity_type: activityType,
        outcome:       null,
        notes,
        created_by:    profile?.id || null,
      }])
    } catch (e) {
      // Logging is best-effort — never block the user-facing action.
      console.warn('[quote-touch] activity log failed:', e?.message)
    }
  }
  const { payments: hookPayments, loading: paymentsLoading, totalPaid: hookTotalPaid, hasFinalPayment: hookHasFinal, fetchPayments, addPayment, updatePayment, deletePayment } = usePayments(id)

  const [loading, setLoading]               = useState(true)
  const [activeTab, setActiveTab]           = useState('overview')
  const [statusOpen, setStatusOpen]         = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)
  // Phase 230 — bumps the OpsLivePhotos readback after a rep sends a request.
  const [opsPhotoKey, setOpsPhotoKey] = useState(0)
  const [pdfLoading, setPdfLoading]         = useState(false)
  const [error, setError]                   = useState('')
  const [statusMsg, setStatusMsg]           = useState('')
  const [showPaymentModal, setShowPaymentModal] = useState(false)
  const [showWonModal, setShowWonModal]     = useState(false)
  const [justWon, setJustWon]               = useState('')   // the quote just marked Won: opens "Who will do this work?"
  const [showCampaignModal, setShowCampaignModal] = useState(false)
  const [showEditPayment, setShowEditPayment] = useState(false)
  const [editingPayment, setEditingPayment] = useState(null)
  const [pendingStatus, setPendingStatus]   = useState(null)
  const [emailModal, setEmailModal]         = useState({ open: false })   // Phase 235 — Resend send

  useEffect(() => {
    setLoading(true)
    fetchQuoteById(id).finally(() => setLoading(false))
  }, [id])

  // Fetch payments on mount (and when quote id changes) so the Overview
  // tab's PaymentSummary (totalPaid / hasFinalPayment / balance) reflects
  // reality before the user ever clicks the Payments tab. Previously this
  // only fetched when activeTab === 'payments', which left Overview stuck
  // on "UNPAID" even after payments existed.
  useEffect(() => {
    if (id) fetchPayments()
  }, [id, fetchPayments])

  // Phase 6: Government quotes have their own renderer page. If we
  // landed here for a govt-segment quote (legacy bookmark or list
  // click before the QuotesV2 list learned to discriminate), bounce
  // over to /proposal/:id without losing the user's place.
  useEffect(() => {
    if (currentQuote?.segment === 'GOVERNMENT' && sameQuote(currentQuote, id)) {
      navigate(`/proposal/${id}`, { replace: true })
    }
  }, [currentQuote?.segment, currentQuote?.id, id, navigate])

  const quote  = sameQuote(currentQuote, id) ? currentQuote : null   // only ever render the quote that matches the URL
  // Phase 344 - server-supplied: this viewer is the CURRENT OWNER OF THE LEAD, not the
  // creator (get_lead_quote RPC). She can read + send the quote; edits, status changes,
  // payments and renewals stay with the creator / admin. The database is the boundary,
  // hiding buttons below is only to avoid dead clicks.
  const isViewOnly = quote?.view_only === true
  const payments = isViewOnly ? (quote.payments || []) : hookPayments
  const totalPaid = isViewOnly
    ? payments.filter(p => p.approval_status === 'approved').reduce((s, p) => s + (p.amount_received || 0), 0)
    : hookTotalPaid
  const hasFinalPayment = isViewOnly
    ? payments.some(p => p.is_final_payment && p.approval_status === 'approved')
    : hookHasFinal
  const visibleTabs = isViewOnly ? TABS.filter(t => t.key !== 'followups') : TABS
  const cities = quote?.quote_cities || []
  const balance = quote ? (quote.total_amount - totalPaid) : 0
  // Phase 360 - price-approval state of THIS quote. Admin is always clear (an
  // admin sending it IS the approval). The approvals are read only for a
  // private-LED quote that actually has a line under the floor (the common case
  // - every line >= Rs 600 - costs no query and no realtime channel).
  const isAdminViewer = profile?.role === 'admin'
  const priceRead = !!quote?.id && isPriceGatedQuote(quote) && Object.keys(lowLines(cities)).length > 0
  const {
    approvals: priceApprovals, loading: priceChecking, error: priceReadError, reload: reloadPriceApprovals,
  } = useQuoteApprovals(priceRead ? quote.id : null)
  const priceState = quotePriceState({
    quote, cities, approvals: priceApprovals, role: profile?.role,
  })
  // While the approvals are still being read - or the read failed - a quote with
  // a low line keeps its send controls locked: a false lock is one tap to retry,
  // a false unlock is a bypass. Admin is never locked.
  const priceUnknown = priceRead && !isAdminViewer && (priceChecking || !!priceReadError)
  const sendLocked = isSendLocked(priceState) || priceUnknown
  const lockMessage = (action) => (priceUnknown
    ? 'Checking the price approval - try again in a moment.'
    : `Waiting for admin approval - a price is below Rs ${PRICE_FLOOR} per screen. You can ${action} once it is approved.`)
  // Phase 344 - a view-only owner never sees the Follow-ups tab; if the page was left on that
  // tab for a quote she created and she then opens an inherited one, fall back to Overview.
  useEffect(() => {
    if (isViewOnly && activeTab === 'followups') setActiveTab('overview')
  }, [isViewOnly, activeTab])

  async function handleStatusChange(newStatus) {
    setStatusOpen(false)
    if (!quote || newStatus === quote.status) return

    // When changing to Won, show payment modal first
    if (newStatus === 'won') {
      setPendingStatus('won')
      setShowWonModal(true)
      return
    }

    setUpdatingStatus(true)
    const { error: err } = await updateQuoteStatus(quote.id, newStatus)
    setUpdatingStatus(false)
    if (err) {
      setError(err.message || 'Failed to update status.')
    } else {
      setStatusMsg(`Status updated to ${STATUS_LABELS[newStatus]}`)
      setTimeout(() => setStatusMsg(''), 3000)
    }
  }

  async function handleWonWithPayment(paymentData) {
    setShowWonModal(false)
    setUpdatingStatus(true)

    // Add payment first if provided. CRITICAL: surface the RLS /
    // constraint error. Silent failure here was the bug that made
    // the flow appear to succeed (toast shown, status "pending
    // admin approval") while nothing actually landed in the DB.
    //
    // Strip campaign_start_date / campaign_end_date before the
    // insert — those belong on the quote row, not on payments, and
    // spreading them in causes PostgREST to reject the insert with
    // "Could not find the 'campaign_end_date' column of 'payments'
    // in the schema cache."
    const hasPayment = paymentData && paymentData.amount_received > 0
    if (hasPayment) {
      const {
        campaign_start_date: _csd,
        campaign_end_date:   _ced,
        is_final:            _isFinal,
        ...paymentFields
      } = paymentData
      const result = await addPayment({
        ...paymentFields,
        is_final_payment: paymentData.is_final,
      })
      if (result?.error) {
        setUpdatingStatus(false)
        setError(`Payment could not be saved: ${result.error.message}`)
        return
      }
    }

    // Phase 93.18 (26 May 2026) — owner restored spec:
    //   "sales person can mark won anytime without payment.
    //    incentive only triggered after full payment received.
    //    team can partial payment also."
    //
    // The previous gate held sales-with-partial-payment quotes at
    // 'sent' until admin approved + the payment crossed the total.
    // That conflated two cycles: deal closure (status='won') and
    // money received (incentive credit). Owner's flow keeps them
    // separate. Mark Won ALWAYS flips status to 'won'. Payment
    // cycle is separate — admin approval gates incentive credit
    // via the existing DB trigger on payments.is_final_payment.
    const updates = {
      status: 'won',
      campaign_start_date: paymentData.campaign_start_date,
      campaign_end_date: paymentData.campaign_end_date,
    }
    const { error: err } = await updateQuoteStatus(quote.id, 'won', updates)
    setUpdatingStatus(false)
    if (err) {
      setError(err.message)
    } else {
      setStatusMsg(hasPayment && !isAdmin
        ? 'Quote marked Won · payment submitted for admin approval'
        : 'Quote marked as Won!')
      if (isAdminViewer && quote.media_type === 'OTHER_MEDIA') { setActiveTab('overview'); setJustWon(quote.id) }
      fetchPayments()
      fetchQuoteById(id)
      setTimeout(() => setStatusMsg(''), 3000)
    }
  }

  async function handleDownloadPDF() {
    if (!quote) return
    if (sendLocked) { setError(lockMessage('download the PDF')); return }
    setPdfLoading(true)
    try {
      // Phase 95.10 (27 May 2026) — APK download path. Capacitor
      // WebView doesn't register a DownloadListener for blob: URLs,
      // so the standard `URL.createObjectURL + anchor.click()`
      // pattern silently does nothing on the installed APK. Owner
      // reported "pdf download not working in app" — confirmed
      // root cause vs web (which uses Chrome's native download
      // handler).
      //
      // Workaround: on native, upload the PDF to Supabase storage
      // (returns the branded app.untitledad.in/pdf/REF?t=... URL
      // from Phase 85.1) and open it via AppLauncher. The system
      // browser then handles the download via its standard
      // download manager. Web path unchanged — local blob download
      // as before.
      const isNative = typeof window !== 'undefined'
        && window?.Capacitor?.isNativePlatform?.()
      if (isNative) {
        // Phase 102.I (2026-05-29) — replaces the Phase 95.10 external-
        // browser open. New flow:
        //   1. uploadQuotePDF returns the branded
        //      app.untitledad.in/pdf/REF?t=... URL.
        //   2. Fetch the PDF bytes, save to Capacitor Filesystem cache.
        //   3. Invoke Share with files=[fileUri]. Android shows the
        //      system share sheet; rep picks WhatsApp and the PDF
        //      attaches as a real file (not just a link).
        // Fallback: any step throws → revert to AppLauncher open URL
        // (Phase 95.10 behaviour) so rep still gets the PDF somehow.
        const url = await uploadQuotePDF(quote, cities)
        if (!url) throw new Error('PDF upload returned no URL')
        try {
          const [{ Filesystem, Directory }, { Share }] = await Promise.all([
            import('@capacitor/filesystem'),
            import('@capacitor/share'),
          ])
          const res = await fetch(url)
          if (!res.ok) throw new Error('PDF fetch failed: ' + res.status)
          const blob = await res.blob()
          // ArrayBuffer → base64 (Filesystem.writeFile expects base64
          // when no encoding is given).
          const buf = await blob.arrayBuffer()
          const bytes = new Uint8Array(buf)
          let binary = ''
          const chunkSize = 0x8000
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode.apply(
              null, bytes.subarray(i, i + chunkSize),
            )
          }
          const base64 = btoa(binary)
          // Phase 103.D.7 — quote_number first (the UA-2026-NNNN ref). New
          // quotes store the ref in quote_number; ref_number is null, so
          // this used to fall back to quote.id (the UUID) → an ugly
          // "quote-<uuid>.pdf" share filename. Desktop already used the ref.
          const safeRef = String(quote.quote_number || quote.ref_number || quote.id || 'quote')
            .replace(/[^A-Za-z0-9_-]/g, '_')
          // Phase 102.I.1 (2026-05-29 night) — write to pdfs/ subfolder
          // so file_paths.xml `cache_pdfs` <cache-path path="pdfs/">
          // covers it for FileProvider. Earlier 102.I wrote to cache
          // root which failed with "Failed to find configured root"
          // because Phase 76.2.2 tightened cache exposure to just
          // capture/ + images/ subfolders.
          const fileName = `pdfs/quote-${safeRef}.pdf`
          await Filesystem.writeFile({
            path:      fileName,
            data:      base64,
            directory: Directory.Cache,
            recursive: true,
          })
          const uriRes = await Filesystem.getUri({
            path:      fileName,
            directory: Directory.Cache,
          })
          await Share.share({
            title:       `Quote ${quote.ref_number || ''}`.trim(),
            text:        `Quote ${quote.ref_number || ''}`.trim(),
            files:       [uriRes.uri],
            dialogTitle: 'Share quote PDF',
          })
        } catch (shareErr) {
          // User cancelled (typically thrown as 'Share canceled') OR
          // plugin/IO error → fall back to opening URL in system browser
          // so the rep can still get the PDF.
          const msg = shareErr?.message || String(shareErr)
          if (/cancel/i.test(msg)) {
            // User dismissed the share sheet — silent.
            return
          }
          console.warn('[handleDownloadPDF] share failed, falling back:', msg)
          openExternalUrl(url)
        }
        return
      }
      // Phase 930 — one PDF path: Other Media prints as the media plan inside downloadQuotePDF,
      // the same file WhatsApp sends.
      await downloadQuotePDF(quote, cities)
    }
    catch (e) {
      // Phase 34Z.22 — surface the real reason. Common causes:
      //   • No companies row for the quote's segment (Phase 10
      //     hard-fail). Admin must seed Master → Companies.
      //   • subtotal / total_amount = 0 (Phase 11 refuse-render).
      //   • cities array empty (no line items added yet).
      // Was setError-only which hid behind other banners on mobile.
      // Now toast + setError so the rep can't miss it.
      console.error('[handleDownloadPDF] failed:', e)
      const msg = 'PDF generation failed: ' + (e?.message || String(e))
      setError(msg)
      toastError(e, msg)
    }
    finally { setPdfLoading(false) }
  }

  async function handleWhatsApp() {
    if (!quote) return
    if (sendLocked) { setError(lockMessage('send it')); return }
    // Phase 239 — the whole share cascade (attach the PDF on the APK, wa.me link
    // on web) is the shared helper `shareQuoteViaWhatsApp` now, so the
    // post-create Step4Send button attaches too (§71 — one definition; the
    // attach used to live only here). onStatus surfaces the SAME feedback this
    // page always showed: the loud attach-fail banner (§236) + upload-fail toast.
    setPdfLoading(true)
    try {
      const r = await shareQuoteViaWhatsApp(quote, cities, {
        onStatus: (s) => {
          if (s.type === 'attach_failed') {
            toastError(new Error(s.message), s.message)
            setStatusMsg(s.message + ' Please screenshot this.')
            setTimeout(() => setStatusMsg(''), 12000)
          } else if (s.type === 'upload_failed' || s.type === 'download_failed') {
            toastError(s.error, s.message)
          } else if (s.type === 'downloaded_local') {
            setStatusMsg(s.message)
            setTimeout(() => setStatusMsg(''), 4000)
          }
        },
      })
      if (r.method !== 'cancelled') {
        // Phase 30C — record the touch in the lead's activity timeline.
        logQuoteTouch('whatsapp', `WhatsApp · proposal ${r.ref || ''}${r.method === 'attach' ? ' · PDF attached' : (r.pdfUrl ? ' · PDF link sent' : '')}`)
      }
    } finally {
      setPdfLoading(false)
    }
  }

  // Phase 11i — team feedback: add Email parallel to WhatsApp.
  // Phase 11j — switched from mailto: to Gmail web compose.
  // mailto: silently no-ops on macs without a configured mail handler;
  // Gmail compose URL works in any browser for the user's Gmail account.
  // Phase 235 — send the quote by email FROM the app (Resend), not the rep's
  // own mail app. Uploads the PDF (Resend attaches it via the branded link +
  // the link goes in the body), then opens SendEmailModal: from
  // quotes@untitledad.in, reply-to + CC the sending rep (§99). Web + APK both
  // send over the network (no device mail app needed).
  async function handleEmail() {
    if (!quote) return
    if (sendLocked) { setError(lockMessage('email it')); return }
    const ref = quote.quote_number || quote.ref_number || ''
    let pdfUrl = ''
    try {
      setPdfLoading(true)
      pdfUrl = (await uploadQuotePDF(quote, cities)) || ''   // branded /pdf link (no shorten — Resend fetches it)
    } catch (e) {
      console.warn('[email] PDF upload failed:', e?.message)
      toastError(e, 'PDF upload failed — you can still send the email without the attachment.')
    } finally {
      setPdfLoading(false)
    }
    const body =
      `Dear ${quote.client_name || 'Sir/Madam'},\n\n` +
      `Please find our proposal — ${ref}.\n` +
      `Total: Rs. ${formatCurrency(quote.total_amount).replace('₹', '')}\n\n` +
      `Thank you,\nUntitled Adflux Pvt Ltd`
    setEmailModal({
      open: true,
      to: (quote.client_email || '').trim(),
      subject: `Proposal — ${ref}`,
      body,
      pdfUrl,
      pdfName: `proposal-${ref || 'untitled'}.pdf`,
      ref,
    })
  }

  async function handleEditPayment(updated) {
    if (!editingPayment) return
    const { error } = await updatePayment(editingPayment.id, updated)
    if (error) {
      setError(error.message)
    } else {
      setShowEditPayment(false)
      setEditingPayment(null)
      fetchPayments()
    }
  }

  async function handleDeletePayment(paymentId) {
    const { error } = await deletePayment(paymentId)
    if (error) {
      setError(error.message)
    } else {
      fetchPayments()
    }
  }

  if (loading) {
    return (
      <div className="loading-screen" style={{ minHeight: 300 }}>
        <div className="spinner" />
      </div>
    )
  }

  if (!quote) {
    return (
      <div className="page">
        <div className="empty-state">
          <p>Quote not found.</p>
          <button className="btn btn-ghost btn-sm" style={{ marginTop: 12 }} onClick={() => navigate('/quotes')}>
            Back to Quotes
          </button>
        </div>
      </div>
    )
  }

  // Phase 360 - while the price waits for approval 'sent' is not offered
  // (the database refuses draft -> sent too).
  const allowed = isViewOnly
    ? []
    : getAllowedTransitions(quote, hasFinalPayment).filter(s => !(sendLocked && s === 'sent'))

  return (
    <div className="page">
      {/* ── Header ── */}
      <div className="qd-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20, flexWrap: 'wrap', gap: 10 }}>
        <button className="btn btn-ghost btn-sm" onClick={() => navigate('/quotes')}>
          <ArrowLeft size={15} /> Back
        </button>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {/* Phase 627 — jump to the lead this quote belongs to (owner ask). */}
          {quote?.lead_id && (
            <button className="btn btn-ghost btn-sm" onClick={() => navigate(`${profile?.team_role === 'telecaller' ? '/tc/lead' : '/leads'}/${quote.lead_id}`)}
              title="Open the lead for this quote">
              <UserRound size={15} strokeWidth={1.6} /> Open lead
            </button>
          )}
          {/* Edit button: available to both admin and sales at every
              status except 'lost' — lost quotes are archival. This lets
              either role correct client details, swap cities, or
              adjust rates even after a quote has been sent or won.
              See WizardShell.jsx for status-preservation semantics.
              Phase 29b — Other Media has its own wizard; the Private
              LED WizardShell can't load OTHER_MEDIA quotes correctly,
              so route by media_type. */}
          {quote?.status !== 'lost' && !isViewOnly && (
            <button
              className="btn btn-sec btn-sm"
              onClick={() => {
                // Phase 32C — owner reported (10 May 2026) Edit button
                // does nothing. Root cause: /quotes/new routes to
                // CreateQuoteChooserV2 (the "Govt or Private?" picker),
                // NOT the Private LED wizard, which lives at
                // /quotes/new/private. The chooser dropped the editOf
                // query string, so reps landed on the picker page with
                // no edit context and assumed nothing happened.
                // Fixed: navigate directly to the wizard route by
                // media_type. Same pattern OTHER_MEDIA already uses.
                // Phase 94 — path-param route. id lives in the URL
                // path itself; useParams() reads it deterministically
                // on every WebView. Replaces the query-string +
                // router-state + in-memory fallback stack.
                if (quote?.media_type === 'OTHER_MEDIA') {
                  navigate(`/quotes/edit/${id}/other-media`)
                } else {
                  navigate(`/quotes/edit/${id}`)
                }
              }}
              title="Edit this quote"
            >
              <Pencil size={14} /> Edit
            </button>
          )}
          <button
            className="btn btn-sec btn-sm"
            onClick={handleWhatsApp}
            disabled={sendLocked}
            title={sendLocked ? 'Waiting for admin approval - price below the minimum' : undefined}
          >
            <MessageCircle size={14} /> WhatsApp
          </button>
          {/* Phase 11i — Email parallel to WhatsApp; uploads PDF and
              opens default mail client with the link prefilled. */}
          <button
            className="btn btn-sec btn-sm"
            onClick={handleEmail}
            disabled={pdfLoading || sendLocked}
            title={sendLocked ? 'Waiting for admin approval - price below the minimum' : undefined}
          >
            <Mail size={14} /> Email
          </button>
          <button
            className="btn btn-sec btn-sm"
            onClick={handleDownloadPDF}
            disabled={pdfLoading || sendLocked}
            title={sendLocked ? 'Waiting for admin approval - price below the minimum' : undefined}
          >
            <Download size={14} /> {pdfLoading ? 'Generating…' : 'PDF'}
          </button>
          {/* Phase 230 — Operations: request a live photo of the ad on the screens
              (won private-LED only; the button self-hides otherwise). */}
          {!isViewOnly && <OpsPhotoRequestButton quote={quote} profile={profile} onRequested={() => setOpsPhotoKey(k => k + 1)} />}
          {/* Phase 29b — Delete (hard remove from DB), drafts only.
              Phase 11b's DB trigger blocks delete on non-draft quotes
              so the button is hidden when status != 'draft' to avoid
              an obvious dead click. Confirmation prompt prevents
              accidents. */}
          {quote?.status === 'draft' && !isViewOnly && (
            <button
              className="btn btn-sec btn-sm"
              style={{ borderColor: 'var(--red)', color: 'var(--red)' }}
              onClick={async () => {
                // Phase 97.9 (2026-05-28, F-204) — swap browser
                // confirm() for the in-app ConfirmDialog so APK +
                // iOS PWA get a proper modal instead of stock chrome.
                // Render-time gate (status==='draft') + Phase 11b DB
                // trigger + Phase 74 role rules still apply BEFORE
                // this prompt, so the dialog is the final accident
                // brake — not a security gate.
                const ok = await confirmDialog({
                  title: 'Delete draft quote?',
                  message: 'This will permanently remove the draft. This cannot be undone.',
                  confirmLabel: 'Delete',
                  cancelLabel: 'Cancel',
                  danger: true,
                })
                if (!ok) return
                const { error: delErr } = await supabase
                  .from('quotes').delete().eq('id', id)
                if (delErr) {
                  setError(delErr.message || 'Failed to delete draft.')
                  return
                }
                navigate('/quotes')
              }}
              title="Delete this draft permanently"
            >
              <Trash2 size={14} /> Delete
            </button>
          )}
        </div>
      </div>

      {error && (
        <div style={{ background: 'rgba(229,57,53,.1)', border: '1px solid rgba(229,57,53,.3)', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: '.82rem', color: '#ef9a9a', display: 'flex', gap: 8, alignItems: 'center' }}>
          <X size={14} /> {error}
          <button style={{ background: 'none', border: 'none', color: '#ef9a9a', marginLeft: 'auto', cursor: 'pointer' }} onClick={() => setError('')}>✕</button>
        </div>
      )}

      {statusMsg && (
        <div style={{ background: 'rgba(76,175,80,.1)', border: '1px solid rgba(76,175,80,.3)', borderRadius: 8, padding: '10px 14px', marginBottom: 14, fontSize: '.82rem', color: '#81c784' }}>
          ✓ {statusMsg}
        </div>
      )}

      {/* Phase 360 - the approval could not be read: say so, with a retry */}
      {priceRead && !isAdminViewer && priceReadError && (
        <div
          role="status"
          style={{
            display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
            background: 'var(--warning-soft)', border: '1px solid var(--warning)',
            borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 14,
            fontSize: '.82rem', color: 'var(--text)',
          }}
        >
          <Info size={14} strokeWidth={1.6} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 180 }}>
            Could not check whether this price is approved, so sending is paused.
          </span>
          <button className="btn btn-secondary btn-sm" onClick={() => reloadPriceApprovals()}>Retry</button>
        </div>
      )}

      {/* Phase 360 - admin sees a request waiting on THIS quote (sharing it does not decide it) */}
      {isAdminViewer && priceApprovals.some(a => a.status === 'pending') && (
        <div
          role="status"
          style={{
            display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
            background: 'var(--warning-soft)', border: '1px solid var(--warning)',
            borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 14,
            fontSize: '.82rem', color: 'var(--text)',
          }}
        >
          <Info size={14} strokeWidth={1.6} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 180 }}>
            <strong>Price waiting for your decision.</strong> This quote has a line below Rs {PRICE_FLOOR} per screen.
            Sharing it does not approve it - the rep stays locked until you decide.
          </span>
          <button className="btn btn-primary btn-sm" onClick={() => navigate('/pending-approvals')}>Review</button>
        </div>
      )}

      {/* Phase 360 - approved while the quote is still a draft: one tap to send */}
      {!isViewOnly && quote.status === 'draft' && priceState.state === 'cleared'
        && priceApprovals.some(a => a.status === 'approved') && (
        <div
          role="status"
          style={{
            display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap',
            background: 'var(--success-soft)', border: '1px solid var(--success)',
            borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 14,
            fontSize: '.82rem', color: 'var(--text)',
          }}
        >
          <Info size={14} strokeWidth={1.6} style={{ flexShrink: 0 }} />
          <span style={{ flex: 1, minWidth: 180 }}>
            <strong>Price approved.</strong> This quote is still a draft - mark it as sent when you share it with the client.
          </span>
          <button
            className="btn btn-primary btn-sm"
            onClick={() => handleStatusChange('sent')}
            disabled={updatingStatus}
          >
            Mark as sent
          </button>
        </div>
      )}

 {/* Phase 360 - price approval banner */}
      {isSendLocked(priceState) && (
        <div
          role="status"
          style={{
            display: 'flex', gap: 8, alignItems: 'flex-start',
            background: priceState.state === 'pending' ? 'var(--warning-soft)' : 'var(--danger-soft)',
            border: `1px solid ${priceState.state === 'pending' ? 'var(--warning)' : 'var(--danger)'}`,
            borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 14,
            fontSize: '.82rem', color: 'var(--text)',
          }}
        >
          <Info size={14} strokeWidth={1.6} style={{ marginTop: 2, flexShrink: 0 }} />
          <span>
            {priceState.state === 'pending' ? (
              <>
                <strong>Waiting for admin approval.</strong> The lowest price on this quote is
                {' '}{formatCurrency(priceState.minRate)} per screen, below the Rs {PRICE_FLOOR} minimum.
                {isViewOnly
                  ? ' It can be sent once admin approves it.'
                  : ' You can keep editing it. WhatsApp, email and PDF unlock once it is approved.'}
              </>
            ) : (
              <>
                <strong>Price not approved.</strong> The lowest price on this quote is
                {' '}{formatCurrency(priceState.minRate)} per screen, below the Rs {PRICE_FLOOR} minimum.
                {priceState.rejected?.decision_note ? ` Admin said: "${priceState.rejected.decision_note}". ` : ' '}
                {(quote.status === 'won' || quote.status === 'lost')
                  ? 'This quote is closed, so it cannot be re-submitted. Ask admin to open it and send it.'
                  : isViewOnly
                    ? 'The quote creator or admin has to revise the price.'
                    : 'Edit the price and save to ask again.'}
              </>
            )}
          </span>
        </div>
      )}

      {isViewOnly && (
        <div role="note" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', background: 'var(--blue-soft)', border: '1px solid var(--border)', borderRadius: 'var(--radius)', padding: '10px 14px', marginBottom: 14, fontSize: '.82rem', color: 'var(--text-muted)' }}>
          <Info size={14} strokeWidth={1.6} style={{ marginTop: 2, flexShrink: 0 }} />
          <span><Face id={quote.created_by} name={quote.sales_person_name} size={20} />Created by {quote.sales_person_name || 'another team member'}. This lead is yours now, so you can view and send this quote. Edits, payments and status changes stay with the creator or admin.</span>
        </div>
      )}

      {/* ── Quote Card ── */}
      <div className="card" style={{ marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: '1rem', color: 'var(--y)', letterSpacing: '.08em', marginBottom: 4 }}>
              {quote.quote_number}
            </div>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.5rem', letterSpacing: '.03em', marginBottom: 4 }}>
              {quote.client_name}
            </div>
            <div style={{ fontSize: '.82rem', color: 'var(--gray)' }}>
              {quote.client_company} {quote.client_company && '·'} {formatDate(quote.created_at)}
            </div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontFamily: 'var(--font-display)', fontSize: '1.8rem', color: 'var(--y)', lineHeight: 1 }}>
              {formatCurrency(quote.total_amount)}
            </div>
            <div style={{ fontSize: 12, color: 'var(--gray)', marginTop: 3 }}>incl. GST</div>

            {/* Status badge + dropdown */}
            <div style={{ position: 'relative', display: 'inline-block', marginTop: 8 }}>
              <button
                onClick={() => allowed.length > 0 && setStatusOpen(o => !o)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6,
                  background: 'rgba(255,255,255,.06)', border: `1.5px solid ${STATUS_COLORS[quote.status] || 'var(--brd)'}`,
                  borderRadius: 20, padding: '4px 12px', cursor: allowed.length > 0 ? 'pointer' : 'default',
                  color: STATUS_COLORS[quote.status] || 'var(--gray)', fontSize: '.78rem', fontWeight: 700,
                }}
              >
                {STATUS_LABELS[quote.status] || quote.status}
                {allowed.length > 0 && <ChevronDown size={12} />}
              </button>

              {statusOpen && allowed.length > 0 && (
                <>
                  <div style={{ position: 'fixed', inset: 0, zIndex: 999 }} onClick={() => setStatusOpen(false)} />
                  <div style={{
                    position: 'absolute', right: 0, top: '110%', zIndex: 1000,
                    background: 'var(--dk)', border: '1.5px solid var(--brd)', borderRadius: 10,
                    minWidth: 160, overflow: 'hidden', boxShadow: '0 8px 24px rgba(0,0,0,.5)',
                  }}>
                    {allowed.map(s => (
                      <button
                        key={s}
                        onClick={() => handleStatusChange(s)}
                        style={{
                          display: 'block', width: '100%', padding: '10px 14px',
                          background: 'none', border: 'none', textAlign: 'left',
                          color: STATUS_COLORS[s] || 'var(--wh)', fontSize: '.82rem', fontWeight: 600, cursor: 'pointer',
                        }}
                        onMouseEnter={e => e.target.style.background = 'rgba(255,255,255,.05)'}
                        onMouseLeave={e => e.target.style.background = 'none'}
                      >
                        → {STATUS_LABELS[s] || s}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Tabs ── */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 16, background: 'var(--mid)', border: '1.5px solid var(--brd)', borderRadius: 10, padding: 5 }}>
        {visibleTabs.map(t => (
          <button
            key={t.key}
            onClick={() => setActiveTab(t.key)}
            style={{
              flex: 1, padding: '8px 12px', borderRadius: 7, border: 'none',
              background: activeTab === t.key ? 'var(--y)' : 'none',
              color: activeTab === t.key ? 'var(--bk)' : 'var(--gray)',
              fontWeight: 700, fontSize: '.82rem', cursor: 'pointer', transition: '.15s',
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ── Overview Tab ── */}
      {activeTab === 'overview' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Client Details */}
          <div className="card">
            <div className="card-h">
              <div className="card-t">Client Details</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px,1fr))', gap: 14 }}>
              {[
                { icon: <Building2 size={13} />, label: 'Company', val: quote.client_company },
                { icon: <Phone size={13} />, label: 'Phone', val: formatPhone(quote.client_phone) },
                { icon: <Mail size={13} />, label: 'Email', val: quote.client_email },
                { icon: <MapPin size={13} />, label: 'Address', val: quote.client_address },
                { icon: <FileText size={13} />, label: 'GSTIN', val: quote.client_gst },
              ].filter(f => f.val).map((f, i) => (
                <div key={i}>
                  <div style={{ fontSize: 12, color: 'var(--gray)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 3, display: 'flex', alignItems: 'center', gap: 4 }}>
                    {f.icon} {f.label}
                  </div>
                  <div style={{ fontSize: '.88rem', fontWeight: 600 }}>{f.val}</div>
                </div>
              ))}
            </div>
            {quote.client_notes && (
              <div style={{ marginTop: 14, padding: '10px 14px', background: 'rgba(255,255,255,.03)', borderRadius: 8, fontSize: '.82rem', color: 'var(--gray)' }}>
                {quote.client_notes}
              </div>
            )}
          </div>

          {/* Campaign Details */}
          <div className="card">
            <div className="card-h">
              <div className="card-t">Campaign Details</div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 14, marginBottom: 16 }}>
              {[
                { label: 'Duration', val: quoteDurationLabel(quote.quote_cities, quote.duration_months) },
                { label: 'Type', val: quote.revenue_type === 'renewal' ? 'Renewal' : 'New Client' },
                { label: 'Prepared By', val: <><Face id={quote.created_by} name={quote.sales_person_name} size={20} />{quote.sales_person_name}</> },
                { label: 'Locations', val: `${cities.length} Cit${cities.length !== 1 ? 'ies' : 'y'}` },
              ].map((f, i) => (
                <div key={i}>
                  <div style={{ fontSize: 12, color: 'var(--gray)', textTransform: 'uppercase', letterSpacing: '.07em', marginBottom: 3 }}>{f.label}</div>
                  <div style={{ fontSize: '.88rem', fontWeight: 600 }}>{f.val}</div>
                </div>
              ))}
            </div>

            {/* Cities table */}
            {cities.length > 0 && (
              <div className="tw">
                <table>
                  <thead>
                    <tr>
                      <th>City</th>
                      <th>Grade</th>
                      <th style={{ textAlign: 'center' }}>Screens</th>
                      <th style={{ textAlign: 'center' }}>Duration</th>
                      <th style={{ textAlign: 'center' }}>Slot</th>
                      <th style={{ textAlign: 'center' }}>Slots/day</th>
                      <th style={{ textAlign: 'right' }}>Listed</th>
                      <th style={{ textAlign: 'right' }}>Offered</th>
                      <th style={{ textAlign: 'right' }}>Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cities.map((c, i) => (
                      <tr key={i}>
                        <td style={{ fontWeight: 600 }}>{c.city_name}</td>
                        <td>
                          <span className={`badge ${c.grade === 'A' ? 'b-accepted' : c.grade === 'B' ? 'b-viewed' : 'b-draft'}`}>
                            {c.grade}
                          </span>
                        </td>
                        <td style={{ textAlign: 'center' }}>{c.screens}</td>
                        <td style={{ textAlign: 'center' }}>{durationShort(c)}</td>
                        {/* Slot metadata — pre-migration rows lack these
                            columns, so we fall back to the historical
                            defaults (10s, 100/day) rather than showing —. */}
                        <td style={{ textAlign: 'center' }}>{c.slot_seconds ?? 10}s</td>
                        <td style={{ textAlign: 'center' }}>
                          {c.slots_per_day ?? 100}
                          {c.slots_override_reason && (
                            <span
                              title={c.slots_override_reason}
                              style={{ marginLeft: 4, color: '#ffb74d', fontSize: '.7rem' }}
                            >
                              *
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right', color: 'var(--gray)', textDecoration: 'line-through', fontSize: '.78rem' }}>
                          {formatCurrency(c.listed_rate)}
                        </td>
                        <td style={{ textAlign: 'right', color: '#81c784', fontWeight: 600 }}>
                          {formatCurrency(c.offered_rate)}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 700 }}>
                          {formatCurrency(c.campaign_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Totals */}
            {/* GST row reads the per-quote gst_rate so "No GST" quotes
                don't display a phantom 18% line. Fallback to 0.18 for
                rows that predate the gst_rate migration. */}
            {(() => {
              const rate = quote.gst_rate !== null && quote.gst_rate !== undefined
                ? Number(quote.gst_rate)
                : 0.18
              const pct = Math.round(rate * 100)
              return (
                <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <div className="sum-row"><span>Subtotal</span><span>{formatCurrency(quote.subtotal)}</span></div>
                  {rate > 0 ? (
                    <div className="sum-row"><span>GST ({pct}%)</span><span>{formatCurrency(quote.gst_amount)}</span></div>
                  ) : (
                    <div className="sum-row" style={{ color: 'var(--text-muted)' }}><span>No GST</span><span>—</span></div>
                  )}
                  <div className="sum-tot">
                    <span>Total</span>
                    <span style={{ fontFamily: 'var(--font-display)', fontSize: '1.4rem' }}>{formatCurrency(quote.total_amount)}</span>
                  </div>
                </div>
              )
            })()}
          </div>

          {/* Phase 963.83 — owner only: who does the work of a Won Other Media quote, and how far it is. */}
          {isAdminViewer && quote.status === 'won' && quote.segment === 'PRIVATE' && quote.media_type === 'OTHER_MEDIA' && <QuoteWorkCard key={quote.id} quote={quote} lines={cities} justWon={justWon === quote.id} onAsked={() => setJustWon('')} />}

          {/* Payment Summary */}
          <PaymentSummary totalAmount={quote.total_amount} totalPaid={totalPaid} hasFinalPayment={hasFinalPayment} payments={payments} />

          {/* Phase 230 — Operations: live photos the field team sent back
              (self-hides when there are no requests). */}
          <OpsLivePhotos quote={quote} profile={profile} refreshKey={opsPhotoKey} />

          {/* Phase 34D — incentive forecast. Hidden for admin + for
              already-won/lost quotes. Tells the rep how much closing
              this quote this month bumps their incentive. */}
          {!isViewOnly && <IncentiveForecastCard quote={quote} />}

          {/* Phase 930 — owner-only cost + profit on Other Media quotes (renders nothing for others). */}
          <QuoteProfitCard quote={quote} lines={cities} />

          {/* Won quote actions — Create Renewal stays here so the
              renewal CTA is visible at the bottom of the quote.
              The previous "Edit Campaign Dates" / "Edit Client Details"
              buttons opened a modal that was never rendered (dead state);
              full editing now lives on the Edit button in the header
              and is available for every status except 'lost'. */}
          {quote.status === 'won' && !isViewOnly && (
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn btn-y btn-sm" onClick={() => navigate(`/quotes/renew/${id}`)}>
                Create Renewal Quote
              </button>
            </div>
          )}

          {/* Add payment button — both admin and sales can add */}
          {quote.status !== 'lost' && !hasFinalPayment && !isViewOnly && (
            <div style={{ textAlign: 'center' }}>
              <button className="btn btn-y" onClick={() => { fetchPayments(); setShowPaymentModal(true) }}>
                <CreditCard size={15} /> Add Payment
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Payments Tab ── */}
      {activeTab === 'payments' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <PaymentSummary totalAmount={quote.total_amount} totalPaid={totalPaid} hasFinalPayment={hasFinalPayment} payments={payments} />
          <PaymentHistory
            payments={payments}
            loading={paymentsLoading}
            onEdit={isViewOnly ? undefined : (p => { setEditingPayment(p); setShowEditPayment(true) })}
            onDelete={isViewOnly ? undefined : handleDeletePayment}
          />
          {quote.status !== 'lost' && !hasFinalPayment && !isViewOnly && (
            <div style={{ textAlign: 'center', paddingBottom: 8 }}>
              <button className="btn btn-y" onClick={() => setShowPaymentModal(true)}>
                <CreditCard size={15} /> Add Payment
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Follow-ups Tab ── */}
      {activeTab === 'followups' && !isViewOnly && (
        <div className="card">
          <FollowUpList quoteId={id} assignedTo={quote.created_by} />
        </div>
      )}

      {/* ── Payment Modal ── */}
      {showPaymentModal && (
        <PaymentModal
          quote={quote}
          totalPaid={totalPaid}
          existingPayments={payments}
          onClose={() => setShowPaymentModal(false)}
          onSave={async (paymentData) => {
            const result = await addPayment(paymentData)
            if (!result.error) {
              fetchPayments()
              fetchQuoteById(id)
            }
            return result
          }}
        />
      )}

      {/* ── Edit Payment Modal ── */}
      {showEditPayment && editingPayment && (
        <PaymentModal
          quote={quote}
          totalPaid={totalPaid - (editingPayment.amount_received || 0)}
          existingPayments={payments.filter(p => p.id !== editingPayment.id)}
          initialPayment={editingPayment}
          onClose={() => { setShowEditPayment(false); setEditingPayment(null) }}
          onSave={async (paymentData) => {
            const result = await updatePayment(editingPayment.id, paymentData)
            if (!result.error) {
              fetchPayments()
              fetchQuoteById(id)
            }
            return result
          }}
        />
      )}

      {/* ── Won Modal — collect payment when marking Won ──
          Only way to mark Won is by recording a payment. The previous
          "Skip Payment for Now" button flipped status to Won with no
          payment, which caused the Won Revenue KPI and Active Campaigns
          to show quotes that had nothing received. Removed so the
          business rule "no payment = no Won" is enforced at the UI. */}
      {showWonModal && (
        <WonPaymentModal
          quote={quote}
          totalPaid={totalPaid}
          hasProof={(hookPayments || []).some(p => p.proof_path && p.approval_status !== 'rejected')}
          onConfirm={handleWonWithPayment}
          onClose={() => setShowWonModal(false)}
        />
      )}

      {/* Phase 235 — send the quote by email from the app (Resend) */}
      {emailModal.open && (
        <SendEmailModal
          open={emailModal.open}
          kind="quote"
          title="Email quote to client"
          defaultTo={emailModal.to}
          defaultSubject={emailModal.subject}
          defaultBody={emailModal.body}
          pdfUrl={emailModal.pdfUrl}
          pdfName={emailModal.pdfName}
          relatedId={quote?.id}
          onClose={() => setEmailModal({ open: false })}
          onSent={() => logQuoteTouch('email', `Email · proposal ${emailModal.ref || ''} · sent from app${emailModal.pdfUrl ? ' · PDF attached' : ''}`)}
        />
      )}
    </div>
  )
}

// WonPaymentModal extracted to src/components/payments/WonPaymentModal.jsx
// so the govt detail page can share the same flow.
