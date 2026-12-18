// Pure rules for the new HR pages (design hr_simple.html). Pages stay thin; tests in hrRules.test.mjs.
// "Today" in IST: use istTodayISO() from ./istDate.js.

// Same person whatever way the mobile was typed: last 10 digits.
export const dupKey = (phone) => String(phone ?? '').replace(/\D/g, '').slice(-10)

// Top bar greeting on Hiring (design: "Good afternoon, Riya").
export function istGreeting(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(now)) % 24
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// IST calendar day of a timestamp, 'YYYY-MM-DD'.
const istDay = (ts) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(ts))
const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000)

// "today" / "1 day" / "9 days" since a timestamp (IST days).
export function daysAgoText(ts, today) {
  const n = dayDiff(istDay(ts), today)
  return n <= 0 ? 'today' : n === 1 ? '1 day' : `${n} days`
}

const NO_PICKUP = new Set(['no_answer'])
const fmtCall = (ts) => {
  const d = new Date(ts), z = { timeZone: 'Asia/Kolkata' }
  const day = new Intl.DateTimeFormat('en-GB', { ...z, weekday: 'short', day: 'numeric', month: 'short' }).format(d).replace(',', '')
  const time = new Intl.DateTimeFormat('en-US', { ...z, hour: 'numeric', minute: '2-digit' }).format(d)
  return `${day}, ${time}`
}

// Row sub line (design H7): "2 calls · last Fri 11 Dec, 12:05 PM · 6 min" or "No call yet · added 9 days ago".
export function callLine(calls, createdAt, today) {
  if (!calls?.length) { const a = daysAgoText(createdAt, today); return a === 'today' ? 'No call yet · added today' : `No call yet · added ${a} ago` }
  const last = [...calls].sort((a, b) => Date.parse(b.call_at) - Date.parse(a.call_at))[0]
  const len = NO_PICKUP.has(last.outcome) ? 'not picked up' : last.duration_seconds ? `${Math.max(1, Math.round(last.duration_seconds / 60))} min` : 'picked up'
  return `${calls.length} call${calls.length > 1 ? 's' : ''} · last ${fmtCall(last.call_at)} · ${len}`
}

const S = (stage, status, tone, key, label, mine) => ({ stage, status, tone, button: key ? { key, label } : null, mine })
const DROPPED_OFFER = new Set(['declined', 'no_show'])

// One candidate's place in hiring (design nx()): status line, colour, one button, and whether HR must act.
// offer = latest non-cancelled hr_offers row for the candidate; run = { joined_on, training: [done, all], jobs: [done, all] }.
export function candidateStep(c, offer, calls, run, today) {
  if (c.stage === 'rejected' || DROPPED_OFFER.has(offer?.status)) return S('dropped', 'Not selected', 'muted', null, null, false)
  if (c.converted_user_id || offer?.status === 'converted_to_user') {
    if (!run) return S('done', 'Joined', 'green', null, null, false)
    const j = run.joined_on, d = j ? new Date(j + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : null
    const when = !j ? 'Login ready' : j > today ? `Joins ${d} · login ready` : `Joined ${d}`
    return S('joining', `${when} · training ${run.training[0]} of ${run.training[1]} · joining jobs ${run.jobs[0]} of ${run.jobs[1]}`, 'green', 'joining', 'Joining list', false)
  }
  switch (offer?.status) {
    case 'draft': return offer.approval_note
      ? S('offer', 'Owner sent the offer back', 'rose', 'fix', 'Fix offer', true)
      : S('offer', 'Offer saved · not sent to the owner', 'amber', 'fix', 'Fix offer', true)
    case 'pending_approval': return S('owner', 'Offer is with the owner', 'muted', 'owner', "Owner's screen", false)
    case 'approved': return S('offer', 'Owner said yes · send the offer link', 'green', 'send', 'Send link', true)
    case 'sent': case 'filled': return S('candidate', 'Offer link sent · waiting for the candidate', 'muted', 'link', 'Offer link', false)
    case 'accepted': { // Phase 903.5: past the joining day with no login = late, shown red and on top of Your turn
      const j = offer.joining_date
      if (j && j < today) return S('login', `Late · joining day was ${new Date(j + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })} · no login yet`, 'rose', 'login', 'Make login', true)
      if (j === today) return S('login', 'Joins today · make the login', 'amber', 'login', 'Make login', true)
      return S('login', 'Offer accepted', 'green', 'login', 'Make login', true)
    }
  }
  if (c.stage === 'hired') return S('offer', 'Selected · fill the offer', 'green', 'offer', 'Fill offer', true)
  // Interview on a later day: nothing to do yet, so not in Your turn; HR can still move the time.
  if (c.stage === 'interview' && c.next_at && istDay(c.next_at) > today) return S('interview', `Interview · ${whenText(c.next_at, today)}`, 'violet', 'move', 'Change time', false)
  if (c.stage === 'interview') return S('interview', c.next_at ? `Interview · ${whenText(c.next_at, today)}` : 'Interview booked', 'violet', 'result', 'Interview result', true)
  if (c.stage === 'shortlisted') return S('interview', 'Shortlisted · fix the interview time', 'violet', 'fixint', 'Fix interview', true)
  // Future prospect: a call-back more than a week away waits in Later, not Your turn.
  if (calls?.length && c.next_at && dayDiff(today, istDay(c.next_at)) > 7) return S('later', `Call back · ${whenText(c.next_at, today)}`, 'muted', 'call', 'Call', false)
  return calls?.length ? S('again', c.next_at ? `Call again · ${whenText(c.next_at, today)}` : 'Call again', 'amber', 'call', 'Call', true) : S('call', 'Not called yet', 'blue', 'call', 'Call', true)
}

// "Today 11:00 AM" / "Tomorrow 2:00 PM" / "Fri 18 Dec, 10:00 AM" (IST).
export function whenText(ts, today) {
  const n = dayDiff(today, istDay(ts))
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(ts))
  return n === 0 ? `Today ${time}` : n === 1 ? `Tomorrow ${time}` : fmtCall(ts)
}

