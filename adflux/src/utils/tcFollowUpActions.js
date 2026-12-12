// src/utils/tcFollowUpActions.js
//
// Telecaller redesign step 3: Mark done + Snooze for the new /tc/followups page.
// COPY of FollowUpsV2.markDone (Phase 128/154/186/234 call gate) and FollowUpsV2.snooze
// (Phase 132: next workday from max(today, its date), Sunday -> Monday). FollowUpsV2 is
// sales-frozen and not touched; keep these identical to it until the switch (step 8).
// The new page shows one row per lead, so each action runs on all that lead's open rows.

import { supabase } from '../lib/supabase'
import { istTodayISO, istNowPlusHoursDateTime } from './istDate'
import { confirmDialog } from '../components/v2/ConfirmDialog'
import { scheduleFollowUpAlarm, cancelFollowUpAlarm } from './scheduleFollowUpAlarm'
import { pushToast } from '../components/v2/Toast'

const last10 = p => String(p || '').replace(/\D/g, '').slice(-10)

// rows: open follow_ups of one lead (or one quote). Returns true when closed.
export async function markFollowUpsDone(rows, { userId, name, phone }) {
  const row = rows[0]
  const isPaymentRow = rows.every(r => !!r.note && r.note.startsWith('Payment collection'))
  const clean = last10(phone)
  if (!isPaymentRow && clean.length === 10) {
    const { data: calls } = await supabase
      .from('call_logs')
      .select('client_phone')
      .eq('user_id', userId)
      .gte('call_at', istTodayISO() + 'T00:00:00+05:30')
    if (!(calls || []).some(c => last10(c.client_phone) === clean)) {
      await confirmDialog({
        title: 'Call them first',
        message: `You haven't called ${name || 'this lead'} today. Tap Call first — then you can mark this follow-up done.`,
        confirmLabel: 'OK',
      })
      return false
    }
  } else if (!isPaymentRow && row.lead_id) {
    const { data: acts } = await supabase
      .from('lead_activities')
      .select('id')
      .eq('created_by', userId)
      .eq('lead_id', row.lead_id)
      .gte('created_at', istTodayISO() + 'T00:00:00+05:30')
      .limit(1)
    if (!acts || acts.length === 0) {
      await confirmDialog({
        title: 'Log something first',
        message: `${name || 'This lead'} has no phone on file. Log a call, meeting or note for them today before you mark this follow-up done.`,
        confirmLabel: 'OK',
      })
      return false
    }
  }
  const { error } = await supabase
    .from('follow_ups')
    .update({ is_done: true, done_at: new Date().toISOString() })
    .in('id', rows.map(r => r.id))
  if (error) throw error
  rows.forEach(r => cancelFollowUpAlarm(r.id).catch(() => {}))
  return true
}

export function snoozeDate(followUpDate) {
  const todayIso = istTodayISO()
  const base = (followUpDate && followUpDate > todayIso) ? followUpDate : todayIso
  const d = new Date(base + 'T00:00:00')
  d.setDate(d.getDate() + 1)
  if (d.getDay() === 0) d.setDate(d.getDate() + 1)  // Sun -> Mon
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// Design 'Snooze 1 hour': every row moves to now + 1 hour (IST), kept inside office hours.
export async function snoozeOneHour(rows) {
  const today = istTodayISO()
  const t = istNowPlusHoursDateTime(1)
  // Only inside office hours (10:00-19:30). Early morning -> today 11:00 (Sunday -> Monday); late -> next workday 11:00.
  const sunday = new Date(`${today}T00:00:00`).getDay() === 0
  const to = t.date === today && !sunday && t.time >= '10:00' && t.time <= '19:30' ? t
    : t.date === today && t.time < '10:00' && !sunday ? { date: today, time: '11:00' }
    : { date: snoozeDate(today), time: '11:00' }
  const { error } = await supabase.from('follow_ups').update({ follow_up_date: to.date, follow_up_time: to.time }).in('id', rows.map(r => r.id))
  if (error) throw error
  for (const row of rows) {
    cancelFollowUpAlarm(row.id)
      .then(() => scheduleFollowUpAlarm({ ...row, follow_up_date: to.date, follow_up_time: to.time }))
      .catch(() => {})
  }
  return to
}

// Each row moves by the FollowUpsV2 rule; returns the new date of the first row.
export async function snoozeFollowUps(rows) {
  for (const row of rows) {
    const newDate = snoozeDate(row.follow_up_date)
    const { error } = await supabase.from('follow_ups').update({ follow_up_date: newDate }).eq('id', row.id)
    if (error) throw error
    cancelFollowUpAlarm(row.id)
      .then(() => scheduleFollowUpAlarm({ ...row, follow_up_date: newDate }))
      .catch(() => {})
  }
  return snoozeDate(rows[0].follow_up_date)
}

// Payment chase "+10 days" (copy of FollowUpsV2.pushDays, Phase 186): from max(today, its date),
// Sunday -> Monday, date only, alarm moved. No call gate (a payment chase is not a call).
export async function pushPaymentDays(rows, n = 10) {
  const today = istTodayISO()
  let first = null
  for (const row of rows) {
    const d = new Date(`${row.follow_up_date && row.follow_up_date > today ? row.follow_up_date : today}T00:00:00`)
    d.setDate(d.getDate() + n)
    if (d.getDay() === 0) d.setDate(d.getDate() + 1)
    const nd = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    const { error } = await supabase.from('follow_ups').update({ follow_up_date: nd }).eq('id', row.id)
    if (error) throw error
    cancelFollowUpAlarm(row.id).then(() => scheduleFollowUpAlarm({ ...row, follow_up_date: nd })).catch(() => {})
    first = first || nd
  }
  return first
}

// After "I'm here" is saved, close that meeting's booking (moved from SalesTodayV2; also used on the lead page).
// Skipped when the booking changed meanwhile (moved / closed by the meeting result's next date).
export async function closeMeetingBooking(fu) {
  if (!fu?.id) return
  const { data } = await supabase.from('follow_ups').select('follow_up_date, note, is_done').eq('id', fu.id).maybeSingle()
  if (!data || data.is_done || data.follow_up_date !== fu.follow_up_date || data.note !== fu.note) return
  const { data: upd, error } = await supabase.from('follow_ups').update({ is_done: true, done_at: new Date().toISOString() }).eq('id', fu.id).select('id')
  if (error || !upd?.length) pushToast('Meeting saved, but its booking stayed open - mark it done on Follow-ups.', 'warning')
  else cancelFollowUpAlarm(fu.id).catch(() => {})
}
