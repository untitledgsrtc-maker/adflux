// Two parts of the technician's evening report, worked out from rows he can already read.
// 1) Daily checks: his repeating tasks named "Screen check ..." (set time, screenshot compulsory).
// 2) Problems nobody has started on.

export const isCheck = (p) => !!(p.due_time && p.task?.needs_proof && /^Screen check /.test(p.task.title || ''))

const at = (day, time) => new Date(`${day}T${String(time).slice(0, 5)}:00+05:30`).getTime()

// state: done | early (more than 10 minutes before its time, not counted) | late (more than 30 minutes after) | missed | next
export function checkState(p, now) {
  const due = at(p.due_date, p.due_time)
  if (p.status !== 'finished') return now >= due ? 'missed' : 'next'
  const f = new Date(p.finished_at).getTime()
  return f < due - 10 * 60000 ? 'early' : f > due + 30 * 60000 ? 'late' : 'done'
}

// Today's checks in time order, led by the previous working day's night check (the report is shared before that one).
export function dayChecks(parts, day, now = Date.now()) {
  const all = parts.filter((p) => isCheck(p) && p.due_date)
  const night = all.filter((p) => p.due_date < day && p.due_time >= '20:00')
  const prevDay = night.map((p) => p.due_date).sort().pop()
  const row = (p) => ({ day: p.due_date, time: p.due_time.slice(0, 5), title: p.task.title, prev: p.due_date < day, state: checkState(p, now), at: p.finished_at, shot: p.finish_image || null })
  const byTime = (a, b) => a.time.localeCompare(b.time)
  return [...night.filter((p) => p.due_date === prevDay).map(row), ...all.filter((p) => p.due_date === day).map(row).sort(byTime)]
}

// '15:00' -> '3:00 PM'
export function clock12(hm) {
  const h = Number(String(hm).slice(0, 2))
  return `${h % 12 || 12}:${String(hm).slice(3, 5)} ${h < 12 ? 'AM' : 'PM'}`
}
export const dayIST = (iso) => new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(0, 10)
export const clockIST = (iso) => clock12(new Date(new Date(iso).getTime() + 5.5 * 3600000).toISOString().slice(11, 16))

// One row per station and kind, oldest first; a screen with a started ticket is left out.
export function untouchedRows(faults, tickets) {
  const started = new Set(tickets.map((x) => x.screen_id))
  const m = new Map()
  for (const f of faults) {
    if (started.has(f.screen_id) || !f.depot || !f.screen?.is_active) continue
    const k = `${f.depot.name}|${f.kind}`
    const r = m.get(k) || { station: f.depot.name, kind: f.kind, screens: new Set(), since: f.started_at }
    r.screens.add(f.screen_id)
    if (f.started_at < r.since) r.since = f.started_at
    m.set(k, r)
  }
  return [...m.values()].map(({ screens, ...r }) => ({ ...r, n: screens.size })).sort((a, b) => a.since.localeCompare(b.since))
}
