// New admin pages (design _design_reference/admin_minimal.html, plan reports/Admin pages redesign audit.md).
// Owner 23 Dec 2026 "do step 1 only": menu + Today first, owner only until he says switch.
// Switch day = make isAdminNew() test role === 'admin'. Co-owner stays on the old pages (govt-scoped, section 42).
const ADMIN_NEW_IDS = new Set(['f912a6fa-a4be-495d-89ad-54f0bb5b3961']) // Brijesh

export const isAdminNew = (profile) => profile?.role === 'admin' && ADMIN_NEW_IDS.has(profile?.id)

// Phase 963.41 - pages opened from the new admin (lead, quote, person...) keep its menu. "Old dashboard" goes back to the old menu until a /a/ page is opened again.
const FRAME = 'admin_frame'
let frame = null
try { frame = sessionStorage.getItem(FRAME) } catch { /* storage blocked: remembered until reload */ }
export function inAdminFrame(path) {
  if (/^\/(h|o|s|tc)\//.test(path)) return false // these draw their own bar and menu
  const next = path.startsWith('/a/') ? 'new' : path === '/dashboard' || path === '/v2/dashboard' ? 'old' : frame
  if (next !== frame) { frame = next; try { sessionStorage.setItem(FRAME, next) } catch { /* same */ } }
  return frame !== 'old'
}

// Old list pages that have a new home: Back or Save on an inner page lands on the new one.
export const ADMIN_NEW_HOME = {
  '/leads': '/a/sales/leads', '/quotes': '/a/sales/quotes', '/clients': '/a/sales/clients',
  '/follow-ups': '/a/sales/followups', '/renewal-tools': '/a/sales/renewals',
}

const SECTIONS = [
  [/^\/(leads|lead-dashboard|quotes|proposal|clients|follow-ups|renewal-tools)(\/|$)/, '/a/sales', 'Sales'],
  [/^\/(admin\/(gps|calls)|team-dashboard|coach|team-work|my-work)(\/|$)/, '/a/team', 'Team'],
  [/^\/(people|team|incentives|hr|admin\/(leaves|salary|ta-payouts|team-assign))(\/|$)/, '/a/people', 'People'],
  [/^\/(finance|admin\/(agency-commission|lead-cost))(\/|$)/, '/a/money', 'Money'],
  [/^\/campaigns(\/|$)/, '/a/campaigns', 'Campaigns'],
  [/^\/ops(-|\/|$)/, '/a/operations', 'Operations'],
  [/^\/(master|cities|auto-districts|gsrtc-stations)(\/|$)/, '/a/setup', 'Set-up'],
  [/^\/(pending|quote)-approvals$/, '/a/approvals', 'Approvals'],
]
// Which new menu item an inner page belongs to.
export function adminSection(path) {
  const s = SECTIONS.find(([re]) => re.test(path))
  return s ? { to: s[1], label: s[2] } : { to: '/a/more', label: 'More' }
}
