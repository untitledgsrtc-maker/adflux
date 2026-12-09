// src/pages/v2/TcTodayV2.jsx
//
// New telecaller Today page, built to match _design_reference/telecaller_minimal.html
// (TELECALLER_REDESIGN_PLAN.md step 1). Lives at its own address (/tc/today) beside
// the current /telecaller page, which is NOT changed. Additive only (CLAUDE.md §45):
// - Same reads as TelecallerV2 (a subset), no new table, no trigger, no SQL.
// - The call chain below is a COPY of TelecallerV2.quickLogCall (frozen §28 chain:
//   tel: -> audit -> activity row -> 1.5s -> PostCallOutcomeModal). The modal itself
//   is mounted unchanged. Keep the two copies identical until the switch (step 8).
// - "Skip for now" is view-only (kept on this phone for today), it writes nothing.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Phone, MessageSquare, ChevronRight, CheckCircle2, Loader2, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { formatRelative } from '../../utils/formatters'
import DaySummaryCard from '../../components/work/DaySummaryCard'
import MorningGreetGate from '../../components/work/MorningGreetGate'
import EveningWrapBanner from '../../components/work/EveningWrapBanner'
import PostCallOutcomeModal from '../../components/leads/PostCallOutcomeModal'
import WhatsAppPromptModal from '../../components/leads/WhatsAppPromptModal'
import ReassignSuggestModal from '../../components/leads/ReassignSuggestModal'
import ReassignModal from '../../components/leads/ReassignModal'
import usePendingOutcomes from '../../hooks/usePendingOutcomes'
import { logCallAudit } from '../../utils/callAudit'
import { markCallStart } from '../../utils/callTimer'
import { rememberPendingCall, attachPendingActivityId, readPendingCall, clearPendingCall } from '../../utils/pendingCall'
import { dialPhone } from '../../utils/openExternal'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { pushToast } from '../../components/v2/Toast'
import { checkReassignNudge, dismissReassignNudge } from '../../utils/reassignNudge'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import '../../styles/tc-new.css'

function cleanPhone(raw) {
  if (!raw) return null
  const d = String(raw).replace(/\D/g, '')
  if (d.length < 10) return null
  return d.length === 10 ? '91' + d : d
}

