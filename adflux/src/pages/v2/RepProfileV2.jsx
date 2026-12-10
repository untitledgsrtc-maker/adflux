// src/pages/v2/RepProfileV2.jsx
//
// Phase 90 (2026-05-23) — admin rep profile drill-down. Owner
// directive: "if i click on member then his/her all details shows
// — salary, KPI, profile, incentive, TA/DA, leaves, everything in
// one page". This is that page.
//
// Route: /people/:userId
// Mount sites that link in:
//   /people?tab=team rep card  → navigate(/people/<id>)
//   /team-dashboard rep card   → same
//   /admin/gps/<id> top header → same (back-link)
//   Topbar own-avatar click    → /people/<self-id>
//
// Sections (single scroll, top → bottom):
//   1. Header  — avatar, name, role, manager, segment, edit chips
//   2. KPI targets  — daily_targets row, with [Edit] modal
//   3. KPI actuals — today / this week / this month tiles
//   4. Salary — current month compute_monthly_salary, payout history
//   5. Incentive — current month forecast + payout history
//   6. TA / DA — pending + approved this month
//   7. Leaves — used + balance, recent rows
//   8. Activity — last 30-day rollup + link to /admin/gps day-view
//
// Read-mostly v1. Edit surfaces re-use existing modals:
//   TeamMemberModal (profile)
//   IncentivePayoutModal (incentive payout)
//   SalaryPayoutModal (salary payout)
// New small modal: EditTargetsModal (daily_targets edits).
//
// Role gate: admin / co_owner only. Reps hitting this URL bounce to
// /dashboard.

import { useEffect, useState } from 'react'
import { useParams, useNavigate, Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft, Edit3, Shield,
  AlertCircle, Settings, Loader2,
  CheckCircle2, MapPin,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { prevMonthStart } from '../../utils/peopleWaiting'
import { fetchAllPages } from '../../utils/fetchAllPages'
import { useAuthStore } from '../../store/authStore'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { TeamMemberModal } from '../../components/team/TeamMemberModal'
import { SalaryPayoutModal } from '../../components/incentives/SalaryPayoutModal'
// HR D1 (§290): IncentivePayoutModal retired — incentive is earned inside net (Sept+).
import WorkProfileV2 from './WorkProfileV2'
import V2Hero from '../../components/v2/V2Hero'
import { PersonPerformance, PersonPay, PersonLeave, PersonClaims, PhoneTrackingCard } from '../../components/people/PersonTabs'
import { istCurrentMonthYM, istCurrentMonthLabel, istTodayISO } from '../../utils/istDate'

// Roles whose pages are Work/ops/HR/accounts, not sales: sales KPI + incentive sections are hidden for them.
const WORK_ONLY_ROLES = ['staff', 'operation_executive', 'operation_head', 'hr', 'accounts']

// Phase 665 - which targets a person is scored on (mirrors compute_daily_score):
// telecaller = calls/day, sales = meetings/day, any head = team average, rest = not scored.
function targetKind(u) {
  if (!u) return 'none'
  if (u.team_role === 'sales_manager') return 'team'
  if (u.role === 'telecaller') return 'telecaller'
  if (u.role === 'sales') return 'sales'
  return 'none'
}

// ─── Helpers ────────────────────────────────────────────────────────
function fmtINR(n) {
  if (n == null || !Number.isFinite(Number(n))) return '—'
  return `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}
function fmtPct(n) {
  if (n == null) return '—'
  return `${Math.round(n)}%`
}
function safeNum(x, d = 0) {
  const n = Number(x)
  return Number.isFinite(n) ? n : d
}

// IST week-start (Monday). Returns YYYY-MM-DD.
function istWeekStartISO() {
  const todayIso = istTodayISO()
  const [y, m, d] = todayIso.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  // 0 = Sunday in UTC getUTCDay; shift to Monday-first
  const dow = (dt.getUTCDay() + 6) % 7
  dt.setUTCDate(dt.getUTCDate() - dow)
  return dt.toISOString().slice(0, 10)
}

// Day-start ISO timestamp (loose IST anchor — same approach used by
// /admin/gps + Team Dashboard, accepts the +5:30 fuzziness).
function dayStartIso(ymd) {
  return `${ymd}T00:00:00+05:30`
}
function dayEndIso(ymd) {
  return `${ymd}T23:59:59.999+05:30`
}

// ─── Small UI primitives ────────────────────────────────────────────
function Tile({ label, value, tone, sub }) {
  const color = tone === 'success' ? 'var(--success)'
              : tone === 'warn'    ? 'var(--warning)'
              : tone === 'danger'  ? 'var(--danger)'
              : 'var(--text)'
  return (
    <div style={{
      background: 'var(--v2-bg-1, var(--surface))',
      border: '1px solid var(--v2-line, var(--border))',
      borderRadius: 14, padding: '12px 14px',
    }}>
      <div style={{
        fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase',
        color: 'var(--v2-ink-2, var(--text-muted))', fontWeight: 700,
      }}>{label}</div>
      <div style={{
        fontFamily: 'var(--v2-display, var(--font-display))',
        fontSize: 22, fontWeight: 700, color, marginTop: 4,
      }}>{value}</div>
      {sub && (
        <div style={{
          fontSize: 12, color: 'var(--v2-ink-2, var(--text-subtle))', marginTop: 4,
        }}>{sub}</div>
      )}
    </div>
  )
}

function SectionCard({ title, sub, action, children }) {
  return (
    <div style={{
      background: 'var(--v2-bg-1, var(--surface))',
      border: '1px solid var(--v2-line, var(--border))',
      borderRadius: 14, padding: 0, overflow: 'hidden',
      marginBottom: 16, minWidth: 0,
    }}>
      <div style={{
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '14px 18px', borderBottom: '1px solid var(--v2-line, var(--border))',
      }}>
        <div>
          <div style={{ fontSize: 16, fontWeight: 600, fontFamily: 'var(--v2-display, var(--font-display))', color: 'var(--v2-ink-0, var(--text))' }}>
            {title}
          </div>
          {sub && (
            <div style={{ fontSize: 12, color: 'var(--v2-ink-2, var(--text-muted))', marginTop: 2 }}>
              {sub}
            </div>
          )}
        </div>
        {action}
      </div>
      <div style={{ padding: 18 }}>{children}</div>
    </div>
  )
}

// Phase 780: in-card edit forms (BRAND_GUIDELINES.md section 11).
const fieldStyle = {
  width: '100%', minHeight: 44, background: 'var(--v2-bg-0, var(--bg))', color: 'var(--v2-ink-0, var(--text))',
  border: '1px solid var(--v2-line, var(--border-strong))', borderRadius: 10, padding: '0 12px', fontSize: 14, fontFamily: 'inherit',
}
function FormField({ label, help, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13, fontWeight: 600, minWidth: 0 }}>
      <span>{label}</span>{children}
      {help && <small style={{ fontWeight: 400, color: 'var(--v2-ink-2, var(--text-muted))', fontSize: 12 }}>{help}</small>}
    </label>
  )
}
function FormButtons({ saving, onCancel, onSave, label }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 16 }}>
      <button type="button" onClick={onCancel} disabled={saving} style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, background: 'transparent', color: 'var(--v2-ink-0, var(--text))', border: '1px solid var(--v2-line, var(--border))', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}>Cancel</button>
      <button type="button" onClick={onSave} disabled={saving} style={{ minHeight: 44, padding: '0 16px', borderRadius: 10, background: 'var(--v2-yellow, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', fontWeight: 700, cursor: saving ? 'wait' : 'pointer', fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        {saving && <Loader2 size={14} className="spin" />}{label}
      </button>
    </div>
  )
}

// Admin / co-owner everyday details. Role, email and login stay in the full form
// (TeamMemberModal) because those have their own rules.
function ProfileInlineForm({ user, onCancel, onSaved, onMore }) {
  const scoped = ['sales', 'telecaller'].includes(user.role)
  const [designation, setDesignation] = useState(user.designation || '')
  const [city, setCity] = useState(user.city || '')
  const [seg, setSeg] = useState(user.segment_access || 'PRIVATE')
  const [saving, setSaving] = useState(false)
  async function save() {
    const wanted = { designation: designation.trim() || null, city: city.trim() || null }
    if (scoped) wanted.segment_access = seg
    const changes = {}
    for (const [k, v] of Object.entries(wanted)) if ((user[k] ?? null) !== (v ?? null)) changes[k] = v
    if (!Object.keys(changes).length) { onCancel(); return }
    setSaving(true)
    const { error } = await supabase.from('users').update(changes).eq('id', user.id)
    setSaving(false)
    if (error) { toastError(error, 'Could not save the profile.'); return }
    toastSuccess('Profile saved.')
    onSaved()
  }
  return (
    <div>
      <div className="rp-form">
        <FormField label="Designation"><input style={fieldStyle} value={designation} onChange={e => setDesignation(e.target.value)} placeholder="e.g. Sales Executive" /></FormField>
        <FormField label="City" help="Travel pay uses the home area set in Team Live"><input style={fieldStyle} value={city} onChange={e => setCity(e.target.value)} /></FormField>
        {scoped && (
          <FormField label="Works on">
            <select style={fieldStyle} value={seg} onChange={e => setSeg(e.target.value)}>
              <option value="PRIVATE">Private quotes</option>
              <option value="GOVERNMENT">Government work</option>
              <option value="ALL">All work</option>
            </select>
          </FormField>
        )}
      </div>
      <button type="button" onClick={onMore} style={{ marginTop: 12, background: 'none', border: 'none', color: 'var(--v2-yellow, #FFE600)', cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, padding: 0, minHeight: 32 }}>
        Role, phone numbers and more details
      </button>
      <FormButtons saving={saving} onCancel={onCancel} onSave={save} label="Save profile" />
    </div>
  )
}

// Phase 802 - TA/DA switches. HR + admin change them via set_user_ta_da; the TA
// money function pays Rs 0 for any part that is off (km is still recorded).
const TADA_KEYS = [['allow_ta', 'TA (km travel)'], ['allow_da', 'DA'], ['allow_hotel', 'Hotel'], ['allow_other', 'Other claims']]
function TadaSwitchCard({ user, canEdit, onSaved }) {
  const pick = u => Object.fromEntries(TADA_KEYS.map(([k]) => [k, k === 'allow_other' ? u[k] !== false : !!u[k]]))
  const [vals, setVals] = useState(() => pick(user))
  const [saving, setSaving] = useState(false)
  useEffect(() => { setVals(pick(user)) }, [user.id, user.allow_ta, user.allow_da, user.allow_hotel, user.allow_other])
  const dirty = TADA_KEYS.some(([k]) => vals[k] !== pick(user)[k])
  async function save() {
    setSaving(true)
    const { error } = await supabase.rpc('set_user_ta_da', {
      p_user_id: user.id, p_ta: vals.allow_ta, p_da: vals.allow_da, p_hotel: vals.allow_hotel, p_other: vals.allow_other,
    })
    setSaving(false)
    if (error) { toastError(error, 'Could not save TA/DA.'); return }
    toastSuccess('TA/DA saved. It applies from today.')
    onSaved()
  }
  return (
    <SectionCard title="TA/DA" sub="Off = no travel pay and no claim button. Km is still recorded.">
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        {TADA_KEYS.map(([k, label]) => (
          <label key={k} style={{
            display: 'inline-flex', alignItems: 'center', gap: 8, minHeight: 44, padding: '0 14px', borderRadius: 10, fontSize: 13, fontWeight: 600,
            border: '1px solid var(--v2-line, var(--border))', cursor: canEdit ? 'pointer' : 'default',
            background: vals[k] ? 'var(--success-soft, rgba(16,185,129,0.12))' : 'transparent',
          }}>
            <input type="checkbox" checked={vals[k]} disabled={!canEdit || saving}
              onChange={e => setVals(v => ({ ...v, [k]: e.target.checked }))} />
            {label}: {vals[k] ? 'On' : 'Off'}
          </label>
        ))}
      </div>
      {canEdit && dirty && (
        <FormButtons saving={saving} onCancel={() => setVals(pick(user))} onSave={save} label="Save TA/DA" />
      )}
    </SectionCard>
  )
}

// Phase 817 - Sales Head switch. set_sales_head moves the head's title, menu, score
// (team average), pay override and team in one step; see supabase_phase817_set_sales_head.sql.
function SalesHeadCard({ user, canEdit, onSaved }) {
  const isHead = user.team_role === 'sales_manager'
  const [saving, setSaving] = useState(false)
  async function toggle() {
    const ok = await confirmDialog({
      title: isHead ? 'Remove as Sales Head?' : 'Make Sales Head?',
      message: isHead
        ? `${user.name} becomes Sr. Sales Executive. Their team reports to the owner. From tomorrow their score counts their own meetings.`
        : `${user.name} gets the Sales Head menu and title. Private and both-segment sales and telecallers with no head move under them. From tomorrow their score is their team's average.`,
      confirmLabel: isHead ? 'Remove' : 'Make head',
    })
    if (!ok) return
    setSaving(true)
    const { data, error } = await supabase.rpc('set_sales_head', { p_user_id: user.id, p_on: !isHead })
    setSaving(false)
    if (error) { toastError(error, 'Could not change Sales Head.'); return }
    toastSuccess(`Done. ${data || 0} people moved.`)
    onSaved()
  }
  return (
    <SectionCard title="Sales Head" sub={isHead ? 'This person is the Sales Head.' : 'Not a Sales Head.'}>
      {canEdit && (
        <button type="button" className="btn btn-ghost" disabled={saving} onClick={toggle} style={{ minHeight: 44 }}>
          {saving ? 'Saving...' : isHead ? 'Remove as Sales Head' : 'Make Sales Head'}
        </button>
      )}
    </SectionCard>
  )
}

