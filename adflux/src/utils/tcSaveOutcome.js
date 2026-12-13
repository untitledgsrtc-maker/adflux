// src/utils/tcSaveOutcome.js
//
// Telecaller redesign step 4: save steps for the new 3-button outcome box (TcOutcomeSheet).
// COPY of PostCallOutcomeModal.handleSave (frozen, NOT edited), same order:
//   1. patch the pending call activity with the outcome (awaited; the score trigger reads it)
//   then in the background:
//   a. capture open follow-up ids (before any stage change, Phase 97.3.1)
//   b. call_logs outcome patch (positive/negative -> connected, callback -> callback_requested;
//      no_answer leaves the tel-tap 'no_answer' row as it is) + duration patch
//   c. stage: positive on New -> Working; negative -> Lost; nurture (Maybe later) -> close old
//      follow-ups FIRST, then stage -> Nurture (the stage trigger books the 30-day check-in;
//      if it did not, e.g. already Nurture / Won / cadence paused, one is inserted here)
//   d. close every open follow-up on the lead + cancel their alarms
//   e. insert the next follow-up (if any) + schedule its alarm
//   f. close open lead_tasks for (lead, me)
// Differences, by design: outcome 'no_answer' (Phase 806 SQL), no meeting / nurture /
// lost-reason / notes inputs (the design has none).

import { supabase } from '../lib/supabase'
import { toastError, toastSuccess } from '../components/v2/Toast'
import { fetchAndPatchCallDuration } from './callLogReader'
import { getCallElapsed } from './callTimer'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from './scheduleFollowUpAlarm'
import { istTodayISO } from './istDate'
import { callClosable, keepMeetingBooking } from './followups'

export const OUTCOME_LABEL = {
  no_answer: 'Not answered',
  negative: 'Not interested',
  positive: 'Interested',
  callback: 'Busy, call me later',
  nurture: 'Maybe later',
}

