// src/components/v2/V2AppShell.jsx
//
// Shared v2 chrome for inner pages — Quotes, Quote detail,
// My Performance, My Offer, and future Batch C pages.
//
// Why this file exists:
//   SalesDashboardDesktop / AdminDashboardDesktop each render
//   their own inline sidebar because their topbar is custom
//   (streak pill, incentive hero, period switcher). The *other*
//   v2 pages share a uniform chrome — same left nav, same
//   search/bell/profile topbar, same mobile bottom-nav — so
//   we centralize it here instead of duplicating it per page.
//
// The wrapper root carries the `v2d` class so every descendant
// picks up the v2 tokens from v2.css — no component needs to
// repeat that class.
//
// Usage (see src/App.jsx):
//   <Route element={<RequireAuth><V2AppShell /></RequireAuth>}>
//     <Route path="/quotes" element={<QuotesV2 />} />
//     ...
//   </Route>
//
// Mobile (<860px): sidebar is replaced by a slide-in drawer
// (hamburger) + a fixed 4-item bottom nav. This mirrors the
// Dashboard pages so the two halves of the app feel consistent.

import { useState, useEffect, Suspense, lazy } from 'react'
import { Outlet, Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import CopilotModal from '../copilot/CopilotModal'
import GlobalSearchBar from './GlobalSearchBar'
import NotificationPanel from './NotificationPanel'
import ProposedIncentiveCard from '../incentives/ProposedIncentiveCard'
import SalesTourOverlay from '../training/SalesTourOverlay'
import MorningGreetGate from '../work/MorningGreetGate'
import ReminderBanner from '../work/ReminderBanner'
import WindowsAgentBridge from '../work/WindowsAgentBridge'
import WorkAlertGate from '../work/WorkAlertGate'
import { ToastViewport, pushToast } from './Toast'
import AppUpdateBanner from './AppUpdateBanner'
const ThankedCard = lazy(() => import('./ThankedCard'))   // Phase 800.2
const AdminBar = lazy(() => import('../../pages/a/adminUi').then(m => ({ default: m.Page })).catch(() => ({ default: () => null })))   // Phase 963.41: new admin top bar, owner only; a failed load must not take the open page with it
import CallRecordingPrompt from './CallRecordingPrompt'
import SlowTrackingPrompt from './SlowTrackingPrompt'
import GpsSetupPrompt from './GpsSetupPrompt'
import GpsOffReasonGate from '../work/GpsOffReasonGate'
import AppLockGate from '../work/AppLockGate'
import { ConfirmDialogViewport } from './ConfirmDialog'
import IncentiveMiniPill from '../incentives/IncentiveMiniPill'
import { ensurePushOnLogin } from '../../utils/pushNotifications'
import { startBackgroundGps, stopBackgroundGps } from '../../utils/backgroundGps'
import { setActiveProfile as setTrackingProfile, runForegroundProbe } from '../../utils/nativeTracking'
import { registerNativePush } from '../../utils/nativePush'
import { startCallHistoryPoller, stopCallHistoryPoller } from '../../utils/callHistoryIngest'
// Phase 96.0 (2026-05-27) — cold-start backfill of LocalNotification
// alarms. Covers follow-ups created before this APK was installed
// (rep installs new APK, old follow-ups never had alarms scheduled).
// Native-only via Capacitor.isNativePlatform() guard inside helper.
//
// Phase B1/F-406 (2026-05-28) — backfill date window now uses IST
// helpers (was UTC slice — at 21:30 IST that returned tomorrow's
// UTC date and scheduled the wrong alarms). Limit raised 100 → 200
// (Android 12+ caps exact alarms at 500/app; 200 = safe margin).
// Manager-pollution concern already mitigated by .eq('assigned_to',
// profile.id) — that filter limits to caller's own follow-ups
// regardless of RLS scope, so Renuka (sales_manager) backfills
// only her own alarms, not Dhara/Rima's.
import { scheduleManyFollowUpAlarms, cancelClosedFollowUpAlarms } from '../../utils/scheduleFollowUpAlarm'

// Phase 660 - drop alarms for follow-ups the server already closed.
// Only ids the DB returns as is_done=true count as closed; anything not
// visible (RLS, other assignee, deleted) is kept, never cancelled blindly.
// Native-only and cheap: no query unless the phone holds pending alarms.
function dropClosedAlarms() {
  return cancelClosedFollowUpAlarms(async (ids) => {
    const { data: done, error } = await supabase.from('follow_ups')
      .select('id').in('id', ids.slice(0, 300)).eq('is_done', true)
    if (error) return null
    return new Set(ids.filter(id => !(done || []).some(r => r.id === id)))
  })
}
import { supabase } from '../../lib/supabase'
import { countPeopleWaiting, groupLeaves } from '../../utils/peopleWaiting'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import NativeOnboarding from '../native/NativeOnboarding'
import {
  LayoutDashboard, FileText, CheckSquare, Users, Building2,
  Repeat, Gift, LogOut, Search, Bell, Plus, Menu, X, ChevronRight,
  TrendingUp, UserCircle2, UserPlus, Contact2, MapPin, Tv, FileBox,
  Inbox, Sparkles, Phone, Sun, Mic, Clock as ClockIcon, Wallet, Megaphone, MessageCircle,
  IndianRupee, GraduationCap, Activity, Gauge, Briefcase,
  ClipboardList, Lightbulb, Calculator, HeartHandshake, UserRound, List as ListIcon, MoreHorizontal, Globe,
} from 'lucide-react'
import { isSalesNew } from '../../utils/salesTrial'
import { isOfficeNew } from '../../utils/officeTrial'
import { canOpenHrNew, isHrNew } from '../../utils/hrTrial'
import { useAuth } from '../../hooks/useAuth'
import { useQuoteStore } from '../../store/quoteStore'
import { initials } from '../../utils/formatters'
import '../../styles/v2.css'
import UserAvatar from '../common/UserAvatar'
import { isOpsNew } from '../../utils/opsTrial'
import { isAdminNew, inAdminFrame, adminSection, adminNewHome } from '../../utils/adminTrial'

/* ─── Nav definitions ─── */
// PRIVILEGED = admin / owner / co_owner — full access including the
// new Government master pages (Auto Districts + GSRTC Stations).
const ADMIN_NAV = [
  // Phase 12 rev3 — owner spec: ONE landing page, not two. Cockpit
  // widgets folded into AdminDashboardDesktop.
  { to: '/dashboard',         label: 'Dashboard',      icon: LayoutDashboard },
  // Phase 41.1 dropped /team-dashboard from the sidebar; Phase 57d
  // (19 May 2026) reinstates it. Owner asked "in admin no tab for
  // team tracking" — the panels on /dashboard show summary cards
  // but admin wants the full per-rep live grid one click away.
  { to: '/team-dashboard',    label: 'Team Live',      icon: Users },
  { to: '/coach',             label: 'Team Evening',   icon: Lightbulb },   // Phase 574 - evening coach
  { to: '/leads',             label: 'Leads',          icon: Inbox },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  { to: '/clients',           label: 'Clients',        icon: Contact2 },
  { to: '/pending-approvals', label: 'Approvals',      icon: CheckSquare },
  // Phase 62.7 (20 May 2026) — Cities / Auto Districts / GSRTC
  // Stations entries dropped per owner directive. Same admin
  // surfaces still exist as tabs inside /master and via direct URL
  // deep-link. Removing them from the sidebar trims a frequently-
  // overlooked section without losing any function.
  { to: '/master',            label: 'Master',         icon: FileBox },
  // Phase 38 + 39 — People consolidates Team + Incentives + Salary +
  // Leaves + TA Claims into one module with sub-tabs. Old routes
  // (/team, /incentives, /admin/leaves, /admin/salary, /admin/ta-
  // payouts) still work as deep-links.
  { to: '/people',            label: 'People',         icon: Users },
  { to: '/hr/monday',         label: 'Monday meeting', icon: HeartHandshake },   // Phase 800 - thank-yous + one-on-ones
  // Finance module (CLAUDE.md §155) — bank-ledger P&L. admin + accounts.
  { to: '/finance',           label: 'Finance',        icon: IndianRupee },
  // Phase 101.A3 JSX (2026-05-29) — agency commission payout ledger.
  // Standalone admin page distinct from People → Salary (which is rep
  // payroll). Backed by Phase 101.A3 SQL agency_commission_payouts
  // table. Wallet icon matches AgencyOfferView commission rate pill
  // (Phase 101.A2) for visual continuity.
  { to: '/admin/agency-commission', label: 'Agency Payouts', icon: Wallet },
  { to: '/admin/lead-cost',   label: 'Cost per Lead',  icon: Calculator },   // Phase 639 - admin only, filtered below
  { to: '/hr',                label: 'HR',             icon: UserCircle2 },
  { to: '/renewal-tools',     label: 'Renewals',       icon: Repeat },
  // Campaign module — list/create campaigns (QR & Locations one click in). Token-free.
  { to: '/campaigns',         label: 'Campaigns',      icon: Megaphone },
  // Phase 230 — Operations (GSRTC LED screens). Admin opens the owner
  // cockpit (/ops-admin: trends · money · leaderboard · ticket-flow); a
  // "Live console" link there jumps to the Head's /ops-dashboard.
  { to: '/ops-desk',          label: 'Operations',     icon: Tv },   // Phase 937: batch 5 switch to the new desk
  // Phase 365 — creative team timeclock + tasks (head view).
  { to: '/team-work',         label: 'Team Work',      icon: Briefcase },
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
]

const SALES_NAV = [
  // Phase 31K — Plan-A: /work is the sales home now. Order reflects
  // daily flow: plan day → see follow-ups → work leads → send quotes.
  // Dashboard moved further down (still reachable for incentive
  // numbers but not the daily landing).
  { to: '/work',              label: 'Today',          icon: Sun },
  { to: '/follow-ups',        label: 'Follow-ups',     icon: ClockIcon },
  { to: '/leads',             label: 'Leads',          icon: Inbox },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  { to: '/campaigns/inbox',   label: 'WhatsApp',       icon: MessageCircle },   // Phase 205 — assigned WhatsApp chats
  { to: '/clients',           label: 'Clients',        icon: Contact2 },
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 510 - same My Work as the Work team
  // Phase 33N — owner directive: voice is no longer a standalone
  // surface. Voice input lives inside the Note activity modal
  // (LogActivityModal) where reps already record free-text notes.
  // The dedicated /voice page and 'Voice' tab were causing confusion
  // ('what do I do here?'). Note flow handles voice transcription
  // as a single tap inside an action they already understand.
  { to: '/dashboard',         label: 'Dashboard',      icon: LayoutDashboard },
  { to: '/my-performance',    label: 'My Performance', icon: TrendingUp },
  { to: '/calls',             label: 'My Calls',       icon: Phone },
  { to: '/renewal-tools',     label: 'Renewals',       icon: Repeat },
  { to: '/my-offer',          label: 'My Offer',       icon: FileText },
]

// Phase 32F (10 May 2026) — agency role is an external commission
// partner per owner spec, NOT an employee. They don't get the daily
// plan flow, GPS, or attendance — they're here only to create govt
// quotes (and private later). Sidebar is tight: just the quote-
// creation + tracking + their own commission view.
//   • No /work (no morning plan / GPS)
//   • No /follow-ups, /leads, /clients (those are rep-owned workflows)
//   • No /voice (voice is for in-field reps logging activities)
//   • No /dashboard (their KPIs aren't ours)
// Kept: Quotes (where they spend most of their time), My Performance
// (so they can see their commission earnings), My Offer (their %
// scheme).
// Phase 101.B (2026-05-29) — Home added as first entry. Routes to
// /dashboard which DashboardV2 switcher branches to AgencyHomeView
// for role='agency'. Phase 101.A2 work (AgencyEarningsView ledger
// at /my-performance + AgencyOfferView at /my-offer) preserved as
// the next two entries.
const AGENCY_NAV = [
  { to: '/dashboard',         label: 'Home',           icon: LayoutDashboard },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  { to: '/my-performance',    label: 'My Earnings',    icon: TrendingUp },
  { to: '/my-offer',          label: 'My Offer',       icon: FileText },
]

// Phase 61 (19 May 2026) — manager nav for team_role='sales_manager'
// users (Jubin = sales head, Renuka = TC head). Extends their base
// role's daily flow with a "My Team" entry at the top.
//
// Why not separate sales-manager vs telecaller-manager navs:
//   - Both heads still close their own deals + run their team. The
//     workflow under the surface is identical; "My Team" is the only
//     additional surface they need. Two parallel navs would create
//     extra maintenance for zero UX gain.
//   - If a sales head needs the call queue or a TC head needs the
//     dashboard, they reach the deep-link route directly (RLS scopes
//     visibility to their team via manager_id chain).
const MANAGER_NAV = [
  { to: '/manager',           label: 'My Team',        icon: Users },
  { to: '/work',              label: 'Today',          icon: Sun },
  { to: '/follow-ups',        label: 'Follow-ups',     icon: ClockIcon },
  { to: '/leads',             label: 'Leads',          icon: Inbox },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  { to: '/quote-approvals',   label: 'Quote prices',   icon: CheckSquare }, // Phase 608 - his reps' price requests (RLS)
  { to: '/clients',           label: 'Clients',        icon: Contact2 },
  { to: '/campaigns/inbox',   label: 'WhatsApp',       icon: MessageCircle },   // Phase 590 - his team's chats (RLS), reply on own only
  { to: '/dashboard',         label: 'Dashboard',      icon: LayoutDashboard },
  { to: '/my-performance',    label: 'My Performance', icon: TrendingUp },
  { to: '/calls',             label: 'My Calls',       icon: Phone },
  { to: '/my-offer',          label: 'My Offer',       icon: FileText },
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/team-dashboard',    label: 'Team Live',      icon: MapPin },      // Phase 565 - his assigned reps only (RLS)
  { to: '/coach',             label: 'Team Evening',   icon: Lightbulb },   // Phase 574 - evening coach, his reps
]

// Phase 109 (1 Jun 2026) — HR login. Minimal nav: the offer/roster
// home + the onboarding form. Both routes guarded by
// RequireHROrPrivileged in App.jsx. Same 2 items serve desktop
// sidebar AND mobile bottom-nav (HR_NAV reused in both picks below).
const HR_NAV = [
  { to: '/hr',                label: 'HR Home',        icon: UserCircle2 },
  { to: '/hr/candidates',     label: 'Recruit',        icon: Contact2 },
  { to: '/hr/onboarding',     label: 'Onboarding',     icon: GraduationCap },
  { to: '/hr/offers',         label: 'Hiring',         icon: UserPlus },   // Phase 618 - one hiring path (Add Member no longer in HR's menu)
  { to: '/hr/monday',         label: 'Monday meeting', icon: HeartHandshake },   // Phase 800 - thank-yous + one-on-ones
  // 2026-08-03 — HR back-office: approve leaves + TA/DA, see team roster + attendance.
  { to: '/admin/leaves',      label: 'Leaves',         icon: CheckSquare },
  { to: '/admin/ta-payouts',  label: 'TA Claims',      icon: Wallet },
  { to: '/team',              label: 'Team',           icon: Users },
  { to: '/team-dashboard',    label: 'Sales attendance', icon: MapPin },
  { to: '/team-work',         label: 'Team Work',      icon: ClipboardList },   // Phase 672 - all staff hours + tasks, view-only for HR
  { to: '/coach',             label: 'Team Evening',   icon: Lightbulb },   // Phase 686 - HR sees scores and next-day actions
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/work-profile',      label: 'My profile',     icon: UserCircle2 },   // Phase 452 - hours, calendar and tasks page for people with no Work-staff menu
]

// Phase 391 (16 Oct 2026) - Office admin. People-ops + govt won-quote report / invoice submission.
// No Finance, P&L, Master, salary sheet. Routes guarded by RequireBackOffice / RequireApprovals / RequireOfficeAdmin.
const OFFICE_ADMIN_NAV = [
  { to: '/office',            label: 'Office Home',    icon: LayoutDashboard },
  { to: '/admin/leaves',      label: 'Leaves',         icon: CheckSquare },
  { to: '/admin/ta-payouts',  label: 'TA Claims',      icon: Wallet },
  { to: '/team',              label: 'Team',           icon: Users },
  { to: '/team-dashboard',    label: 'Attendance',     icon: MapPin },
  { to: '/team-work',         label: 'Team Work',      icon: Briefcase },
  { to: '/ops-assign',        label: 'Give work to tech', icon: ClipboardList },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  { to: '/clients',           label: 'Clients',        icon: Contact2 },
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/work-profile',      label: 'My profile',     icon: UserCircle2 },   // Phase 452 - hours, calendar and tasks page for people with no Work-staff menu
]

// Phase 674 - HR phone bar: 5 most-used items (11 did not fit a phone). Full HR_NAV stays in the menu.
const MOBILE_NAV_HR = [
  { to: '/hr',                label: 'HR Home',        icon: UserCircle2 },
  { to: '/hr/candidates',     label: 'Recruit',        icon: Contact2 },
  { to: '/admin/leaves',      label: 'Leaves',         icon: CheckSquare },
  { to: '/admin/ta-payouts',  label: 'TA Claims',      icon: Wallet },
  { to: '/team-work',         label: 'Work',           icon: ClipboardList },   // 'Team Work' was cut off on a phone
]

// Phase 391 - phone bottom nav for the office admin (5 items; the sidebar list above has 8).
const MOBILE_NAV_OFFICE_ADMIN = [
  { to: '/office',            label: 'Office',         icon: LayoutDashboard },
  { to: '/admin/leaves',      label: 'Leaves',         icon: CheckSquare },
  { to: '/admin/ta-payouts',  label: 'TA Claims',      icon: Wallet },
  { to: '/team-work',         label: 'Team Work',      icon: Briefcase },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
]

// Phase 182 (2026-07-01) — Accounts login. Payroll-only nav: the People
// shell carries Team / Incentives / Salary / Leaves / TA Claims tabs, which
// is the whole finance surface. Routes guarded by RequireAccountsOrPrivileged.
const ACCOUNTS_NAV = [
  { to: '/people',            label: 'Payroll',        icon: Wallet },
  { to: '/finance',           label: 'Finance',        icon: IndianRupee },
  { to: '/pending-approvals', label: 'Approvals',      icon: CheckSquare },  // Phase 789 - accounts approves rep payments (decide_payment)
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/work-profile',      label: 'My profile',     icon: UserCircle2 },   // Phase 452 - hours, calendar and tasks page for people with no Work-staff menu
]

// Phase 230 (2026-08-25) — Operations module. Head → the desk console
// (/ops-dashboard, Phase 2); exec → the mobile field app (/ops).
const OPS_HEAD_NAV = [
  { to: '/ops-desk',          label: 'Operations',     icon: Gauge },   // Phase 937: new desk (was /ops-command). Phase 508: one head console (Network / Faults / Team / Reports); old pages redirect here
  { to: '/ops-log',           label: 'Log issue',      icon: FileText },
  { to: '/ops-tickets',       label: 'Tickets',        icon: CheckSquare },
  // Phase 251 — personal section (same trio the sales rep gets).
  { to: '/ops-performance',   label: 'My Performance', icon: TrendingUp },
  { to: '/calls',             label: 'My Calls',       icon: Phone },
  { to: '/my-offer',          label: 'My Offer',       icon: FileText },
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/work-profile',      label: 'My profile',     icon: UserCircle2 },   // Phase 452 - hours, calendar and tasks page for people with no Work-staff menu
]
// Phase 251.2 — ONE operations home (owner: "wire one professional dashboard").
// The home (/ops-home) folds Tickets / Down-now / Log-issue / Check-in; those
// routes stay as deep-links reached from the home's strip + list + buttons.
const OPS_EXEC_NAV = [
  { to: '/ops-home',          label: 'Home', gu: 'હોમ',           icon: LayoutDashboard },
  { to: '/ops-performance',   label: 'My Performance', gu: 'મારું કામકાજ', icon: TrendingUp },
  { to: '/calls',             label: 'My Calls', gu: 'મારા કૉલ',       icon: Phone },
  { to: '/my-offer',          label: 'My Offer', gu: 'મારી ઓફર',       icon: FileText },
  { to: '/my-work',           label: 'My Work', gu: 'મારું કામ',        icon: Briefcase },   // Phase 417 - every role that can be given a Work task can open it
  { to: '/work-profile',      label: 'My profile', gu: 'મારી પ્રોફાઇલ',     icon: UserCircle2 },   // Phase 452 - hours, calendar and tasks page for people with no Work-staff menu
]
// Phase 251.3 — ops MOBILE bottom nav = operational only (owner: no personal
// trio in the bottom bar). The trio lives on the desktop sidebar + the ⋯ drawer.
const MOBILE_NAV_OPS_EXEC = [
  { to: '/ops-home',          label: 'Home',           icon: LayoutDashboard },
  { to: '/ops-performance',   label: 'Performance',    icon: Gauge },
  { to: '/calls',             label: 'Calls',          icon: Phone },
  { to: '/my-offer',          label: 'Offer',          icon: Wallet },
]
const MOBILE_NAV_OPS_HEAD = [
  { to: '/ops-desk',          label: 'Home',           icon: Gauge },   // Phase 937
  { to: '/ops-performance',   label: 'Performance',    icon: Activity },
  { to: '/calls',             label: 'Calls',          icon: Phone },
  { to: '/my-offer',          label: 'Offer',          icon: Wallet },
]

// Phase 365 — Work module. Creative / office staff (role 'staff') get their Work page,
// and the existing pages for pay + leave. Same list in sidebar and bottom bar.
const STAFF_NAV = [
  { to: '/my-work',           label: 'My Work',        icon: Briefcase },
  { to: '/work-profile',      label: 'My profile',     icon: UserCircle2 },
  { to: '/my-performance',    label: 'Salary slips',   icon: TrendingUp },
  { to: '/my-offer',          label: 'My Offer',       icon: FileText },
]

// New office Work pages (office_simple.html), trial people only: Today (with the Day report), My hours, Me (salary slips + offer inside).
const OFFICE_NEW_NAV = [
  { to: '/o/today',           label: 'Today',          icon: ListIcon },
  { to: '/o/hours',           label: 'My hours',       icon: ClockIcon },
  { to: '/o/me',              label: 'Me',             icon: UserRound },
]

const MOBILE_NAV_ADMIN = [
  { to: '/dashboard',         label: 'Home',           icon: LayoutDashboard },
  { to: '/pending-approvals', label: 'Approve',        icon: CheckSquare },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
  // Phase 38 — was /team, now /people (consolidated module).
  { to: '/people',            label: 'People',         icon: Users },
]

// Phase 35 PR 2 — locked to 4 tabs. /work now sticky-mounts the
// "Log meeting" CTA at the bottom of its scroll area (Task 6), so
// the dedicated "New" tab is redundant. CLAUDE.md §3 (modules not
// patches): nav count fluctuated 3 → 4 → 5 across Phase 33A /
// 33J / 34Z.2; this is the stable shape.
const MOBILE_NAV_SALES = [
  { to: '/work',              label: 'Today',          icon: Sun },
  { to: '/follow-ups',        label: 'Follow-ups',     icon: ClockIcon },
  { to: '/leads',             label: 'Leads',          icon: Inbox },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
]

// Telecaller redesign frame: on the new /tc pages the side menu opens the new page where one exists.
// Phase 809 (owner, 10 Dec 2026): telecaller desktop side menu = the phone's 4 tabs + Dashboard + Me
// (WhatsApp, Renewals, My Work, My Pay & Leave, My Calls live on Me). Was 12 items. Clients + My Offer
// dropped from the menu; their pages still open by link.
// Switch (owner, 12 Dec 2026): every telecaller gets this menu (was Rima only, Phase 815).
const TC_DESK_NAV = [
  { to: '/tc/today',     label: 'Today',      icon: Sun },
  { to: '/tc/followups', label: 'Follow-ups', icon: ClockIcon },
  { to: '/tc/leads',     label: 'Leads',      icon: Inbox },
  { to: '/tc/quotes',    label: 'Quotes',     icon: FileText },
  { to: '/tc/whatsapp',  label: 'WhatsApp',   icon: MessageCircle },
  { to: '/tc/dashboard', label: 'Dashboard',  icon: LayoutDashboard },
  { to: '/tc/me',        label: 'Me',         icon: UserRound },
]

// Sales trial (isSalesNew): same short desktop menu as telecallers, pointing at the sales pages.
// The rest of the old menu lives on Me.
const SALES_NEW_DESK_NAV = [
  { to: '/s/today',      label: 'Today',      icon: Sun },
  { to: '/tc/followups', label: 'Follow-ups', icon: ClockIcon },
  { to: '/tc/leads',     label: 'Leads',      icon: Inbox },
  { to: '/tc/quotes',    label: 'Quotes',     icon: FileText },
  { to: '/tc/whatsapp',  label: 'WhatsApp',   icon: MessageCircle },
  { to: '/tc/dashboard', label: 'Dashboard',  icon: LayoutDashboard },
  { to: '/tc/me',        label: 'Me',         icon: UserRound },
]

// Sales trial phone tabs: open the new pages directly (old /work etc redirect, but then no tab lit up).
const MOBILE_NAV_SALES_NEW = [
  { to: '/s/today',      label: 'Today',      icon: Sun },
  { to: '/tc/followups', label: 'Follow-ups', icon: ClockIcon },
  { to: '/tc/leads',     label: 'Leads',      icon: Inbox },
  { to: '/tc/quotes',    label: 'Quotes',     icon: FileText },
]

// New admin pages (admin_minimal.html, Phase 957): owner only (adminTrial.js). The 10-item menu on /a/ paths;
// On old pages the owner keeps ADMIN_NAV plus a Today link.
const ADMIN_TODAY_ITEM = { to: '/a/today', label: 'Today (new)', icon: Sun }
const ADMIN_NEW_NAV = [
  { to: '/a/dashboard',       label: 'Dashboard',  icon: LayoutDashboard },
  { to: '/a/today',           label: 'Today',      icon: Sun },
  { to: '/a/approvals',       label: 'Approvals',  icon: CheckSquare },
  { to: '/a/team',            label: 'Team',       icon: Users },
  { to: '/a/sales',           label: 'Sales',      icon: Inbox },
  { to: '/a/people',          label: 'People',     icon: UserRound },
  { to: '/a/money',           label: 'Money',      icon: IndianRupee },
  { to: '/a/campaigns',       label: 'Campaigns',  icon: Megaphone },
  { to: '/a/operations',      label: 'Operations', icon: Tv },
  { to: '/a/website',         label: 'Website',    icon: Globe },   // Phase 968
  { to: '/a/setup',           label: 'Set-up',     icon: FileBox },
]
// /a/ pages hide the old top bar (no menu button); More lists the other pages and the old Dashboard (full old menu).
const MOBILE_NAV_ADMIN_NEW = [
  { to: '/a/dashboard',       label: 'Dashboard',  icon: LayoutDashboard },
  { to: '/a/today',           label: 'Today',      icon: Sun },
  { to: '/a/approvals',       label: 'Approve',    icon: CheckSquare },
  { to: '/a/people',          label: 'People',     icon: UserRound },
  { to: '/a/more',            label: 'More',       icon: MoreHorizontal },
]

// New HR pages (hr_simple.html, Phase 880): the 6-item menu on /h/ paths, same list on the phone.
const HR_NEW_NAV = [
  { to: '/h/hiring',    label: 'Hiring',         icon: UserPlus },
  { to: '/h/approvals', label: 'Approvals',      icon: CheckSquare },
  { to: '/h/monday',    label: 'Monday meeting', icon: HeartHandshake },
  { to: '/h/people',    label: 'People',         icon: Users },
  { to: '/h/roles',     label: 'Roles',          icon: ClipboardList },
  { to: '/h/me',        label: 'Me',             icon: UserRound },
]
// Phase 899/902: Riya's computer side menu, on new and old pages alike = the new 6 + pages with no new home yet.
const HR_NEW_DESK = [...HR_NEW_NAV, ...HR_NAV.filter(i => ['/admin/ta-payouts', '/team-dashboard', '/team-work', '/coach', '/my-work'].includes(i.to))]
// Phase 901: phone bar = 4 daily pages; Monday + Roles open from the Me page list (like the telecaller Me page).
const MOBILE_NAV_HR_NEW = HR_NEW_NAV.filter(i => i.to !== '/h/monday' && i.to !== '/h/roles')

// Telecaller redesign frame: on the new /tc pages the bottom bar opens the new pages.
const MOBILE_NAV_TC_NEW = [
  { to: '/tc/today',          label: 'Today',          icon: Sun },
  { to: '/tc/followups',      label: 'Follow-ups',     icon: ClockIcon },
  { to: '/tc/leads',          label: 'Leads',          icon: Inbox },
  { to: '/tc/quotes',         label: 'Quotes',         icon: FileText },
]

// Phase 61 — 4 thumb-zone tabs for managers. Lead with team, then the
// rep workflow they still own day-to-day.
const MOBILE_NAV_MANAGER = [
  { to: '/manager',           label: 'Team',           icon: Users },
  { to: '/leads',             label: 'Leads',          icon: Inbox },
  { to: '/work',              label: 'Today',          icon: Sun },
  { to: '/quotes',            label: 'Quotes',         icon: FileText },
]

export function V2AppShell() {
  const { user, profile, isPrivileged, isManager, signOut } = useAuth()

  // Night-only (Day mode removed, section 491). Also clears an old saved
  // 'day' choice so nobody stays on a half-built light look.
  useEffect(() => {
    try { localStorage.removeItem('theme') } catch { /* storage blocked */ }
    document.documentElement.setAttribute('data-theme', 'night')
  }, [])

  // Personalize the pitch deck's "point of contact" card with the presenting
  // rep. The deck (public/deck, same origin) reads localStorage.deck_contact
  // and shows this rep's name/phone/email instead of the default (Brijesh).
  useEffect(() => {
    if (!profile?.name) return
    try {
      localStorage.setItem('deck_contact', JSON.stringify({
        name:  profile.name,
        // Phase 597 - users has no phone/mobile column (was always blank -> deck showed the
        // company number for every rep). signature_mobile = the number on proposals.
        phone: profile.signature_mobile || profile.whatsapp_number || '',
        email: profile.email || '',
        city:  profile.city || '',
      }))
    } catch { /* localStorage blocked — deck keeps the default contact */ }
  }, [profile?.name, profile?.signature_mobile, profile?.whatsapp_number, profile?.email, profile?.city])

  const navigate = useNavigate()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)
  // The full-screen technician app (OpsTechApp) has no shell topbar; its menu button asks the shell to open this drawer.
  useEffect(() => { const open = () => setDrawerOpen(true); window.addEventListener('open-shell-drawer', open); return () => window.removeEventListener('open-shell-drawer', open) }, [])
  // Avatar-tap "More" drawer (overflow nav for sales).
  const [moreOpen, setMoreOpen] = useState(false)
  const [searchDraft, setSearchDraft] = useState('')

  // Track viewport size so the topbar can hide the IncentiveMiniPill
  // on mobile and the ToastViewport can clear the bottom nav.
  const [isMobile, setIsMobile] = useState(false)
  useEffect(() => {
    if (typeof window === 'undefined') return
    const mql = window.matchMedia('(max-width: 860px)')
    const update = () => setIsMobile(mql.matches)
    update()
    if (mql.addEventListener) mql.addEventListener('change', update)
    else mql.addListener(update)
    return () => {
      if (mql.removeEventListener) mql.removeEventListener('change', update)
      else mql.removeListener(update)
    }
  }, [])
  // Phase 34Z.69 — fix #4: enroll push subscription on EVERY page
  // mount, not just /work. Reps who land directly on /leads/:id or
  // /follow-ups never used to get prompted; now they do. Returns a
  // status so the UI can decide whether to show the enrollment chip
  // (fix #15). Phase 34Z.70 — also toasts the failure reason once
  // per session (moved from WorkV2 to fix the double-fire #17).
  const [pushStatus, setPushStatus] = useState('unknown')
  useEffect(() => {
    if (!profile?.id) return
    let cancelled = false
    const seenKey = `push-hint-${profile.id}`
    const alreadySeen = typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(seenKey) === '1'
      : true
    ensurePushOnLogin(profile.id).then((s) => {
      if (cancelled) return
      const status = s || 'unknown'
      setPushStatus(status)
      if (status === 'ok' || alreadySeen) return
      try { sessionStorage.setItem(seenKey, '1') } catch { /* ignore */ }
      if (status === 'no-vapid') {
        pushToast('Push not configured for this site yet. Tap bell → diagnostics for details.', 'warning')
      } else if (status === 'denied') {
        pushToast('Notifications blocked. Open phone settings → this site → allow notifications.', 'warning')
      } else if (status === 'no-permission') {
        pushToast('Tap the bell icon to enable push notifications.', 'info')
      } else if (status === 'no-subscription') {
        pushToast('Push permission granted but subscribe failed. Bell → diagnostics to retry.', 'warning')
      } else if (status === 'unsupported') {
        pushToast('This browser does not support push. Use Chrome on Android, or on iPhone install the app to your home screen first.', 'warning')
      }
    }).catch(() => { if (!cancelled) setPushStatus('error') })
    return () => { cancelled = true }
  }, [profile?.id])

  // Phase 56b — start background GPS watcher when running inside the
  // Capacitor Android wrapper. Idempotent + native-only. Web app
  // continues to use WorkV2's foreground logGpsPing path. Owner ask
  // (18 May 2026): "main point is i want map route accurate with
  // runs" — denser pings = polyline that follows roads instead of
  // straight-line jumps between sparse points.
  // Phase 93.3 (24 May 2026) — telecallers + agency don't move; skip
  // the background watcher for those roles. check-in / check-out
  // still fires foreground pings via WorkV2.doCheckIn / doCheckOut,
  // giving start/end anchors without the background battery drain or
  // wasted Google Maps API quota (snap-to-roads).
  useEffect(() => {
    if (!profile?.id) return
    const role = (profile?.role || '').toLowerCase()
    // Phase 182 — accounts is an office-only finance role; skip the watcher.
    // Phase 230 — operation_head is a desk role; skip it too. The roving
    // operation_executive is NOT skipped → it's tracked like a field rep.
    if (role === 'telecaller' || role === 'agency' || role === 'accounts'
        || role === 'operation_head' || role === 'staff' || role === 'office_admin') return   // Phase 391: desk role, no GPS / no TA rows
    startBackgroundGps(profile.id).catch((e) =>
      console.warn('[v2-shell] bg-gps start failed:', e?.message || e)
    )
    return () => { stopBackgroundGps().catch(() => {}) }
  }, [profile?.id, profile?.role])

  // Phase 102.H.1 (2026-05-29) — populate role gate on the
  // UntitledTracking JS shim + run a one-shot foreground GPS state
  // probe. main.jsx fires initNativeTracking() before auth resolves,
  // so the in-flight `gpsStateChanged` listener only catches Location
  // toggles after launch. When phone Location is OFF at app start,
  // no broadcast = no event = admin's TeamDashboardV2 GPS pill stays
  // falsely green. setTrackingProfile + runForegroundProbe close
  // that gap. Role-gated inside the util (field sales only); the
  // shim no-ops for TC / agency / sales_manager / admin / co_owner /
  // HR / accounts / office_staff. Web build is a no-op as well.
  useEffect(() => {
    if (!profile?.id) return
    setTrackingProfile({
      role:     profile?.role,
      teamRole: profile?.team_role,
    })
    runForegroundProbe().catch((e) =>
      console.warn('[v2-shell] tracking probe failed:', e?.message || e)
    )
  }, [profile?.id, profile?.role, profile?.team_role])

  // Phase 56d — register for FCM on the Android wrapper. Idempotent +
  // native-only. Web app continues to use the VAPID web push path
  // above (ensurePushOnLogin). Sign-out clears this device's token.
  useEffect(() => {
    if (!profile?.id) return
    registerNativePush(profile.id).catch((e) =>
      console.warn('[v2-shell] fcm register failed:', e?.message || e)
    )
    // Phase 660 - no deregister on unmount: CheckInGate unmounts the shell each
    // morning and that wiped every Android token. Sign-out deregisters (authStore).
  }, [profile?.id])

  // Phase 96.0 (2026-05-27) — backfill AlarmManager alarms for any
  // open follow-ups assigned to this rep in the next 7 days. Covers
  // two scenarios:
  //   (a) Rep installs new APK with the LocalNotifications path
  //       — old follow-ups created on the pre-96 APK never had an
  //       on-device alarm scheduled. Without backfill they'd only
  //       fire via FCM (which is the broken path).
  //   (b) OS update / clear-app-data wipes scheduled alarms but
  //       leaves DB rows intact.
  // Helper is native-only; web returns immediately. Runs once per
  // login per session.
  useEffect(() => {
    if (!profile?.id) return
    let cancelled = false
    ;(async () => {
      try {
        // Phase B1/F-406 — IST helpers replace UTC slice. At 21:30 IST
        // `new Date().toISOString().slice(0,10)` returns tomorrow's
        // UTC date which would skip today's pending follow-ups + arm
        // tomorrow's alarms with stale data.
        const todayIst    = istTodayISO()
        const sevenDaysIst = istTodayPlusDays(7)
        // Bound the query to a small window so we don't dump 100s of
        // alarms onto the device on first launch. Limit 200 keeps us
        // well below Android 12+ exact-alarm cap of 500/app.
        const { data, error } = await supabase
          .from('follow_ups')
          // Phase 98.F — drop nonexistent leads.contact_name. The
          // 400 it caused returned empty `data`, so scheduleManyFollowUp
          // Alarms received [] → APK cold-start backfill armed zero
          // alarms. Phase 96.0 was silently dead in production. The
          // L390 fallback chain stays robust on missing name.
          .select('id, lead_id, follow_up_date, follow_up_time, note, leads(name)')
          .eq('assigned_to', profile.id)
          .eq('is_done', false)
          .gte('follow_up_date', todayIst)
          .lte('follow_up_date', sevenDaysIst)
          .order('follow_up_date', { ascending: true })
          .limit(200)
        if (error || cancelled) return
        // Map embed → flat lead_name. Helper accepts either shape but
        // explicit flat is cleaner.
        const rows = (data || []).map(fu => ({
          id:             fu.id,
          lead_id:        fu.lead_id,
          lead_name:      fu.leads?.name || 'Lead',
          follow_up_date: fu.follow_up_date,
          follow_up_time: fu.follow_up_time || null,
          note:           fu.note,
        }))
        await scheduleManyFollowUpAlarms(rows)
        if (!cancelled) await dropClosedAlarms()
      } catch (e) {
        console.warn('[phase96] backfill failed:', e?.message || e)
      }
    })()
    // Phase 799.4 - a lead marked Lost/Won (any screen, any phone) closes its
    // follow-ups on the server; drop the phone alarm too: on app resume + every 5 min.
    const onVis = () => { if (document.visibilityState === 'visible') dropClosedAlarms() }
    document.addEventListener('visibilitychange', onVis)
    const tick = setInterval(dropClosedAlarms, 5 * 60 * 1000)
    return () => { cancelled = true; document.removeEventListener('visibilitychange', onVis); clearInterval(tick) }
  }, [profile?.id])

  // Phase 56l — periodic scan of the Android system call log so
  // inbound + missed calls land in our call_logs (and lead_activities
  // when a lead matches). Native-only; web is a no-op. Runs every 5
  // min while foregrounded + on every visibility change.
  useEffect(() => {
    if (!profile?.id) return
    startCallHistoryPoller(profile.id).catch((e) =>
      console.warn('[v2-shell] call-history poller failed:', e?.message || e)
    )
    return () => { stopCallHistoryPoller() }
  }, [profile?.id])

  // Phase 1.5 — AI Co-Pilot. Cmd+K (Mac) / Ctrl+K (Win/Linux) opens.
  const [copilotOpen, setCopilotOpen] = useState(false)
  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setCopilotOpen(true)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Nav variants by role:
  //   admin / co_owner                → ADMIN_NAV (full chrome including govt masters)
  //   team_role='sales_manager'       → MANAGER_NAV (Phase 61, leads with My Team)
  //   team_role='telecaller'          → TC_DESK_NAV / MOBILE_NAV_TC_NEW (new /tc pages)
  //   agency                          → AGENCY_NAV (Quotes + Earnings + Offer only)
  //   sales (default)                 → SALES_NAV (full daily flow)
  // Phase 61 — Manager branch sits ABOVE telecaller so Renuka
  // (role='telecaller' + team_role='sales_manager') gets MANAGER_NAV
  // instead of the telecaller menu.
  const isTelecaller = profile?.team_role === 'telecaller'
  // Telecaller redesign: /tc pages draw their own top bar + incentive card (TcBar, TcTodayV2).
  // Phase 853: sales trial reps get the same single page bar on the new /s and /tc pages (design bar()).
  const onHrNew = location.pathname.startsWith('/h/') && canOpenHrNew(profile)
  const adminNew = isAdminNew(profile)
  // Phase 963.41: pages opened from the new admin (lead, quote, person...) keep its menu and bar. Owner's login only.
  const onAdminNew = adminNew && inAdminFrame(location.pathname)
  const adminInner = onAdminNew && !location.pathname.startsWith('/a/') ? adminSection(location.pathname) : null
  const adminHome = adminInner && adminNewHome(location.pathname, location.search) // old page with a new home: go there
  const onTc = (isTelecaller && location.pathname.startsWith('/tc/'))
    || (isSalesNew(profile) && /^\/(s|tc)\//.test(location.pathname))
    || onHrNew   // Phase 880: the HR pages draw their own top bar (HrFrame)
    || onAdminNew   // Phase 957: the new admin pages draw their own top bar (HrFrame)
    || (isOfficeNew(profile) && location.pathname.startsWith('/o/'))   // office trial: OfficeTodayV2 draws its own bar
  const isAgency     = profile?.role === 'agency'
  const isHR         = profile?.role === 'hr'   // Phase 109 — HR login
  const isAccounts   = profile?.role === 'accounts'   // Phase 182 — Accounts login
  const isOps        = profile?.role === 'operation_head' || profile?.role === 'operation_executive'  // Phase 230
  const opsNw        = isOpsNew(profile)   // Phase 948: technicians get the side menu in the new operations look
  // Same key as the ગુ / EN switch in components/ops2/ui.jsx; read when the menu opens.
  const opsGu        = opsNw && drawerOpen && (() => { try { return localStorage.getItem('ops2_lang') === 'gu' } catch { return false } })()
  const isStaff      = profile?.role === 'staff'   // Phase 365 — creative / office staff
  const isOfficeAdmin = profile?.role === 'office_admin'   // Phase 391
  const baseNav =
    onHrNew && !adminNew ? (isHrNew(profile) ? HR_NEW_DESK : HR_NEW_NAV) :
    onAdminNew || onHrNew ? ADMIN_NEW_NAV :   // the owner keeps the admin menu on /h/ pages, so there is a way back
    isPrivileged   ? (adminNew ? [ADMIN_TODAY_ITEM, ...ADMIN_NAV] : ADMIN_NAV) :
    isManager      ? MANAGER_NAV :
    isHR           ? (isHrNew(profile) ? HR_NEW_DESK : HR_NAV) :  // Phase 899: new HR menu on old pages too (only pages with no new home stay)
    isOfficeAdmin  ? OFFICE_ADMIN_NAV :
    isAccounts     ? ACCOUNTS_NAV :
    isOps          ? (profile?.role === 'operation_head' ? OPS_HEAD_NAV : OPS_EXEC_NAV) :
    isStaff        ? (isOfficeNew(profile) ? OFFICE_NEW_NAV : STAFF_NAV) :
    isTelecaller   ? TC_DESK_NAV :
    isAgency       ? AGENCY_NAV :
    isSalesNew(profile) ? SALES_NEW_DESK_NAV :
                     SALES_NAV
  // Mobile bottom nav — telecaller + agency get tighter nav rows.
  // Agency mobile mirrors the sidebar (3 items + a hidden 4th slot
  // for visual balance — empty slot kept since agency is desktop-
  // mostly anyway).
  const baseMobileNav =
    onHrNew && !adminNew ? MOBILE_NAV_HR_NEW :
    onAdminNew || onHrNew ? MOBILE_NAV_ADMIN_NEW :
    isPrivileged   ? MOBILE_NAV_ADMIN :
    isManager      ? MOBILE_NAV_MANAGER :
    isHR           ? (isHrNew(profile) ? MOBILE_NAV_HR_NEW : MOBILE_NAV_HR) :  // Phase 898: new-HR trial keeps the new phone menu on old pages (My Work)
    isOfficeAdmin  ? MOBILE_NAV_OFFICE_ADMIN :
    isAccounts     ? ACCOUNTS_NAV :
    isOps          ? (profile?.role === 'operation_head' ? MOBILE_NAV_OPS_HEAD : MOBILE_NAV_OPS_EXEC) :
    isStaff        ? (isOfficeNew(profile) ? OFFICE_NEW_NAV : STAFF_NAV) :
    isTelecaller   ? MOBILE_NAV_TC_NEW :
    isAgency       ? AGENCY_NAV :
    isSalesNew(profile) ? MOBILE_NAV_SALES_NEW :
                     MOBILE_NAV_SALES
  // Phase 193 — a per-user viewer (e.g. a plain telecaller the owner grants
  // can_view_team_dashboard) gets a "Team Live" link to the REAL /team-dashboard
  // appended to their role nav. Additive + gated on the flag; every role's base
  // nav is byte-unchanged when the flag is off (default). Skipped for privileged/
  // manager users — they already have a "Team Live" entry (to /team-dashboard) in
  // ADMIN_NAV/MANAGER_NAV, so the flag is moot for them and appending would
  // double the label.
  const canTeamView =
    profile?.can_view_team_dashboard === true && !isPrivileged && !isManager
  const teamItem = { to: '/team-dashboard', label: 'Team Live', icon: Users }
  const withTeam = (arr) =>
    canTeamView && !arr.some((n) => n.to === '/team-dashboard')
      ? [...arr, teamItem] : arr
  // Phase 282 — a hire with an ACTIVE onboarding run gets a "My Onboarding" link
  // appended to their sidebar (mirrors withTeam). One indexed count query on
  // mount; deploy-before-SQL safe (missing table → count null → flag stays false
  // → no item). Sidebar/hamburger only — the tight mobile bottom bar is untouched.
  const [hasOnboarding, setHasOnboarding] = useState(false)
  useEffect(() => {
    if (!profile?.id) return
    let alive = true
    supabase.from('onboarding_runs')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', profile.id).eq('status', 'active')
      .then(({ count }) => { if (alive) setHasOnboarding((count || 0) > 0) })
    return () => { alive = false }
  }, [profile?.id])
  // Phase 652/653 - pending counts on nav links: Approvals = payments + quote prices waiting,
  // People = countPeopleWaiting (Phase 803: leave requests + claims + people with travel days; small pending-row reads),
  // re-read on every page change so it drops after approving. Admin/co_owner only
  // (the only navs with /pending-approvals); head-only counts, no rows (Phase 783 adds open app locks).
  const [navBadges, setNavBadges] = useState({})
  useEffect(() => {
    if (!isPrivileged) return
    let alive = true
    Promise.all([
      supabase.from('payments').select('id', { count: 'exact', head: true }).eq('approval_status', 'pending'),
      supabase.from('quote_price_approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
      // Phase 803 - People badge = the same "waiting" count as the People header + Waiting list
      // (leave requests + claims + people with travel days to check); was leave rows + claims only.
      countPeopleWaiting(supabase),
      // Phase 783 - locked apps (Phase 748) wait on Pending Approvals too; they were missing from the badge.
      supabase.from('app_locks').select('id', { count: 'exact', head: true }).is('unlocked_at', null),
      // Phase 963.32 - owner's new Approvals page shows everything waiting, so its number does too
      onAdminNew ? import('../../utils/adminMenu').then(m => m.countMoreApprovals()).catch(() => 0) : 0,
    ]).then(([p, q, w, k, more]) => {
      const money = (p.count || 0) + (q.count || 0) + (k.count || 0), people = w?.total || 0
      if (alive) setNavBadges(b => ({ ...b,
        '/pending-approvals': money, '/a/approvals': money + people + more,
        '/people': people, '/a/people': people,
      }))
    })
    return () => { alive = false }
  }, [isPrivileged, onAdminNew, location.pathname])
  // Phase 963.28 - owner's new pages only: Team, Sales, Money, Campaigns, Operations counts. Loaded late and kept 5 minutes (utils/adminMenu.js).
  useEffect(() => {
    if (!onAdminNew || !profile?.id) return
    let alive = true
    const t = setTimeout(() => {
      import('../../utils/adminMenu').then(m => m.loadMenuCounts(profile.id)).then(c => { if (alive) setNavBadges(b => ({ ...b, ...c })) }).catch(() => {})
    }, 3000)
    return () => { alive = false; clearTimeout(t) }
  }, [onAdminNew, profile?.id, location.pathname])
  // HR menu: Approvals = leave requests (a range saved together is one) + forgotten time, the same list ApprovalsV2 shows.
  // Merges, because admin/co_owner on /h/ also run the badge read above.
  useEffect(() => {
    if (!onHrNew) return
    let alive = true
    Promise.all([
      supabase.from('leaves').select('id, user_id, leave_date, leave_type, reason, status, is_half_day, is_paid_request, created_at').eq('status', 'pending').limit(500),
      supabase.from('work_time_entries').select('id', { count: 'exact', head: true }).eq('status', 'pending'),
    ]).then(([l, t]) => {
      if (alive && !l.error && !t.error) setNavBadges(b => ({ ...b, '/h/approvals': groupLeaves(l.data || []).length + (t.count || 0) }))
    })
    return () => { alive = false }
  }, [onHrNew, location.pathname])
  // Phase 895 - office trial (Safika only): open jobs on her Today menu item (head-count read, re-read on page change).
  const officeNewNav = isOfficeNew(profile)
  useEffect(() => {
    if (!officeNewNav || !profile?.id) return
    let alive = true
    const soon = istTodayISO()
    supabase.from('work_task_parts').select('id', { count: 'exact', head: true }).eq('assignee_id', profile.id)
      .in('status', ['assigned', 'in_process']).or(`due_date.is.null,due_date.lte.${soon}`)
      .then(({ count }) => { if (alive) setNavBadges({ '/o/today': count || 0 }) })
    return () => { alive = false }
  }, [officeNewNav, profile?.id, location.pathname])
  // Phase 654 - sales head: his reps' pending leaves / TA claims on his Leaves + TA Claims
  // links (RLS limits rows to his reps + himself; his own are left out - he cannot decide them).
  const isTeamHeadNav = profile?.team_role === 'sales_manager' && !isPrivileged
  useEffect(() => {
    if (!isTeamHeadNav || !profile?.id) return
    let alive = true
    Promise.all([
      supabase.from('leaves').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('user_id', profile.id),
      supabase.from('ta_da_requests').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('user_id', profile.id),
      // Phase 655 - his reps' quote prices waiting (RLS qpa_manager_read), never his own request
      supabase.from('quote_price_approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('requested_by', profile.id),
    ]).then(([l, t, q]) => {
      if (alive) setNavBadges({ '/admin/leaves': l.count || 0, '/admin/ta-payouts': t.count || 0, '/quote-approvals': q.count || 0 })
    })
    return () => { alive = false }
  }, [isTeamHeadNav, profile?.id, location.pathname])
  const withOnboarding = (arr) =>
    hasOnboarding && !arr.some((n) => n.to === '/my-onboarding')
      ? [...arr, { to: '/my-onboarding', label: 'My Onboarding', icon: GraduationCap }] : arr
  // Sales Head (manager P3) — sidebar links to her team's approval queues
  // (leaves + TA claims). Additive + gated on is_sales_head; every role's base
  // nav is byte-unchanged when the flag is off. Same pattern as withTeam.
  // NOT for privileged users — they reach these via the People module already.
  const withSalesHeadApprovals = (arr) => {
    // Phase 644 - a sales head by team_role (Devang) also gets Leaves + TA Claims for his reps.
    if ((profile?.is_sales_head !== true && profile?.team_role !== 'sales_manager') || isPrivileged) return arr
    const extra = []
    if (!arr.some((n) => n.to === '/admin/leaves')) extra.push({ to: '/admin/leaves', label: 'Leaves', icon: CheckSquare })
    if (!arr.some((n) => n.to === '/admin/ta-payouts')) extra.push({ to: '/admin/ta-payouts', label: 'TA Claims', icon: Wallet })
    // Phase 360 - quote prices below Rs 600/screen wait for her decision here.
    if (!arr.some((n) => n.to === '/quote-approvals')) extra.push({ to: '/quote-approvals', label: 'Quote prices', icon: CheckSquare })
    return [...arr, ...extra]
  }
  // Phase 574 — Team Evening is admin + sales manager only; co_owner shares ADMIN_NAV but is govt-scoped (section 42).
  // Phase 955 - office new-page people on another role's menu (Dixita, Diya, Riya) get My hours like office staff:
  // My hours + Me replace the old My profile page (same hours, calendar, photo), or come right after My Work when there is none.
  const withOfficeHours = (arr) => {
    if (isStaff || !isOfficeNew(profile) || arr.some((n) => n.to === '/o/hours')) return arr
    const add = [{ to: '/o/hours', label: 'My hours', icon: ClockIcon }, { to: '/o/me', label: 'Me', icon: UserRound }].filter((x) => !arr.some((n) => n.label === x.label))   // Riya's HR menu keeps its own Me
    const rest = arr.filter((n) => n.to !== '/work-profile')
    const i = arr.some((n) => n.to === '/work-profile') ? arr.findIndex((n) => n.to === '/work-profile') - 1 : rest.findIndex((n) => n.to === '/my-work')
    return i < -1 || (i === -1 && !arr.some((n) => n.to === '/work-profile')) ? arr : [...rest.slice(0, i + 1), ...add, ...rest.slice(i + 1)]
  }
  const nav = withOfficeHours(withOnboarding(withTeam(withSalesHeadApprovals(
    baseNav.filter((n) => (n.to !== '/coach' || profile?.role === 'admin' || profile?.role === 'hr' || profile?.team_role === 'sales_manager')
      && (n.to !== '/admin/lead-cost' || profile?.role === 'admin'))))))
  const mobileNav = withTeam(baseMobileNav)

  // Topbar search — commits to the shared quote-filter store and
  // jumps to /quotes. Keeps the field as a global quick-search so
  // users can lookup a client from anywhere in the app.
  function runTopbarSearch(e) {
    if (e && e.preventDefault) e.preventDefault()
    const q = searchDraft.trim()
    if (!q) return
    useQuoteStore.getState().setFilters({ search: q, status: '' })
    setSearchDraft('')
    navigate('/quotes')
  }

  function isActive(to) {
    // Quote detail paths (/quotes/123) should also mark /quotes active.
    if (to === '/quotes') {
      return location.pathname === '/quotes' || location.pathname.startsWith('/quotes/')
    }
    if (adminInner) return to === adminInner.to
    if (to.startsWith('/a/') && location.pathname.startsWith(to + '/')) return true // new admin pages: inner tabs live under the page's address
    return location.pathname === to
  }

  async function handleLogout() {
    await signOut()
    navigate('/login', { replace: true })
  }

  return (
    <div className="v2d v2d-app">
      {/* ─── Sidebar (desktop) ─────────────────────────── */}
      <aside className="v2d-side">
        <div className="v2d-brand">
          <span className="v2d-brand-mark">UA</span>
          <div>
            <div className="v2d-brand-t">Untitled OS</div>
            <div className="v2d-brand-s">{
              isPrivileged ? 'Admin'
              : isHR ? 'HR'
              : isOfficeAdmin ? 'Office admin'
              : isAccounts ? 'Accounts'
              : isTelecaller ? 'Telecaller'
              : isAgency ? 'Agency'
              : isOps ? (profile?.role === 'operation_head' ? 'Operation Head' : 'Field Tech')
              : isStaff ? 'Team'
              : 'Sales'
            }</div>
          </div>
        </div>

        <nav className="v2d-nav">
          {nav.map(item => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                className={isActive(item.to) ? 'is-active' : ''}
              >
                <Icon size={17} />
                <span>{item.label}</span>
                {navBadges[item.to] > 0 && <span className="v2d-nav-badge" aria-label={`${navBadges[item.to]} waiting`}>{navBadges[item.to]}</span>}
              </Link>
            )
          })}
          <div className="v2d-nav-spacer" />
          <div className="v2d-nav-foot">
            <div className="v2d-side-me" title={user?.email || ''}>
              {/* Phase 101.B.3 — render uploaded profile pic if set
                  (Phase 87.5 ProfilePicUploader path). Falls back to
                  initials so anyone without a photo still sees a
                  recognizable mark. */}
              <div className="v2d-side-me-av">
                {profile?.profile_image_url ? (
                  <img
                    src={profile.profile_image_url}
                    alt={profile?.name || 'User'}
                    style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }}
                  />
                ) : (
                  initials(profile?.name || 'U')
                )}
              </div>
              <div className="v2d-side-me-text">
                <div className="v2d-side-me-name">{profile?.name || 'User'}</div>
                <div className="v2d-side-me-mail">{user?.email || '—'}</div>
              </div>
            </div>
            <button onClick={handleLogout}>
              <LogOut size={16} />
              <span>Log out</span>
            </button>
          </div>
        </nav>
      </aside>

      {/* ─── Main ─────────────────────────────────────── */}
      <main className="v2d-main">
        <header className="v2d-topbar" style={onTc ? { display: 'none' } : undefined}>
          <button
            className="v2d-hamburger"
            onClick={() => setDrawerOpen(true)}
            aria-label="Open navigation"
          >
            <Menu size={20} />
          </button>

          <div className="v2d-crumb">
            {(isPrivileged || isTelecaller) && (
              <div className="v2d-crumb-kicker">
                {isPrivileged ? 'Admin Console'
                  : isTelecaller ? 'Telecaller Console'
                  : 'Sales Console'}
              </div>
            )}
            {(isPrivileged || isTelecaller || location.pathname === '/work') && (
              <div className="v2d-crumb-t">
                {greetingFor(profile)}
              </div>
            )}
          </div>

          <div className="v2d-topbar-spacer" />

          {/* Phase 93.12 (25 May 2026) — owner: "fix bell icon at right
              side at top just like web". On mobile, GlobalSearchBar +
              Ask AI + New Quote each eat 180-240px which forced the
              bell to flex-wrap to a second row. Hide those on mobile
              so the bell + avatar anchor cleanly on the right. Admin
              + sales still get full topbar on tablet/desktop. */}
          {!isMobile && <GlobalSearchBar />}

          {/* Phase 101.B.2 — Ask AI hidden for agency. Co-Pilot
              (run_select RPC) is SECURITY INVOKER but exposes
              cross-module search surface that's noisy for a
              commission-only partner. Owner directive 2026-05-29:
              "remove that ai search bar — it's showing other media
              also". Other roles unchanged. */}
          {!isMobile && !isAgency && (
            <button
              className="v2d-search"
              onClick={() => setCopilotOpen(true)}
              style={{ cursor: 'pointer', textAlign: 'left', minWidth: 180, maxWidth: 240 }}
              type="button"
            >
              <Sparkles size={14} style={{ color: '#c084fc' }} />
              <span style={{ flex: 1, color: 'var(--v2-ink-2)', fontSize: 13 }}>
                Ask AI…
              </span>
              <span style={{
                fontFamily: 'inherit', fontSize: 12,
                background: 'rgba(255,255,255,.06)',
                padding: '2px 6px', borderRadius: 6,
                color: 'var(--v2-ink-2)',
              }}>
                ⌘K
              </span>
            </button>
          )}

          {/* Phase 93.9 (25 May 2026) — owner: TC sees "New Quote"
              ONLY on /quotes/* pages, not everywhere. Quotes are
              created by sales / admin / co_owner. TC qualifies leads
              + hands off. The blanket isTelecaller clause showed the
              button on /telecaller + every other page = noise.
              Now: admin / co_owner always; everyone else only on
              /quotes/* (so a TC who navigates to /quotes can still
              create one if needed — same path as sales).
              Phase 93.12 — also hide on mobile so the bell anchors
              cleanly top-right. Privileged users can still navigate
              to /quotes/new via sidebar or direct link. */}
          {!isMobile && (isPrivileged
            || location.pathname.startsWith('/quotes')
          ) && (
            <button className="v2d-cta" onClick={() => navigate('/quotes/new')}>
              <Plus size={15} />
              <span>New Quote</span>
            </button>
          )}

          {!isMobile && <IncentiveMiniPill />}

          {/* Phase 34Z.69 — fix #15: push-enrollment chip. Shown only
              when the rep hasn't granted permission yet AND the
              browser supports push. Tap → /push-debug to enable. */}
          {(pushStatus === 'no-permission' || pushStatus === 'no-subscription') && (
            <button
              type="button"
              onClick={() => navigate('/push-debug')}
              title="Enable push notifications on this device"
              style={{
                background: 'var(--warning-soft, rgba(245,158,11,0.16))',
                border: '1px solid var(--warning, #F59E0B)',
                color: 'var(--text)',
                borderRadius: 999,
                padding: '4px 10px',
                fontSize: 12, fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                fontFamily: 'inherit',
              }}
            >
              Enable push
            </button>
          )}

          {!onTc && <NotificationPanel />}

          <div
            className="v2d-me"
            onClick={() => (isStaff ? navigate('/work-profile') : setMoreOpen(true))}
            style={{ cursor: 'pointer' }}
            title={isStaff ? 'My profile' : 'More options'}
          >
            {/* Phase 101.B.3 — uploaded profile pic in topbar avatar.
                Phase 87.5 ProfilePicUploader writes users.profile_image_url
                + refreshes authStore.profile inline. */}
            <div className="v2d-me-av">
              {profile?.profile_image_url ? (
                <img
                  src={profile.profile_image_url}
                  alt={profile?.name || 'User'}
                  style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }}
                />
              ) : (
                initials(profile?.name || 'U')
              )}
            </div>
            <div>
              <div className="v2d-me-name">{profile?.name || 'User'}</div>
              <div className="v2d-me-role">{
                isPrivileged ? 'Admin'
                : isHR ? 'HR'
              : isOfficeAdmin ? 'Office admin'
                : isAccounts ? 'Accounts'
                : isTelecaller ? 'Telecaller'
                : isAgency ? 'Agency'
                : isOps ? (profile?.role === 'operation_head' ? 'Operation Head' : 'Field Tech')
                : isStaff ? 'Team'
                : 'Sales'
              }</div>
            </div>
          </div>
        </header>

        {/* Avatar-tap "More" drawer — surfaces overflow nav items. */}
        {moreOpen && (
          <div className="more-drawer-back" onClick={() => setMoreOpen(false)}>
            <div className="more-drawer" onClick={(e) => e.stopPropagation()}>
              <div className="more-drawer-handle" />
              <div className="more-drawer-head">More</div>
              {/* Phase 101.B.1 — agency drawer trimmed: no Follow-ups,
                  no Clients, no Score. Agency uses Home + Quotes +
                  Earnings + Offer (sidebar / bottom-nav already cover).
                  Other roles unchanged. */}
              {!isAgency && !isOps && !isStaff && !isOfficeAdmin && (
                <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/follow-ups') }}>
                  <ClockIcon size={18} /> <span>Follow-ups</span>
                </button>
              )}
              {!isOps && !isStaff && !isOfficeAdmin && (
                <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/quotes') }}>
                  <FileText size={18} /> <span>Quotes</span>
                </button>
              )}
              {!isAgency && !isOps && !isStaff && !isOfficeAdmin && (
                <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/clients') }}>
                  <Users size={18} /> <span>Clients</span>
                </button>
              )}
              {isOps ? (
                <>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/my-work') }}>
                    <Briefcase size={18} /> <span>My Work</span>
                  </button>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/ops-performance') }}>
                    <TrendingUp size={18} /> <span>My Performance</span>
                  </button>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/calls') }}>
                    <Phone size={18} /> <span>My Calls</span>
                  </button>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/my-offer') }}>
                    <FileText size={18} /> <span>My Offer</span>
                  </button>
                </>
              ) : isAgency ? (
                <>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/my-performance') }}>
                    <TrendingUp size={18} /> <span>My Earnings</span>
                  </button>
                  <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/my-offer') }}>
                    <FileText size={18} /> <span>My Offer</span>
                  </button>
                </>
              ) : isOfficeAdmin ? null : (
                <button className="more-drawer-link" onClick={() => { setMoreOpen(false); navigate('/my-performance') }}>
                  <TrendingUp size={18} /> <span>Score</span>
                </button>
              )}
              <button className="more-drawer-link" onClick={() => { setMoreOpen(false); signOut(); navigate('/login') }}>
                <LogOut size={18} /> <span>Log out</span>
              </button>
            </div>
          </div>
        )}

        <div className={`v2d-content${adminInner ? ' adm-in' : ''}`}>
          {/* Phase 180 — in-app APK update banner. Native-only + dismissible;
              inert on web and until a newer app_version row is published. */}
          <AppUpdateBanner />
          {/* Phase 800.2 - "You were thanked" card, staff home screens only. Lazy, one read. */}
          {profile?.role && !['admin', 'co_owner'].includes(profile.role)
            && ['/work', '/telecaller', '/my-work', '/manager', '/office', '/ops-home', '/ops-command', '/ops-desk', '/dashboard', '/hr', '/people', '/s/today', '/tc/today', '/o/today', '/h/hiring'].includes(location.pathname)   /* Phase 949: + new home pages */ && (
            <Suspense fallback={null}><ThankedCard /></Suspense>
          )}
          {/* Phase 744 - call recording reminder. Native-only, people who make calls. */}
          <CallRecordingPrompt enabled={['sales', 'telecaller', 'agency'].includes(profile?.role)} />
          {/* Phase 771: location-tracked roles only (same set as nativeTracking isLocationTracked) */}
          <SlowTrackingPrompt enabled={['sales', 'operation_executive'].includes(profile?.role)} />
          {/* Phase 180 — one-time GPS-capture setup prompt. Field-sales only,
              native-only, gated to APK >= 96014 (where the deep-links exist). */}
          <GpsSetupPrompt enabled={(profile?.role === 'sales' && profile?.team_role !== 'sales_manager') || profile?.role === 'operation_executive'} />
          {/* Phase 250 — telecallers get the BATTERY half only. They have no km
              to protect, but an app the OS is free to kill loses the post-call
              outcome and the follow-up with it. Separate done-key, so a rep who
              dismissed the GPS prompt still sees this one. */}
          <GpsSetupPrompt enabled={profile?.role === 'telecaller'} mode="battery" />
          {/* ProposedIncentiveCard — sales / agency only.
              Phase 34Z.58 (15 May 2026) — owner directive: "proposed
              incentive card needed in every tab, fixed." Dropped the
              compact-pill / full-hero split — full card now renders on
              every rep-facing tab. Only /quotes/:id and /quotes/new
              still hide it because those pages mount their own per-
              quote IncentiveForecastCard right under the totals. */}
          {/* Phase 35.0 pass 8 — outer marginBottom 12 → 0.
              ProposedIncentiveCard already owns marginBottom: 14 on
              its inner .v2-incentive wrapper (v2.css). Stacking
              margins on the outer wrapper doubled the gap to 26 px
              between the card and the next section (Log meeting +
              Log lead on /work). Owner annotated this as wasted
              vertical air. */}
          {/* Phase 66 (21 May 2026) — TC included. Per CLAUDE.md §30
              "TC closes deals via phone + earns same incentive as
              sales reps". The card uses compute_monthly_salary which
              already covers TC. Dropping the !isTelecaller exclusion. */}
          {!isPrivileged
            && !isAccounts /* Phase 182 — no rep incentive card for the finance role */
            && !isOps /* Ops redesign 2026-08-27 — no sales incentive card on ops pages */
            && !isStaff /* Phase 365 — no sales incentive card for creative / office staff */
            && !isOfficeAdmin /* Phase 391 */
            && !onTc /* telecaller redesign: Today shows the small card itself */
            && !(isSalesNew(profile) && /^\/(s|tc)\//.test(location.pathname)) /* Phase 852: sales new pages, Today shows the small card (design) */
            && !location.pathname.startsWith('/quotes/')
            && location.pathname !== '/quotes/new' && (
            <div style={{ marginBottom: 0 }}>
              <ProposedIncentiveCard compact={false} />
            </div>
          )}
          <Suspense fallback={<div style={{ minHeight: '50vh', display: 'grid', placeItems: 'center' }}><div className="spinner" /></div>}>
            {adminHome
              ? <Navigate to={adminHome} state={location.state} replace />
              : <>{adminInner && <Suspense fallback={null}><AdminBar title={adminInner.label} /></Suspense>}<Outlet /></>}
          </Suspense>
        </div>
      </main>

      {/* ─── Mobile drawer (sidebar replacement <860px) ─ */}
      {drawerOpen && (
        <div className="v2d-mdrawer" onClick={() => setDrawerOpen(false)}>
          <aside
            className={`v2d-mdrawer-inner${opsNw ? ' ops-nw' : ''}`}
            onClick={e => e.stopPropagation()}
          >
            <div className="v2d-mdrawer-head">
              {opsNw ? (
                <div className="opm-me">
                  <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={profile?.id} size={44} className="opm-av" />
                  <div className="opm-t">
                    <span className="opm-eye">{opsGu ? 'ઓપરેશન' : 'Operations'}</span>
                    <b>{profile?.name || 'User'}</b>
                    <span className="opm-mail">{user?.email || '—'}</span>
                  </div>
                </div>
              ) : <div className="v2d-brand">
                <span className="v2d-brand-mark">UA</span>
                <div>
                  <div className="v2d-brand-t">Untitled OS</div>
                  <div className="v2d-brand-s">{
              isPrivileged ? 'Admin'
              : isHR ? 'HR'
              : isOfficeAdmin ? 'Office admin'
              : isAccounts ? 'Accounts'
              : isTelecaller ? 'Telecaller'
              : isAgency ? 'Agency'
              : isOps ? (profile?.role === 'operation_head' ? 'Operation Head' : 'Field Tech')
              : isStaff ? 'Team'
              : 'Sales'
            }</div>
                </div>
              </div>}
              <button
                className="v2d-mdrawer-close"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <nav className="v2d-nav">
              {nav.map(item => {
                const Icon = item.icon
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={isActive(item.to) ? 'is-active' : ''}
                    onClick={() => setDrawerOpen(false)}
                  >
                    <Icon size={17} />
                    <span>{opsGu && item.gu ? <>{item.gu}<small>{item.label}</small></> : item.label}</span>
                    {navBadges[item.to] > 0 && <span className="v2d-nav-badge" aria-label={`${navBadges[item.to]} waiting`}>{navBadges[item.to]}</span>}
                    {opsNw && <ChevronRight size={18} strokeWidth={1.6} className="opm-go" />}
                  </Link>
                )
              })}
              <div className="v2d-nav-spacer" />
              <div className="v2d-nav-foot">
                <div className="v2d-side-me" title={user?.email || ''}>
                  {/* Phase 101.B.3 — render uploaded profile pic if set
                  (Phase 87.5 ProfilePicUploader path). Falls back to
                  initials so anyone without a photo still sees a
                  recognizable mark. */}
              <div className="v2d-side-me-av">
                {profile?.profile_image_url ? (
                  <img
                    src={profile.profile_image_url}
                    alt={profile?.name || 'User'}
                    style={{ width: '100%', height: '100%', borderRadius: '50%', objectFit: 'cover', display: 'block' }}
                  />
                ) : (
                  initials(profile?.name || 'U')
                )}
              </div>
                  <div className="v2d-side-me-text">
                    <div className="v2d-side-me-name">{profile?.name || 'User'}</div>
                    <div className="v2d-side-me-mail">{user?.email || '—'}</div>
                  </div>
                </div>
                <button onClick={handleLogout}>
                  <LogOut size={16} />
                  <span>{opsGu ? <>લૉગ આઉટ<small>Log out</small></> : 'Log out'}</span>
                </button>
              </div>
            </nav>
          </aside>
        </div>
      )}

      {/* ─── Mobile bottom nav ─ */}
      <nav className="v2d-mnav">
        <div
          className="v2d-mnav-items"
          style={{ '--cols': mobileNav.length }}
        >
          {mobileNav.map(item => {
            const Icon = item.icon
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`v2d-mnav-item${isActive(item.to) ? ' v2d-mnav-item--active' : ''}`}
              >
                <Icon size={18} />
                <span>{item.label}</span>
                {onAdminNew && navBadges[item.to] > 0 && <i className="v2d-mnav-badge" style={{ fontStyle: 'normal' }} aria-label={`${navBadges[item.to]} waiting`}>{navBadges[item.to]}</i>}
              </Link>
            )
          })}
        </div>
      </nav>

      {/* Phase 1.5 — Co-Pilot modal (Cmd+K) */}
      <CopilotModal open={copilotOpen} onClose={() => setCopilotOpen(false)} />

      {/* Global toast viewport — bottomGap clears the mobile bottom nav. */}
      <ToastViewport bottomGap={isMobile ? 76 : 16} />

      {/* Phase 530 — one non-skippable "why was GPS off" popup for field sales (10+ min off). */}
      <GpsOffReasonGate enabled={profile?.role === 'sales' && profile?.team_role !== 'sales_manager'} />
      {/* Phase 748 - whole-app lock after GPS or internet was off 3 times in a day; admin unlocks. */}
      <AppLockGate enabled={profile?.role === 'sales' && profile?.team_role !== 'sales_manager'} />

      {/* Promise-based confirm dialog viewport. */}
      <ConfirmDialogViewport />
      {/* Phase 372: sales + telecaller pages mount their own gate; every other role gets it here. */}
      {['staff', 'operation_executive', 'operation_head', 'hr', 'accounts', 'office_admin'].includes(profile?.role) && <MorningGreetGate />}
      {profile?.role && !['admin', 'co_owner', 'agency'].includes(profile.role) && <ReminderBanner />}
      {/* Phase 384 - Windows app only: recording + idle question. Renders nothing in a browser or phone. */}
      {/* Phase 447 - was staff only, so accounts / HR / office admin PCs never ran the idle question or tracking. Everyone except the owner side + agencies. */}
      {profile?.role && !['admin', 'co_owner', 'agency'].includes(profile.role) && <WindowsAgentBridge />}
      {profile?.role && !['admin', 'co_owner', 'agency'].includes(profile.role) && <WorkAlertGate />}   {/* Phase 941: urgent nudge + thank-you full screens */}

      {/* Phase 56f — first-launch native permission walkthrough.
          Component self-gates on Capacitor.isNativePlatform() +
          Preferences flag; renders null on web and after the rep
          has completed (or skipped) onboarding once. */}
      <NativeOnboarding userId={profile?.id} />

      {/* Guided training walkthrough. Renders NULL unless a tour is active
          (?tour=sales in the URL, or the in-session flag while running) —
          completely inert for every normal rep on every normal page. */}
      <SalesTourOverlay />
    </div>
  )
}

// Phase 34Z.1 (13 May 2026) — owner asked for an emoji with the
// greeting on mobile so the top of the page feels alive instead of
// flat-text-pretending-to-be-a-greeting. Picked weather-style icons
// (sun / partly-cloudy / moon) for the three time bands so the icon
// reinforces the time of day without being childish.
// Phase 34Z.1 — exported so WorkV2 (which renders its own greeting
// inside the page body, not via the topbar) uses the SAME emoji
// variant. Previously WorkV2 hardcoded 'Good morning, ' so the page
// greeting drifted from the topbar greeting.
export function greetingFor(profile) {
  const first = (profile?.name || '').split(' ')[0] || 'there'
  const h = new Date().getHours()
  if (h < 12) return `Good morning, ${first} ☀️`
  if (h < 17) return `Good afternoon, ${first} ⛅`
  return `Good evening, ${first} 🌙`
}