// Story line for one interview step. Full date, never "Today": the story is read later.
export function eventText(e) {
  const t = e.at_time ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(e.at_time)).replace(',', '') + ', ' +
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(e.at_time)) : ''
  if (e.kind === 'booked') return `Interview booked · ${t}`
  if (e.kind === 'moved') return `Interview moved to ${t}`
  if (e.kind === 'second_round') return `Second round · ${t}`
  if (e.kind === 'no_show') return t ? `Did not come · new time ${t}` : 'Did not come'
  if (e.kind === 'step') return `Moved to ${e.note || 'another step'}${t ? ' · ' + t : ''}`
  return 'Selected'
}

// Paste box (design HS5): one person per line, "name number role" or with commas.
export function parseCandidates(text) {
  const seen = new Set()
  return String(text ?? '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(line => {
    // one Indian mobile: optional +91, then 10 digits starting 6-9; digits after it ("5 yrs") stay out
    const m = line.match(/(?:\+?91[\s-]*)?([6-9](?:[\s-]?\d){9})(?!\d)/)
    const phone = m ? m[1].replace(/\D/g, '') : ''
    const [before, after] = m ? [line.slice(0, m.index), line.slice(m.index + m[0].length)] : [line, '']
    const clean = (x) => x.replace(/[,;|\t]+/g, ' ').replace(/\s+/g, ' ').trim()
    const name = clean(before), role = clean(after) || null
    const error = phone.length !== 10 ? 'No mobile number' : !name ? 'No name' : seen.has(phone) ? 'Same number twice' : null
    if (!error) seen.add(phone)
    return { name, phone, role, error }
  })
}

// 10-digit Indian mobile from what was typed, or '' (accepts +91 / 0 in front).
export function cleanMobile(p) {
  let d = String(p ?? '').replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2)
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1)
  return /^[6-9]\d{9}$/.test(d) ? d : ''
}

// Same mobile already in the team, the candidate list or an offer (design HS4 duplicate box).
export function findDuplicate(phone, { candidates = [], offers = [], users = [] }) {
  const k = dupKey(phone)
  if (k.length !== 10) return null
  const u = users.find(x => dupKey(x.phone) === k)
  if (u) return { kind: 'user', id: u.id, name: u.name }
  const c = candidates.find(x => dupKey(x.phone) === k)
  if (c) return { kind: 'candidate', id: c.id, name: c.name }
  const o = offers.find(x => dupKey(x.mobile) === k)
  return o ? { kind: 'offer', id: o.id, name: o.candidate_name } : null
}

