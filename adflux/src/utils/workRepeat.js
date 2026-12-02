// Phase 766 - plain-language schedule and next date for a repeating task (work_templates row).
// Mirrors work__tpl_due on the server for display only; the server decides what is created.
// (own copy of the one-line date step so this file stays importable in plain node tests)
const addDaysISO = (ymd, n) => { const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

export const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [7, 'Sun']]
const SHORT = Object.fromEntries(WEEKDAYS)

// ISO weekday (1 = Monday ... 7 = Sunday) of a YYYY-MM-DD date
export function isoDow(iso) {
  const d = new Date(`${iso}T00:00:00Z`).getUTCDay()
  return d === 0 ? 7 : d
}

export function daysOf(t) {
  if (t.repeat_kind !== 'weekly') return []
  return (t.weekdays && t.weekdays.length ? t.weekdays : [t.weekday || 1]).map(Number).sort((a, b) => a - b)
}

function listWords(words) {
  if (words.length <= 1) return words.join('')
  return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1]
}

export function scheduleText(t) {
  if (t.repeat_kind === 'daily') return 'every working day'
  if (t.repeat_kind === 'weekly') {
    const d = daysOf(t)
    if (d.length === 6 && !d.includes(7)) return 'Mon to Sat'
    return listWords(d.map((n) => SHORT[n]))
  }
  if (t.repeat_kind === 'monthly') return `every month on the ${t.month_day || 1}`
  return t.repeat_kind
}

export function timeText(hhmm) {
  if (!hhmm) return ''
  const [h, m] = String(hhmm).split(':').map(Number)
  const ap = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return m ? `${h12}:${String(m).padStart(2, '0')} ${ap}` : `${h12} ${ap}`
}

// Next date a copy will be made (Sundays skipped; holidays are not known here).
export function nextRun(t, todayISO) {
  if (!t.is_active || t.paused_at) return null
  let d = t.last_run_date && t.last_run_date >= todayISO ? addDaysISO(todayISO, 1) : todayISO
  if (t.start_date && t.start_date > d) d = t.start_date
  for (let i = 0; i < 400; i++) {
    if (t.end_date && d > t.end_date) return null
    const dow = isoDow(d)
    if (dow !== 7) {
      if (t.repeat_kind === 'daily') return d
      if (t.repeat_kind === 'weekly' && daysOf(t).includes(dow)) return d
      if (t.repeat_kind === 'monthly' && Number(d.slice(8, 10)) === Number(t.month_day || 1)) return d
    }
    d = addDaysISO(d, 1)
  }
  return null
}

// First matching day on or after `fromISO` for the chosen weekdays (used as the start date).
export function firstMatching(fromISO, days) {
  let d = fromISO
  for (let i = 0; i < 14; i++) {
    const dow = isoDow(d)
    if (dow !== 7 && days.includes(dow)) return d
    d = addDaysISO(d, 1)
  }
  return fromISO
}