// Change salary from a month (Phase 780 set_salary_from_month). Months already paid are
// not offered; the database refuses them too.
function SalaryInlineForm({ userId, current, lastPaidYm, onCancel, onSaved }) {
  const nowYm = istCurrentMonthYM()
  const months = []
  {
    const [y0, m0] = nowYm.split('-').map(Number)
    for (let i = -2; i <= 3; i++) {
      const d = new Date(y0, m0 - 1 + i, 1)
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      if (!lastPaidYm || ym > lastPaidYm) months.push({ ym, label: d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + (ym === nowYm ? ' (this month)' : '') })
    }
  }
  const [amount, setAmount] = useState(current ? String(current) : '')
  const [month, setMonth] = useState(months.find(m => m.ym > nowYm)?.ym || months[months.length - 1]?.ym || nowYm)
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  async function save() {
    const n = Number(String(amount).replace(/,/g, ''))
    if (!Number.isFinite(n) || n < 0) { toastError(new Error('Invalid amount'), 'Enter the monthly salary in rupees.'); return }
    setSaving(true)
    const { error } = await supabase.rpc('set_salary_from_month', { p_user_id: userId, p_month: `${month}-01`, p_salary: n, p_note: note || null })
    setSaving(false)
    if (error) { toastError(error, error.message || 'Could not change the salary.'); return }
    toastSuccess(`Salary set to ${fmtINR(n)} from ${months.find(m => m.ym === month)?.label.replace(' (this month)', '')}.`)
    onSaved()
  }
  return (
    <div>
      <div className="rp-form">
        <FormField label="Monthly salary (₹)"><input style={fieldStyle} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value)} /></FormField>
        <FormField label="Starts from" help={lastPaidYm ? `Paid up to ${lastPaidYm}; earlier months can't change` : 'Earlier months keep the old salary'}>
          <select style={fieldStyle} value={month} onChange={e => setMonth(e.target.value)}>
            {months.map(m => <option key={m.ym} value={m.ym}>{m.label}</option>)}
          </select>
        </FormField>
        <FormField label="Note (optional)"><input style={fieldStyle} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Yearly raise" /></FormField>
      </div>
      <div style={{ fontSize: 13, color: 'var(--warning, #F59E0B)', marginTop: 12 }}>
        Months before the one you pick, and every paid month, keep their numbers.
      </div>
      <FormButtons saving={saving} onCancel={onCancel} onSave={save} label="Save salary" />
    </div>
  )
}

