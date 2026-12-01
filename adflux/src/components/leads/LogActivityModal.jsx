// src/components/leads/LogActivityModal.jsx
//
// Phase 30G — full rebuild (8 May 2026). Owner spec called out:
//   1. GPS not auto-fetched (only on Log Call modal; Meeting / Note
//      required a manual "Capture GPS" button click).
//   2. Save button hidden when modal content is long — the whole pane
//      scrolls including the footer.
//   3. Native <input type="date"> shows nothing on iOS until tapped —
//      reps couldn't tell where to set the follow-up date.
//   4. No clear path to "schedule a follow-up" — Next action + Date
//      were two unrelated inputs at the bottom.
//   5. UX request: think like the rep / owner — what makes the daily
//      log easier?
//   6. Want some motion / satisfying feedback on save.
//   7. "Don't only patch — see surrounding code." Also touched the
//      modal CSS so head+foot are sticky for ALL lead modals.
//
// Behaviour now:
//   • GPS captures silently on mount; "Refresh" link replaces it.
//   • Sticky head + foot via CSS .lead-modal flex column. Save button
//     is always visible regardless of body length.
//   • Schedule-follow-up section: Today 5 PM / Tomorrow 11 AM /
//     Day after / Next week chips + a "Custom" toggle that reveals
//     a native date+time pair.
//   • Quick note templates per activity type. Tap a chip → notes
//     textarea gets pre-filled (or appended).
//   • If outcome=positive AND lead.stage='New', a one-line suggestion
//     appears: "Move stage to Working?" with [Yes] [Skip].
//   • Save button morphs to "✓ Saved" for 800ms before closing.
//
// Side effects on insert (unchanged from Phase 16, pre-existing
// triggers do this server-side):
//   • leads.contact_attempts_count++
//   • leads.last_contact_at = now()
//   • work_sessions.daily_counters bumped on call/meeting

