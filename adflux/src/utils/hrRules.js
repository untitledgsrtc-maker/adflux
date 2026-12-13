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
    return S('joining', `${when} · training ${run.training[0]} of ${run.training[1]} · your jobs ${run.jobs[0]} of ${run.jobs[1]}`, 'green', 'joining', 'Joining list', false)
  }
  switch (offer?.status) {
    case 'draft': return offer.approval_note
      ? S('offer', 'Owner sent the offer back', 'rose', 'fix', 'Fix offer', true)
      : S('offer', 'Offer saved · not sent to the owner', 'amber', 'fix', 'Fix offer', true)
    case 'pending_approval': return S('owner', 'Offer is with the owner', 'muted', 'owner', "Owner's screen", false)
    case 'approved': return S('offer', 'Owner said yes · send the offer link', 'green', 'send', 'Send link', true)
    case 'sent': case 'filled': return S('candidate', 'Offer link sent · waiting for the candidate', 'muted', 'link', 'Offer link', false)
    case 'accepted': return S('login', 'Offer accepted', 'green', 'login', 'Make login', true)
  }
  if (c.stage === 'hired') return S('offer', 'Selected · fill the offer', 'green', 'offer', 'Fill offer', true)
  if (c.stage === 'interview') return S('interview', 'Interview booked', 'violet', 'result', 'Interview result', true)
  if (c.stage === 'shortlisted') return S('interview', 'Shortlisted · fix the interview time', 'violet', 'fixint', 'Fix interview', true)
  return calls?.length ? S('again', 'Call again', 'amber', 'call', 'Call', true) : S('call', 'Not called yet', 'blue', 'call', 'Call', true)
}
