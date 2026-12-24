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

// Old pages that have a new home: an old link, bell row, Back or Save lands on the new page and tab.
// Not here on purpose: /hr/offers (the only place an offer is approved), single records, /dashboard ("Old dashboard").
const HOME = {
  '/work': '/a/dashboard', '/team-dashboard': '/a/team/now', '/coach': '/a/team/evening', '/team-work': '/a/team/work', '/calls': '/a/team/calls', '/hr/monday': '/a/team/monday',
  '/pending-approvals': '/a/approvals', '/quote-approvals': '/a/approvals',
  '/leads': '/a/sales/leads', '/quotes': '/a/sales/quotes', '/clients': '/a/sales/clients', '/follow-ups': '/a/sales/followups', '/renewal-tools': '/a/sales/renewals',
  '/team': '/a/people/team', '/admin/salary': '/a/people/pay', '/admin/leaves': '/a/people/approvals?sub=leave', '/admin/ta-payouts': '/a/people/approvals?sub=ta',
  '/incentives': '/a/people/settings?sub=incentives', '/admin/team-assign': '/a/people/settings?sub=assign', '/hr': '/a/people/hiring', '/hr/candidates': '/a/people/hiring', '/hr/onboarding': '/a/people/hiring?tab=join',
  '/admin/agency-commission': '/a/money/partners', '/admin/lead-cost': '/a/money/cost',
  '/campaigns': '/a/campaigns/list', '/campaigns/inbox': '/a/campaigns/whatsapp', '/campaigns/team': '/a/campaigns/team', '/campaigns/qr': '/a/campaigns/boards', '/campaigns/clients': '/a/campaigns/clients',
  '/campaigns/broadcast': '/a/campaigns/send', '/campaigns/segments': '/a/campaigns/groups', '/campaigns/chatbot': '/a/campaigns/chatbot', '/campaigns/integrations': '/a/campaigns/setup',
  '/ops': '/a/operations/today', '/ops-desk': '/a/operations/today', '/ops-command': '/a/operations/today', '/ops-dashboard': '/a/operations/today', '/ops-down': '/a/operations/today', '/ops-admin': '/a/operations/today',
  '/ops-station': '/a/operations/stations', '/ops-tickets': '/a/operations/tickets', '/ops-log': '/a/operations/log',
  '/master': '/a/setup', '/cities': '/a/setup/cities', '/auto-districts': '/a/setup/auto', '/gsrtc-stations': '/a/setup/gsrtc',
}
// Same tab names as the old pages (PeopleV2 LEGACY, FinanceV2 TABS).
const PEOPLE = { team: 'team', salary: 'pay', pay: 'pay', approvals: 'approvals', leaves: 'approvals?sub=leave', ta: 'approvals?sub=ta', profit: 'profit', settings: 'settings', incentives: 'settings?sub=incentives', assign: 'settings?sub=assign' }
const MONEY = { pnl: 'profit', home: 'home', reconcile: 'reconcile', import: 'import', register: 'register', tasks: 'reminders', revsplit: 'partners' }
// New address for an old path + ?search, or null. Every other ?name=value goes along.
export function adminNewHome(path, search = '') {
  const q = new URLSearchParams(search), tab = q.get('tab')
  const calls = /^\/admin\/calls\/([^/]+)$/.exec(path)
  let to = calls ? '/a/team/calls/' + calls[1] : Object.hasOwn(HOME, path) ? HOME[path] : null
  if (path === '/my-work') to = '/a/team/mine' // keeps its ?tab=
  if (path === '/people') { to = '/a/people/' + (PEOPLE[tab] || 'team'); q.delete('tab'); if (q.get('sub') === 'travel') q.set('sub', 'ta') }
  if (path === '/finance') { to = '/a/money/' + (MONEY[tab] || 'profit'); q.delete('tab') }
  if (!to || (path === '/ops-command' && q.has('old'))) return null
  const [base, own] = to.split('?')
  new URLSearchParams(own).forEach((v, k) => q.set(k, v))
  const rest = q.toString()
  return rest ? base + '?' + rest : base
}

const SECTIONS = [
  [/^\/(leads|lead-dashboard|quotes|proposal|clients|follow-ups|renewal-tools)(\/|$)/, '/a/sales', 'Sales'],
  [/^\/(admin\/(gps|calls)|calls|team-dashboard|coach|team-work|my-work|work-profile|hr\/monday)(\/|$)/, '/a/team', 'Team'],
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