const QUEUE_EXCLUDED = '("Won","Lost","QuoteSent","Negotiating","MeetingScheduled")'
const GROUP_ORDER = ['cb', 'new', 'int', 'old']
const INI_TONE = {
  cb:  ['var(--v2-tint-warning)', 'var(--v2-amber)'],
  new: ['var(--v2-tint-blue)', 'var(--v2-blue)'],
  int: ['var(--v2-tint-success)', 'var(--v2-green)'],
  old: ['var(--v2-bg-2)', 'var(--v2-ink-1)'],
}
const initials = n => String(n || '').replace(/[^A-Za-z ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?'

// "15:30:00" -> "3:30 PM"
function time12(t) {
  if (!t) return ''
  const [h, m] = String(t).split(':').map(Number)
  if (Number.isNaN(h)) return ''
  return `${h % 12 || 12}:${String(m || 0).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
function istTime12(iso) {
  try {
    return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true })
  } catch { return '' }
}

// Today's skipped leads live on this phone only (no DB write).
const skipKey = uid => `tcn-skip-${uid}-${istTodayISO()}`
const readSkips = uid => { try { return JSON.parse(localStorage.getItem(skipKey(uid)) || '[]') } catch { return [] } }

export default function TcTodayV2() {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)

  const [leads, setLeads] = useState([])
  const [callbacks, setCallbacks] = useState([])
  const [callsToday, setCallsToday] = useState(0)
  const [callTarget, setCallTarget] = useState(50)
  const [rejected, setRejected] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [skips, setSkips] = useState([])
  const [tcSession, setTcSession] = useState(null)
  const [checkingOut, setCheckingOut] = useState(false)

  // Call chain state (mirror of TelecallerV2).
  const [callLead, setCallLead] = useState(null)
  const [postCallOpen, setPostCallOpen] = useState(false)
  const [pendingActivityId, setPendingActivityId] = useState(null)
  const [pendingBump, setPendingBump] = useState(0)
  const callingRef = useRef(false)
  const [waPrompt, setWaPrompt] = useState(null)
  const [reassignSuggest, setReassignSuggest] = useState(null)
  const [reassignLead, setReassignLead] = useState(null)

  const { items: pendingItems, count: pendingCount } = usePendingOutcomes(profile?.id, pendingBump)

  useEffect(() => { if (profile?.id) setSkips(readSkips(profile.id)) }, [profile?.id])

  async function load(silent = false) {
    if (!silent) setLoading(true)
    const today = istTodayISO()
    const weekAgo = istTodayPlusDays(-7)
    const [leadsRes, callsRes, targetRes, cbRes, payRes, wsRes] = await Promise.all([
      // Same queue query as TelecallerV2 (oldest contact first, 50 rows).
      supabase.from('leads')
        .select('*')
        .eq('telecaller_id', profile.id)
        .not('stage', 'in', QUEUE_EXCLUDED)
        .order('last_contact_at', { ascending: true, nullsFirst: true })
        .limit(50),
      // Same "real call" rule as TelecallerV2 (>= 10s, not missed, tied to a lead).
      supabase.from('call_logs')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', profile.id)
        .gte('call_at', `${today}T00:00:00`)
        .gte('duration_seconds', 10)
        .or('direction.is.null,direction.neq.missed')
        .not('lead_id', 'is', null),
      supabase.from('daily_targets')
        .select('min_calls')
        .eq('user_id', profile.id)
        .is('effective_to', null)
        .maybeSingle(),
      // Call-backs due today + overdue 7 days (same window as the Today tile).
      supabase.from('follow_ups')
        .select('id, follow_up_date, follow_up_time, note, lead_id, leads(id, name, phone, company, city, segment, stage, source, heat, last_contact_at, do_not_call, wa_opt_out)')
        .eq('assigned_to', profile.id)
        .eq('is_done', false)
        .gte('follow_up_date', weekAgo)
        .lte('follow_up_date', today)
        .order('follow_up_date', { ascending: true })
        .order('follow_up_time', { ascending: true, nullsFirst: true })
        .limit(30),
      // Same source as the sales Home "Payment rejected" banner, last 7 days only.
      supabase.from('payments')
        .select('id, approval_status, rejection_reason, created_at, quote_id')
        .eq('received_by', profile.id)
        .eq('approval_status', 'rejected')
        .gte('created_at', `${weekAgo}T00:00:00+05:30`)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase.from('work_sessions')
        .select('check_out_at')
        .eq('user_id', profile.id)
        .eq('work_date', today)
        .maybeSingle(),
    ])
    if (leadsRes.error) {
      setLoadError(leadsRes.error.message || 'Could not load your list.')
    } else {
      setLoadError(null)
      setLeads(leadsRes.data || [])
    }
    setCallsToday(callsRes.count || 0)
    setCallTarget(Number(targetRes?.data?.min_calls) || 50)
    setCallbacks(cbRes?.data || [])
    setRejected(payRes?.data?.[0] || null)
    setTcSession(wsRes?.data || null)
    setLoading(false)
  }
  useEffect(() => { if (profile?.id) load() /* eslint-disable-next-line */ }, [profile?.id])
  useAutoRefresh(() => load(true), { enabled: !!profile?.id, pollSeconds: 20, userId: profile?.id })

  // Phase 250 restore (copy of TelecallerV2): reopen the outcome box for a call
  // the app was killed during.
  const restoredRef = useRef(false)
  useEffect(() => {
    if (restoredRef.current || !profile?.id || loading) return
    restoredRef.current = true
    const p = readPendingCall(profile.id)
    if (!p) return
    ;(async () => {
      let actId = p.activityId || null
      if (!actId) {
        const { data: orphan } = await supabase
          .from('lead_activities')
          .select('id')
          .eq('lead_id', p.leadId)
          .eq('created_by', profile.id)
          .eq('activity_type', 'call')
          .is('outcome', null)
          .gte('created_at', new Date(p.at - 60_000).toISOString())
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        actId = orphan?.id || null
      }
      const fromQueue = leads.find(l => l.id === p.leadId)
      setCallLead(fromQueue || { id: p.leadId, name: p.leadName, company: p.leadCompany, phone: p.phone })
      setPendingActivityId(actId)
      setPostCallOpen(true)
    })()
    /* eslint-disable-next-line */
  }, [profile?.id, loading])

  // Copy of TelecallerV2.doCheckOut (used by the evening DaySummaryCard).
  async function doCheckOut(source = 'manual') {
    if (checkingOut) return
    const safeSource = (source === 'manual' || source === 'auto_share' || source === 'auto_cron') ? source : 'manual'
    setCheckingOut(true)
    const today = istTodayISO()
    const { error } = await supabase.from('work_sessions')
      .update({ check_out_at: new Date().toISOString() })
      .eq('user_id', profile.id).eq('work_date', today)
    if (!error) {
      try {
        await supabase.from('work_sessions').update({ check_out_source: safeSource })
          .eq('user_id', profile.id).eq('work_date', today)
      } catch (_) { /* column may not exist yet */ }
    }
    setCheckingOut(false)
    if (error) { pushToast('Could not check out — try again.', 'danger'); return }
    load(true)
  }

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
        pushToast(`Could not log call: ${insErr.message}`, 'danger')
        return
      }
      setPendingActivityId(actRow?.id || null)
      attachPendingActivityId(actRow?.id || null)
      setTimeout(() => setPostCallOpen(true), 1500)
      const telTapMs = Date.now()
      setTimeout(() => {
        import('../../utils/callLogReader').then(({ fetchAndPatchCallDuration }) => {
          fetchAndPatchCallDuration({
            userId: profile.id, leadId: lead.id, phone: lead.phone, telTapMs,
            activityId: actRow?.id || null, onlyIfMissing: true,
          }).catch(() => {})
        }).catch(() => {})
      }, 60_000)
    }, 0)
  }

  // One list in design order: call-backs promised, new leads, interested, try again.
  const queue = useMemo(() => {
    const seen = new Set()
    const out = []
    for (const cb of callbacks) {
      const l = cb.leads
      if (!l || seen.has(l.id) || ['Won', 'Lost'].includes(l.stage)) continue
      seen.add(l.id)
      const late = cb.follow_up_date < istTodayISO()
      const why = late
        ? `Call-back was due ${new Date(cb.follow_up_date + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
        : (cb.follow_up_time ? `Promised ${time12(cb.follow_up_time)} call-back` : 'Call-back due today')
      out.push({ lead: l, g: 'cb', why, note: cb.note })
    }
    for (const l of leads) {
      if (seen.has(l.id)) continue
      seen.add(l.id)
      if (l.stage === 'New' && !l.last_contact_at) out.push({ lead: l, g: 'new', why: `New lead · ${formatRelative(l.created_at)}` })
      else if (l.heat === 'hot') out.push({ lead: l, g: 'int', why: 'Interested' })
      else out.push({ lead: l, g: 'old', why: l.last_contact_at ? `Try again · last call ${formatRelative(l.last_contact_at)}` : 'Try again' })
    }
    const rank = x => GROUP_ORDER.indexOf(x.g) + (skips.includes(x.lead.id) ? 10 : 0)
    return out
      .map((x, i) => ({ ...x, i, why: skips.includes(x.lead.id) ? 'Skipped today · call later' : x.why, g: skips.includes(x.lead.id) ? 'old' : x.g, r: rank(x) }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
  }, [callbacks, leads, skips])

  function skip(lead) {
    const next = [...skips.filter(id => id !== lead.id), lead.id]
    setSkips(next)
    try { localStorage.setItem(skipKey(profile.id), JSON.stringify(next)) } catch { /* private mode */ }
    pushToast(`${lead.name || 'Lead'} moved to the end of your list.`)
  }

  if (loading) {
    return (
      <div className="tcn">
        <div className="focus done" aria-live="polite">
          <Loader2 size={22} strokeWidth={1.6} className="spin" />
          <span>Loading your list…</span>
        </div>
      </div>
    )
  }

  const next = queue[0]
  const pct = callTarget > 0 ? Math.min(100, Math.round((callsToday / callTarget) * 100)) : 0
  const firstPending = pendingItems[0]

  return (
    <div className="tcn">
      <EveningWrapBanner />
      <MorningGreetGate />

      <div className="tcn-grid">
      <div className="tcn-main">
      <div className="dayline">
        <b className="num">{callsToday}</b>
        <span>of {callTarget} calls today</span>
        <div className="track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Calls done today">
          <i style={{ width: `${pct}%` }} />
        </div>
      </div>

      {rejected && (
        <div className="alertrow rose">
          <div className="tx">
            <b>Payment rejected</b>
            <span>{rejected.rejection_reason ? `Admin: "${rejected.rejection_reason}"` : 'Admin sent this back — check the payment.'}</span>
          </div>
          <button type="button" onClick={() => navigate(`/quotes/${rejected.quote_id}`)}>Re-record</button>
        </div>
      )}

      {pendingCount > 0 && firstPending && (
        <div className="alertrow amber">
          <div className="tx">
            <b>{pendingCount} call{pendingCount > 1 ? 's' : ''} need{pendingCount > 1 ? '' : 's'} an outcome</b>
            <span>{firstPending.lead?.name || firstPending.lead?.company || 'Lead'} · {istTime12(firstPending.created_at)}</span>
          </div>
          <button type="button" onClick={() => {
            setCallLead(firstPending.lead)
            setPendingActivityId(firstPending.activityId)
            setPostCallOpen(true)
          }}>Set outcome</button>
        </div>
      )}

      {loadError && (
        <div className="err" role="alert">
          <AlertTriangle size={16} strokeWidth={1.6} />
          <span>Could not load your list. {loadError}</span>
          <button type="button" onClick={() => load()}>Try again</button>
        </div>
      )}

      {next ? (
        <>
          <div className="focus">
            <span className={`tag t-${next.g}`}>{next.why}</span>
            <div className="head">
              <div className="ini" style={{ background: INI_TONE[next.g][0], color: INI_TONE[next.g][1] }}>{initials(next.lead.name || next.lead.company)}</div>
              <div style={{ minWidth: 0 }}>
                <h2>{next.lead.name || next.lead.company || 'Lead'}</h2>
                <div className="meta">{[next.lead.company, next.lead.city].filter(Boolean).join(' · ')}</div>
              </div>
            </div>
            {next.note && (
              <div className="info"><MessageSquare size={16} strokeWidth={1.6} /><span>{next.note}</span></div>
            )}
            <button type="button" className="cta" onClick={() => quickLogCall(next.lead)}>
              <Phone size={18} strokeWidth={1.6} />Call now
            </button>
            <button type="button" className="linkbtn" onClick={() => skip(next.lead)}>Skip for now</button>
          </div>
          {queue.length > 1 && (
            <button type="button" className="linkbtn" onClick={() => navigate('/leads')}>
              {queue.length - 1} more in your list <ChevronRight size={16} strokeWidth={1.6} />
            </button>
          )}
        </>
      ) : !loadError && (
        <div className="focus done">
          <span className="ok"><CheckCircle2 size={22} strokeWidth={1.6} /></span>
          <b>List done for today</b>
          <span>New leads will show up here.</span>
        </div>
      )}

      </div>

      {/* Evening report (self-gated to 7 PM+). Phone: below the call card. Wide screen: right column. */}
      <div className="tcn-side">
        <DaySummaryCard onCheckOut={doCheckOut} checkedOut={!!tcSession?.check_out_at} checkOutBusy={checkingOut} />
      </div>
      </div>

      {/* Unchanged outcome box + the same after-save steps as TelecallerV2. */}
      <PostCallOutcomeModal
        open={postCallOpen}
        lead={callLead}
        pendingActivityId={pendingActivityId}
        onClose={() => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          clearPendingCall()
        }}
        onSaved={async ({ nextAction } = {}) => {
          setPostCallOpen(false)
          setPendingActivityId(null)
          clearPendingCall()
          setPendingBump(b => b + 1)
          load(true)
          if (nextAction === 'meeting') return
          if (callLead?.id && profile?.id) {
            const nudge = await checkReassignNudge(supabase, { leadId: callLead.id, userId: profile.id })
            if (nudge != null) { setReassignSuggest({ lead: callLead, count: nudge }); return }
          }
          if (callLead?.id && !callLead?.wa_opt_out) {
            const { data } = await supabase.from('leads').select('stage').eq('id', callLead.id).maybeSingle()
            setTimeout(() => {
              setWaPrompt({ stage: data?.stage || callLead?.stage || 'post_call', lead: callLead })
            }, 200)
          }
        }}
        onLogMeeting={() => { if (callLead?.id) navigate(`/leads/${callLead.id}`) }}
      />
      <WhatsAppPromptModal
        open={!!waPrompt}
        stage={waPrompt?.stage}
        lead={waPrompt?.lead}
        profile={profile}
        onClose={() => setWaPrompt(null)}
      />
      <ReassignSuggestModal
        open={!!reassignSuggest}
        lead={reassignSuggest?.lead}
        count={reassignSuggest?.count}
        onReassign={() => { setReassignLead(reassignSuggest.lead); setReassignSuggest(null) }}
        onKeep={() => {
          if (reassignSuggest?.lead && profile?.id) dismissReassignNudge(profile.id, reassignSuggest.lead.id)
          setReassignSuggest(null)
        }}
      />
      {reassignLead && (
        <ReassignModal
          lead={reassignLead}
          onClose={() => setReassignLead(null)}
          onSaved={() => { setReassignLead(null); load(true) }}
        />
      )}
    </div>
  )
}