// Phase 779: score as % of target per month (BRAND_GUIDELINES.md section 15).
// Grey = normal, red = below 50%, yellow = current month; 100% and 75% reference lines.
function ScoreColumns({ history }) {
  const H = 150
  const y = p => H - Math.min(120, Math.max(0, p)) / 120 * H
  return (
    <div style={{ position: 'relative', paddingLeft: 40 }}>
      {[100, 75, 50].map(l => (
        <div key={l} style={{ position: 'absolute', left: 40, right: 0, top: y(l), borderTop: l === 75 ? '1px dashed rgba(203,213,225,.55)' : l === 100 ? '1px solid rgba(203,213,225,.55)' : '1px solid rgba(148,163,184,.14)' }}>
          <span style={{ position: 'absolute', left: -40, top: -8, fontSize: 12, color: 'var(--v2-ink-2, var(--text-muted))' }}>{l}%</span>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', height: H, borderBottom: '1px solid var(--v2-line, #475569)' }}>
        {history.map((m, i) => {
          const none = Number(m.working_days || 0) === 0
          const p = none ? 0 : Math.round(Number(m.avg_score_pct) || 0)
          const cur = i === history.length - 1
          const bg = none ? 'var(--v2-bg-2, #334155)' : cur ? 'var(--v2-yellow, #FFE600)' : p < 50 ? 'var(--danger, #EF4444)' : '#64748b'
          return (
            <div key={m.month_start || i} title={none ? `${m.month_label}: no working days` : `${m.month_label}: ${p}%`}
              style={{ flex: 1, height: none ? 6 : H - y(p), background: bg, borderRadius: '8px 8px 0 0', display: 'flex', justifyContent: 'center', paddingTop: 6,
                color: cur ? 'var(--accent-fg, #0f172a)' : '#f8fafc', fontFamily: 'var(--v2-display, var(--font-display))', fontSize: 13, fontWeight: 700,
                transformOrigin: 'bottom', animation: 'rpGrow 600ms cubic-bezier(.2,.8,.2,1) both', animationDelay: `${i * 50}ms` }}>
              {none ? '' : `${p}%`}
            </div>
          )
        })}
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
        {history.map((m, i) => (
          <div key={m.month_start || i} style={{ flex: 1, textAlign: 'center', fontSize: 12, color: i === history.length - 1 ? 'var(--v2-ink-0, var(--text))' : 'var(--v2-ink-2, var(--text-muted))', fontWeight: i === history.length - 1 ? 600 : 400 }}>
            {m.month_label}{i === history.length - 1 ? ' so far' : ''}
          </div>
        ))}
      </div>
    </div>
  )
}

// ─── Performance & pay (Phase 163, Issue 5) ────────────────────────
// Admin / HR read-only mirror of the rep's own My Performance numbers,
// by userId. Calls the SAME RPCs the rep's page uses — monthly_score
// (score %, base, variable) + compute_monthly_salary (net payable,
// incentive, TA/DA) — so every figure MATCHES the rep's view by
// construction. Both RPCs are SECURITY DEFINER gated on self-or-admin,
// so admin/HR can read any user; monthly_sales_data has an admin SELECT
// policy. Month anchored to IST (same fix as the rep cards, Issue 2).
// ─── KPI targets edit modal ────────────────────────────────────────
// Small in-line modal to flip the rep's daily_targets row. Admin /
// co_owner only. UPSERT pattern — creates if missing.
function EditTargetsModal({ userId, kind, current, fallbackMeetings, onClose, onSaved, inline = false }) {
  const isTC = kind === 'telecaller'
  const [minCalls, setMinCalls]               = useState(isTC ? (current?.min_calls || 50) : (current ? (current.min_calls ?? 0) : 0))
  const [minConnect, setMinConnect]           = useState(current?.min_connect_pct ?? 30)
  const [minQualWk, setMinQualWk]             = useState(current?.min_qualified_weekly ?? 5)
  const [minMeetings, setMinMeetings]         = useState(current?.min_meetings || fallbackMeetings || 5)
  const [saving, setSaving]                   = useState(false)

  async function handleSave() {
    // Phase 665 - validate BEFORE touching the database: whole numbers, 0 or more,
    // connect % at most 100, and the scored target at least 1 (0 or less would wreck the score).
    const whole = (v) => /^\d+$/.test(String(v).trim())
    const fields = isTC ? [minCalls, minConnect, minQualWk] : [minMeetings, minCalls]
    if (!fields.every(whole)) { toastError(new Error('Invalid number'), 'Use whole numbers, 0 or more.'); return }
    if (isTC && Number(minConnect) > 100) { toastError(new Error('Invalid number'), 'Connect % must be 100 or less.'); return }
    if (Number(isTC ? minCalls : minMeetings) < 1) { toastError(new Error('Invalid number'), isTC ? 'Calls per day must be at least 1.' : 'Meetings per day must be at least 1.'); return }
    setSaving(true)
    // Carry the other target columns over from the current row so a save here never
    // wipes quotes / follow-up targets set elsewhere.
    const { id: curId, created_at: _c, updated_at: _u, ...keep } = current || {}
    const today = istTodayISO()
    const payload = {
      ...keep,
      user_id:                userId,
      min_calls:              Number(minCalls),
      effective_from:         today,
      effective_to:           null,
    }
    if (isTC) {
      payload.min_connect_pct      = Number(minConnect)
      payload.min_qualified_weekly = Number(minQualWk)
    } else {
      payload.min_meetings         = Number(minMeetings)
    }
    let error
    if (curId && current.effective_from >= today) {
      // Row started today or later (same-day re-save, or a hire whose join date is ahead):
      // edit it in place - closing it with today's date would break its date window.
      const { effective_from: _f, ...changes } = payload
      ;({ error } = await supabase.from('daily_targets').update(changes).eq('id', curId))
    } else {
      // Close the prior open row (history kept), then add the new one. If the add fails,
      // re-open the old row so the person never ends up with no targets.
      const closeRes = await supabase.from('daily_targets')
        .update({ effective_to: today })
        .eq('user_id', userId)
        .is('effective_to', null)
      if (closeRes.error) { setSaving(false); toastError(closeRes.error, 'Could not save targets.'); return }
      ;({ error } = await supabase.from('daily_targets').insert([payload]))
      if (error && curId) {
        await supabase.from('daily_targets').update({ effective_to: null }).eq('id', curId)
      }
    }
    setSaving(false)
    if (error) {
      toastError(error, 'Could not save targets.')
      return
    }
    pushToast('Targets updated.', 'success')
    onSaved?.()
    onClose?.()
  }

  // Phase 780: inline = the same form inside the Daily targets card (no overlay)
  return (
    <div onClick={(e) => { if (!inline && e.target === e.currentTarget && !saving) onClose?.() }}
         style={inline ? undefined : {
           position: 'fixed', inset: 0, background: 'rgba(0,0,0,.5)',
           display: 'flex', alignItems: 'center', justifyContent: 'center',
           zIndex: 9000, padding: 16,
         }}>
      <div style={inline ? undefined : {
        background: 'var(--v2-bg-1, var(--surface))',
        border: '1px solid var(--v2-line, var(--border))',
        borderRadius: 14, padding: 20, width: '100%', maxWidth: 420,
      }}>
        {!inline && <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 14 }}>
          Edit daily targets
        </div>}
        {(isTC ? [
          ['Min calls / day (scored)', minCalls,   setMinCalls],
          ['Min connect %',            minConnect, setMinConnect],
          ['Min qualified / week',     minQualWk,  setMinQualWk],
        ] : [
          ['Min meetings / day (scored)', minMeetings, setMinMeetings],
          ['Calls / day (guide only, 0 = none)', minCalls, setMinCalls],
        ]).map(([label, value, setter]) => (
          <div key={label} style={{ marginBottom: 12 }}>
            <label style={{
              display: 'block', fontSize: 12, fontWeight: 600,
              color: 'var(--v2-ink-2, var(--text-muted))', marginBottom: 4,
              textTransform: 'uppercase', letterSpacing: '.08em',
            }}>{label}</label>
            <input
              type="number" inputMode="numeric" min="0"
              value={value}
              onChange={e => setter(e.target.value)}
              disabled={saving}
              style={{
                width: '100%',
                background: 'var(--v2-bg-2, var(--surface-2))',
                color: 'var(--v2-ink-0, var(--text))',
                border: '1px solid var(--v2-line, var(--border))',
                borderRadius: 10, padding: '10px 12px',
                fontSize: 14, fontFamily: 'inherit',
              }}
            />
          </div>
        ))}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
          <button onClick={onClose} disabled={saving}
                  style={{
                    padding: '10px 16px', borderRadius: 10,
                    background: 'transparent',
                    color: 'var(--v2-ink-1, var(--text-muted))',
                    border: '1px solid var(--v2-line, var(--border))',
                    cursor: 'pointer', fontFamily: 'inherit',
                  }}>
            Cancel
          </button>
          <button onClick={handleSave} disabled={saving}
                  style={{
                    padding: '10px 16px', borderRadius: 10,
                    background: 'var(--v2-yellow, #FFE600)',
                    color: 'var(--accent-fg, #0f172a)',
                    border: 'none', fontWeight: 700,
                    cursor: 'pointer', fontFamily: 'inherit',
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                  }}>
            {saving && <Loader2 size={14} className="spin" />}
            Save
          </button>
        </div>
      </div>
    </div>
  )
}

// ─── Main page ──────────────────────────────────────────────────────
// Offer & appointment: what the person signed for (same data as their /my-offer page).
// Phase 796 - one line in "Leave, claims and papers": the latest offer letter for this person.
function OfferLine({ userId }) {
  const [offer, setOffer] = useState(undefined)
  useEffect(() => {
    let live = true
    supabase.from('hr_offers').select('position, status, fixed_salary_monthly, joining_date')
      .eq('converted_user_id', userId).order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => { if (live) setOffer((data && data[0]) || null) })
    return () => { live = false }
  }, [userId])
  if (offer === undefined) return <b>…</b>
  if (!offer) return <b style={{ color: 'var(--v2-ink-2, var(--text-muted))', fontWeight: 500 }}>No offer letter on file</b>
  return <b>{[offer.position, offer.status, offer.fixed_salary_monthly ? fmtINR(offer.fixed_salary_monthly) + ' / month' : null].filter(Boolean).join(' · ')}</b>
}

export default function RepProfileV2() {
  const { userId } = useParams()
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const isAdmin = ['admin', 'co_owner'].includes(profile?.role)
  // Phase 87.5b — HR sign-off helpers. HR can accept but cannot
  // unaccept; admin / co_owner can do both. canViewPage gates the
  // entire route (Phase 90's original isAdmin-only gate widens to
  // admin / co_owner / hr to match the RequireHROrPrivileged route
  // guard added in App.jsx). Without this widening, HR would pass
  // the route guard but bounce off the in-page useEffect redirect.
  const isHR         = profile?.role === 'hr'
  const canViewPage  = isAdmin || isHR
  const canAccept    = isAdmin || isHR
  const canUnaccept  = isAdmin

  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState('')
  const [user, setUser]       = useState(null)
  const [targets, setTargets] = useState(null)
  const [kpi, setKpi]         = useState({
    callsToday: 0, callsWeek: 0, callsMonth: 0,
    meetingsToday: 0, meetingsMonth: 0,
    qualifiedToday: 0, qualifiedWeek: 0,
    leadsAssigned: 0, newLeadsMonth: 0,
    wonMonth: 0, pipelineMonth: 0,
  })
  const [salary, setSalary]       = useState(null)
  const [incentivePayouts, setIncentivePayouts] = useState([])
  const [salaryPayouts, setSalaryPayouts]       = useState([])
  const [taSummary, setTaSummary] = useState({ pending: 0, approvedMonth: 0 })
  const [leavesSummary, setLeavesSummary] = useState({ used: 0, paid: 0, unpaid: 0, pending: 0 })

  // Phase 87.5b — HR sign-off action busy flag.
  const [acceptBusy, setAcceptBusy] = useState(false)

  // Edit-modal toggles
  const [editProfileOpen, setEditProfileOpen]   = useState(false)
  const [editTargetsOpen, setEditTargetsOpen]   = useState(false)
  const [salaryPayoutOpen, setSalaryPayoutOpen] = useState(false)
  // Phase 777: sections grouped into tabs (Overview, Performance, Pay, Leave, Claims); ?tab= deep link
  const [params, setParams] = useSearchParams()
  // Phase 779: Overview extras (score history, pay setup, home area). Extra info only:
  // each read fails quietly and its card hides, the page never breaks on it.
  const [extras, setExtras] = useState({ history: [], sip: null, home: null, salaryHist: [] })
  const [editing, setEditing] = useState(null)   // Phase 780: 'profile' | 'targets' | 'salary'
  const [extrasKey, setExtrasKey] = useState(0)
  useEffect(() => {
    if (!userId || !canViewPage) return
    let off = false
    ;(async () => {
      const [hist, sip, ts, sh] = await Promise.all([
        isHR ? Promise.resolve({ data: [] }) : supabase.rpc('score_history', { p_user_id: userId, p_months_back: 6 }),
        supabase.from('staff_incentive_profiles')
          .select('join_date, monthly_salary, sales_multiplier, new_client_rate, renewal_rate, flat_bonus')
          .eq('user_id', userId).maybeSingle(),
        supabase.from('user_tracking_settings').select('home_city_id').eq('user_id', userId).maybeSingle(),
        isHR ? Promise.resolve({ data: [] }) : supabase.from('salary_history').select('monthly_salary, effective_from, note').eq('user_id', userId).order('effective_from', { ascending: false }),
      ])
      let home = null
      if (ts.data?.home_city_id) {   // two queries, not an embed (embeds can come back null under RLS)
        const { data: c } = await supabase.from('city_da_ceilings').select('city_name, radius_km').eq('id', ts.data.home_city_id).maybeSingle()
        if (c) home = c
      }
      if (!off) setExtras({ history: hist.data || [], sip: sip.data || null, home, salaryHist: sh.data || [] })
    })().catch(() => {})
    return () => { off = true }
  }, [userId, canViewPage, isHR, extrasKey])

  // Role gate
  useEffect(() => {
    // Phase 87.5b — widened from `!isAdmin` to `!canViewPage` so the
    // HR role can land here without the in-page useEffect bouncing
    // them to /dashboard.
    if (profile && !canViewPage) navigate('/dashboard', { replace: true })
  }, [profile, canViewPage, navigate])

  const monthYm = istCurrentMonthYM()
  const monthLabel = istCurrentMonthLabel()
  const todayYmd = istTodayISO()
  const weekStartYmd = istWeekStartISO()
  const monthStartYmd = `${monthYm}-01`

  // ─── Load everything ─────────────────────────────────────────────
  // Phase 87.5b — HR sign-off actions. Both RPCs check role at DB
  // level (SECURITY DEFINER + get_my_role() gate). Client gate is
  // UX-only; the RPC is the enforcement boundary.
  async function handleAccept() {
    if (!user?.id) return
    if (!canAccept) return
    const ok = await confirmDialog({
      title: 'Accept this rep’s profile?',
      message: `Mark ${user.name || 'this rep'} as HR-accepted. This is a one-time sign-off; admin can reverse it later if needed.`,
      confirmLabel: 'Accept',
      cancelLabel: 'Cancel',
    })
    if (!ok) return
    setAcceptBusy(true)
    const { error: rpcErr } = await supabase.rpc('accept_user_profile', {
      p_user_id: user.id,
      p_note: null,
    })
    setAcceptBusy(false)
    if (rpcErr) {
      toastError(rpcErr, 'Could not accept profile.')
      return
    }
    toastSuccess('Profile accepted.')
    loadAll()
  }

  async function handleUnaccept() {
    if (!user?.id) return
    if (!canUnaccept) return
    const ok = await confirmDialog({
      title: 'Reverse HR acceptance?',
      message: `Clear the HR-accepted sign-off for ${user.name || 'this rep'}. Use this if it was marked accepted by mistake.`,
      confirmLabel: 'Reverse',
      cancelLabel: 'Cancel',
      danger: true,
    })
    if (!ok) return
    setAcceptBusy(true)
    const { error: rpcErr } = await supabase.rpc('unaccept_user_profile', {
      p_user_id: user.id,
    })
    setAcceptBusy(false)
    if (rpcErr) {
      toastError(rpcErr, 'Could not reverse acceptance.')
      return
    }
    toastSuccess('Acceptance reversed.')
    loadAll()
  }

  async function loadAll() {
    // Phase 87.5b — widened from `!isAdmin` to `!canViewPage` so HR
    // gets the data fetch instead of an early return.
    if (!userId || !canViewPage) return
    setLoading(true)
    setError('')
    try {
      const dayStart   = dayStartIso(todayYmd)
      const dayEnd     = dayEndIso(todayYmd)
      const weekStart  = dayStartIso(weekStartYmd)
      const monthStart = dayStartIso(monthStartYmd)

      const [
        userRes, targetsRes,
        callsTodayRes, callsWeekRes, callsMonthRes,
        actMonthRes, leadsAssignedRes, leadsCreatedMonthRes,
        quotesWonRes, incentivePayoutsRes, salaryPayoutsRes,
        taPendingRes, taApprovedMonthRes, leavesAllRes,
      ] = await Promise.all([
        // Phase 90 hotfix — drop phone + join_date from users select.
        // Schema: users has no phone column (clients table has phone).
        // join_date lives on staff_incentive_profiles, not users.
        // Pulling those threw "column users.phone does not exist".
        // Phase 87.5b — extend with hr_accepted_at, hr_accepted_by,
        // hr_acceptance_note + joined acceptor name for the HR
        // sign-off section.
        supabase.from('users')
          .select('id, name, email, role, team_role, daily_targets, manager_id, segment_access, city, designation, is_active, profile_image_url, allow_ta, allow_da, allow_hotel, allow_other, manager:manager_id(id, name), hr_accepted_at, hr_accepted_by, hr_acceptance_note, hr_accepter:hr_accepted_by(id, name)')
          .eq('id', userId)
          .maybeSingle(),
        supabase.from('daily_targets')
          .select('*')
          .eq('user_id', userId)
          .is('effective_to', null)
          .maybeSingle(),
        // Phase 93.24 — all 3 buckets filter to lead-tied calls only.
        // Calls today (>=10s qualified, lead-tied)
        supabase.from('call_logs').select('id, outcome, duration_seconds', { count: 'exact' })
          .eq('user_id', userId).gte('call_at', dayStart).lte('call_at', dayEnd)
          .gte('duration_seconds', 10)
          .not('lead_id', 'is', null),
        // Calls this week (>=10s, lead-tied)
        supabase.from('call_logs').select('id', { count: 'exact', head: true })
          .eq('user_id', userId).gte('call_at', weekStart)
          .gte('duration_seconds', 10)
          .not('lead_id', 'is', null),
        // Calls this month (>=10s, lead-tied)
        supabase.from('call_logs').select('id', { count: 'exact', head: true })
          .eq('user_id', userId).gte('call_at', monthStart)
          .gte('duration_seconds', 10)
          .not('lead_id', 'is', null),
        // Activities this month (meetings + site_visit + qualifications).
        // id + notes + lead_id needed for the §33 done-meeting contract
        // (exclusions + unique-lead-per-day dedup) applied below.
        fetchAllPages((f, t) => supabase.from('lead_activities')   // Phase 647 - a telecaller passes 1,800 a month
          .select('id, activity_type, created_at, notes, lead_id')
          .eq('created_by', userId)
          .gte('created_at', monthStart)
          .order('id')
          .range(f, t)),
        // Leads currently assigned (active stages)
        supabase.from('leads').select('id', { count: 'exact', head: true })
          .or(`assigned_to.eq.${userId},telecaller_id.eq.${userId}`)
          .not('stage', 'in', '(Won,Lost)'),
        // New leads created this month
        supabase.from('leads').select('id', { count: 'exact', head: true })
          .eq('created_by', userId)
          .gte('created_at', monthStart),
        // Quotes won this month (use updated_at as proxy per CLAUDE.md §33)
        supabase.from('quotes')
          .select('total_amount, status, updated_at, created_by')
          .eq('status', 'won')
          .eq('created_by', userId)
          .gte('updated_at', monthStart),
        // Incentive payouts (last 12). Phase 90 hotfix — column is
        // `staff_id` not `user_id` (legacy migration name).
        supabase.from('incentive_payouts')
          .select('id, month_year, amount_paid, paid_date, note')
          .eq('staff_id', userId)
          .order('paid_date', { ascending: false })
          .limit(12),
        // Salary payouts (last 12)
        supabase.from('salary_payouts')
          .select('id, month_year, amount_paid, is_full_payment, paid_date, note')
          .eq('user_id', userId)
          .order('paid_date', { ascending: false })
          .limit(12),
        // TA pending count
        supabase.from('ta_da_requests').select('id', { count: 'exact', head: true })
          .eq('user_id', userId).eq('status', 'pending'),
        // TA approved this month. Phase 90 hotfix — column is
        // `claim_amount`, not `approved_amount`. Once approved, the
        // claim_amount is what gets paid out (admin can edit it
        // before approving, see TaPayoutsAdminV2 flow).
        supabase.from('ta_da_requests')
          .select('claim_amount, claim_date')
          .eq('user_id', userId).eq('status', 'approved')
          .gte('claim_date', monthStartYmd),
        // Leaves this calendar year. Phase 90 hotfix — leaves table
        // has `leave_date` (one row per day), not `from_date`/`days`.
        // Phase 36.10 added `is_paid_request` + `is_half_day`. Use
        // row count for total days; half-day counts as 0.5.
        supabase.from('leaves')
          .select('id, status, leave_type, is_paid_request, is_half_day, leave_date')
          .eq('user_id', userId)
          .gte('leave_date', `${monthYm.slice(0, 4)}-01-01`),
      ])

      if (userRes.error) throw userRes.error
      if (!userRes.data) throw new Error('User not found')
      setUser(userRes.data)
      setTargets(targetsRes?.data || null)

      const meetingsToday = (callsTodayRes.data || [])
        .filter(() => false).length  // placeholder — meetings counted separately
      void meetingsToday  // unused; computed via lead_activities below

      setKpi(prev => ({ ...prev,
        callsToday:    callsTodayRes.count ?? 0,
        callsWeek:     callsWeekRes.count  ?? 0,
        callsMonth:    callsMonthRes.count ?? 0,
        leadsAssigned: leadsAssignedRes.count ?? 0,
        newLeadsMonth: leadsCreatedMonthRes.count ?? 0,
        wonMonth:      (quotesWonRes.data || []).length,
        pipelineMonth: (quotesWonRes.data || []).reduce((s, q) => s + safeNum(q.total_amount), 0),
      }))

      // Activities — derive meetings via the §33 done-meeting contract
      // (same as the dashboard/counter/report): meeting+site_visit MINUS
      // scheduled-future + auto-check-in rows, deduped to ONE per lead
      // per IST day (walk-ins without a lead each count once via id).
      // This tile sits next to payout history — it must not inflate.
      const acts = actMonthRes.data || []
      const isDoneMeeting = (a) =>
        (a.activity_type === 'meeting' || a.activity_type === 'site_visit')
        && !(a.notes || '').startsWith('Meeting scheduled')
        && !(a.notes || '').startsWith("I'm here · auto-check-in")
        && !(a.notes || '').startsWith('Over monthly limit')   // Phase 633
      const istDayOf = (iso) => {
        try { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso)) }
        catch { return String(iso).slice(0, 10) }
      }
      const uniqueDoneMeetings = (rows) => {
        const seen = new Set()
        rows.filter(isDoneMeeting).forEach((a) => seen.add(`${istDayOf(a.created_at)}|${a.lead_id || a.id}`))
        return seen.size
      }
      const meetingsMonth = uniqueDoneMeetings(acts)
      const meetingsTodayCount = uniqueDoneMeetings(
        acts.filter(a => a.created_at >= dayStart && a.created_at <= dayEnd)
      )
      setKpi(prev => ({ ...prev,
        meetingsToday: meetingsTodayCount,
        meetingsMonth,
      }))

      // Incentive + salary payouts
      setIncentivePayouts(incentivePayoutsRes.data || [])
      setSalaryPayouts(salaryPayoutsRes.data || [])

      // TA summary
      const taApproved = (taApprovedMonthRes.data || [])
        .reduce((s, r) => s + safeNum(r.claim_amount), 0)
      setTaSummary({
        pending: taPendingRes.count ?? 0,
        approvedMonth: taApproved,
        days: 0,
      })
      // Phase 803.1 - travel days waiting for a check count as waiting too (Approvals list shows them);
      // same window as utils/peopleWaiting. Separate small read so the main batch is untouched.
      supabase.from('daily_ta').select('id', { count: 'exact', head: true })
        .eq('user_id', userId).eq('status', 'pending').gt('total_amount', 0).gte('ta_date', prevMonthStart())
        .then(({ count }) => setTaSummary(p => ({ ...p, days: count || 0 })))

      // Leaves summary. Each row = one day (or half-day). Sum days
      // with the half-day discount applied.
      function dayValue(row) {
        return row.is_half_day ? 0.5 : 1
      }
      const leaves = leavesAllRes.data || []
      const usedDays = leaves
        .filter(l => l.status === 'approved')
        .reduce((s, r) => s + dayValue(r), 0)
      const paidDays = leaves
        .filter(l => l.status === 'approved' && l.is_paid_request)
        .reduce((s, r) => s + dayValue(r), 0)
      const unpaidDays = usedDays - paidDays
      const pendingLeaves = leaves.filter(l => l.status === 'pending').length
      setLeavesSummary({
        used: usedDays, paid: paidDays, unpaid: unpaidDays, pending: pendingLeaves,
      })

      // Salary forecast via RPC. Phase 36.10 signature:
      // compute_monthly_salary(p_user_id uuid, p_year int, p_month int).
      const [yStr, mStr] = monthYm.split('-')
      const { data: salaryRes, error: salaryErr } = await supabase.rpc('compute_monthly_salary', {
        p_user_id: userId,
        p_year:    Number(yStr),
        p_month:   Number(mStr),
      })
      if (salaryErr) console.warn('[RepProfileV2] salary RPC:', salaryErr.message)
      // Phase 163 — compute_monthly_salary returns snake_case keys, but the
      // Salary-section tiles below read camelCase (netPayable / taTotal /
      // deductions). Without these aliases Net payable / TA-DA / Deductions
      // silently render ₹0 / — (pre-existing bug; base + incentive happened to
      // match). Alias them; keep base/variable/incentive as-is.
      setSalary(salaryRes ? {
        ...salaryRes,
        netPayable: safeNum(salaryRes.net_payable),
        taTotal:    safeNum(salaryRes.ta_da),
        deductions: safeNum(salaryRes.unpaid_deduction),
      } : null)
    } catch (e) {
      console.error('[RepProfileV2] load failed:', e)
      setError(e?.message || 'Could not load profile.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadAll()
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // Phase 87.5b — deps updated from `isAdmin` to `canViewPage` so
    // the effect re-runs when an HR session hydrates.
  }, [userId, canViewPage])

  // Derived month-paid totals from payout history

  // Phase 87.5b — widened from `!isAdmin` to `!canViewPage` so HR
  // doesn't get a blank null render.
  if (!canViewPage) return null

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-muted)' }}>
        <Loader2 size={20} className="spin" />
        <div style={{ marginTop: 10 }}>Loading rep profile…</div>
      </div>
    )
  }

  if (error || !user) {
    return (
      <div style={{ padding: 40, color: 'var(--danger)' }}>
        <AlertCircle size={20} />
        <div style={{ marginTop: 10 }}>{error || 'Profile not found.'}</div>
        <button onClick={() => navigate(-1)} style={{
          marginTop: 12, padding: '8px 14px', borderRadius: 10,
          background: 'transparent', border: '1px solid var(--border)',
          color: 'var(--text)', cursor: 'pointer',
        }}>
          ← Back
        </button>
      </div>
    )
  }

  const tKind            = targetKind(user)
  const callsTargetDay   = targets?.min_calls            || (user.role === 'telecaller' ? 50 : 20)
  const qualTargetWeek   = targets?.min_qualified_weekly ?? 5
  const meetingsTarget   = user.role === 'telecaller' ? 0 : (targets?.min_meetings || Number(user.daily_targets?.meetings) || 5)
  const isSalesLike      = !WORK_ONLY_ROLES.includes(user.role) && user.role !== 'agency'
  const ROLE_LABEL = { sales: 'Sales', telecaller: 'Telecaller', agency: 'Agency', admin: 'Admin', co_owner: 'Co-owner', hr: 'HR', accounts: 'Accounts', staff: 'Office staff', office_staff: 'Office staff', operation_executive: 'Operations', operation_head: 'Operations head' }
  const roleLabel  = ROLE_LABEL[user.role] || user.role
  const worksOn    = user.segment_access === 'PRIVATE' ? 'Private quotes' : user.segment_access === 'GOVERNMENT' ? 'Government work' : 'All work'
  const joined     = extras.sip?.join_date ? new Date(extras.sip.join_date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null
  const homeArea   = extras.home ? `${extras.home.city_name}${extras.home.radius_km ? ` · ${extras.home.radius_km} km` : ''}` : (user.city || null)
  const scoreNow   = extras.history.length ? extras.history[extras.history.length - 1] : null
  const scorePct   = scoreNow && Number(scoreNow.working_days || 0) > 0 ? Math.round(Number(scoreNow.avg_score_pct) || 0) : null
  const salaryNum  = safeNum(extras.sip?.monthly_salary)
  const lastPaidYm = salaryPayouts.reduce((mx, p) => (p.month_year > mx ? p.month_year : mx), '') || null
  const nowYmStr   = istCurrentMonthYM()
  const salaryTimeline = extras.salaryHist.map(h => {
    const ym = String(h.effective_from).slice(0, 7)
    const lbl = h.effective_from <= '2000-01-01' ? 'Before' : new Date(h.effective_from + 'T00:00:00').toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })
    return { ...h, label: ym > nowYmStr ? `From ${lbl} (upcoming)` : (h.effective_from <= '2000-01-01' ? 'Earlier salary' : `From ${lbl}`) }
  })
  const profileTabs = [
    { k: 'overview', label: 'Overview' },
    ...(!isHR && isSalesLike ? [{ k: 'performance', label: 'Performance' }] : []),
    ...(!isHR ? [{ k: 'pay', label: 'Pay' }] : []),
    { k: 'leave', label: 'Leave', count: leavesSummary.pending },
    { k: 'claims', label: 'Claims', count: taSummary.pending },
  ]
  const tab = profileTabs.some(t => t.k === params.get('tab')) ? params.get('tab') : 'overview'
  const btnSmall = {
    background: 'transparent', border: '1px solid var(--v2-line, var(--border))', color: 'var(--v2-ink-0, var(--text))',
    borderRadius: 10, padding: '0 12px', minHeight: 36, cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
    gap: 6, fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
  }
  const btnGhost = {
    background: 'transparent', border: '1px solid var(--v2-line, var(--border))', color: 'var(--v2-ink-0, var(--text))',
    borderRadius: 10, padding: '0 14px', minHeight: 44, cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
    gap: 8, fontFamily: 'inherit', fontSize: 14, fontWeight: 600, textDecoration: 'none',
  }

  return (
    <div className="v2d-rep-profile" style={{ maxWidth: 1100, margin: '0 auto' }}>
      <style>{`
        .rp-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(440px,100%),1fr));gap:0 16px;align-items:start}
        .rp-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 18px}
        .rp-kv div{display:flex;flex-direction:column;min-width:0}
        .rp-kv span{font-size:12px;color:var(--v2-ink-2,var(--text-muted))}
        .rp-kv b{font-weight:500;font-size:14px;overflow-wrap:anywhere}
        .rp-kv b.n{font-family:var(--v2-display,var(--font-display));font-weight:600}
        .rp-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:14px 16px}
        @keyframes rpGrow{from{transform:scaleY(0)}to{transform:none}}
        @media (prefers-reduced-motion:reduce){.v2d-rep-profile *{animation:none!important}}
      `}</style>

      {/* ─── Header (Phase 777, BRAND_GUIDELINES.md) ─────────────── */}
      <Link to={isHR ? '/team' : '/people'} style={{ color: 'var(--text-muted)', fontSize: 13, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
        <ArrowLeft size={14} strokeWidth={1.6} /> {isHR ? 'Team' : 'People'}
      </Link>
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
        {user.profile_image_url
          ? <img src={user.profile_image_url} alt="" style={{ width: 56, height: 56, borderRadius: '50%', objectFit: 'cover' }} />
          : <span style={{ width: 56, height: 56, borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'var(--v2-yellow-soft, rgba(255,230,0,.14))', color: 'var(--v2-yellow, #FFE600)', fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: 20 }}>{(user.name || '?').slice(0, 2).toUpperCase()}</span>}
        <div style={{ flex: '1 1 240px', minWidth: 0 }}>
          <h1 className="v2d-page-title" style={{ margin: 0 }}>{user.name || '—'}</h1>
          <div className="v2d-page-sub">{[
            user.designation || roleLabel,
            user.team_role === 'sales_manager' ? 'Sales head' : null,
            user.manager?.name ? `reports to ${user.manager.name}` : null,
            homeArea,
            joined ? `joined ${joined}` : null,
          ].filter(Boolean).join(' · ')}</div>
        </div>
        <span style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, fontSize: 12, fontWeight: 600,
          background: user.is_active ? 'var(--success-soft, rgba(16,185,129,.12))' : 'var(--danger-soft, rgba(239,68,68,.12))',
          color: user.is_active ? 'var(--success, #10B981)' : 'var(--danger, #EF4444)',
        }}><Shield size={14} strokeWidth={1.6} /> {user.is_active ? 'Active' : 'Inactive'}</span>
        <Link to={`/admin/gps/${user.id}`} style={btnGhost}><MapPin size={16} strokeWidth={1.6} /> Today's route</Link>
        {!isHR &&   /* Phase 674: HR cannot save staff records (admin edits them) */
          <button onClick={() => setEditProfileOpen(true)} style={btnGhost}><Edit3 size={16} strokeWidth={1.6} /> Edit profile</button>}
      </div>

      {isHR ? (
        <V2Hero eyebrow="Leave this year" value={`${leavesSummary.used} days`} label={`${leavesSummary.paid} paid · ${leavesSummary.unpaid} unpaid`} accent
          footerStats={[{ label: 'leave waiting', value: String(leavesSummary.pending) }, { label: 'waiting for approval', value: String(taSummary.pending + (taSummary.days || 0)) }]} />
      ) : (
        isSalesLike && tKind !== 'none' ? (
          <V2Hero eyebrow={`Score · ${monthLabel}`} value={scorePct == null ? '—' : `${scorePct}%`}
            label={scoreNow ? `${scoreNow.working_days || 0} working days counted · full variable pay from 75%` : 'Score this month'} accent
            percent={scorePct ?? undefined}
            footerStats={[
              { label: tKind === 'telecaller' ? 'calls this month' : 'meetings this month', value: tKind === 'telecaller' ? String(kpi.callsMonth) : String(kpi.meetingsMonth) },
              { label: 'won this month', value: fmtINR(kpi.pipelineMonth) },
              { label: 'net pay so far', value: salary ? fmtINR(salary.netPayable) : '—' },
              { label: 'waiting for approval', value: String(taSummary.pending + (taSummary.days || 0)) },
            ]} />
        ) : (
          <V2Hero eyebrow={`Net pay · ${monthLabel} so far`} value={salary ? fmtINR(salary.netPayable) : '—'} label="If the month ended today" accent
            footerStats={[{ label: 'waiting for approval', value: String(taSummary.pending + (taSummary.days || 0)) }, { label: 'leave this year', value: `${leavesSummary.used} days` }]} />
        )
      )}

      <div role="tablist" style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--v2-line, #334155)', margin: '14px 0 18px', overflowX: 'auto' }}>
        {profileTabs.map(t => {
          const on = t.k === tab
          return (
            <button key={t.k} role="tab" aria-selected={on} onClick={() => setParams({ tab: t.k }, { replace: true })}
              onMouseEnter={e => { if (!on) e.currentTarget.style.color = 'var(--v2-ink-0, #f1f5f9)' }}
              onMouseLeave={e => { if (!on) e.currentTarget.style.color = 'var(--v2-ink-2, #94a3b8)' }}
              style={{
                background: 'transparent', border: 'none', padding: '12px 16px', minHeight: 44, fontSize: 14, fontWeight: 600,
                fontFamily: 'inherit', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: 8,
                color: on ? 'var(--v2-ink-0, #f1f5f9)' : 'var(--v2-ink-2, #94a3b8)',
                borderBottom: `2px solid ${on ? 'var(--v2-yellow, #FFE600)' : 'transparent'}`, transition: 'color 120ms ease',
              }}>
              {t.label}
              {t.count > 0 && <span style={{ fontFamily: 'var(--font-display)', fontSize: 12, padding: '1px 8px', borderRadius: 999, background: 'var(--danger-soft, rgba(239,68,68,.14))', color: 'var(--danger, #EF4444)' }}>{t.count}</span>}
            </button>
          )
        })}
      </div>

      {/* Phase 796 - design: 4 tiles + daily log (replaces the old score / pay / KPI cards) */}
      {tab === 'performance' && !isHR && user.role !== 'agency' && !WORK_ONLY_ROLES.includes(user.role) && <PersonPerformance user={user} />}

      {tab === 'overview' && (<div className="rp-grid">
      <SectionCard title="Profile"
        action={!isHR && <button onClick={() => setEditing(editing === 'profile' ? null : 'profile')} style={btnSmall}>{editing === 'profile' ? 'Cancel' : <><Edit3 size={14} strokeWidth={1.6} /> Edit</>}</button>}>
        {editing === 'profile' ? (
          <ProfileInlineForm user={user} onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); loadAll() }}
            onMore={() => { setEditing(null); setEditProfileOpen(true) }} />
        ) : (
        <div className="rp-kv">
          {[
            ['Email', user.email || '—'],
            ['Login role', roleLabel],
            ['Designation', user.designation || '—'],
            ['Reports to', user.manager?.name || '—'],
            ['Works on', worksOn],
            ['Home area', homeArea || '—'],
            ['Joined', joined || '—'],
            ['Status', user.is_active ? 'Active' : 'Left the company'],
          ].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}
        </div>
        )}
      </SectionCard>
      {canViewPage && (
        <TadaSwitchCard user={user} canEdit={isAdmin || (isHR && !['admin', 'co_owner'].includes(user.role))} onSaved={loadAll} />
      )}
      {canViewPage && user.role === 'sales' && user.is_active !== false && (
        <SalesHeadCard user={user} canEdit={isAdmin || isHR} onSaved={loadAll} />
      )}
      {user.role === 'staff' && <WorkProfileV2 embedded userId={user.id} />}
      {/* Sales KPI sections do not apply to Work staff / ops / HR / accounts */}
      {!WORK_ONLY_ROLES.includes(user.role) && (<>
      {/* ─── 2. KPI targets ────────────────────────────────────────── */}
      <SectionCard
        title="Daily targets"
        sub={targets?.effective_from
          ? `Effective from ${new Date(targets.effective_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
          : "Using the standard targets. Tap Edit targets to set this person's own."}
        action={(tKind === 'sales' || tKind === 'telecaller') &&
          <button onClick={() => setEditing(editing === 'targets' ? null : 'targets')} style={{
            background: 'transparent', border: '1px solid var(--v2-line, var(--border))',
            color: 'var(--v2-ink-1, var(--text))', borderRadius: 10,
            padding: '8px 12px', cursor: 'pointer', display: 'inline-flex',
            alignItems: 'center', gap: 6, fontFamily: 'inherit', fontSize: 13,
          }}>
            {editing === 'targets' ? 'Cancel' : <><Settings size={13} /> Edit targets</>}
          </button>
        }
      >
        {editing === 'targets' ? (
          <EditTargetsModal inline userId={user.id} kind={tKind} fallbackMeetings={Number(user.daily_targets?.meetings) || 5}
            current={targets} onClose={() => setEditing(null)} onSaved={loadAll} />
        ) : (<>
        <div style={{
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
          gap: 12,
        }}>
          {tKind === 'telecaller' && (<>
            <Tile label="Min calls / day (scored)" value={callsTargetDay} />
            <Tile label="Min connect %"        value={`${targets?.min_connect_pct ?? 30}%`} />
            <Tile label="Min qualified / week" value={qualTargetWeek} />
          </>)}
          {tKind === 'sales' && (<>
            <Tile label="Min meetings / day (scored)" value={meetingsTarget} />
            <Tile label="Calls / day (guide only)" value={targets?.min_calls || '—'} />
          </>)}
          {tKind === 'team' && <Tile label="Score" value="Team average" sub="No personal target" />}
          {tKind === 'none' && <Tile label="Score" value="Not scored" sub="No daily target for this role" />}
        </div>
        {(tKind === 'sales' || tKind === 'telecaller') && (
          <div style={{ fontSize: 13, color: 'var(--v2-ink-2, var(--text-muted))', marginTop: 12 }}>
            Score = {tKind === 'telecaller' ? 'calls' : 'meetings'} done ÷ the daily target, averaged over working days. Sundays, holidays and approved leave are skipped.
          </div>
        )}
        </>)}
      </SectionCard>

      {!isHR && extras.history.length > 0 && (
        <SectionCard title="Score, last 6 months" sub="% of target · full variable pay from 75%">
          <ScoreColumns history={extras.history} />
        </SectionCard>
      )}

      {!isHR && extras.sip && user.role !== 'agency' && (
        <SectionCard title="Pay setup" sub="Incentive rates are changed in People → Settings → Incentives"
          action={profile?.role === 'admin' && <button onClick={() => setEditing(editing === 'salary' ? null : 'salary')} style={btnSmall}>{editing === 'salary' ? 'Cancel' : <><Edit3 size={14} strokeWidth={1.6} /> Change salary</>}</button>}>
          {editing === 'salary' ? (
            <SalaryInlineForm userId={user.id} current={salaryNum} lastPaidYm={lastPaidYm}
              onCancel={() => setEditing(null)} onSaved={() => { setEditing(null); setExtrasKey(k => k + 1); loadAll() }} />
          ) : (<>
          <div className="rp-kv">
            {[
              ['Monthly salary', fmtINR(salaryNum)],
              ['Split', '70% base · 30% variable'],
              ...(isSalesLike ? [
                ['Sales target', `${fmtINR(salaryNum * safeNum(extras.sip.sales_multiplier, 5))} (${safeNum(extras.sip.sales_multiplier, 5)} × salary)`],
                ['Incentive starts after', `${fmtINR(salaryNum * 2)} (2 × salary)`],
                ['Incentive rates', `${Math.round(safeNum(extras.sip.new_client_rate, 0.05) * 100)}% new · ${Math.round(safeNum(extras.sip.renewal_rate, 0.02) * 100)}% renewal`],
                ['Bonus above target', fmtINR(safeNum(extras.sip.flat_bonus, 10000))],
              ] : []),
              ['Leave cut per day', `${fmtINR(Math.round(salaryNum / safeNum(salary?.unpaid_divisor, 30)))} (salary ÷ ${safeNum(salary?.unpaid_divisor, 30)})`],
            ].map(([k, v]) => <div key={k}><span>{k}</span><b className="n">{v}</b></div>)}
          </div>
          {salaryTimeline.length > 0 && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--v2-line, var(--border))', paddingTop: 10 }}>
              <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--v2-ink-2, var(--text-muted))', marginBottom: 4 }}>Salary history</div>
              {salaryTimeline.map(h => (
                <div key={h.effective_from} style={{ display: 'flex', justifyContent: 'space-between', gap: 10, padding: '6px 0', fontSize: 14 }}>
                  <span>{h.label}{h.note && h.note !== 'Salary before history started' ? <span style={{ color: 'var(--v2-ink-2, var(--text-muted))' }}> · {h.note}</span> : null}</span>
                  <b style={{ fontFamily: 'var(--v2-display, var(--font-display))' }}>{fmtINR(h.monthly_salary)}</b>
                </div>
              ))}
            </div>
          )}
          </>)}
        </SectionCard>
      )}

      </>)}
      {isSalesLike && !isHR && <PhoneTrackingCard userId={user.id} />}
      {/* Phase 796 - design: one card for leave, claims, offer letter and HR sign-off */}
      <SectionCard title="Leave, claims and papers"
        action={
          user.hr_accepted_at
            ? (canUnaccept ? (
                <button
                  onClick={handleUnaccept}
                  disabled={acceptBusy}
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--danger, #EF4444)',
                    color: 'var(--danger, #EF4444)',
                    borderRadius: 10,
                    padding: '8px 12px', cursor: acceptBusy ? 'wait' : 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    fontFamily: 'inherit', fontSize: 13,
                  }}
                >
                  {acceptBusy && <Loader2 size={13} className="spin" />}
                  Reverse acceptance
                </button>
              ) : null)
            : (canAccept ? (
                <button
                  onClick={handleAccept}
                  disabled={acceptBusy}
                  style={{
                    background: 'var(--v2-yellow, #FFE600)',
                    border: '1px solid var(--v2-yellow, #FFE600)',
                    color: 'var(--accent-fg, #0f172a)',
                    borderRadius: 10,
                    padding: '8px 14px', cursor: acceptBusy ? 'wait' : 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: 6,
                    fontFamily: 'inherit', fontSize: 13, fontWeight: 600,
                  }}
                >
                  {acceptBusy ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} strokeWidth={1.8} />}
                  Accept profile
                </button>
              ) : null)
        }
      >
        <div className="rp-kv">
          {[
            ['Leave this year (Apr–Mar)', `${leavesSummary.used} days · ${leavesSummary.pending} waiting`],
            ['Claims this month', `${fmtINR(taSummary.approvedMonth)} approved · ${taSummary.pending} waiting`],
          ].map(([k, v]) => <div key={k}><span>{k}</span><b className="n">{v}</b></div>)}
          <div><span>Offer letter</span><OfferLine userId={user.id} /></div>
          <div><span>HR sign-off</span><b style={{ color: user.hr_accepted_at ? 'var(--success, #10B981)' : 'var(--warning, #F59E0B)' }}>
            {user.hr_accepted_at
              ? `${user.hr_accepter?.name || 'HR'} · ${new Date(user.hr_accepted_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })}`
              : 'Waiting for HR'}
          </b></div>
        </div>
        {user.hr_acceptance_note && (
          <div style={{
            marginTop: 10,
            padding: '10px 12px',
            borderRadius: 10,
            background: 'var(--v2-bg-2, var(--surface-2))',
            border: '1px solid var(--v2-line, var(--border))',
            fontSize: 12.5, lineHeight: 1.5,
            color: 'var(--v2-ink-1, var(--text))',
            whiteSpace: 'pre-wrap',
          }}>
            <span style={{ color: 'var(--v2-ink-2, var(--text-muted))', fontSize: 12, letterSpacing: '.08em', textTransform: 'uppercase', display: 'block', marginBottom: 4, fontWeight: 600 }}>
              HR note
            </span>
            {user.hr_acceptance_note}
          </div>
        )}
      </SectionCard>
      </div>)}

      {/* Phase 796 - design: salary card + this month + month by month (same numbers as Monthly pay) */}
      {tab === 'pay' && !isHR && user.role !== 'agency' && (
        <PersonPay user={user} onPay={() => setSalaryPayoutOpen(true)}
          onChangeSalary={profile?.role === 'admin' ? () => { setParams({ tab: 'overview' }, { replace: true }); setEditing('salary') } : null} />
      )}

      {tab === 'claims' && <PersonClaims user={user} />}

      {tab === 'leave' && <PersonLeave user={user} salary={isHR ? 0 : salaryNum} divisor={safeNum(salary?.unpaid_divisor, 30)} />}

      {/* ─── Edit modals ──────────────────────────────────────────── */}
      {editProfileOpen && (
        <TeamMemberModal
          mode="edit"
          member={user}
          onClose={() => setEditProfileOpen(false)}
          onSuccess={() => { setEditProfileOpen(false); loadAll() }}
        />
      )}
      {editTargetsOpen && (
        <EditTargetsModal
          userId={user.id}
          kind={targetKind(user)}
          fallbackMeetings={Number(user.daily_targets?.meetings) || 5}
          current={targets}
          onClose={() => setEditTargetsOpen(false)}
          onSaved={loadAll}
        />
      )}
      {salaryPayoutOpen && (
        <SalaryPayoutModal
          staff={{ user_id: user.id, name: user.name }}
          monthYear={monthYm}
          computed={safeNum(salary?.netPayable)}
          onClose={() => setSalaryPayoutOpen(false)}
          onSaved={loadAll}
        />
      )}
    </div>
  )
}