import { useEffect, useMemo, useRef, useState } from 'react'
import {
  X, Phone, MessageCircle, Mail, Calendar, MapPin, Edit3, Loader2,
  RefreshCw, CheckCircle2, Sparkles,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import VoiceInput from '../voice/VoiceInput'
import { toastError, pushToast } from '../v2/Toast'
import MeetingLocationBlock from './MeetingLocationBlock'
import { getFollowUpPin, checkMeetingLocation } from '../../utils/meetingLocation'

const TYPE_META = {
  call:        { label: 'Call',        Icon: Phone,         showOutcome: true,  showDuration: true,
                 templates: [
                   'Connected · spoke with decision-maker',
                   'No answer · try again later',
                   'Budget confirmed · sending quote',
                   'Asked to call back tomorrow',
                 ] },
  whatsapp:    { label: 'WhatsApp',    Icon: MessageCircle, showOutcome: true,  showDuration: false,
                 templates: [
                   'Sent quote PDF',
                   'Sent intro + brochure',
                   'Confirmed meeting time',
                   'Awaiting response',
                 ] },
  email:       { label: 'Email',       Icon: Mail,          showOutcome: true,  showDuration: false,
                 templates: [
                   'Sent proposal',
                   'Sent invoice',
                   'Followed up on quote',
                   'Confirmed schedule',
                 ] },
  meeting:     { label: 'Meeting',     Icon: Calendar,      showOutcome: true,  showDuration: false,
                 templates: [
                   'Met decision-maker · discussed scope',
                   'Demo done · awaiting approval',
                   'Negotiated price',
                   'Site visit · evaluated location',
                 ] },
  site_visit:  { label: 'Site visit',  Icon: MapPin,        showOutcome: true,  showDuration: false,
                 templates: [
                   'Visited site · captured measurements',
                   'Discussed install plan',
                   'Met owner on site',
                   'Photos taken',
                 ] },
  note:        { label: 'Note',        Icon: Edit3,         showOutcome: false, showDuration: false,
                 templates: [
                   'Reminder: revisit next month',
                   'Client mentioned referral',
                   'Competitor info',
                   'Internal note',
                 ] },
}

function parseDuration(mmss) {
  const parts = (mmss || '').split(':').map(p => parseInt(p, 10))
  if (parts.length !== 2 || parts.some(Number.isNaN)) return null
  return parts[0] * 60 + parts[1]
}

// Build the schedule-follow-up quick chips. Each returns YYYY-MM-DD.
function buildFollowUpPresets() {
  const today = new Date()
  const fmt = (d) => d.toISOString().slice(0, 10)
  const tomorrow  = new Date(today); tomorrow.setDate(today.getDate() + 1)
  const dayAfter  = new Date(today); dayAfter.setDate(today.getDate() + 2)
  const nextWeek  = new Date(today); nextWeek.setDate(today.getDate() + 7)
  return [
    { key: 'today',     label: 'Today',     date: fmt(today) },
    { key: 'tomorrow',  label: 'Tomorrow',  date: fmt(tomorrow) },
    { key: 'day_after', label: 'Day after', date: fmt(dayAfter) },
    { key: 'next_week', label: 'Next week', date: fmt(nextWeek) },
  ]
}

export default function LogActivityModal({ lead, type = 'call', focusFollowup = false, onClose, onSaved }) {
  const profile = useAuthStore(s => s.profile)
  const meta = TYPE_META[type] || TYPE_META.note
  // Phase 31T — when the rep tapped the 'Follow-up' button on lead
  // detail, scroll the modal to the schedule-follow-up section on
  // mount so they don't have to scroll past the outcome chips.
  const followupRef = useRef(null)
  useEffect(() => {
    if (!focusFollowup) return
    // RAF gives the modal one paint cycle to mount before we scroll.
    const r = requestAnimationFrame(() => {
      followupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
    return () => cancelAnimationFrame(r)
  }, [focusFollowup])

  const [outcome, setOutcome]   = useState('')
  const [duration, setDuration] = useState('')
  const [notes, setNotes]       = useState('')
  const [nextAction, setNextAction] = useState('')
  const [nextDate, setNextDate]     = useState('')
  // Phase 32O — owner reported (11 May 2026, screenshot) the Schedule
  // follow-up section had date chips but no time picker. Voice flow
  // (Phase 31J) saved next_action_time from a Claude parse; manual
  // flow had no way to set it. Time picker is HH:MM, optional. Empty
  // string = no time (lands at start-of-day on reports). Pre-fills to
  // "10:00" when the rep picks a date chip so they don't have to type
  // "10:00" by hand for the most common case.
  const [nextTime, setNextTime]     = useState('')
  const [customOpen, setCustomOpen] = useState(false)
  const [gps, setGps]               = useState(null) // {lat, lng, acc}
  const [gpsBusy, setGpsBusy]       = useState(false)
  const [saving, setSaving]         = useState(false)
  const [saved, setSaved]           = useState(false) // Phase 30G — for the morph animation
  const [error, setError]           = useState('')
  const [locBlock, setLocBlock]     = useState(null)   // Phase 759: too far from the client's map pin
  const [locPin, setLocPin]         = useState(null)
  const presets = useMemo(buildFollowUpPresets, [])

  // Phase 30G — auto-capture GPS silently on mount. Owner saw the
  // Capture GPS button and asked why it wasn't already done.
  // Phase 93.17 — via shared resilient helper.
  useEffect(() => {
    if (!navigator.geolocation) return
    let cancelled = false
    setGpsBusy(true)
    ;(async () => {
      const { captureGps } = await import('../../utils/captureGps')
      const result = await captureGps({
        userId: profile?.id,
        lowAccuracyTimeout: 5000,
        highAccuracyTimeout: 20000,
      })
      if (cancelled) return
      if (result.coords) {
        setGps({
          lat: result.coords.lat,
          lng: result.coords.lng,
          acc: result.coords.accuracy,
        })
      }
      setGpsBusy(false)
    })()
    return () => { cancelled = true }
  }, [])

  // Phase 93.17 — manual refresh. skipLowAccuracy so user gets a
  // fresh high-accuracy reading on tap.
  async function refreshGps() {
    if (!navigator.geolocation || gpsBusy) return
    setGpsBusy(true); setError('')
    const { captureGps } = await import('../../utils/captureGps')
    const result = await captureGps({
      userId: profile?.id,
      skipLowAccuracy: true,
      highAccuracyTimeout: 20000,
    })
    if (result.coords) {
      setGps({
        lat: result.coords.lat,
        lng: result.coords.lng,
        acc: result.coords.accuracy,
      })
    } else if (result.error) {
      setError(`${result.error} — tap Refresh again to retry.`)
    }
    setGpsBusy(false)
  }

  function applyTemplate(text) {
    setNotes(prev => prev?.trim() ? `${prev}\n${text}` : text)
  }

  function pickPreset(date) {
    setNextDate(date)
    setCustomOpen(false)
    // Phase 32O — auto-fill 10:00 the first time a date chip is tapped,
    // so the rep gets a sane default. They can edit. If they explicitly
    // cleared the time earlier, don't refill.
    if (!nextTime) setNextTime('10:00')
  }

  // Phase 30G — owner-thinking suggestion. If rep marks the call
  // positive on a still-New lead, propose advancing the stage. They
  // can ignore (Skip) — purely advisory.
  const stageSuggestion = (outcome === 'positive' && lead?.stage === 'New')

  async function handleSave({ alsoAdvanceStage = false } = {}) {
    if (saving) return
    setError('')
    if (!notes.trim() && type !== 'call') {
      setError('Add a short note.')
      return
    }
    setSaving(true)
    // Phase 759 - the 100 m meeting rule (Phase 535) also applies here. A meeting or site visit
    // on a lead with a Google map pin must be logged within 100 m of it (an approved request
    // still allows it). This screen had no check: a rep could add the lead from the lead form
    // and then log the meeting from anywhere. No pin = allowed, as on the other meeting screens.
    if (type === 'meeting' || type === 'site_visit') {
      let pin = null, chk = null
      try {
        pin = await getFollowUpPin(lead.id, lead.company || lead.name)
        if (pin && gps) chk = await checkMeetingLocation({ userId: profile.id, pin, gps })
      } catch {
        setSaving(false)
        setError('Could not check your location against the client. Check your internet and save again.')
        return
      }
      if (pin) {
        if (!gps) {
          setSaving(false)
          setError(gpsBusy
            ? 'GPS is still finding your location. Wait a moment and save again.'
            : 'This client has a map location, so the meeting needs your GPS. Turn on Location, tap Refresh and save again.')
          return
        }
        if (!chk.allow) {
          setSaving(false)
          setLocPin(pin); setLocBlock(chk)
          setError(`You are ${chk.distanceM} m from the client. A meeting must be logged within 100 m - see the message below.`)
          return
        }
      }
      setLocBlock(null)
    }
    const row = {
      lead_id:          lead.id,
      activity_type:    type,
      outcome:          outcome || null,
      notes:            notes.trim() || null,
      next_action:      nextAction.trim() || null,
      next_action_date: nextDate || null,
      // Phase 32O — persist time alongside date. Column type is `time`
      // in Postgres (HH:MM:SS), but HH:MM is accepted and Postgres
      // pads :00. Null when rep didn't set a time.
      next_action_time: nextTime || null,
      created_by:       profile.id,
    }
    if (meta.showDuration) {
      const seconds = parseDuration(duration)
      if (seconds != null) row.duration_seconds = seconds
    }
    if (gps) {
      row.gps_lat        = gps.lat
      row.gps_lng        = gps.lng
      row.gps_accuracy_m = gps.acc
    }
    const { data: saved, error: err } = await supabase.from('lead_activities').insert([row]).select('notes')
    // Phase 633 — the 4th+ meeting on a lead this month is saved but not counted.
    if (!err && String(saved?.[0]?.notes || '').startsWith('Over monthly limit')) {
      pushToast('Saved - but this lead already had 3 meetings this month, so this one does not count toward your target.', 'warning')
    }
    if (err) {
      setSaving(false)
      setError('Save failed: ' + err.message)
      return
    }

    // Phase 30G — optional: advance lead stage on positive-on-new.
    // Phase 34Z.29 — both writes used to be fire-and-forget; if the
    // UPDATE or the activity INSERT failed the rep still saw "saved"
    // and the stage transition vanished silently. Now captures both
    // errors and toasts. The primary activity already inserted above,
    // so we don't unwind it — just surface the auto-advance failure.
    if (alsoAdvanceStage && stageSuggestion) {
      const { error: stageErr } = await supabase
        .from('leads')
        .update({ stage: 'Working', qualified_at: lead.qualified_at || new Date().toISOString() })
        .eq('id', lead.id)
      if (stageErr) {
        toastError(stageErr, 'Activity saved, but auto-advance to Working failed. Open the lead and flip the stage manually.')
      } else {
        const { error: histErr } = await supabase.from('lead_activities').insert([{
          lead_id:       lead.id,
          activity_type: 'status_change',
          notes:         'Stage → Working (auto-advanced from positive call)',
          created_by:    profile.id,
        }])
        if (histErr) {
          toastError(histErr, 'Stage moved to Working, but timeline note failed.')
        }
      }
    }

    setSaving(false)
    setSaved(true)
    // Brief success morph so the click feels confirmed before close.
    setTimeout(() => {
      onSaved?.()
      onClose?.()
    }, 700)
  }

  return (
    <div
      className="lead-modal-back"
      onClick={(e) => { if (e.target === e.currentTarget && !saving && !saved) onClose?.() }}
    >
      <div className="lead-modal lead-modal-stickyfoot" style={{ width: 'min(520px, calc(100% - 32px))' }}>
        {/* HEAD — sticky */}
        <div className="lead-modal-head">
          <div>
            <div className="lead-modal-title">
              <meta.Icon size={14} style={{ verticalAlign: 'middle', marginRight: 6 }} />
              Log {meta.label}
            </div>
            <div className="lead-card-sub">
              {lead?.name}{lead?.company ? ` · ${lead.company}` : ''}
            </div>
          </div>
          <button
            type="button"
            className="lead-btn lead-btn-sm"
            onClick={onClose}
            disabled={saving || saved}
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        {/* BODY — scrolls */}
        <div className="lead-modal-body">
          {meta.showOutcome && (
            <div>
              <label className="lead-fld-label">Outcome</label>
              <div className="lead-radio-grp">
                <span
                  className={`opt ${outcome === 'positive' ? 'on pos' : ''}`}
                  onClick={() => setOutcome(outcome === 'positive' ? '' : 'positive')}
                >
                  Positive
                </span>
                <span
                  className={`opt ${outcome === 'neutral' ? 'on' : ''}`}
                  onClick={() => setOutcome(outcome === 'neutral' ? '' : 'neutral')}
                >
                  Neutral
                </span>
                <span
                  className={`opt ${outcome === 'negative' ? 'on neg' : ''}`}
                  onClick={() => setOutcome(outcome === 'negative' ? '' : 'negative')}
                >
                  Negative
                </span>
              </div>
            </div>
          )}

          {/* Phase 30G — outcome-driven stage suggestion. Show only
              when positive-on-new. One-line nudge with Yes/Skip
              that doesn't gate the save. */}
          {stageSuggestion && (
            <div style={{
              display: 'flex', alignItems: 'center', gap: 10,
              background: 'var(--tint-yellow, rgba(255,230,0,0.14))',
              border: '1px solid var(--tint-yellow-bd, rgba(255,230,0,0.50))',
              padding: '10px 12px', borderRadius: 8,
              fontSize: 12, color: 'var(--text)',
            }}>
              <Sparkles size={14} style={{ color: 'var(--accent, #FFE600)' }} />
              <span style={{ flex: 1 }}>
                {/* Phase 31P — Working renamed to Follow-up in UI. */}
                Positive on a New lead — also move stage to <b>Follow-up</b>?
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                You can pick on Save.
              </span>
            </div>
          )}

          {meta.showDuration && (
            <div>
              <label className="lead-fld-label">Duration (mm:ss) — optional</label>
              <input
                className="lead-inp"
                value={duration}
                onChange={e => setDuration(e.target.value)}
                placeholder="04:12"
                inputMode="numeric"
              />
            </div>
          )}

          {/* Phase 30G — quick-note templates. Tap any chip to fill
              the notes box. Multiple taps append on new lines. */}
          <div>
            <label className="lead-fld-label">
              Quick note <span style={{ fontWeight: 400, color: 'var(--text-subtle)' }}>(tap to fill)</span>
            </label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
              {meta.templates.map(t => (
                <button
                  key={t}
                  type="button"
                  className="lead-btn lead-btn-sm"
                  style={{ fontSize: 12, padding: '4px 9px' }}
                  onClick={() => applyTemplate(t)}
                >
                  {t}
                </button>
              ))}
            </div>
            {/* Phase 33F (K4) — voice mic on Notes textarea. Rep can
                speak Gujarati / Hindi / English; transcript auto-fills. */}
            <VoiceInput
              multiline
              rows={3}
              value={notes}
              onChange={setNotes}
              placeholder={
                type === 'call'    ? 'What was discussed? Decision-maker? Budget? Next step?'
              : type === 'meeting' ? 'Who attended, what was agreed, next step.'
              : 'Short note…'
              }
              languageHint="gu"
            />
          </div>

          {/* Phase 30G — schedule follow-up section. Promoted from
              two unrelated inputs ("Next action" + "Date") to a single
              clearly-labelled box with quick-pick chips.
              Phase 31T — followupRef wired so the 'Follow-up' button
              on lead detail scrolls the modal to this section on mount. */}
          <div
            ref={followupRef}
            style={{
              border: '1px solid var(--border-soft, rgba(255,255,255,.08))',
              borderRadius: 10, padding: 12, background: 'rgba(255,255,255,.02)',
              scrollMarginTop: 16,
            }}>
            <label className="lead-fld-label" style={{ marginBottom: 8 }}>
              Schedule follow-up <span style={{ fontWeight: 400, color: 'var(--text-subtle)' }}>(optional)</span>
            </label>
            <input
              className="lead-inp"
              value={nextAction}
              onChange={e => setNextAction(e.target.value)}
              placeholder="What's the next step? — send quote, demo, call back…"
              style={{ marginBottom: 10 }}
            />
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {presets.map(p => (
                <button
                  key={p.key}
                  type="button"
                  className={`lead-btn lead-btn-sm ${nextDate === p.date ? 'lead-btn-primary' : ''}`}
                  onClick={() => pickPreset(p.date)}
                  style={{ fontSize: 12, padding: '6px 11px' }}
                >
                  {p.label}
                </button>
              ))}
              <button
                type="button"
                className={`lead-btn lead-btn-sm ${customOpen ? 'lead-btn-primary' : ''}`}
                onClick={() => setCustomOpen(v => !v)}
                style={{ fontSize: 12, padding: '6px 11px' }}
              >
                <Calendar size={11} style={{ marginRight: 4, verticalAlign: 'middle' }} />
                Custom
              </button>
              {nextDate && (
                <button
                  type="button"
                  className="lead-btn lead-btn-sm"
                  style={{ fontSize: 12, padding: '6px 11px', color: 'var(--text-muted)' }}
                  onClick={() => { setNextDate(''); setNextTime(''); setCustomOpen(false) }}
                >
                  Clear
                </button>
              )}
            </div>
            {customOpen && (
              <div style={{ marginTop: 10 }}>
                <label className="lead-fld-label">Pick exact date</label>
                <input
                  className="lead-inp"
                  type="date"
                  value={nextDate}
                  onChange={e => setNextDate(e.target.value)}
                />
              </div>
            )}
            {/* Phase 32O — time picker appears once a date is set. Owner
                screenshot (11 May 2026) showed the modal had no way to
                set follow-up time, even though the column has existed
                since Phase 31J. Default 10:00 pre-fills on first chip
                tap (see pickPreset). Reps can clear or edit. */}
            {nextDate && (
              <div style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <label className="lead-fld-label" style={{ marginBottom: 0 }}>Time</label>
                <input
                  className="lead-inp"
                  type="time"
                  value={nextTime}
                  onChange={e => setNextTime(e.target.value)}
                  style={{ width: 130 }}
                />
                {nextTime && (
                  <button
                    type="button"
                    className="lead-btn lead-btn-sm"
                    style={{ fontSize: 12, padding: '6px 11px', color: 'var(--text-muted)' }}
                    onClick={() => setNextTime('')}
                  >
                    No time
                  </button>
                )}
              </div>
            )}
            {nextDate && !customOpen && (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 8 }}>
                Follow-up scheduled for{' '}
                <b style={{ color: 'var(--text)' }}>
                  {nextDate}{nextTime ? ` · ${nextTime}` : ''}
                </b>
              </div>
            )}
          </div>

          {/* Phase 30G — GPS captured on mount; show pill + refresh
              link, no Capture GPS button. */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {gpsBusy && !gps ? (
              <span style={{ fontSize: 12, color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Loader2 size={11} style={{ animation: 'spin 1s linear infinite' }} /> Capturing location…
              </span>
            ) : gps ? (
              <>
                <span className="pill pill-success">
                  <MapPin size={11} style={{ marginRight: 4 }} />
                  {gps.lat.toFixed(4)}, {gps.lng.toFixed(4)} · ±{gps.acc}m
                </span>
                <button
                  type="button"
                  onClick={refreshGps}
                  disabled={gpsBusy}
                  style={{
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: 'var(--text-muted)', fontSize: 12,
                    display: 'inline-flex', alignItems: 'center', gap: 4,
                  }}
                >
                  <RefreshCw size={10} /> refresh
                </button>
              </>
            ) : (
              <button
                type="button"
                className="lead-btn lead-btn-sm"
                onClick={refreshGps}
                disabled={gpsBusy}
              >
                <MapPin size={11} /> <span>Capture GPS</span>
              </button>
            )}
          </div>

          {error && (
            <div
              style={{
                background: 'var(--danger-soft)',
                border: '1px solid var(--danger)',
                color: 'var(--danger)',
                borderRadius: 8, padding: '10px 14px', fontSize: 13,
              }}
            >
              {error}
            </div>
          )}
          {locBlock && (
            <MeetingLocationBlock
              block={locBlock}
              company={lead.company || lead.name}
              leadId={lead.id}
              userId={profile.id}
              pin={locPin}
              gps={gps}
            />
          )}
        </div>

        {/* FOOT — sticky. Phase 30G — Save button morphs to ✓ Saved
            on success for 700ms before the modal closes. */}
        <div className="lead-modal-foot">
          <button className="lead-btn" onClick={onClose} disabled={saving || saved}>Cancel</button>
          {stageSuggestion ? (
            <>
              <button
                className="lead-btn"
                onClick={() => handleSave({ alsoAdvanceStage: false })}
                disabled={saving || saved}
                title="Save activity without changing stage"
              >
                {saved ? '✓ Saved' : saving ? 'Saving…' : 'Save only'}
              </button>
              <button
                className="lead-btn lead-btn-primary"
                onClick={() => handleSave({ alsoAdvanceStage: true })}
                disabled={saving || saved}
              >
                {saved ? <><CheckCircle2 size={14} /> Saved</>
                       : saving ? 'Saving…'
                       /* Phase 31P — Working renamed to Follow-up. */
                       : 'Save + Move to Follow-up'}
              </button>
            </>
          ) : (
            <button
              className="lead-btn lead-btn-primary"
              onClick={() => handleSave({ alsoAdvanceStage: false })}
              disabled={saving || saved}
            >
              {saved ? <><CheckCircle2 size={14} /> Saved</>
                     : saving ? 'Saving…'
                     : 'Save activity'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
