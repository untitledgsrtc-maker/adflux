// Buying chance for one lead: points for what the CLIENT did (owner-approved design,
// tc_lead_page_minimal.html). Display only on the telecaller lead page; never feeds pay.

export const RULES = [
  ['quote', 'Quote made', 30],
  ['revised', '2 or more quotes', 10],
  ['interested', 'Said interested on a call', 20],
  ['talk3', 'Talked 3 min or more', 15],
  ['talk1', 'Talked 1 to 3 min', 8],
  ['recent', 'Spoke in the last 7 days', 10],
  ['email', 'Email sent', 10],
  ['present', 'Presentation shown', 10],
  ['wa', 'WhatsApp sent', 5],
  ['notreached', 'Not reached 3 or more times', -15],
  ['notint', 'Said not interested', -30],
]
export const START = 10

// facts: { stage, quotes, interested, longestTalkSec, talkedLast7d, email, present, wa, noAnswers, notInterested }
export function buyingChance(f) {
  const on = {
    quote: f.quotes >= 1,
    revised: f.quotes >= 2,
    interested: !!f.interested,
    talk3: f.longestTalkSec >= 180,
    talk1: f.longestTalkSec >= 60 && f.longestTalkSec < 180,
    recent: !!f.talkedLast7d,
    email: !!f.email,
    present: !!f.present,
    wa: !!f.wa,
    notreached: f.noAnswers >= 3,
    notint: !!f.notInterested,
  }
  const parts = RULES.filter(([k]) => on[k]).map(([k, label, pts]) => ({ key: k, label, pts }))
  let score = parts.reduce((s, p) => s + p.pts, START)
  if (f.stage === 'Lost') score = 0
  else if (on.notint) score = Math.min(score, 25)   // said no: never above Cold
  score = Math.max(0, Math.min(100, score))
  const band = score >= 60 ? 'Hot' : score >= 30 ? 'Warm' : 'Cold'
  const tip = f.stage === 'Lost' ? 'Lead is lost.'
    : on.notint ? 'They said no. Try again in 3 months.'
    : !on.interested ? 'Next: ask if they are interested. +20'
    : !on.talk3 ? 'Next: a longer talk (3 min+). +15'
    : !on.email ? 'Next: send the quote by email. +10'
    : !on.present ? 'Next: show the presentation. +10'
    : 'Ask for the go-ahead.'
  return { score, band, tip, parts }
}
