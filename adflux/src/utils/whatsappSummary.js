// src/utils/whatsappSummary.js
//
// Phase 76 — Evening Day Summary formatter + WhatsApp deep-link opener.
//
// Owner directive (22 May 2026):
//   "let do at evening clik on summry, we detect all activity and
//    share via whats app. ex, total meeting 4/5, total follow up
//    9/20, gps turn off manuall 10 times, internet off 3 times.
//    reprsentative shre in our group all Different per role yes"
//
// Format: role-aware emoji plain-text. Uses Option X (with emoji)
// per owner pick. Rep taps Send → whatsapp://send opens WhatsApp
// with text pre-filled → rep picks group manually (one extra tap,
// zero config drift). No paid API needed.
//
// Per CLAUDE.md §7 + §20, emoji is banned in UI code/labels — but
// this content is plain text routed to WhatsApp, not in-app UI,
// so the ban does not apply. Owner explicitly chose Option X.

import { openExternalUrl } from './openExternal'
import { formatCurrency } from './formatters'

/**
 * IST date for the summary header — e.g. "22 May 2026".
 */
function istDateLabel(dateISO) {
  if (!dateISO) return ''
  const [y, m, d] = dateISO.split('-')
  const months = [
    'Jan','Feb','Mar','Apr','May','Jun',
    'Jul','Aug','Sep','Oct','Nov','Dec',
  ]
  return `${parseInt(d, 10)} ${months[parseInt(m, 10) - 1]} ${y}`
}

const dot = (ok) => (ok ? '🟢' : '🔴')
const clients = (n) => `${n} ${n === 1 ? 'client' : 'clients'}`
const MET_FACE = { positive: '👍', neutral: '🤔', negative: '👎' }

/**
 * Build the WhatsApp text body for a rep's day summary.
 *
 * @param {object} d — useDaySummary().data shape
 * @param {string} d.repName
 * @param {'sales'|'telecaller'|'agency'|'sales_manager'|'admin'|'co_owner'} d.role
 * @param {string} d.dateISO — YYYY-MM-DD IST
 * @param {object} d.plan — { meetings, calls, leads, follow_ups }
 * @param {object} d.actual — { meetings, calls, leads, follow_ups_done,
 *                              follow_ups_total, site_visits,
 *                              whatsapp_sent, voice_notes,
 *                              quotes_sent, quotes_won, qualified }
 * @param {object} d.tracking — { gps_uptime_seconds, gps_off_count,
 *                                gps_off_duration_seconds,
 *                                network_off_count,
 *                                network_off_duration_seconds,
 *                                force_stop_count, km_traveled }
 * @returns {string} formatted body
 */