// Phase 903.5: same name, other number, still open = maybe added twice (the phone check cannot see it). Warn only, never block.
const nameKey = (n) => String(n ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
export function sameName(name, phone, candidates = []) {
  const k = nameKey(name), p = dupKey(phone)
  if (!k) return []
  return candidates.filter(c => nameKey(c.name) === k && dupKey(c.phone) !== p && c.stage !== 'rejected')
}

// Leave days from..to (to blank or before from = one day). Sundays, holidays and days the
// person already has leave are skipped and listed, so the form can show them before saving.
export function leaveDates(from, to, { holidays = [], existing = [] } = {}) {
  const ok = [], skipped = []
  if (!from) return { ok, skipped }
  const end = to && to > from ? to : from
  const hol = new Set(holidays), have = new Set(existing)
  for (let d = from; d <= end; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)) {
    if (new Date(d + 'T00:00:00Z').getUTCDay() === 0) skipped.push({ date: d, why: 'Sunday' })
    else if (hol.has(d)) skipped.push({ date: d, why: 'Holiday' })
    else if (have.has(d)) skipped.push({ date: d, why: 'Already on leave' })
    else ok.push(d)
  }
  return { ok, skipped }
}


// What a person's file asks HR to do, in the People list order. p = { probation_until, probation_decision, missing[], ownerNote, dob, photo }.
// lateJobs = HR joining job titles past due; failedTests = [[step title, score]] of training tests not passed yet.
export function peopleReminders(p, { today }) {
  const out = []
  if (p.lateJobs?.length) out.push({ key: 'join', text: `${p.lateJobs.length} joining job${p.lateJobs.length > 1 ? 's' : ''} late: ${p.lateJobs.join(', ')}`, tone: 'rose' })
  if (p.failedTests?.length) out.push({ key: 'test', text: 'Training test not passed: ' + p.failedTests.map(([t, sc]) => `${t} · ${sc}%`).join(', '), tone: 'amber' })
  if (p.probation_until && !p.probation_decision) {
    const n = dayDiff(today, p.probation_until)
    if (n <= 14) out.push({ key: 'probation', text: n < 0 ? `Probation ended ${-n} day${n === -1 ? '' : 's'} ago` : n === 0 ? 'Probation ends today' : `Probation ends in ${n} day${n === 1 ? '' : 's'}`, tone: 'amber' })
  }
  if (p.missing?.length) out.push({ key: 'papers', text: 'Papers missing: ' + p.missing.join(', '), tone: 'rose' })
  if (p.ownerNote) out.push({ key: 'owner', text: 'Talk to the owner: ' + p.ownerNote, tone: 'amber' })
  if (p.dob && p.dob.slice(5, 10) === new Date(Date.parse(today + 'T00:00:00Z') + 86400000).toISOString().slice(5, 10)) out.push({ key: 'birthday', text: 'Birthday tomorrow', tone: 'violet' })
  if (p.photo === false) out.push({ key: 'photo', text: 'No profile photo', tone: 'muted' })
  return out
}

// HR never edits her own file or an owner's file (the DB refuses those too). Sales Head is for sales people only.
export function canEditPerson(viewer, person) {
  const ok = !(person.id && person.id === viewer.id) && !['admin', 'co_owner'].includes(person.role)
  const here = person.is_active !== false // left: no travel or Sales Head switches
  return { travel: ok && here, salesHead: ok && here && person.role === 'sales', payRole: ok }
}

// Phase 893 paid leave: from 1 Apr 2027, 6 free days each Apr-Mar, counted only after 12 months of work.
// Before that every leave day cuts pay, so null = no paid days. leaves = approved rows { leave_date, is_half_day }.
export const PAID_LEAVE_FROM = '2027-04-01'
export function paidLeaveLeft({ joined, leaves = [] }, { today }) {
  if (today < PAID_LEAVE_FROM || !joined) return null
  const y = +today.slice(0, 4), fy = today.slice(5, 7) >= '04' ? `${y}-04-01` : `${y - 1}-04-01`
  const anniv = (+joined.slice(0, 4) + 1) + joined.slice(4, 10)
  if (anniv > today) return { left: 0, from: anniv }
  const start = [fy, anniv, PAID_LEAVE_FROM].sort().pop()
  const used = leaves.filter(l => l.leave_date >= start && l.leave_date <= today).reduce((s, l) => s + (l.is_half_day ? 0.5 : 1), 0)
  return { left: Math.max(0, 6 - used) }
}

// Working days from..to (both YYYY-MM-DD) with no check-in and no approved full-day leave. Sundays and holidays are off.
export function absentDays(from, to, { present = [], holidays = [], leave = [] } = {}) {
  const skip = new Set([...present, ...holidays, ...leave])
  let n = 0
  for (let d = from; d <= to; d = new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10))
    if (new Date(d + 'T00:00:00Z').getUTCDay() !== 0 && !skip.has(d)) n++
  return n
}

// What can be told from the file about someone leaving (the rest of the leaving jobs are not recorded in the app).
export function leavingJobs(p) {
  return [['Last day and reason in the file', !!(p.left_on && p.left_reason)], ['Login switched off', !p.is_active]]
}
