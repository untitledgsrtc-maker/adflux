// src/pages/v2/QuotesV2.jsx
//
// v2 of the Quotes list. Rendered inside V2AppShell (so the
// sidebar/topbar/mobile-nav are already on screen). This file
// only paints the body of the page.
//
// Data flow mirrors pages/Quotes.jsx exactly (same useQuotes
// hook, same filters store, same status tabs, same QuoteTable).
// The only thing we change is the chrome.

import { Face } from '../../components/work/Face'
import { useEffect, useMemo, useState, useCallback } from 'react'
import { usePersistedState } from '../../hooks/usePersistedState'  // Phase 268 — remember filters across Back
import { useNavigate, useLocation } from 'react-router-dom'
import { Plus, Search, X, ChevronDown, ChevronUp, ChevronsUpDown, Pencil, Trash2, FileText, CheckCircle2, MessageCircle, Copy } from 'lucide-react'
// Phase 94 — path-param routing replaces the quoteIntent fallback.
// Import retained for any future producer that still needs the
// in-memory channel (e.g. external bookmark hand-offs). Currently
// unused by the active editQuote handler.
// eslint-disable-next-line no-unused-vars
import { setPendingEditOf } from '../../lib/quoteIntent'
import { useQuotes } from '../../hooks/useQuotes'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import DateRangeFilter, { presetToRange } from '../../components/v2/DateRangeFilter'
import FilterDrawer, { ActiveFilterChips } from '../../components/v2/FilterDrawer'
import { useAuthStore } from '../../store/authStore'
import { QUOTE_STATUSES, STATUS_LABELS } from '../../utils/constants'
import { formatCurrency, formatDate, truncate } from '../../utils/formatters'
import { supabase } from '../../lib/supabase'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import V2Hero from '../../components/v2/V2Hero'
import SegmentToggle from '../../components/v2/SegmentToggle'
import { openWhatsApp } from '../../utils/whatsapp'

/* ─── Local helpers ────────────────────────────────── */
function computeBalance(q) {
  if (q.status === 'lost') return { kind: 'none' }
  const paid = (q.payments || [])
    .filter(p => p.approval_status === 'approved')
    .reduce((s, p) => s + Number(p.amount_received || 0), 0)
  if (paid === 0 && q.status !== 'won') return { kind: 'none' }
  const total = Number(q.total_amount || 0)
  const balance = Math.max(0, total - paid)
  if (balance === 0 && paid > 0) return { kind: 'paid' }
  return { kind: 'due', amount: balance }
}

// Phase 277 — friendly labels for the Media filter (media_type → label).
// Unknown types fall back to the raw code so the filter never hides one.
const MEDIA_LABELS = {
  AUTO_HOOD: 'Auto Hood',
  GSRTC_LED: 'GSRTC LED',
  LED_OTHER: 'Private LED',
  OTHER_MEDIA: 'Other Media',
  HOARDING: 'Hoarding',
  MALL: 'Mall',
  CINEMA: 'Cinema',
  DIGITAL: 'Digital',
  OTHER: 'Other',
}