// Date the check-in lands on (mirrors next_workday(today + days): Sunday -> Monday). Phase 848.
// Sales trial reps use 30 days (owner, 12 Dec 2026); telecallers stay on 15.
export function nurtureCheckInDate(days = 15) {
  const d = new Date(`${istTodayISO()}T00:00:00`)
  d.setDate(d.getDate() + days)
  if (d.getDay() === 0) d.setDate(d.getDate() + 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// follow: null = no new follow-up, else { date: 'YYYY-MM-DD', time: 'HH:MM' | '', note }
// Returns true when the core write worked.
// note: extra words after the outcome on the call's history line; doneMsg: the success toast.
export async function saveTcOutcome({ lead, pendingActivityId, userId, outcome, follow, note: extraNote, doneMsg, onSettled, nurtureDays = 15 }) {
  if (!userId || !lead?.id) { toastError(new Error('not signed in'), 'Could not save call outcome. Sign in again.'); return false }
  const label = OUTCOME_LABEL[outcome] || outcome
  const note = [`Call · ${label}`, extraNote].filter(Boolean).join(' · ')
  // Maybe later is a connected call (she spoke to them); lead_activities has no 'nurture' value, so it
  // saves as 'neutral' (as PostCallOutcomeModal does). The signal is stage -> Nurture.
  const dbOutcome = outcome === 'nurture' ? 'neutral' : outcome
  let { error } = pendingActivityId
    ? await supabase.from('lead_activities').update({ outcome: dbOutcome, notes: note }).eq('id', pendingActivityId)
    : await supabase.from('lead_activities').insert([{ lead_id: lead.id, activity_type: 'call', outcome: dbOutcome, notes: note, created_by: userId }])
  // The call row did reach the server (only its reply was lost, e.g. weak internet): fill in that row instead.
  if (error && !pendingActivityId && (error.code === '23505' || /duplicate key|uniq_lead_activities/i.test(error.message || ''))) {
    const { data: row } = await supabase.from('lead_activities').select('id')
      .eq('lead_id', lead.id).eq('created_by', userId).eq('activity_type', 'call').is('outcome', null)
      .order('created_at', { ascending: false }).limit(1).maybeSingle()
    if (row?.id) ({ error } = await supabase.from('lead_activities').update({ outcome: dbOutcome, notes: note }).eq('id', row.id))
  }
  if (error) { toastError(error, 'Could not save call outcome.'); return false }
  toastSuccess(doneMsg || 'Call outcome saved.')

  // A call keeps a booked meeting (owner rule 11 Dec), unless the lead is parked (Maybe later) or closed (Not interested) or this
  // call books a new meeting (the new booking replaces the old one).
  const keepMeeting = outcome !== 'nurture' && outcome !== 'negative' && !String(follow?.note || '').startsWith('Meeting \u2014')
  const closable = (q) => { const c = callClosable(q, istTodayISO()); return keepMeeting ? keepMeetingBooking(c) : c }
  ;(async () => {
    try {
      const { data: ids, error: earlySelErr } = await closable(supabase.from('follow_ups')
        .select('id').eq('lead_id', lead.id).eq('is_done', false))
      if (earlySelErr) console.warn('[tc-outcome] early SELECT failed; alarm cancel may miss:', earlySelErr.message)
      const earlyClosingIds = Array.isArray(ids) ? ids : []

      const clOutcome = outcome === 'positive' || outcome === 'negative' || outcome === 'nurture' ? 'connected'
        : outcome === 'callback' ? 'callback_requested' : null
      if (clOutcome) {
        const cutoff = new Date(Date.now() - 40 * 60 * 1000).toISOString()
        const { error: clOutErr } = await supabase.from('call_logs')
          .update({ outcome: clOutcome })
          .eq('user_id', userId).eq('lead_id', lead.id).gte('call_at', cutoff)
          .or('direction.is.null,direction.eq.outgoing')
        if (clOutErr) console.warn('[call-log-patch] update failed:', clOutErr.message)
      }
      if (lead.phone) {
        fetchAndPatchCallDuration({
          userId, leadId: lead.id, phone: lead.phone, telTapMs: Date.now(),
          activityId: pendingActivityId || null, fallbackSeconds: getCallElapsed(lead.id),
        }).catch(() => {})
      }

      if (outcome === 'positive' && lead.stage === 'New') {
        const { error: stageErr } = await supabase.from('leads')
          .update({ stage: 'Working', qualified_at: lead.qualified_at || new Date().toISOString() }).eq('id', lead.id)
        if (stageErr) toastError(stageErr, 'Stage auto-advance failed (lead saved).')
      } else if (outcome === 'negative' && lead.stage !== 'Lost' && lead.stage !== 'Won') {
        const { error: stageErr } = await supabase.from('leads')
          .update({ stage: 'Lost', lost_reason: null }).eq('id', lead.id)
        if (stageErr) toastError(stageErr, 'Stage auto-flip to Lost failed (lead saved).')
      }

      if (outcome === 'nurture') {
        // Close first: the stage change below books the check-in, which must stay open.
        const { error: closeErr } = await callClosable(supabase.from('follow_ups')
          .update({ is_done: true, done_at: new Date().toISOString() })
          .eq('lead_id', lead.id).eq('is_done', false), istTodayISO())
        if (closeErr) toastError(closeErr, 'Could not close the old follow-up — it may reappear; mark it done from Follow-ups.')
        if (earlyClosingIds.length) Promise.allSettled(earlyClosingIds.map(r => cancelFollowUpAlarm(r.id)))
        let stageErr = null
        if (!['Nurture', 'Won'].includes(lead.stage)) {
          ;({ error: stageErr } = await supabase.from('leads').update({ stage: 'Nurture' }).eq('id', lead.id))
          if (stageErr) toastError(stageErr, 'Could not move the lead to Nurture (call saved). Add a follow-up by hand.')
        }
        const { data: openFu } = await supabase.from('follow_ups').select('id')
          .eq('lead_id', lead.id).eq('is_done', false).limit(1)
        if (!stageErr && !openFu?.length) {
          const { error: fuErr } = await supabase.from('follow_ups').insert([{
            lead_id: lead.id, assigned_to: userId, follow_up_date: nurtureCheckInDate(nurtureDays), follow_up_time: '10:00',
            note: `Auto: ${nurtureDays}-day check-in`, is_done: false, cadence_type: lead.stage === 'Won' ? null : 'nurture',
          }])
          if (fuErr) toastError(fuErr, `Could not book the ${nurtureDays}-day check-in. Add a follow-up by hand.`)
        }
      } else {
        const { error: closeErr } = await closable(supabase.from('follow_ups')
          .update({ is_done: true, done_at: new Date().toISOString() })
          .eq('lead_id', lead.id).eq('is_done', false))
        if (closeErr) toastError(closeErr, 'Could not close the old follow-up — it may reappear; mark it done from Follow-ups.')
        if (earlyClosingIds.length) Promise.allSettled(earlyClosingIds.map(r => cancelFollowUpAlarm(r.id)))
      }

      if (follow?.date) {
        const fuRow = { lead_id: lead.id, assigned_to: userId, follow_up_date: follow.date, note: follow.note || `After call · ${label}`, is_done: false }
        if (follow.time) fuRow.follow_up_time = follow.time
        const res = await supabase.from('follow_ups').insert([fuRow]).select('id, is_done')
        const back = Array.isArray(res.data) ? res.data[0] : res.data
        if (res.error) toastError(res.error, 'Follow-up scheduled but DB write failed: ' + res.error.message)
        else if (back?.is_done === true) toastSuccess('This lead is closed - no follow-up was scheduled.')
        else if (back?.id) {
          scheduleFollowUpAlarm({
            id: back.id, lead_id: lead.id, lead_name: lead.name || lead.contact_name || 'Lead',
            follow_up_date: follow.date, follow_up_time: follow.time || null, note: fuRow.note,
          }).catch(e => console.warn('[tc-outcome] alarm schedule failed:', e?.message || e))
        }
      }

      await supabase.from('lead_tasks')
        .update({ status: 'done', completed_at: new Date().toISOString() })
        .eq('lead_id', lead.id).eq('assigned_to', userId).eq('status', 'open')
    } catch (e) {
      console.warn('[tc-outcome] background write failed:', e?.message || e)
      toastError(e, 'Some follow-up writes failed — refresh to recheck.')
    }
    // the page reloaded before these writes landed (stage change, follow-ups); reload once more
    onSettled?.()
  })()
  return true
}
