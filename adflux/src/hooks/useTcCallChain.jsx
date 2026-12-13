// src/hooks/useTcCallChain.jsx
//
// Telecaller redesign: the call chain shared by the new /tc/* pages (Today, Follow-ups).
// It is a COPY of TelecallerV2.quickLogCall + its after-save steps (frozen §28 chain:
// tel: -> audit -> activity row -> 1.5s -> PostCallOutcomeModal, then reassign nudge /
// WhatsApp prompt). Moved here unchanged from TcTodayV2 so the new pages hold ONE copy.
// TelecallerV2 itself is not touched. Keep identical to it until the switch (step 8).
//
// Use: const { quickLogCall, callModals } = useTcCallChain({ onSaved })
//      render {callModals} once on the page.

import { useRef, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/authStore'
import TcOutcomeSheet from '../components/tc/TcOutcomeSheet'
import WhatsAppPromptModal from '../components/leads/WhatsAppPromptModal'
import ReassignSuggestModal from '../components/leads/ReassignSuggestModal'
import ReassignModal from '../components/leads/ReassignModal'
import { logCallAudit } from '../utils/callAudit'
import { markCallStart } from '../utils/callTimer'
import { rememberPendingCall, attachPendingActivityId, clearPendingCall } from '../utils/pendingCall'
import { dialPhone } from '../utils/openExternal'
import { pushToast } from '../components/v2/Toast'
import { isSalesNew } from '../utils/salesTrial'
import { checkReassignNudge, dismissReassignNudge } from '../utils/reassignNudge'

export function cleanPhone(raw) {
  if (!raw) return null
  const d = String(raw).replace(/\D/g, '')
  if (d.length < 10) return null
  return d.length === 10 ? '91' + d : d
}

// Run fn now if the app is in front, else the next time it comes to the front.
// One waiting message at a time (a second failed call before she returns does not stack toasts).
let waitingFn = null
function whenVisible(fn) {
  if (document.visibilityState === 'visible') return fn()
  if (waitingFn) { waitingFn = fn; return }
  waitingFn = fn
  const h = () => {
    if (document.visibilityState !== 'visible') return
    document.removeEventListener('visibilitychange', h)
    const f = waitingFn; waitingFn = null
    f?.()
  }
  document.addEventListener('visibilitychange', h)
}

export default function useTcCallChain({ onSaved } = {}) {
  const navigate = useNavigate()
  const location = useLocation()
  const profile = useAuthStore(s => s.profile)
  // Sales trial reps (utils/salesTrial) come back to their own Today page.
  const home = isSalesNew(profile) ? '/s/today' : '/tc/today'
  // Design: after an outcome she lands on Today with the next lead. Done once the WhatsApp step ends,
  // because the pop-ups live on the page that made the call.
  const goToday = () => { if (location.pathname !== home) navigate(home) }
  const [callLead, setCallLead] = useState(null)
  const [postCallOpen, setPostCallOpen] = useState(false)
  const [pendingActivityId, setPendingActivityId] = useState(null)
  const callingRef = useRef(false)
  const [waPrompt, setWaPrompt] = useState(null)
  const [reassignSuggest, setReassignSuggest] = useState(null)
  const [reassignLead, setReassignLead] = useState(null)

  // Copy of TelecallerV2.quickLogCall — the frozen call chain. Do not change here alone.
  async function quickLogCall(lead) {
    if (callingRef.current) return
    if (!lead?.id || !profile?.id) return
    if (lead.do_not_call) {
      pushToast(`${lead.name || 'This lead'} is marked Do Not Call. Open the lead to lift the flag.`, 'danger')
      return
    }
    const phone = cleanPhone(lead.phone)
    if (!phone) {
      pushToast('No phone on this lead — open the lead and add the mobile number first.', 'danger')
      return
    }
    callingRef.current = true
    setTimeout(() => { callingRef.current = false }, 2500)
    setCallLead(lead)
    rememberPendingCall({
      leadId: lead.id, leadName: lead.name, leadCompany: lead.company,
      phone: lead.phone, userId: profile.id,
    })
    dialPhone(phone)
    logCallAudit(supabase, { userId: profile.id, leadId: lead.id, phone: lead.phone })
    markCallStart(lead.id)
    setTimeout(async () => {
      const { data: actRow, error: insErr } = await supabase
        .from('lead_activities')
        .insert([{
          lead_id: lead.id, activity_type: 'call', outcome: null,
          notes: `Call → ${lead.phone}`, created_by: profile.id,
        }])
        .select('id')
        .single()
      if (insErr) {
        if (insErr.code === '23505' || /duplicate key|uniq_lead_activities/i.test(insErr.message || '')) {
          const { data: existing } = await supabase
            .from('lead_activities').select('id')
            .eq('lead_id', lead.id).eq('created_by', profile.id).eq('activity_type', 'call')
            .order('created_at', { ascending: false }).limit(1).maybeSingle()
          setPendingActivityId(existing?.id || null)
          setTimeout(() => setPostCallOpen(true), 1500)
          return
        }
        // No internet (or another failure): still open the outcome box, so it is there when she comes
        // back from the dialer; saving with no row id inserts the call row. The message waits until the
        // app is in front again (a toast shown behind the dialer is gone before she returns).
        setPendingActivityId(null)
        setTimeout(() => setPostCallOpen(true), 1500)
        whenVisible(() => pushToast(
          navigator.onLine === false
            ? 'No internet. Pick the call result. If it does not save, tap it again when the internet is back.'
            : `Could not log the call (${insErr.message}). Pick the result to save it.`, 'warning'))
        return
      }
      setPendingActivityId(actRow?.id || null)
      attachPendingActivityId(actRow?.id || null)
      setTimeout(() => setPostCallOpen(true), 1500)
      const telTapMs = Date.now()
      setTimeout(() => {
        import('../utils/callLogReader').then(({ fetchAndPatchCallDuration }) => {
          fetchAndPatchCallDuration({
            userId: profile.id, leadId: lead.id, phone: lead.phone, telTapMs,
            activityId: actRow?.id || null, onlyIfMissing: true,
          }).catch(() => {})
        }).catch(() => {})
      }, 60_000)
    }, 0)
  }

  // Open the outcome box for a call already logged (resume / 'Set outcome').
  function openOutcome(lead, activityId) {
    setCallLead(lead)
    setPendingActivityId(activityId || null)
    setPostCallOpen(true)
  }

  // Step 4: the new 3-button outcome box (TcOutcomeSheet); PostCallOutcomeModal is not used here.
  const callModals = (
    <>
      <TcOutcomeSheet
        open={postCallOpen}
        lead={callLead}
        pendingActivityId={pendingActivityId}
        meeting={home !== '/tc/today'}
        onSettled={() => onSaved?.()}
        onClose={() => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          clearPendingCall()
        }}
        onSaved={async ({ outcome, quote, whatsapp } = {}) => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          clearPendingCall()
          onSaved?.()
          const lead = callLead
          if (!lead?.id) return
          // Step 4: "Send a quote" opens the quote form with the lead filled in (same prefill as LeadDetailV2).
          if (quote) {
            navigate(lead.segment === 'GOVERNMENT' ? '/quotes/new' : '/tc/quote/new', { state: { prefill: {
              client_name: lead.name || '', client_company: lead.company || '',
              client_phone: lead.phone || '', client_email: lead.email || '',
              client_address: '', client_notes: lead.notes || '',
              lead_id: lead.id, segment: lead.segment || 'PRIVATE',
            } } })
            return
          }
          // Owner 10 Dec 2026: the WhatsApp box opens after EVERY outcome (old Telecaller page behaviour).
          // "Send details on WhatsApp" skips the reassign prompt so its note stays true; otherwise the
          // reassign prompt wins, as on the old page.
          if (!whatsapp && profile?.id && outcome !== 'negative') {
            const nudge = await checkReassignNudge(supabase, { leadId: lead.id, userId: profile.id })
            if (nudge != null) { setReassignSuggest({ lead, count: nudge }); return }
          }
          if (!lead.wa_opt_out) {
            const { data } = await supabase.from('leads').select('stage').eq('id', lead.id).maybeSingle()
            // Not answered gets its own 'tried calling you' message (owner 10 Dec 2026); stage text would be wrong.
            // Lost / Working are set by saveTcOutcome in the background, so the read above can still show the old stage.
            const cur = data?.stage || lead.stage
            const stage = outcome === 'no_answer' ? 'no_answer' : outcome === 'nurture' ? 'Nurture'
              : outcome === 'negative' && cur !== 'Won' ? 'Lost'
              : outcome === 'positive' && cur === 'New' ? 'Working'
              : cur === 'Lost' ? 'Working'   // Phase 848: a call-back booked on a Lost lead reopens it (DB, in the background)
              : (cur || 'post_call')
            // ring on the WhatsApp box reads the stage: a just-lost lead shows 0, not its old score
            const shown = stage === 'Lost' ? 'Lost' : cur === 'Lost' ? 'Working' : null
            setTimeout(() => setWaPrompt({ stage, lead: shown ? { ...lead, stage: shown } : lead }), 200)
          } else goToday()
        }}
      />
      <WhatsAppPromptModal
        open={!!waPrompt}
        stage={waPrompt?.stage}
        lead={waPrompt?.lead}
        profile={profile}
        variant="tc"
        onClose={() => { setWaPrompt(null); goToday() }}
      />
      <ReassignSuggestModal
        open={!!reassignSuggest}
        lead={reassignSuggest?.lead}
        count={reassignSuggest?.count}
        onReassign={() => { setReassignLead(reassignSuggest.lead); setReassignSuggest(null) }}
        onKeep={() => {
          if (reassignSuggest?.lead && profile?.id) dismissReassignNudge(profile.id, reassignSuggest.lead.id)
          setReassignSuggest(null)
          goToday()
        }}
      />
      {reassignLead && (
        <ReassignModal
          lead={reassignLead}
          onClose={() => { setReassignLead(null); goToday() }}
          onSaved={() => { setReassignLead(null); onSaved?.(); goToday() }}
        />
      )}
    </>
  )

  return { quickLogCall, openOutcome, callModals }
}