/* ─── Component ────────────────────────────────────── */
export default function QuotesV2() {
  const navigate = useNavigate()
  const location = useLocation()
  const profile = useAuthStore(s => s.profile)
  // Privileged set (admin / owner / co_owner) gets the full admin UI
  // (sales-rep filter column, all-rows view). Phase 5 added the new
  // owner / co_owner roles.
  // Phase 11i — owner role removed; admin + co_owner is the privileged set.
  const isAdmin = ['admin', 'co_owner'].includes(profile?.role)
  // Phase 583 — a sales manager sees his team's quotes, so he gets the rep filter + team labels.
  const showTeam = isAdmin || profile?.team_role === 'sales_manager'
  // Phase 583 — a sales manager only reads his reps' quotes (quotes_manager_read is SELECT-only),
  // so Edit / Delete show only on his OWN quotes. A Sales Head (is_sales_head) keeps her edit path.
  const othersReadOnly = (q) => !isAdmin && profile?.team_role === 'sales_manager' && profile?.is_sales_head !== true && q?.created_by !== profile?.id

  const { quotes, filters, setFilters, resetFilters, fetchQuotes } = useQuotes()
  const [loading, setLoading] = useState(true)
  // Phase 247.3 — a per-user team viewer (can_view_team_dashboard) can flip to
  // ALL reps' quotes (READ-ONLY) via a toggle; default stays her own (RLS).
  // Never for admin (already see all) or a normal rep (no flag → no toggle).
  // Sales Head (manager P1c) — edits any rep's quote (pinned RLS: content only,
  // no won/status/owner change). Carries the team toggle + the Edit button in team view.
  const isSalesHead = profile?.is_sales_head === true
  const canViewTeam = profile?.can_view_team_dashboard === true || isSalesHead
  // Phase 269 — team viewer starts ON the team list (see LeadsV2 note).
  const [teamView, setTeamView] = usePersistedState(
    'quotesv2.teamView',
    () => useAuthStore.getState().profile?.can_view_team_dashboard === true,
  )
  const teamViewing = canViewTeam && !isAdmin && teamView
  const refetch = useCallback(() => fetchQuotes({ team: teamViewing }), [fetchQuotes, teamViewing])

  // Phase 29c — inline Edit / Delete from the list row. Saves a click
  // for cleanup workflows. Each handler stops row-click propagation
  // so the row's onClick (open detail) doesn't also fire.
  function editQuote(e, q) {
    e.stopPropagation()
    if (q.segment === 'GOVERNMENT') {
      const path = q.media_type === 'AUTO_HOOD'
        ? '/quotes/new/government/auto-hood'
        : '/quotes/new/government/gsrtc-led'
      navigate(path, { state: { editingId: q.id } })
    } else if (q.media_type === 'OTHER_MEDIA') {
      // Phase 94 — path-param route. Reliable on every WebView; no
      // state/query/in-memory fallback needed for new clicks.
      navigate(`/quotes/edit/${q.id}/other-media`)
    } else {
      // Phase 94 — path-param route. Replaces the
      // `/quotes/new/private?editOf=ID` query-string pattern which
      // proved unreliable on Capacitor APK across 5 patch attempts
      // (phases 93.28 → 93.30.2). useParams() reads the id from the
      // URL path deterministically.
      navigate(`/quotes/edit/${q.id}`)
    }
  }
  // Phase 74 (21 May 2026) — owner directive: team can delete any
  // quote except Won. Admin / co_owner can delete Won only if no
  // payments rows exist. Trigger quotes_no_delete_after_draft enforces
  // this server-side; this frontend mirrors the rules so the button
  // hides for terminal cases instead of throwing.
  function canDeleteQuote(q) {
    if (!q) return false
    if (teamViewing) return false   // Phase 247.3 — team view is READ-ONLY
    if (othersReadOnly(q)) return false   // Phase 583
    if (q.status === 'won') {
      // Won always blocked when payments present. Trigger does the
      // FK check; we hide it here too for cleaner UX. useQuotes
      // already joins payments(amount_received, approval_status),
      // so q.payments is an array.
      const hasPayments = Array.isArray(q.payments) && q.payments.length > 0
      if (hasPayments) return false
    }
    // Phase 612 - after Draft only admin may delete (DB quotes_no_delete_after_draft).
    return (q.status || 'draft') === 'draft' || profile?.role === 'admin'
  }

  // Phase 637 — copy a quote + its lines into a new Draft (duplicate_quote RPC), then open it.
  async function duplicateQuote(e, q) {
    e.stopPropagation()
    const ok = await confirmDialog({
      title: 'Duplicate quote?',
      message: `Make a new draft copy of ${q.quote_number || 'this quote'} (same client and lines, new number). Payments, approvals and costs are not copied.`,
      confirmLabel: 'Duplicate',
    })
    if (!ok) return
    const { data: newId, error: dupErr } = await supabase.rpc('duplicate_quote', { p_quote_id: q.id })
    if (dupErr || !newId) { toastError(dupErr, 'Could not duplicate the quote.'); return }
    toastSuccess('Draft copy created - edit it and send.')
    navigate(`/quotes/${newId}`)
  }

  async function deleteQuote(e, q) {
    e.stopPropagation()
    const label = (q.status || 'draft').toLowerCase()
    const ok = await confirmDialog({
      title: `Delete ${label} quote?`,
      message: `Delete ${q.quote_number || q.ref_number || ''} permanently. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    const { error: delErr } = await supabase.from('quotes').delete().eq('id', q.id)
    if (delErr) {
      toastError(delErr, 'Could not delete quote.')
      return
    }
    toastSuccess('Quote deleted.')
    refetch()
  }
  const [searchDraft, setSearchDraft] = useState(filters.search || '')  // store-backed; restores via the filters.search effect below
  // Phase 268 persists the rep/segment/media filters below so tapping Back into
  // /quotes keeps them (search/status/date survive via the shared useQuotes
  // filters store). The SORT is deliberately NOT persisted (Phase 332): a sort
  // click stuck for the whole session and the list stopped opening newest-first.
  // Every fresh open = newest date first.
  const [sortField, setSortField] = useState('created_at')
  const [sortDir, setSortDir] = useState('desc')
  // Admin-only sales-rep filter — derived from the quotes already
  // loaded so no extra fetch is needed. 'all' shows everyone.
  const [repFilter, setRepFilter] = usePersistedState('quotesv2.rep', 'all')
  // Phase B segment filter — slices the list by Private vs Government.
  // 'all' (default) keeps the historical mixed view. Pre-Phase 4 rows
  // have segment=null, so 'private' must match both 'PRIVATE' and null.
  const [segmentFilter, setSegmentFilter] = usePersistedState('quotesv2.segment', 'all')
  // Phase 277 — Media filter (media_type), cross-segment. Options derive from
  // the media types present in the active segment; see mediaOptions/segmentPool.
  const [mediaFilter, setMediaFilter] = usePersistedState('quotesv2.media', 'all')

  useEffect(() => {
    setLoading(true)
    refetch().finally(() => setLoading(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters, teamViewing])

  // Phase 34Z.59 — refetch on tab-resume / window focus so newly
  // created or won quotes show up without a manual reload. Phase 247.3 — carry
  // the team-view flag so an auto-refresh doesn't silently reload her own quotes.
  useAutoRefresh(refetch)

  // Keep the in-page search draft in sync with the store — the topbar
  // quick-search in V2AppShell also writes to filters.search, and
  // without this the in-page input would drift out of step.
  useEffect(() => {
    setSearchDraft(filters.search || '')
  }, [filters.search])

  // Phase 122.2 — deep-link rep + status from the URL
  // (?rep=<user id>&status=<sent|won|...>): the team-dashboard Quote-
  // chase / Pay-chase tiles drill here filtered to this rep + status.
  // repFilter is admin-only (created_by-based, line ~193). Additive —
  // absent params leave the current filters untouched.
  useEffect(() => {
    const sp = new URLSearchParams(location.search)
    const rid = sp.get('rep')
    const st  = sp.get('status')
    if (rid) setRepFilter(rid)
    if (st && QUOTE_STATUSES.includes(st)) setFilters({ status: st })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search])

  function handleSearchKeyDown(e) {
    if (e.key === 'Enter') setFilters({ search: searchDraft })
    if (e.key === 'Escape') { setSearchDraft(''); setFilters({ search: '' }) }
  }

  function handleReset() {
    setSearchDraft('')
    resetFilters()
  }

  function handleSort(field) {
    if (sortField === field) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortField(field); setSortDir('desc') }
  }

  const hasActiveFilters =
    filters.status || filters.search || filters.dateFrom || filters.dateTo

  // Apply segment filter to the underlying quote pool — every downstream
  // memo (repScoped → counts, sorted → displayed → totals) reads from
  // segmentScoped, so the pill correctly slices status tab counts and
  // totals together.
  // Phase 277 — segment-only pool (BEFORE the media filter). Drives both the
  // media dropdown options AND the media-filtered result, so the dropdown only
  // offers media types that exist in the CURRENT segment — no dead-end combos
  // (e.g. Private + Auto Hood is always empty; Auto Hood is GOVERNMENT-only, §4).
  const segmentPool = useMemo(() => {
    if (segmentFilter === 'government') return quotes.filter(q => q.segment === 'GOVERNMENT')
    if (segmentFilter !== 'all')        return quotes.filter(q => q.segment !== 'GOVERNMENT')
    return quotes
  }, [quotes, segmentFilter])

  // Distinct media types present in the current segment, with friendly labels.
  const mediaOptions = useMemo(() => {
    const seen = new Set()
    segmentPool.forEach(q => { if (q.media_type) seen.add(q.media_type) })
    return [...seen].sort().map(mt => ({ value: mt, label: MEDIA_LABELS[mt] || mt }))
  }, [segmentPool])

  // If the selected media isn't available in the current segment, drop it to 'all'.
  useEffect(() => {
    if (mediaFilter !== 'all' && !mediaOptions.some(o => o.value === mediaFilter)) {
      setMediaFilter('all')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mediaOptions])

  // Media filter now applies across ALL segments (was govt-only Auto/GSRTC).
  const segmentScoped = useMemo(() => {
    if (mediaFilter === 'all') return segmentPool
    return segmentPool.filter(q => q.media_type === mediaFilter)
  }, [segmentPool, mediaFilter])

  // Rep-scoped quote pool — used by tab counts so when admin scopes
  // to one rep, the tabs show that rep's status breakdown (otherwise
  // "Won 7" lies when the table only renders 3 of theirs).
  const repScoped = useMemo(() => {
    if (!showTeam || repFilter === 'all') return segmentScoped
    return segmentScoped.filter(q => q.created_by === repFilter)
  }, [segmentScoped, showTeam, repFilter])

  const counts = useMemo(() => (
    QUOTE_STATUSES.reduce((acc, s) => {
      acc[s] = repScoped.filter(q => q.status === s).length
      return acc
    }, {})
  ), [repScoped])

  const sorted = useMemo(() => {
    const onWon = filters.status === 'won'
    return [...segmentScoped].sort((a, b) => {
      let va = a[sortField]
      let vb = b[sortField]
      if (sortField === 'total_amount' || sortField === 'subtotal') {
        va = Number(va) || 0
        vb = Number(vb) || 0
      } else if (sortField === 'created_at') {
        // Phase 311 — sort the Date column by the SAME date it displays
        // (won_at on the Won tab), so the row order matches the visible dates.
        va = String((onWon && a.won_at) ? a.won_at : a.created_at)
        vb = String((onWon && b.won_at) ? b.won_at : b.created_at)
      } else {
        va = String(va || '').toLowerCase()
        vb = String(vb || '').toLowerCase()
      }
      if (va < vb) return sortDir === 'asc' ? -1 : 1
      if (va > vb) return sortDir === 'asc' ? 1 : -1
      return 0
    })
  }, [segmentScoped, sortField, sortDir, filters.status])

  // Build the rep dropdown options from quotes already on screen —
  // saves an extra users fetch and keeps the list in sync with what
  // admin can actually see (RLS scoped). Sorted by name for stable UI.
  const repOptions = useMemo(() => {
    const seen = new Map()
    quotes.forEach(q => {
      if (q.created_by && !seen.has(q.created_by)) {
        seen.set(q.created_by, q.sales_person_name || '—')
      }
    })
    return Array.from(seen, ([id, name]) => ({ id, name }))
                .sort((a, b) => a.name.localeCompare(b.name))
  }, [quotes])

  // Apply the rep filter on top of the sort (sales role doesn't need
  // this — RLS limits them to their own rows already, so the filter
  // is admin-only).
  const displayed = useMemo(() => {
    if (!showTeam || repFilter === 'all') return sorted
    return sorted.filter(q => q.created_by === repFilter)
  }, [sorted, showTeam, repFilter])

  // Totals strip — recomputed against the displayed (filtered) set so
  // when admin scopes to one rep they see that rep's totals only.
  const totals = useMemo(() => {
    let amount = 0
    let sentAmount = 0   // Phase 277 — quotes actually SENT (excludes drafts), for Conversion
    let outstanding = 0
    let collected = 0    // Phase 589 - approved payments actually received
    let wonAmount = 0, wonCount = 0, lostCount = 0   // Phase 276 — Won + Conversion
    displayed.forEach(q => {
      const amt = Number(q.total_amount) || 0
      amount += amt
      if (q.status !== 'draft') sentAmount += amt
      const b = computeBalance(q)
      if (b.kind === 'due') outstanding += b.amount || 0
      if (q.status !== 'lost') (q.payments || []).forEach(p => { if (p.approval_status === 'approved') collected += Number(p.amount_received || 0) })
      if (q.status === 'won')  { wonCount += 1; wonAmount += amt }
      else if (q.status === 'lost') { lostCount += 1 }
    })
    // Phase 277 — Conversion = won ₹ ÷ quotes-SENT ₹ (owner: "won out of quotes
    // sent, in amount %"). Drafts aren't sent → excluded from the denominator.
    const convPct = sentAmount > 0 ? Math.round((wonAmount / sentAmount) * 100) : 0
    return { count: displayed.length, amount, sentAmount, outstanding, collected, wonAmount, wonCount, lostCount, convPct }
  }, [displayed])

  // Phase 615 - admin / sales head filtered to ONE rep: send that rep this summary on WhatsApp.
  // Phase 622 - the rep's number is fetched when the rep is picked, NOT inside the click:
  // an await before window.open made browsers block the WhatsApp tab as an unrequested pop-up.
  const [repWa, setRepWa] = useState({ id: null, number: '' })
  useEffect(() => {
    if (!showTeam || repFilter === 'all') return undefined
    let alive = true
    supabase.from('users').select('whatsapp_number').eq('id', repFilter).maybeSingle()
      .then(({ data }) => { if (alive) setRepWa({ id: repFilter, number: data?.whatsapp_number || '' }) })
    return () => { alive = false }
  }, [showTeam, repFilter])
  function shareRepSummary() {
    const rep = repOptions.find(r => r.id === repFilter)
    const name = rep?.name || 'Rep'
    const u = repWa.id === repFilter ? { whatsapp_number: repWa.number } : null
    const by = (st) => displayed.filter(q => q.status === st).length
    const period = filters.dateFrom || filters.dateTo
      ? `${filters.dateFrom ? formatDate(filters.dateFrom) : '...'} to ${filters.dateTo ? formatDate(filters.dateTo) : 'today'}`
      : 'All time'
    const seg = segmentFilter === 'all' ? 'All segments' : segmentFilter === 'government' ? 'Government' : 'Private'
    const due = displayed.map(q => ({ q, b: computeBalance(q) })).filter(x => x.b.kind === 'due' && x.b.amount > 0)
      .sort((a, b) => b.b.amount - a.b.amount).slice(0, 5)
    const lines = [
      `*Quote summary - ${name}*`,
      `${period} · ${seg}`,
      '',
      `Total quotes: ${totals.count} (${formatCurrency(totals.amount)})`,
      `Sent ${by('sent')} · Negotiating ${by('negotiating')} · Draft ${by('draft')} · Won ${by('won')} · Lost ${by('lost')}`,
      `Won: ${formatCurrency(totals.wonAmount)} (${totals.wonCount})`,
      ...(!filters.status ? [`Conversion: ${totals.convPct}% (won value of sent value)`] : []),
      `Outstanding: ${formatCurrency(totals.outstanding)}`,
      ...(due.length ? ['', 'Biggest pending payments:', ...due.map(({ q, b }) => `- ${q.quote_number || ''} · ${q.client_company || q.client_name || ''} · ${formatCurrency(b.amount)}`)] : []),
    ]
    if (!u?.whatsapp_number) toastError(null, `No WhatsApp number saved for ${name} - pick the chat yourself.`)
    openWhatsApp(u?.whatsapp_number || '', lines.join('\n'))
  }

  // Phase 311 — on the Won tab, the DATE column shows the WON date (won_at);
  // every other tab shows created_at (unchanged). Mirrors the useQuotes Won-tab
  // date filter so the date shown == the date filtered on.
  const quoteDateOf = (q) => (filters.status === 'won' && q?.won_at) ? q.won_at : q.created_at

  return (
    <div className="v2d-quotes">
      {/* Phase 247.3 — team viewer toggle: default = her own quotes (RLS);
          "Team (all)" = every rep's quotes, READ-ONLY (no Edit/Delete).
          Hidden for admin + normal reps. */}
      {canViewTeam && !isAdmin && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--v2-ink-1, #a9b3c7)' }}>Showing:</span>
          <div style={{ display: 'inline-flex', background: 'var(--v2-bg-2, #1a2742)', border: '1px solid var(--v2-line, #1f2b47)', borderRadius: 999, padding: 3 }}>
            {[{ v: false, t: 'My quotes' }, { v: true, t: 'Team (all)' }].map((o) => (
              <button key={o.t} type="button" onClick={() => setTeamView(o.v)}
                style={{
                  border: 0, cursor: 'pointer', borderRadius: 999, padding: '6px 14px', fontSize: 13, fontWeight: 600,
                  background: teamView === o.v ? 'var(--v2-yellow, #FFE600)' : 'transparent',
                  color: teamView === o.v ? 'var(--accent-fg, #0b1220)' : 'var(--v2-ink-1, #a9b3c7)',
                }}>
                {o.t}
              </button>
            ))}
          </div>
          {teamViewing && <span style={{ fontSize: 12, color: 'var(--v2-ink-2, #6a7590)' }}>Read-only &middot; all reps&rsquo; quotes</span>}
        </div>
      )}
      {/* Phase 34Z.4 — V2Hero strip for cross-page consistency
          (same teal hero as /work, /leads, /follow-ups). Value =
          total quoted amount in the current filter scope; chip =
          outstanding balance from approved partial payments. */}
      {displayed.length > 0 && (() => {
        // Phase 35.1 — design-rule rollout: ring shows collection
        // rate (collected / total amount). footerStats surfaces
        // outstanding + filtered chip, matching /work hero.
        // Phase 589 - collected = approved payments received (was total quoted
        // minus outstanding, which counted every lost/sent/draft quote as
        // collected). Lost skipped, like outstanding. Ring = received / (received + still due).
        const collected = totals.collected
        const owed = collected + totals.outstanding
        const collectPct = owed > 0 ? Math.round((collected / owed) * 100) : 100
        return (
          <V2Hero
            eyebrow={showTeam ? 'Team quotes' : 'Your pipeline'}
            value={formatCurrency(totals.amount)}
            label={`${totals.count} quote${totals.count === 1 ? '' : 's'}${(hasActiveFilters || (showTeam && repFilter !== 'all')) ? ' · filtered' : ''}`}
            percent={totals.amount > 0 ? collectPct : undefined}
            footerStats={totals.amount > 0 ? [
              { label: 'collected',   value: formatCurrency(collected),         tint: '#2BD8A0' },
              { label: 'outstanding', value: formatCurrency(totals.outstanding), tint: '#FF6F61' },
              { label: 'conversion',  value: `${totals.convPct}%`,               tint: '#3B82F6' },
            ] : undefined}
            accent={totals.outstanding === 0 && totals.amount > 0}
          />
        )
      })()}

      {/* ─── Page header ──────────────────────────────── */}
      <div className="v2d-page-head">
        <div>
          <div className="v2d-page-kicker">
            {showTeam ? 'All team quotes' : 'Your pipeline'}
          </div>
          <h1 className="v2d-page-title">
            {showTeam ? 'Quotes' : 'My Quotes'}
          </h1>
          <div className="v2d-page-sub">
            {repScoped.length} quote{repScoped.length !== 1 ? 's' : ''}
            {(hasActiveFilters || (showTeam && repFilter !== 'all')) ? ' · filtered' : ''}
          </div>
        </div>
        <button className="v2d-cta" onClick={() => navigate('/quotes/new')}>
          <Plus size={15} />
          <span>New Quote</span>
        </button>
      </div>

      {/* ─── Status tabs (pill row) ───────────────────── */}
      <div className="v2d-tab-row">
        <button
          className={`v2d-tab-pill${!filters.status ? ' is-active' : ''}`}
          onClick={() => setFilters({ status: '' })}
        >
          All
          <span className="v2d-tab-count">{repScoped.length}</span>
        </button>
        {QUOTE_STATUSES.map(s => (
          <button
            key={s}
            className={`v2d-tab-pill v2d-tab-pill--${s}${filters.status === s ? ' is-active' : ''}`}
            onClick={() => setFilters({ status: filters.status === s ? '' : s })}
          >
            {STATUS_LABELS[s]}
            <span className="v2d-tab-count">{counts[s] || 0}</span>
          </button>
        ))}
      </div>

      {/* ─── Filters row ──────────────────────────────────────────
          Phase 34Z.68 — owner directive (15 May 2026): "Want same
          filter UI from leads, in quote tab in sales mobile view."
          Reordered to the LeadsV2 pattern: search → tabs (already
          rendered above) → date range → gear popover → reset.
          Segment / Media / Rep moved into the FilterDrawer fields
          array so the inline bar stays single-line on phones. */}
      <div className="v2d-filter-row">
        <div className="v2d-search v2d-search--inline">
          <Search size={14} />
          <input
            placeholder="Search client, company, quote #…"
            value={searchDraft}
            onChange={e => setSearchDraft(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            onBlur={() => setFilters({ search: searchDraft })}
          />
          {searchDraft && (
            <button
              className="v2d-search-clear"
              onClick={() => { setSearchDraft(''); setFilters({ search: '' }) }}
            >
              <X size={12} />
            </button>
          )}
        </div>

        {/* Phase 34Z.68 — DateRangeFilter (same component LeadsV2 uses)
            replaces the two raw <input type="date"> tags. Single pill
            with month-cursor + presets popover. */}
        <DateRangeFilter
          value={
            filters.dateFrom || filters.dateTo
              ? {
                  preset: 'custom',
                  from:   filters.dateFrom || '',
                  to:     filters.dateTo   || '',
                  label:  'Custom',
                }
              : presetToRange('all')
          }
          onChange={(next) => setFilters({
            dateFrom: next.from || '',
            dateTo:   next.to   || '',
          })}
        />

        {/* Phase 142 — Private/Government segment pill (admin/co_owner +
            ALL-access). Surfaces the existing segmentFilter as a prominent
            toggle; it already uses the pill keys so it binds directly. */}
        {(isAdmin || (profile?.segment_access || 'ALL') === 'ALL') && (
          <SegmentToggle
            value={segmentFilter}
            onChange={setSegmentFilter}
            style={{ marginBottom: 0 }}
          />
        )}

        {/* Phase 279 — Media pill row (Auto Hood / GSRTC / LED / Other Media),
            surfaced next to the segment toggle so Other Media is one tap (was
            buried in the gear, Phase 277). Reuses SegmentToggle's pill look via
            `opts`. Options derive from the media types present in the active
            segment (mediaOptions) → no dead-end combos. */}
        {(isAdmin || (profile?.segment_access || 'ALL') === 'ALL') && mediaOptions.length > 0 && (
          <SegmentToggle
            value={mediaFilter}
            onChange={setMediaFilter}
            style={{ marginBottom: 0 }}
            opts={[{ k: 'all', label: 'All media' }, ...mediaOptions.map(o => ({ k: o.value, label: o.label }))]}
          />
        )}

        {/* Phase 34Z.68 — gear-button popover for Rep. ActiveFilterChips below
            the row surfaces active filters as removable chips, matching LeadsV2.
            Phase 279 — Media moved out to the visible pill row above. */}
        <FilterDrawer fields={[
          // Admin-only rep filter.
          ...(showTeam && repOptions.length > 0 ? [{
            key: 'rep',
            label: 'Sales rep',
            value: repFilter,
            defaultValue: 'all',
            options: [
              { value: 'all', label: 'All sales reps' },
              ...repOptions.map(r => ({ value: r.id, label: r.name })),
            ],
            onChange: setRepFilter,
          }] : []),
        ]} />

        {(hasActiveFilters || (showTeam && repFilter !== 'all') || segmentFilter !== 'all' || mediaFilter !== 'all') && (
          <button className="v2d-ghost" onClick={() => {
            handleReset(); setRepFilter('all'); setSegmentFilter('all'); setMediaFilter('all')
          }}>
            <X size={13} />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Phase 34Z.68 — chips below the filter row, one per active
          filter. Same pattern as LeadsV2. */}
      <ActiveFilterChips fields={[
        // Phase 142B — segment chip dropped (the pill shows + clears it).
        // Phase 279 — media chip dropped too (now a visible pill row, same reason).
        ...(showTeam && repOptions.length > 0 ? [{
          key: 'rep', label: 'Sales rep',
          value: repFilter, defaultValue: 'all',
          options: repOptions.map(r => ({ value: r.id, label: r.name })),
          onChange: setRepFilter,
        }] : []),
      ]} />

      {showTeam && repFilter !== 'all' && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '0 0 10px' }}>
          <button type="button" className="v2d-ghost" onClick={shareRepSummary} title="Send this summary to the rep on WhatsApp">
            <MessageCircle size={14} />
            <span>Share summary on WhatsApp</span>
          </button>
        </div>
      )}

      {/* Phase 34Z.11 — totals strip retired. V2Hero above already
          shows total amount + outstanding + filter scope. Mobile
          screens clipped the 3-col grid (`₹5,52,24…` truncated, hero
          duplicated the same number). Single source of truth now. */}
      <div
        className="v2d-totals-strip"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 12,
          margin: '0 0 14px',
        }}
      >
        <TotalCard label="Total quotes" value={totals.count} kind="count" />
        <TotalCard label="Total amount" value={totals.amount} kind="money" />
        {/* Phase 276 — Won (value of won deals) + Conversion (win rate on
            decided deals). NOT the hero ring, which is COLLECTION rate. */}
        <TotalCard label="Won" value={totals.wonAmount} kind="money" tint="var(--v2-green, #2BD8A0)" sub={`${totals.wonCount} won`} />
        {/* Phase 311 — Conversion (won ₹ / sent ₹) is only meaningful across ALL
            statuses. On a single-status tab the loaded pool IS that status, so
            e.g. the Won tab made it read a false 100%. Show it on the All view only. */}
        {!filters.status && (
          <TotalCard label="Conversion" value={totals.convPct} kind="percent" sub="won ₹ of sent ₹" />
        )}
        <TotalCard label="Outstanding" value={totals.outstanding} kind="money" warn />
      </div>

      {/* ─── Body ─────────────────────────────────────── */}
      {loading ? (
        <div className="v2d-loading">
          <div className="v2d-spinner" />
          Loading quotes…
        </div>
      ) : displayed.length === 0 ? (
        // Phase 33G — replaced emoji icon with Lucide FileText (CLAUDE.md
        // §7: lucide-react only). CTA still primary path out of empty.
        <div className="v2d-panel v2d-empty-card">
          <div className="v2d-empty-ic">
            <FileText size={28} strokeWidth={1.6} />
          </div>
          <div className="v2d-empty-t">No quotes found</div>
          <div className="v2d-empty-s">
            {hasActiveFilters
              ? 'Try clearing your filters or switching tabs.'
              : 'You haven\'t created a quote yet.'}
          </div>
          {!hasActiveFilters && (
            <button className="v2d-cta" onClick={() => navigate('/quotes/new')}>
              <Plus size={15} />
              <span>Create your first quote</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Desktop: full table */}
          <div className="v2d-panel v2d-table-wrap">
            <table className="v2d-qt v2d-qt--click">
              <thead>
                <tr>
                  <Th field="quote_number" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Quote #</Th>
                  <Th field="client_company" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Company</Th>
                  <Th field="client_name"  sortField={sortField} sortDir={sortDir} onSort={handleSort}>Contact</Th>
                  {showTeam && (
                    <Th field="sales_person_name" sortField={sortField} sortDir={sortDir} onSort={handleSort}>Sales Rep</Th>
                  )}
                  <Th field="total_amount" sortField={sortField} sortDir={sortDir} onSort={handleSort} right>Amount</Th>
                  <Th field="status"       sortField={sortField} sortDir={sortDir} onSort={handleSort}>Status</Th>
                  <th>Outstanding</th>
                  <Th field="created_at"   sortField={sortField} sortDir={sortDir} onSort={handleSort}>Date</Th>
                  <th>Follow up</th>
                  {/* Phase 29c — inline Edit + Delete on draft rows. */}
                  <th style={{ width: 90 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {displayed.map(q => (
                  <tr
                    key={q.id}
                    onClick={() => navigate(
                      q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/quotes/${q.id}`
                    )}
                  >
                    <td>
                      {q.quote_number || q.ref_number}
                      {q.segment === 'GOVERNMENT' && (
                        <span style={{
                          marginLeft: 6, padding: '1px 7px', borderRadius: 999,
                          background: 'var(--blue-soft, rgba(59,130,246,0.12))', color: 'var(--blue, #3B82F6)',
                          fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
                          textTransform: 'uppercase',
                        }}>Govt</span>
                      )}
                    </td>
                    {/* Company is the primary identifier (B2B context —
                        a contact is just a person at the company).
                        Falls back to '—' when company missing. Contact
                        column shows the named individual. */}
                    <td style={{ fontWeight: 600 }}>{truncate(q.client_company || '—', 24)}</td>
                    <td>{q.client_name}</td>
                    {showTeam && <td><Face id={q.created_by} name={q.sales_person_name} size={24} />{q.sales_person_name || '—'}</td>}
                    <td className="num">{formatCurrency(q.total_amount)}</td>
                    <td><StatusChip status={q.status} quote={q} /></td>
                    <td>
                      {(() => {
                        const b = computeBalance(q)
                        if (b.kind === 'none') return <span className="v2d-muted">—</span>
                        if (b.kind === 'paid') return <span className="v2d-ok">Paid</span>
                        return <span className="v2d-warn">{formatCurrency(b.amount)}</span>
                      })()}
                    </td>
                    <td>{formatDate(quoteDateOf(q))}</td>
                    <td>
                      {(() => {
                        const fu = nextFollowUp(q)
                        // Phase 628 — a lost quote also shows WHEN it was lost.
                        const lost = q.status === 'lost' && q.lost_at
                        if (!fu && !lost) return <span className="v2d-muted">—</span>
                        return (
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 4 }}>
                            {fu && <FollowUpChip date={fu.date} done={fu.done} />}
                            {lost && <span className="v2d-fu v2d-fu--overdue" title="Date this quote was marked lost">Lost {formatDate(q.lost_at)}</span>}
                          </div>
                        )
                      })()}
                    </td>
                    {/* Phase 29c — Edit always available except on lost.
                        Delete only on drafts (Phase 11b trigger blocks
                        non-draft hard-deletes). Stop row-click propagation
                        so these don't double-fire navigate. */}
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {(!teamViewing || isSalesHead) && !othersReadOnly(q) && q.status !== 'lost' && (isSalesHead ? q.status !== 'won' : true) && (
                          <button
                            type="button"
                            className="v2d-ghost"
                            title="Edit"
                            onClick={e => editQuote(e, q)}
                          >
                            <Pencil size={13} />
                          </button>
                        )}
                        {(!teamViewing || isSalesHead) && (
                          <button
                            type="button"
                            className="v2d-ghost"
                            title="Duplicate as a new draft"
                            aria-label={`Duplicate ${q.quote_number || 'quote'}`}
                            onClick={e => duplicateQuote(e, q)}
                          >
                            <Copy size={13} strokeWidth={1.6} />
                          </button>
                        )}
                        {canDeleteQuote(q) && (
                          <button
                            type="button"
                            className="v2d-ghost"
                            style={{ color: 'var(--red)' }}
                            title={`Delete ${q.status || 'quote'}`}
                            onClick={e => deleteQuote(e, q)}
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile: card list (visible <860px via CSS).
              Phase 29c — wrapper changed from <button> to <div role="button">
              so we can nest Edit/Delete <button>s inside without invalid
              HTML. Tap target behaviour preserved via role + tabIndex. */}
          <div className="v2d-qlist">
            {displayed.map(q => {
              const b = computeBalance(q)
              return (
                <div
                  key={q.id}
                  role="button"
                  tabIndex={0}
                  className="v2d-qcard"
                  onClick={() => navigate(
                    q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/quotes/${q.id}`
                  )}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      navigate(q.segment === 'GOVERNMENT' ? `/proposal/${q.id}` : `/quotes/${q.id}`)
                    }
                  }}
                >
                  <div className="v2d-qcard-top">
                    <div className="v2d-qcard-num">
                      {q.quote_number || q.ref_number}
                      {q.segment === 'GOVERNMENT' && (
                        <span style={{
                          marginLeft: 6, padding: '1px 7px', borderRadius: 999,
                          background: 'var(--blue-soft, rgba(59,130,246,0.12))', color: 'var(--blue, #3B82F6)',
                          fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
                          textTransform: 'uppercase',
                        }}>Govt</span>
                      )}
                    </div>
                    <StatusChip status={q.status} quote={q} />
                  </div>
                  <div className="v2d-qcard-mid">
                    {/* Company first (primary), contact name as subtitle.
                        If no company, fall back to showing the contact
                        name as the primary so the card never reads "—". */}
                    <div className="v2d-qcard-client">
                      {truncate(q.client_company || q.client_name || '—', 30)}
                    </div>
                    <div className="v2d-qcard-company">
                      {q.client_company ? q.client_name : ''}
                    </div>
                  </div>
                  <div className="v2d-qcard-foot">
                    <div>
                      <div className="v2d-qcard-k">Amount</div>
                      <div className="v2d-qcard-v">{formatCurrency(q.total_amount)}</div>
                    </div>
                    <div>
                      <div className="v2d-qcard-k">Outstanding</div>
                      <div className="v2d-qcard-v">
                        {b.kind === 'none' ? '—'
                          : b.kind === 'paid' ? <span className="v2d-ok">Paid</span>
                          : <span className="v2d-warn">{formatCurrency(b.amount)}</span>}
                      </div>
                    </div>
                    <div>
                      <div className="v2d-qcard-k">Date</div>
                      <div className="v2d-qcard-v">{formatDate(quoteDateOf(q))}</div>
                    </div>
                  </div>
                  {/* Phase 29c — mobile inline actions. Same gating as
                      desktop. Edit hidden on lost; Delete only on draft. */}
                  {(q.status !== 'lost' || q.status === 'draft') && (
                    <div style={{
                      display: 'flex', gap: 8, marginTop: 10,
                      borderTop: '1px solid var(--v2-line, #1f2741)',
                      paddingTop: 10,
                    }}>
                      {(!teamViewing || isSalesHead) && !othersReadOnly(q) && q.status !== 'lost' && (isSalesHead ? q.status !== 'won' : true) && (
                        <button
                          type="button"
                          className="v2d-ghost"
                          style={{ flex: 1, padding: '8px 12px' }}
                          onClick={e => editQuote(e, q)}
                        >
                          <Pencil size={13} /> Edit
                        </button>
                      )}
                      {(!teamViewing || isSalesHead) && (
                        <button
                          type="button"
                          className="v2d-ghost"
                          style={{ flex: 1, padding: '8px 12px' }}
                          onClick={e => duplicateQuote(e, q)}
                        >
                          <Copy size={13} strokeWidth={1.6} /> Duplicate
                        </button>
                      )}
                      {canDeleteQuote(q) && (
                        <button
                          type="button"
                          className="v2d-ghost"
                          style={{ flex: 1, padding: '8px 12px', color: 'var(--red)' }}
                          onClick={e => deleteQuote(e, q)}
                        >
                          <Trash2 size={13} /> Delete
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

/* ─── Sortable header cell ─── */
function Th({ field, sortField, sortDir, onSort, children, right }) {
  const Icon = sortField !== field ? ChevronsUpDown
              : sortDir === 'asc' ? ChevronUp : ChevronDown
  return (
    <th
      onClick={() => onSort(field)}
      style={{
        cursor: 'pointer', userSelect: 'none',
        textAlign: right ? 'right' : 'left',
      }}
    >
      <span style={{
        display: 'inline-flex', alignItems: 'center', gap: 4,
        opacity: sortField === field ? 1 : 0.75,
      }}>
        {children}
        <Icon size={12} style={{ opacity: sortField === field ? 1 : 0.4 }} />
      </span>
    </th>
  )
}

/* ─── Status chip (matches v2d-qt pattern) ─── */
/* Phase 33J (F8 fix) — derived PARTIAL_PAID / PAID surfaces on Won
   quotes. PAID = any approved payment exists and total - paid <= 0.
   PARTIAL_PAID = some approved payment but not fully cleared.
   Pure status passthrough for non-Won rows. */
function StatusChip({ status, quote }) {
  if (status === 'won' && quote) {
    const total = Number(quote.total_amount) || 0
    const paid = (quote.payments || [])
      .filter(p => p.approval_status === 'approved')
      .reduce((s, p) => s + (Number(p.amount_received) || 0), 0)
    if (paid > 0) {
      const fullyPaid = total > 0 && paid >= total
      return (
        <span className={`st st--won`} style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
        }}>
          Won
          <span style={{
            padding: '1px 6px', borderRadius: 999,
            fontSize: 12, fontWeight: 700, letterSpacing: '.06em',
            textTransform: 'uppercase',
            background: fullyPaid ? 'rgba(16,185,129,.18)' : 'rgba(59,130,246,.18)',
            color:      fullyPaid ? 'var(--success, #10B981)' : '#60A5FA',
          }}>
            {fullyPaid ? 'Paid' : 'Partial'}
          </span>
        </span>
      )
    }
  }
  return (
    <span className={`st st--${status}`}>
      {STATUS_LABELS[status] || status}
    </span>
  )
}

/* ─── Follow-up helpers ───────────────────────────────────────────
   The denormalized quotes.follow_up_date column has no sync trigger
   (auto_create_followup writes only to follow_ups), so it's null on
   every row. We compute the next-pending date from the embedded
   follow_ups array in useQuotes() instead. Returns null when the
   quote has no follow-ups at all. */
export function nextFollowUp(q) {
  const list = Array.isArray(q?.follow_ups) ? q.follow_ups : []
  if (!list.length) return null

  const pending = list
    .filter(f => f && !f.is_done && f.follow_up_date)
    .sort((a, b) => String(a.follow_up_date).localeCompare(String(b.follow_up_date)))
  if (pending.length) {
    return { date: pending[0].follow_up_date, done: false }
  }

  // No pending — show the latest done one as "✓ Done" so the column
  // doesn't read empty for quotes that have been worked through.
  // Phase 628 — the chip shows the DAY it was actually done (done_at), latest first.
  const doneDay = f => f.done_at || f.follow_up_date
  const done = list
    .filter(f => f && f.is_done && f.follow_up_date)
    .sort((a, b) => String(doneDay(b)).localeCompare(String(doneDay(a))))
  if (done.length) {
    return { date: doneDay(done[0]), done: true }
  }
  return null
}

/* ─── Follow-up chip ─── */
function FollowUpChip({ date, done }) {
  const overdue = !done && new Date(date) <= new Date()
  let cls = 'v2d-fu'
  if (done)         cls += ' v2d-fu--done'
  else if (overdue) cls += ' v2d-fu--overdue'
  return (
    <span className={cls} style={done ? { display: 'inline-flex', alignItems: 'center', gap: 4 } : undefined}>
      {done ? (<><CheckCircle2 size={12} /> Done {formatDate(date)}</>) : formatDate(date)}
    </span>
  )
}

/* ─── Totals strip card — count or money. `warn` flips the value
       color to the rose accent (used for Outstanding so it reads as
       attention-needed instead of neutral). ─── */
function TotalCard({ label, value, kind, warn, sub, tint }) {   // Phase 276 — sub + tint + percent
  // Phase 34Z.40 — reverted Phase 34Z.11 lakh/crore compact-money.
  // DESIGN_SYSTEM.md §3.3 is explicit: "Never truncate to lakh/crore
  // (no `₹1.5L`, no `₹2.3Cr`). The full number IS the design."
  // Mobile clip is fixed by smaller font + tabular-nums + flexible
  // grid; numbers stay full.
  const display = kind === 'money'
    ? '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(value) || 0))
    : kind === 'percent'
    ? (Math.round(Number(value) || 0)) + '%'
    : (Number(value) || 0).toLocaleString('en-IN')
  return (
    <div
      className="v2d-panel"
      style={{
        padding: '12px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 4,
        minWidth: 0,
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          /* Phase 93.27 (26 May 2026) — label was 10px fixed. On
             narrow APK viewports (~360px CSS width) 3 cols × ~110px
             clipped "TOTAL AMOUNT" to "TOTAL A...". clamp scales down
             on small screens, holds 10px on desktop. */
          fontSize: 'clamp(8px, 2.5vw, 10px)',
          letterSpacing: '.14em',
          textTransform: 'uppercase',
          fontWeight: 700,
          color: 'var(--v2-ink-2)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontFamily: 'var(--v2-display)',
          /* Phase 34Z.40 — full Indian-locale numbers can hit 10+
             chars (₹1,01,03,750). Smaller font keeps them readable
             without truncation. Display-700 still per §3.2.
             Phase 93.27 — was 17px fixed. APK 360px viewport cut
             "₹15,340" to "₹15,...". clamp scales 12px → 17px so
             the full number fits across all phone widths. */
          fontSize: 'clamp(12px, 4vw, 17px)',
          fontWeight: 700,
          color: warn ? 'var(--v2-amber)' : (tint || 'var(--v2-ink-0)'),
          lineHeight: 1.1,
          minWidth: 0,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        {display}
      </div>
      {sub && (
        <div style={{
          fontSize: 'clamp(8px, 2.2vw, 10px)', color: 'var(--v2-ink-2)',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
        }}>{sub}</div>
      )}
    </div>
  )
}