export function formatDaySummaryText(d) {
  if (!d) return ''
  const role = (d.role || '').toLowerCase()
  const isTC = role === 'telecaller'
  const p = d.plan || {}
  const a = d.actual || {}
  const lines = ['🟡 *EVENING REPORT*', `📅 ${istDateLabel(d.dateISO)}`, `👤 ${d.repName || '—'} · ${roleLabel(role)}`, '']

  // TODAY — the score and its target are the ones the office sees (see useDaySummary).
  lines.push(a.day_score == null ? '⭐ *TODAY*' : `⭐ *TODAY: ${a.day_score}/100*${a.day_score >= 85 ? ' 🔥' : ''}`)
  if (a.day_score != null && a.score_target == null) lines.push('Team average and your checklist')
  const done = a.score_done ?? (isTC ? a.calls : a.meetings) ?? 0
  const target = a.score_target ?? (isTC ? p.calls : p.meetings) ?? 0
  lines.push(`${dot(done >= target)} ${isTC ? 'Calls' : 'Meetings'}: ${done} of ${target}`)
  lines.push(`${dot((a.leads ?? 0) >= (p.leads ?? 0))} New leads: ${a.leads ?? 0} of ${p.leads ?? 0}`)
  lines.push(`📝 Quotes made: ${a.quotes_today ?? 0}`)
  const fuDone = a.follow_ups_real ?? 0
  const fuLeft = Math.max(0, (a.follow_ups_total ?? 0) - fuDone)
  lines.push(`${fuLeft === 0 ? '🟢' : '📞'} Follow-ups: ${clients(fuDone)} done, ${fuLeft} left`)
  if ((a.overdue_follow_ups ?? 0) > 0) lines.push(`🔴 Overdue follow-ups: ${a.overdue_follow_ups}`)

  // MONTH TARGET — left out when the person has none (or it could not be read).
  const m = d.month || {}
  const goal = Number(m.target) || 0
  if (goal > 0) {
    const got = Number(m.achieved) || 0
    const daysLeft = Number(m.days_left) || 0
    const daysTotal = Number(m.days_total) || 0
    const pace = daysTotal > 0 ? goal * (daysTotal - daysLeft) / daysTotal : goal
    lines.push('', '🎯 *MONTH TARGET*')
    lines.push(`${dot(got >= pace)} Counted: ${formatCurrency(got)} of ${formatCurrency(goal)} (${Math.round(got / goal * 100)}%)`)
    if (got < goal) {
      lines.push(`➖ Left: ${formatCurrency(goal - got)}`)
      if (daysLeft > 0) lines.push(`⚡ Need: ${formatCurrency(Math.ceil((goal - got) / daysLeft))} a day for ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'}`)
    }
  }

  lines.push('', '💰 *MONEY*')
  if (a.won_count != null) lines.push(`🏆 Won this month: ${a.won_count} · ${formatCurrency(a.won_amount || 0)}`)
  if ((a.quote_outstanding_count ?? 0) > 0) lines.push(`🔴 Payment pending: ${a.quote_outstanding_count} · ${formatCurrency(a.quote_outstanding_amount || 0)}`)
  if (a.waiting_count != null) lines.push(`⏳ Quotes waiting: ${a.waiting_count} · ${formatCurrency(a.waiting_amount || 0)}`)
  if ((a.renewal_due ?? 0) > 0) lines.push(`🔄 Renewals due in 30 days: ${a.renewal_due}`)

  const met = a.clients_met || []
  if (met.length) {
    lines.push('', '🤝 *MET TODAY*')
    met.forEach(c => lines.push(`${MET_FACE[c.outcome] || '•'} ${c.name}`))
  }
  const km = d.tracking?.km_traveled
  if (!isTC && km != null) lines.push('', `🚗 Travel: ${Number(km).toFixed(1)} km`)

  // Phase 799 - sales head: team monthly target (rows from team_sales_target)
  const tt = Array.isArray(d.teamTarget) ? d.teamTarget : []
  if (tt.length) {
    const target = tt.reduce((s, r) => s + Number(r.target || 0), 0)
    const achieved = tt.reduce((s, r) => s + Number(r.achieved || 0), 0)
    const left = tt[0].days_left || 0
    const pct = target > 0 ? Math.round((achieved / target) * 100) : 0
    lines.push('')
    lines.push('🎯 *TEAM TARGET (this month)*')
    lines.push(`• Team: ${formatCurrency(achieved)} / ${formatCurrency(target)} (${pct}%)`)
    if (left > 0 && achieved < target) lines.push(`• Need: ${formatCurrency(Math.ceil((target - achieved) / left))}/day · ${left} days left`)
    for (const r of tt) {
      const p = Number(r.target) > 0 ? Math.round((Number(r.achieved) / Number(r.target)) * 100) : 0
      lines.push(`• ${(r.name || '').split(' ')[0]}${r.is_head ? ' (head)' : ''}: ${formatCurrency(r.achieved)} / ${formatCurrency(r.target)} (${p}%)`)
    }
  }

  const next = d.tomorrow || {}
  const nextFu = Number(next.followUps) || 0
  const nextMt = Number(next.meetings) || 0
  if (nextFu > 0 || nextMt > 0) {
    lines.push('', `📅 *NEXT WORKING DAY · ${istDateLabel(next.dateISO).replace(/ \d{4}$/, '')}*`)
    if (nextFu > 0) lines.push(`📞 Follow-ups: ${clients(nextFu)}`)
    if (nextMt > 0) lines.push(`🤝 Planned meetings: ${nextMt}`)
  }

  lines.push('')
  lines.push('— Sent from Untitled OS')
  return lines.join('\n')
}

function roleLabel(role) {
  switch (role) {
    case 'sales':         return 'Sales'
    case 'telecaller':    return 'Telecaller'
    case 'agency':        return 'Agency'
    case 'sales_manager': return 'Sales Manager'
    case 'admin':         return 'Admin'
    case 'co_owner':      return 'Co-owner'
    default:              return role || ''
  }
}

/**
 * Open WhatsApp with the day-summary text pre-filled. Rep picks the
 * destination group from WhatsApp's UI (one extra tap, no group-link
 * configuration drift).
 *
 * Works on:
 *   • Android — whatsapp://send launches the app.
 *   • iOS Safari — same scheme works; Safari prompts to open in app.
 *   • Desktop — wa.me/?text=... fallback opens WhatsApp Web.
 *
 * @param {string} text — output of formatDaySummaryText()
 */
export function openWhatsAppShare(text) {
  if (!text) return
  const encoded = encodeURIComponent(text)
  // Prefer the deep-link on mobile; fall back to wa.me on desktop.
  // navigator.userAgent UA-based; Capacitor isNativePlatform also
  // works but we keep this util platform-agnostic.
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || '')
  const url = isMobile
    ? `whatsapp://send?text=${encoded}`
    : `https://wa.me/?text=${encoded}`
  // Phase 93.19 — openExternalUrl routes via Capacitor App.openUrl on
  // native APK (otherwise webview tries to navigate to whatsapp://
  // and breaks the JS chain), falls back to window.open on web.
  openExternalUrl(url)
}

export default { formatDaySummaryText, openWhatsAppShare }
