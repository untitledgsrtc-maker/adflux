// =============================================================================
// FinanceV2 — Finance / P&L module (spec: docs/FINANCE_MODULE_SPEC.md, CLAUDE.md §155)
// Matches _design_reference/finance_module_mockup.html. Tabs: Owner P&L · Accounts
// Home · Tasks · Import · Register. admin + accounts + co_owner(Vishal govt-scoped).
// P&L + Home totals come from server RPCs (§66); Register pages raw rows via .range().
// =============================================================================
import { useState, useEffect, useMemo, useCallback, useRef, Fragment } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  LayoutDashboard, ListChecks, Upload, TrendingUp, TrendingDown, BarChart3,
  AlertTriangle, Loader2, Search, IndianRupee, Home, CheckSquare, Clock,
  RefreshCw, Wallet, PiggyBank, Boxes, ArrowLeftRight, Trash2, CheckCircle2, Plus, X,
} from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'
import DateRangeFilter, { presetToRange } from '../../components/v2/DateRangeFilter'
import SegmentToggle, { segmentKeyToValue } from '../../components/v2/SegmentToggle'
import FinanceRevSplit from './FinanceRevSplit'

/* ── helpers ── */
function fmtINR(n) {
  if (n == null || isNaN(n)) return '—'
  const v = Math.round(Number(n))
  return (v < 0 ? '−₹' : '₹') + new Intl.NumberFormat('en-IN').format(Math.abs(v))
}
function fmtDate(s) { if (!s) return '—'; const [y, m, d] = String(s).split('-'); return d ? `${d}/${m}/${y}` : s }
function fmtL(n) { // compact ₹..L / ₹..Cr
  const v = Math.abs(Number(n) || 0)
  const s = v >= 1e7 ? `₹${(v / 1e7).toFixed(1)}Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)}L` : fmtINR(v)
  return (Number(n) < 0 ? '−' : '') + s
}
const BUCKETS = [
  ['income', 'Income'], ['direct_cost', 'Direct cost'], ['common_expense', 'Common expense'],
  ['owner_drawings', 'Owner drawings'], ['investment', 'Investment'], ['asset', 'Asset'],
  ['loan_in', 'Loan in'], ['loan_out', 'Loan out'], ['internal_transfer', 'Internal transfer'],
  ['tax', 'Tax'], ['review', 'Review'],
]
const SEGMENTS = [['GOVERNMENT', 'Government'], ['PRIVATE', 'Private']]
const MEDIA = [['OTHER_MEDIA', 'Other Media'], ['LED_OTHER', 'LED Cities'], ['GSRTC_LED', 'GSRTC LED'], ['AUTO_HOOD', 'Auto Hood'], ['HOARDING', 'Hoarding'], ['MALL', 'Mall'], ['CINEMA', 'Cinema'], ['DIGITAL', 'Digital'], ['OTHER', 'Other']]
const MIX_COLORS = ['var(--success, #10B981)', 'var(--blue, #3B82F6)', 'var(--purple, #c084fc)', 'var(--accent, #FFE600)', 'var(--warning, #F59E0B)', 'var(--danger, #EF4444)']

/* ── page shell ── */
// view / onView / onPnl: used only by the new admin Money page (/a/money), which draws its own title, tabs and profit card.
export default function FinanceV2({ view, onView, onPnl }) {
  const profile = useAuthStore(s => s.profile)
  const canView = ['admin', 'co_owner', 'accounts'].includes(profile?.role)
  const [sp, setSp] = useSearchParams()
  // Phase 537: accounts does not see profit (Owner P&L) or Rev split; she lands on Accounts Home.
  const isAccounts = profile?.role === 'accounts'
  const wanted = view || sp.get('tab') || (isAccounts ? 'home' : 'pnl')
  const tab = isAccounts && (wanted === 'pnl' || wanted === 'revsplit') ? 'home' : wanted
  const setTab = onView || ((t) => { const n = new URLSearchParams(sp); n.set('tab', t); setSp(n, { replace: true }) })

  if (!canView) return <div className="v2d-page"><Card>Finance is for admin + accounts only.</Card></div>

  const TABS = [
    ...(isAccounts ? [] : [{ key: 'pnl', label: 'Owner · P&L', icon: LayoutDashboard }]),
    { key: 'home', label: 'Accounts Home', icon: Home },
    { key: 'reconcile', label: 'Reconcile', icon: ArrowLeftRight },
    { key: 'tasks', label: 'Tasks', icon: CheckSquare },
    { key: 'import', label: 'Import', icon: Upload },
    { key: 'register', label: 'Register', icon: ListChecks },
    ...(profile?.role === 'co_owner' || isAccounts ? [] : [{ key: 'revsplit', label: 'Rev split', icon: IndianRupee }]),
  ]

  return (
    <div className="v2d-page">
      {!view && <><div className="v2d-page-head">
        <div>
          <div className="v2d-page-kicker">Untitled Group · Consolidated</div>
          <h1 className="v2d-page-title">Finance</h1>
          <div className="v2d-page-sub">Income from your won deals (ex-GST), costs from your bank statements. You see all · Accounts sees the bank work, not profit · Vishal (co-owner) Government only.</div>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 4, borderBottom: '1px solid var(--border, #334155)', margin: '4px 0 18px', flexWrap: 'wrap' }}>
        {TABS.map(t => {
          const on = tab === t.key; const Icon = t.icon
          return (
            <button key={t.key} onClick={() => setTab(t.key)}
              style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '9px 15px', fontSize: 13, fontWeight: 600,
                background: 'transparent', border: 'none', cursor: 'pointer', marginBottom: -1,
                color: on ? 'var(--text, #f1f5f9)' : 'var(--text-muted, #94a3b8)',
                borderBottom: on ? '2px solid var(--accent, #FFE600)' : '2px solid transparent' }}>
              <Icon size={15} /> {t.label}
            </button>
          )
        })}
      </div></>}

      {tab === 'pnl' && <PnlTab onPnl={onPnl} />}
      {tab === 'home' && <HomeTab onReview={() => setTab('register')} />}
      {tab === 'reconcile' && <ReconcileTab />}
      {tab === 'tasks' && <TasksTab />}
      {tab === 'import' && <ImportTab />}
      {tab === 'register' && <RegisterTab />}
      {tab === 'revsplit' && profile?.role !== 'co_owner' && !isAccounts && <FinanceRevSplit />}
    </div>
  )
}

/* ── shared bits ── */
function Card({ children, style }) {
  return <div style={{ background: 'var(--surface, #1e293b)', border: '1px solid var(--border, #334155)', borderRadius: 14, padding: 18, ...style }}>{children}</div>
}
function CH({ children }) { return <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 14 }}>{children}</div> }
function Kpi({ label, value, sub, color, Icon, tint }) {
  return (
    <Card>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div style={{ fontSize: 12, letterSpacing: '.1em', textTransform: 'uppercase', color: 'var(--text-subtle, #64748b)', fontWeight: 600 }}>{label}</div>
        {Icon && <span style={{ width: 32, height: 32, borderRadius: 9, display: 'grid', placeItems: 'center', background: tint || 'var(--surface-2)', color: color || 'var(--text-muted)' }}><Icon size={17} /></span>}
      </div>
      <div style={{ fontFamily: 'Space Grotesk, sans-serif', fontWeight: 600, fontSize: 25, marginTop: 8, color: color || 'var(--text, #f1f5f9)' }}>{value}</div>
      {sub && <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 3 }}>{sub}</div>}
    </Card>
  )
}
const Spin = () => <div style={{ padding: 40, textAlign: 'center' }}><Loader2 size={26} style={{ animation: 'spin 1s linear infinite', color: 'var(--text-muted)' }} /></div>
const thL = { textAlign: 'left', fontSize: 12, letterSpacing: '.07em', textTransform: 'uppercase', color: 'var(--text-subtle, #64748b)', fontWeight: 600, padding: '9px 10px' }
const thR = { ...thL, textAlign: 'right' }
const tdL = { padding: '9px 10px', verticalAlign: 'middle', borderTop: '1px solid var(--border-soft, rgba(255,255,255,.06))' }
const tdR = { ...tdL, textAlign: 'right', fontFamily: 'Space Grotesk, sans-serif', fontWeight: 600 }
const totRow = { fontWeight: 700, background: 'var(--surface-2, #334155)' }
// Phase 286.2 — friendly media labels for the P&L statement. Income lines come
// from revenue_mix with raw media codes (AUTO_HOOD…); the expense side is already
// relabelled by the RPC, so this is a no-op there — applied to both for safety.
const STMT_MEDIA_LABEL = { AUTO_HOOD: 'Auto Hood', OTHER_MEDIA: 'Other Media', GSRTC_LED: 'GSRTC', LED_OTHER: 'Pvt LED' }
const prettyStmtLbl = (s) => String(s == null ? '' : s).replace(/AUTO_HOOD|OTHER_MEDIA|GSRTC_LED|LED_OTHER/g, m => STMT_MEDIA_LABEL[m])
const g2 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 14 }
// Phase 286.4 — Profit Statement on the left, Money In + Money Out STACKED on
// the right → two even halves in one line (statement height ≈ the two stacked
// cash cards, so no ragged bottoms). auto-fit collapses to 1 col on narrow.
const g3row = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 14, alignItems: 'start' }
const cashStack = { display: 'grid', gap: 14, minWidth: 0 }
const g4 = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(150px, 100%), 1fr))', gap: 14 }
const selStyle = { background: 'var(--surface-2, #334155)', border: '1px solid var(--border)', borderRadius: 6, padding: '5px 8px', fontSize: 12.5, color: 'var(--text)', cursor: 'pointer' }
const Dot = ({ c }) => <span style={{ width: 9, height: 9, borderRadius: 9, background: c, display: 'inline-block' }} />

/* ── P&L dashboard ── */
function PnlTab({ onPnl }) {
  // Same filter row as /quotes (date range + All/Private/Government + Reset). Media filter is not here yet:
  // finance_pnl_summary has no media parameter.
  const [range, setRange] = useState(() => presetToRange('all'))
  const [segKey, setSegKey] = useState('all')
  const seg = segKey === 'all' ? 'all' : segmentKeyToValue(segKey)
  const [mediaKey, setMediaKey] = useState('all')
  const MEDIA_ALL = [{ k: 'all', label: 'All media' }, { k: 'AUTO_HOOD', label: 'Auto Hood' }, { k: 'GSRTC_LED', label: 'GSRTC LED' },
    { k: 'LED_OTHER', label: 'Pvt LED' }, { k: 'OTHER_MEDIA', label: 'Other Media' }]
  // only the media that exist in the chosen segment (Government = Auto Hood + GSRTC LED; Private = LED + Other Media)
  const mediaOpts = MEDIA_ALL.filter(o => o.k === 'all' || segKey === 'all'
    || (segKey === 'government' ? ['AUTO_HOOD', 'GSRTC_LED'].includes(o.k) : ['LED_OTHER', 'OTHER_MEDIA'].includes(o.k)))
  useEffect(() => { if (!mediaOpts.some(o => o.k === mediaKey)) setMediaKey('all') }, [segKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = range.preset !== 'all' || segKey !== 'all' || mediaKey !== 'all'
  const [d, setD] = useState(null); const [loading, setLoading] = useState(true); const [err, setErr] = useState(null)
  const [refreshKey, setRefreshKey] = useState(0)
  useEffect(() => {
    let alive = true; setLoading(true); setErr(null)
    supabase.rpc('finance_pnl_summary', { p_from: range.from || null, p_to: range.to || null, p_segment: seg === 'all' ? null : seg, p_media: mediaKey === 'all' ? null : mediaKey })
      .then(({ data, error }) => { if (!alive) return; if (error) setErr(error.message); else setD(data || {}); setLoading(false) })
    return () => { alive = false }
  }, [seg, mediaKey, range.from, range.to, refreshKey])
  useEffect(() => { if (d && onPnl) onPnl(d, range.label) }, [d]) // eslint-disable-line react-hooks/exhaustive-deps

  const filterBar = (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      <DateRangeFilter value={range} onChange={setRange} />
      <SegmentToggle value={segKey} onChange={setSegKey} style={{ marginBottom: 0 }} />
      <SegmentToggle value={mediaKey} onChange={setMediaKey} opts={mediaOpts} style={{ marginBottom: 0 }} />
      {filtered && (
        <button type="button" onClick={() => { setRange(presetToRange('all')); setSegKey('all'); setMediaKey('all') }}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, minHeight: 44, padding: '0 14px', borderRadius: 999, cursor: 'pointer',
            color: 'var(--text-muted)', background: 'var(--surface, #1e293b)', border: '1px solid var(--border-strong, #475569)' }}>
          <X size={14} /> Reset
        </button>
      )}
    </div>
  )
  const mediaNote = mediaKey !== 'all' && (
    <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
      {mediaOpts.find(o => o.k === mediaKey)?.label} only: office costs are shared by this line's share of income. Loans, tax, drawings and assets belong to no media, so they show 0 here.
    </div>
  )
  if (loading) return <div style={{ display: 'grid', gap: 14 }}>{filterBar}<Spin /></div>
  if (err) return <div style={{ display: 'grid', gap: 14 }}>{filterBar}<Card style={{ borderColor: 'var(--danger)' }}><span style={{ color: 'var(--danger)' }}>Could not load P&amp;L: {err}</span></Card></div>
  if (!d || d.operating_profit == null) return <div style={{ display: 'grid', gap: 14 }}>{filterBar}<Card>No finance data yet — run the Phase 1–3 SQL.</Card></div>

  const profit = Number(d.operating_profit) || 0, income = Number(d.income) || 0
  const bprofit = d.business_profit != null ? Number(d.business_profit) : profit   // revenue − running costs (§168, incl govt-team commission)
  const cost = income - bprofit                                                    // media + common + all commission (bank + govt-team)
  const moneyIn = d.money_in || [], moneyOut = d.money_out || []
  const totalIn = Number(d.total_in) || 0, totalOut = Number(d.total_out) || 0
  const netCash = d.net_cash != null ? Number(d.net_cash) : totalIn - totalOut
  const sweep = Number(d.sweep) || 0
  const excl = d.excluded || {}, byHead = d.by_head || [], mix = d.revenue_mix || [], monthly = d.monthly || []
  const assets = d.assets || [], review = d.review || { count: 0, amount: 0 }
  const maxHead = byHead.reduce((m, h) => Math.max(m, +h.amount || 0), 0) || 1
  // Phase 286.1 — expense breakdown by type (owner 2026-08-10): reuse the
  // money_out P&L-cost lines (GSRTC govt+pvt combined, Auto Hood, Other Media,
  // Pvt LED, Common, Commission govt/agency) and DROP the cash-out lines
  // (assets / loans / personal / tax / review — they move cash but aren't a
  // P&L cost). The kept lines sum to `cost` exactly (the §169 bank-commission
  // settlement is already netted inside the money_out "Common expense" line),
  // so Total expenses = cost and Profit = business_profit reconcile.
  // P3.4 — the RPC now tags each money_out line `pnl` (true = a real P&L cost).
  // Read it directly; fall back to the label denylist only until the RPC is re-run
  // (deploy-order safe: a line missing `pnl` uses the old classification).
  const CASH_OUT_LABELS = new Set(['Assets / equipment', 'Loan repaid', 'Personal', 'Tax', 'Review (to sort)'])
  const expLines = moneyOut.filter(l => (l.pnl != null ? l.pnl : !CASH_OUT_LABELS.has(l.label)))

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <div style={{ display: 'grid', gap: 6 }}>{filterBar}{mediaNote}</div>
        <button onClick={() => setRefreshKey(k => k + 1)} disabled={loading}
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600,
            padding: '7px 12px', borderRadius: 10, cursor: loading ? 'default' : 'pointer',
            color: 'var(--text-muted)', background: 'var(--surface, #1e293b)', border: '1px solid var(--border-strong, #475569)' }}>
          <RefreshCw size={14} style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} /> Refresh
        </button>
      </div>
      {!onPnl && <>{/* hero */}
      <div style={{ position: 'relative', overflow: 'hidden', border: '1px solid var(--border-strong, #475569)', borderRadius: 20, padding: '24px 26px',
        background: 'radial-gradient(480px 220px at 92% -10%, rgba(255,230,0,.16), transparent 60%), linear-gradient(160deg,#10192e,#0c1424)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
          <div>
            <div style={{ fontSize: 12, letterSpacing: '.16em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600 }}>Business Profit / (Loss){seg !== 'all' ? ` · ${seg === 'GOVERNMENT' ? 'Government' : 'Private'}` : ''}</div>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 600, fontSize: 46, lineHeight: 1.05, margin: '8px 0 4px', color: bprofit >= 0 ? 'var(--accent, #FFE600)' : 'var(--danger)' }}>{fmtINR(bprofit)}</div>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>Revenue {fmtINR(income)} · Running costs {fmtINR(cost)}</div>
          </div>
          <div style={{ textAlign: 'right', minWidth: 110 }}>
            <div style={{ fontSize: 12, letterSpacing: '.16em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600 }}>Profit Margin</div>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 600, fontSize: 46, lineHeight: 1.05, margin: '8px 0 0', color: bprofit >= 0 ? 'var(--success, #10B981)' : 'var(--danger)' }}>{d.margin_pct == null ? '—' : `${d.margin_pct}%`}</div>
          </div>
        </div>
      </div>

      <div style={g4}>
        <Kpi label="Revenue" value={fmtINR(income)} sub="won deals · ex-GST" Icon={TrendingUp} color="var(--success, #10B981)" tint="var(--success-soft, rgba(16,185,129,.12))" />
        <Kpi label="Running Costs" value={fmtINR(cost)} sub="media + common + commission" Icon={TrendingDown} color="var(--danger)" tint="var(--danger-soft, rgba(239,68,68,.12))" />
        <Kpi label="Business Profit" value={fmtINR(bprofit)} sub={bprofit >= 0 ? `${d.margin_pct}% profit margin` : 'loss'} Icon={BarChart3} color={bprofit >= 0 ? 'var(--success, #10B981)' : 'var(--danger)'} tint="var(--success-soft, rgba(16,185,129,.12))" />
        <Kpi label="Net Cash" value={fmtINR(netCash)} sub="in − out (money position)" Icon={IndianRupee} color={netCash >= 0 ? 'var(--accent, #FFE600)' : 'var(--danger)'} tint="var(--accent-soft, rgba(255,230,0,.14))" />
      </div>

      </>}
      {/* Phase 286.3 — Profit Statement + Money In + Money Out in ONE row
          (owner ask 2026-08-10). Responsive: 3 cols on desktop, wraps narrow.
          Income lines from revenue_mix; expense lines reconcile to `cost`. */}
      <div style={g3row}>
      <Card>
        <CH><LayoutDashboard size={15} style={{ verticalAlign: -2, color: 'var(--accent, #FFE600)' }} /> Profit Statement <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>income − expenses = profit</span></CH>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13.5 }}><tbody>
          <tr><td colSpan={2} style={{ padding: '10px 0 4px', fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 700 }}>Income</td></tr>
          {mix.length === 0
            ? <tr><td style={{ ...tdL, color: 'var(--text-subtle)' }}>No income in range.</td><td style={tdR}></td></tr>
            : mix.map((m, i) => <tr key={i}><td style={tdL}>{prettyStmtLbl(m.label)}</td><td style={{ ...tdR, fontFamily: 'Space Grotesk', fontWeight: 600 }}>{fmtINR(m.amount)}</td></tr>)}
          <tr style={totRow}><td style={tdL}>Total income</td><td style={{ ...tdR, fontFamily: 'Space Grotesk', fontWeight: 700 }}>{fmtINR(income)}</td></tr>

          <tr><td colSpan={2} style={{ padding: '14px 0 4px', fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 700 }}>Less expenses</td></tr>
          {expLines.length === 0
            ? <tr><td style={{ ...tdL, color: 'var(--text-subtle)' }}>No expenses in range.</td><td style={tdR}></td></tr>
            : expLines.map((l, i) => <tr key={i}><td style={tdL}>{prettyStmtLbl(l.label)}</td><td style={{ ...tdR, fontFamily: 'Space Grotesk', fontWeight: 600, color: 'var(--danger)' }}>{fmtINR(l.amount)}</td></tr>)}
          <tr style={totRow}><td style={tdL}>Total expenses</td><td style={{ ...tdR, fontFamily: 'Space Grotesk', fontWeight: 700, color: 'var(--danger)' }}>{fmtINR(cost)}</td></tr>

          <tr style={{ borderTop: '2px solid var(--border-strong, #475569)' }}>
            <td style={{ ...tdL, fontSize: 15, fontWeight: 700, paddingTop: 12 }}>= PROFIT</td>
            <td style={{ ...tdR, paddingTop: 12, fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 18, color: bprofit >= 0 ? 'var(--success, #10B981)' : 'var(--danger)' }}>{fmtINR(bprofit)}</td>
          </tr>
        </tbody></table>
      </Card>

      {/* CASH VIEW — money in vs money out (§168), stacked in the right half */}
      <div style={cashStack}>
      <Card>
          <CH><TrendingUp size={15} style={{ verticalAlign: -2, color: 'var(--success)' }} /> Money In <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>collections + borrowed</span></CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><tbody>
            {moneyIn.length === 0 ? <tr><td style={{ ...tdL, color: 'var(--text-subtle)' }}>No income in range.</td></tr> :
              moneyIn.map((r, i) => <tr key={i}><td style={tdL}>{prettyStmtLbl(r.label)}</td><td style={{ ...tdR, color: 'var(--success)' }}>{fmtINR(r.amount)}</td></tr>)}
            <tr style={totRow}><td style={tdL}>TOTAL IN</td><td style={{ ...tdR, color: 'var(--success)' }}>{fmtINR(totalIn)}</td></tr>
          </tbody></table>
        </Card>
        <Card>
          <CH><TrendingDown size={15} style={{ verticalAlign: -2, color: 'var(--danger)' }} /> Money Out <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>every rupee out</span></CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><tbody>
            {moneyOut.length === 0 ? <tr><td style={{ ...tdL, color: 'var(--text-subtle)' }}>No spending in range.</td></tr> :
              moneyOut.map((r, i) => <tr key={i}><td style={tdL}>{prettyStmtLbl(r.label)}</td><td style={{ ...tdR, color: 'var(--danger)' }}>{fmtINR(r.amount)}</td></tr>)}
            <tr style={totRow}><td style={tdL}>TOTAL OUT</td><td style={{ ...tdR, color: 'var(--danger)' }}>{fmtINR(totalOut)}</td></tr>
          </tbody></table>
        </Card>
      </div>
      </div>

      {/* net cash + sweep (net-zero) */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between',
        border: '1px solid var(--border-strong, #475569)', borderRadius: 14, padding: '14px 18px', background: 'var(--surface, #1e293b)' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <span style={{ fontSize: 12, letterSpacing: '.12em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600 }}>Net Cash · In − Out</span>
          <span style={{ fontFamily: 'Space Grotesk', fontWeight: 600, fontSize: 26, color: netCash >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtINR(netCash)}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)' }}>
          <ArrowLeftRight size={14} /> Own-account transfers (SWEEP) {fmtINR(sweep)} · net zero, not counted in / out
        </div>
      </div>

      {/* trend + mix */}
      <div style={g2}>
        <Card>
          <CH>Monthly Trend <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>income vs costs</span></CH>
          <div style={{ display: 'flex', gap: 14, marginBottom: 6, fontSize: 12, color: 'var(--text-muted)' }}>
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Dot c="var(--blue, #3B82F6)" />Income</span>
            <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><Dot c="var(--danger, #EF4444)" />Costs</span>
          </div>
          <TrendChart data={monthly} />
        </Card>
        <Card>
          <CH>Revenue Mix by Segment</CH>
          <MixDonut mix={mix} total={income} />
        </Card>
      </div>

      {/* segment net + common split */}
      <div style={g2}>
        <Card>
          <CH>Net Profit by Segment <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>common split by income share</span></CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr><th style={thL}>Segment</th><th style={thR}>Income</th><th style={thR}>Cost + Common</th><th style={thR}>Net</th></tr></thead>
            <tbody>
              {(d.by_segment || []).map((s, i) => {
                const c = +s.direct + +s.common, net = +s.net
                return <tr key={i}><td style={tdL}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Dot c={MIX_COLORS[i % MIX_COLORS.length]} />{s.label}</span></td>
                  <td style={tdR}>{fmtINR(s.income)}</td><td style={{ ...tdR, color: 'var(--danger)' }}>{fmtINR(c)}</td>
                  <td style={{ ...tdR, color: net >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtINR(net)}</td></tr>
              })}
              <tr style={totRow}><td style={tdL}>TOTAL</td><td style={tdR}>{fmtINR(income)}</td><td style={tdR}>{fmtINR(cost)}</td><td style={{ ...tdR, color: profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtINR(profit)}</td></tr>
            </tbody>
          </table>
        </Card>
        <Card>
          <CH>Common Expense — split by income share</CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr><th style={thL}>Segment</th><th style={thR}>Income</th><th style={thR}>Share</th><th style={thR}>Common ₹</th></tr></thead>
            <tbody>
              {(d.by_segment || []).map((s, i) => <tr key={i}><td style={tdL}><span style={{ display: 'flex', gap: 8, alignItems: 'center' }}><Dot c={MIX_COLORS[i % MIX_COLORS.length]} />{s.label}</span></td>
                <td style={tdR}>{fmtINR(s.income)}</td><td style={tdR}>{s.pct}%</td><td style={{ ...tdR, color: 'var(--warning)' }}>{fmtINR(s.common)}</td></tr>)}
              <tr style={totRow}><td style={tdL}>POOL (common)</td><td style={tdR}></td><td style={tdR}></td><td style={tdR}>{fmtINR(d.common_expense)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      {/* per company + loans */}
      <div style={g2}>
        <Card>
          <CH>Per Company — Operating P&amp;L</CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr><th style={thL}>Company</th><th style={thR}>Income</th><th style={thR}>Op P&amp;L</th><th style={thR}>Margin</th></tr></thead>
            <tbody>
              {(d.per_company || []).map(c => <tr key={c.company}><td style={tdL}>{c.company}</td><td style={tdR}>{fmtINR(c.income)}</td>
                <td style={{ ...tdR, color: +c.op_pnl >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtINR(c.op_pnl)}</td><td style={tdR}>{c.margin == null ? '—' : `${c.margin}%`}</td></tr>)}
              <tr style={totRow}><td style={tdL}>GROUP</td><td style={tdR}>{fmtINR(income)}</td><td style={{ ...tdR, color: profit >= 0 ? 'var(--success)' : 'var(--danger)' }}>{fmtINR(profit)}</td><td style={tdR}>{d.margin_pct}%</td></tr>
            </tbody>
          </table>
        </Card>
        <Card>
          <CH><ArrowLeftRight size={15} style={{ verticalAlign: -2 }} /> Loans &amp; Transfers <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>not profit</span></CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <tbody>
              <tr><td style={tdL}>Loan In (borrowed)</td><td style={{ ...tdR, color: 'var(--success)' }}>{fmtINR(excl.loan_in || 0)}</td></tr>
              <tr><td style={tdL}>Loan Out (repaid / given)</td><td style={{ ...tdR, color: 'var(--danger)' }}>{fmtINR(excl.loan_out || 0)}</td></tr>
              <tr style={totRow}><td style={tdL}>Net loan position</td><td style={{ ...tdR, color: 'var(--success)' }}>{fmtINR((+excl.loan_in || 0) - (+excl.loan_out || 0))}</td></tr>
              <tr><td style={tdL}>Internal transfers <span style={{ color: 'var(--text-subtle)', fontSize: 12 }}>own accounts</span></td><td style={{ ...tdR, color: 'var(--blue)' }}>{fmtINR(excl.internal_transfer || 0)}</td></tr>
              <tr><td style={tdL}>Owner drawings</td><td style={{ ...tdR, color: 'var(--warning)' }}>{fmtINR(excl.owner_drawings || 0)}</td></tr>
              <tr><td style={tdL}>Tax paid</td><td style={tdR}>{fmtINR(excl.tax || 0)}</td></tr>
            </tbody>
          </table>
        </Card>
      </div>

      {/* assets + expense heads */}
      <div style={g2}>
        <Card>
          <CH><Boxes size={15} style={{ verticalAlign: -2 }} /> Assets &amp; Investments <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>capital</span></CH>
          {assets.length === 0 ? <div style={{ color: 'var(--text-subtle)', fontSize: 13 }}>None tagged yet — tag investment/asset rows in the Register.</div> :
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr><th style={thL}>Date</th><th style={thL}>Remark</th><th style={thR}>Amount</th></tr></thead>
              <tbody>
                {assets.map((a, i) => <tr key={i}><td style={{ ...tdL, whiteSpace: 'nowrap', fontFamily: 'Space Grotesk' }}>{fmtDate(a.date)}</td>
                  <td style={{ ...tdL, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.remark}>{a.remark}</td><td style={tdR}>{fmtINR(a.amount)}</td></tr>)}
                <tr style={totRow}><td style={tdL} colSpan={2}>Total capital</td><td style={tdR}>{fmtINR(assets.reduce((s, a) => s + (+a.amount || 0), 0))}</td></tr>
              </tbody>
            </table>}
        </Card>
        <Card>
          <CH>Operating Expense by Head</CH>
          {byHead.length === 0 ? <div style={{ color: 'var(--text-subtle)', fontSize: 13 }}>No costs in range.</div> :
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><tbody>
              {byHead.map((h, i) => <tr key={i}><td style={{ padding: '7px 4px' }}>{h.head}</td>
                <td style={{ padding: '7px 4px', width: 110 }}><div style={{ height: 7, borderRadius: 4, background: 'var(--surface-2)', overflow: 'hidden' }}><div style={{ height: '100%', width: `${Math.round((+h.amount / maxHead) * 100)}%`, background: 'var(--accent, #FFE600)', borderRadius: 4 }} /></div></td>
                <td style={{ ...tdR, borderTop: 'none' }}>{fmtINR(h.amount)}</td></tr>)}
            </tbody></table>}
        </Card>
      </div>

      {review.count > 0 && (
        <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start', background: 'var(--danger-soft, rgba(239,68,68,.12))', border: '1px solid rgba(239,68,68,.3)', borderRadius: 12, padding: '11px 14px', fontSize: 13, color: 'var(--text-muted)' }}>
          <AlertTriangle size={16} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 1 }} />
          <div><b style={{ color: 'var(--text)' }}>{review.count} transactions in REVIEW</b> — {fmtINR(review.amount)} unclassified. Open the Register, filter Bucket = Review, tag them so the P&amp;L is complete.</div>
        </div>
      )}
    </div>
  )
}

function TrendChart({ data }) {
  if (!data || data.length === 0) return <div style={{ color: 'var(--text-subtle)', fontSize: 13, padding: 20 }}>No monthly data.</div>
  const max = data.reduce((m, x) => Math.max(m, +x.income || 0, +x.cost || 0), 0) || 1
  const W = 560, H = 200, base = 172, slot = W / data.length
  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ display: 'block' }}>
      <line x1="10" x2={W - 10} y1={base} y2={base} stroke="var(--border)" />
      {data.map((m, i) => {
        const cx = i * slot + slot / 2, bh = 130
        const ih = (+m.income / max) * bh, ch = (+m.cost / max) * bh
        const net = (+m.income || 0) - (+m.cost || 0)
        return (
          <g key={m.month}>
            <text x={cx} y="18" textAnchor="middle" fontSize="12" fontFamily="Space Grotesk" fontWeight="600" fill={net >= 0 ? 'var(--success)' : 'var(--danger)'}>{net >= 0 ? '+' : '−'}{fmtL(Math.abs(net))}</text>
            <rect x={cx - 28} y={base - ih} width="26" height={ih} rx="3" fill="var(--blue, #3B82F6)" />
            <rect x={cx + 2} y={base - ch} width="26" height={ch} rx="3" fill="var(--danger, #EF4444)" />
            <text x={cx} y="190" textAnchor="middle" fontSize="10" fill="var(--text-subtle)" fontFamily="Space Grotesk">{m.month}</text>
          </g>
        )
      })}
    </svg>
  )
}

function MixDonut({ mix, total }) {
  if (!mix || mix.length === 0 || !total) return <div style={{ color: 'var(--text-subtle)', fontSize: 13, padding: 20 }}>No CRM revenue in range.</div>
  const R = 54, C = 2 * Math.PI * R
  let off = 0
  return (
    <div style={{ display: 'flex', gap: 18, alignItems: 'center', flexWrap: 'wrap' }}>
      <svg width="150" height="150" viewBox="0 0 150 150">
        {mix.map((m, i) => {
          const frac = (+m.amount || 0) / total, len = frac * C
          const el = <circle key={i} cx="75" cy="75" r={R} fill="none" stroke={MIX_COLORS[i % MIX_COLORS.length]} strokeWidth="22" strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-off} transform="rotate(-90 75 75)" />
          off += len
          return el
        })}
        <text x="75" y="73" textAnchor="middle" fontFamily="Space Grotesk" fontWeight="600" fontSize="17" fill="var(--text)">{fmtL(total)}</text>
        <text x="75" y="90" textAnchor="middle" fontSize="8" fill="var(--text-subtle)" letterSpacing="1.5">REVENUE</text>
      </svg>
      <div style={{ flex: 1, minWidth: 180 }}>
        {mix.map((m, i) => <div key={i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '4px 0', gap: 8 }}>
          <span style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12.5 }}><Dot c={MIX_COLORS[i % MIX_COLORS.length]} />{m.label}</span>
          <span style={{ fontFamily: 'Space Grotesk', fontWeight: 600, fontSize: 13 }}>{fmtL(m.amount)}</span>
          <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{m.pct}%</span>
        </div>)}
      </div>
    </div>
  )
}

/* ── Accounts Home ── */
function HomeTab({ onReview }) {
  const [d, setD] = useState(null); const [loading, setLoading] = useState(true); const [recon, setRecon] = useState(null)
  useEffect(() => {
    let alive = true
    supabase.rpc('finance_accounts_home').then(({ data }) => { if (alive) { setD(data || {}); setLoading(false) } })
    supabase.rpc('finance_reconcile').then(({ data, error }) => { if (alive && !error && data) setRecon(data) })
    return () => { alive = false }
  }, [])
  if (loading) return <Spin />
  const tc = d?.to_collect || {}, tasks = d?.tasks || []
  const today = tasks.filter(t => t.frequency === 'daily' || t.status !== 'done').slice(0, 5)
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <div style={g4}>
        <Kpi label="To collect" value={fmtINR(tc.total || 0)} sub={`${tc.count || 0} won deals, unpaid`} Icon={IndianRupee} color="var(--danger)" tint="var(--danger-soft, rgba(239,68,68,.12))" />
        <Kpi label="Approvals pending" value={d?.approvals_pending ?? 0} sub="payments from reps" Icon={CheckSquare} color="var(--warning)" tint="var(--warning-soft, rgba(245,158,11,.12))" />
        <Kpi label="REVIEW to tag" value={d?.review_count ?? 0} sub="unclassified entries" Icon={AlertTriangle} color="var(--purple, #c084fc)" tint="var(--purple-soft, rgba(192,132,252,.14))" />
        <Kpi label="Reminders" value={tasks.length} sub="active tasks" Icon={Clock} color="var(--blue)" tint="var(--blue-soft, rgba(59,130,246,.12))" />
      </div>
      <div style={g2}>
        <Card>
          <CH>Today's tasks</CH>
          {today.map(t => <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '11px 2px', borderBottom: '1px solid var(--border-soft, rgba(255,255,255,.06))' }}>
            <span style={{ width: 18, height: 18, borderRadius: 5, border: '1.6px solid var(--border-strong, #475569)', flexShrink: 0 }} />
            <div style={{ flex: 1, fontSize: 13.5 }}>{t.title}</div>
            <span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: 'var(--blue-soft, rgba(59,130,246,.12))', color: 'var(--blue)' }}>{t.frequency}</span>
          </div>)}
          {today.length === 0 && <div style={{ color: 'var(--text-subtle)', fontSize: 13 }}>Nothing due.</div>}
        </Card>
        <Card>
          <CH>Money to collect <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>won deals, unpaid · oldest first</span></CH>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead><tr><th style={thL}>Client</th><th style={thR}>Overdue</th><th style={thR}>Amount</th></tr></thead>
            <tbody>
              {(tc.rows || []).slice(0, 8).map((r, i) => <tr key={i}><td style={tdL}>{r.client}</td>
                <td style={tdR}><span style={{ fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: r.days > 30 ? 'var(--danger-soft, rgba(239,68,68,.12))' : 'var(--warning-soft, rgba(245,158,11,.12))', color: r.days > 30 ? 'var(--danger)' : 'var(--warning)' }}>{r.days}d</span></td>
                <td style={tdR}>{fmtINR(r.amount)}</td></tr>)}
              <tr style={totRow}><td style={tdL}>{tc.count || 0} clients</td><td style={tdR}></td><td style={tdR}>{fmtINR(tc.total || 0)}</td></tr>
            </tbody>
          </table>
          {(tc.rows || []).length === 0 && <div style={{ color: 'var(--text-subtle)', fontSize: 13, marginTop: 8 }}>Nothing outstanding.</div>}
        </Card>
      </div>
      {recon && recon.bank_income_total != null && (
        <Card>
          <CH>Bank vs CRM <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>money received in the bank but not recorded in the CRM</span></CH>
          <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12, fontSize: 13 }}>
            <span>Bank received <b style={{ fontFamily: 'Space Grotesk' }}>{fmtINR(recon.bank_income_total || 0)}</b></span>
            <span>CRM recorded <b style={{ fontFamily: 'Space Grotesk' }}>{fmtINR(recon.crm_receipts_total || 0)}</b></span>
            {recon.bank_income_total > 0 && <span style={{ color: Math.round(recon.gap || 0) !== 0 ? 'var(--warning)' : 'var(--success)' }}>Gap <b style={{ fontFamily: 'Space Grotesk' }}>{fmtINR(recon.gap || 0)}</b></span>}
          </div>
          {recon.bank_income_total > 0 ? ((recon.unmatched || []).length > 0 ? (
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead><tr><th style={thL}>Date</th><th style={thL}>Bank entry</th><th style={thL}>Segment</th><th style={thR}>Amount</th></tr></thead>
              <tbody>
                {recon.unmatched.slice(0, 12).map((u, i) => <tr key={i}>
                  <td style={tdL}>{fmtDate(u.date)}</td>
                  <td style={tdL}>{u.description || '—'}</td>
                  <td style={tdL}>{u.segment || '—'}</td>
                  <td style={tdR}>{fmtINR(u.amount)}</td></tr>)}
              </tbody>
            </table>
          ) : <div style={{ color: 'var(--success)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}><CheckCircle2 size={15} /> Every bank receipt matches a CRM payment.</div>) : (
            <div style={{ color: 'var(--text-subtle)', fontSize: 13 }}>No bank statements loaded yet — import your statements (Import tab) to reconcile bank receipts against the CRM.</div>
          )}
          {recon.bank_income_total > 0 && (recon.unmatched || []).length > 12 && <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>+ {recon.unmatched.length - 12} more — open the Register to tag them.</div>}
        </Card>
      )}
    </div>
  )
}

/* ── Reconcile (two-way bank ↔ CRM, P7) ── */
function ReconcileTab() {
  const [recon, setRecon] = useState(null)
  const [loading, setLoading] = useState(true)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [pick, setPick] = useState(null)   // { key } — which row is choosing a match
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    setLoading(true)
    supabase.rpc('finance_reconcile', { p_from: from || null, p_to: to || null })
      .then(({ data, error }) => { if (!error) setRecon(data || {}); setLoading(false) })
  }, [from, to])
  useEffect(() => { load() }, [load])

  const bank = recon?.unmatched || []
  const crm = recon?.unmatched_crm || []

  async function apply(txnId, paymentId, ignore) {
    if (!txnId || busy) return
    setBusy(true)
    const { data, error } = await supabase.rpc('finance_match_txn', { p_txn_id: txnId, p_payment_id: paymentId || null, p_ignore: !!ignore })
    setBusy(false)
    if (error || !(data && data.ok)) { toastError(error || new Error((data && data.error) || 'failed'), 'Could not update.'); return }
    toastSuccess(ignore ? 'Marked as not a sales receipt.' : 'Matched.')
    setPick(null); load()
  }
  const near = (arr, amt, k) => [...arr].sort((a, b) => Math.abs(a[k] - amt) - Math.abs(b[k] - amt)).slice(0, 6)

  const sg = { fontFamily: 'Space Grotesk, sans-serif' }
  const sub = { color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }
  const okLine = { color: 'var(--success)', fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }
  const tbl = { width: '100%', borderCollapse: 'collapse', fontSize: 13 }
  const dateInp = { fontSize: 12, padding: '4px 8px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)' }
  const linkBtn = { background: 'none', border: 'none', color: 'var(--blue, #3B82F6)', cursor: 'pointer', fontSize: 12, fontWeight: 600, fontFamily: 'inherit', padding: 0 }
  const ghostBtn = { ...linkBtn, color: 'var(--text-subtle)' }
  const candBtn = { display: 'block', width: '100%', textAlign: 'left', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', margin: '3px 0', cursor: 'pointer', fontSize: 12, color: 'var(--text)', fontFamily: 'inherit' }
  const picker = { padding: '4px 8px', background: 'var(--surface-2, rgba(255,255,255,.03))' }

  if (loading && !recon) return <div style={{ padding: 40, textAlign: 'center', color: 'var(--text-subtle)' }}><Loader2 size={20} className="spin" /></div>
  if (recon && Object.keys(recon).length === 0) return <div style={{ color: 'var(--text-subtle)', fontSize: 13, padding: 20 }}>No access.</div>

  const bankTotal = recon?.bank_income_total || 0
  const noBank = bankTotal === 0 && bank.length === 0

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16 }}>
      <Card>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <CH>Bank ↔ CRM reconciliation</CH>
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center', fontSize: 12 }}>
            <span style={{ color: 'var(--text-subtle)' }}>From</span>
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={dateInp} />
            <span style={{ color: 'var(--text-subtle)' }}>To</span>
            <input type="date" value={to} onChange={e => setTo(e.target.value)} style={dateInp} />
            {(from || to) && <button onClick={() => { setFrom(''); setTo('') }} style={ghostBtn}>All time</button>}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 13, marginTop: 8 }}>
          <span>Bank received <b style={sg}>{fmtINR(bankTotal)}</b></span>
          <span>CRM won-receipts <b style={sg}>{fmtINR(recon?.crm_income_won_total || 0)}</b></span>
          <span style={{ color: Math.round(recon?.gap || 0) !== 0 ? 'var(--warning)' : 'var(--success)' }}>Gap <b style={sg}>{fmtINR(recon?.gap || 0)}</b></span>
        </div>
      </Card>

      <Card>
        <CH>Recorded in the CRM, not seen in the bank <span style={sub}>revenue you're counting with no matching bank credit</span></CH>
        {crm.length === 0 ? (
          <div style={okLine}><CheckCircle2 size={15} /> Every CRM receipt has a matching bank credit.</div>
        ) : (
          <table style={tbl}>
            <thead><tr><th style={thL}>Date</th><th style={thL}>Quote</th><th style={thL}>Client</th><th style={thR}>Amount</th><th style={thR}></th></tr></thead>
            <tbody>
              {crm.slice(0, 25).map((r) => (
                <Fragment key={r.payment_id}>
                  <tr>
                    <td style={tdL}>{fmtDate(r.date)}</td>
                    <td style={tdL}>{r.ref || '—'}</td>
                    <td style={tdL}>{r.client}</td>
                    <td style={tdR}>{fmtINR(r.amount)}</td>
                    <td style={tdR}>{bank.length > 0
                      ? <button onClick={() => setPick(pick === 'c' + r.payment_id ? null : 'c' + r.payment_id)} style={linkBtn}>Match a bank credit</button>
                      : <span style={{ color: 'var(--text-subtle)', fontSize: 12 }}>no bank rows</span>}</td>
                  </tr>
                  {pick === 'c' + r.payment_id && (
                    <tr><td colSpan={5} style={picker}>
                      <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 4 }}>Pick the bank credit for this receipt:</div>
                      {near(bank, r.amount, 'amount').map(b => (
                        <button key={b.id} disabled={busy} onClick={() => apply(b.id, r.payment_id, false)} style={candBtn}>
                          {fmtDate(b.date)} · {b.description || '—'} · <b style={sg}>{fmtINR(b.amount)}</b>
                        </button>
                      ))}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {crm.length > 25 && <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>+ {crm.length - 25} more.</div>}
      </Card>

      <Card>
        <CH>In the bank, not in the CRM <span style={sub}>bank credits with no matching CRM payment</span></CH>
        {noBank ? (
          <div style={{ color: 'var(--text-subtle)', fontSize: 13 }}>No bank statements loaded — import your statements (Import tab) to reconcile.</div>
        ) : bank.length === 0 ? (
          <div style={okLine}><CheckCircle2 size={15} /> Every bank receipt matches a CRM payment.</div>
        ) : (
          <table style={tbl}>
            <thead><tr><th style={thL}>Date</th><th style={thL}>Bank entry</th><th style={thL}>Segment</th><th style={thR}>Amount</th><th style={thR}></th></tr></thead>
            <tbody>
              {bank.slice(0, 25).map((u) => (
                <Fragment key={u.id}>
                  <tr>
                    <td style={tdL}>{fmtDate(u.date)}</td>
                    <td style={tdL}>{u.description || '—'}</td>
                    <td style={tdL}>{u.segment || '—'}</td>
                    <td style={tdR}>{fmtINR(u.amount)}</td>
                    <td style={tdR}>
                      {crm.length > 0 && <button onClick={() => setPick(pick === 'b' + u.id ? null : 'b' + u.id)} style={linkBtn}>Match</button>}
                      <button disabled={busy} onClick={() => apply(u.id, null, true)} style={{ ...ghostBtn, marginLeft: 10 }}>Ignore</button>
                    </td>
                  </tr>
                  {pick === 'b' + u.id && (
                    <tr><td colSpan={5} style={picker}>
                      <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginBottom: 4 }}>Pick the CRM receipt for this bank credit:</div>
                      {near(crm, u.amount, 'amount').map(c => (
                        <button key={c.payment_id} disabled={busy} onClick={() => apply(u.id, c.payment_id, false)} style={candBtn}>
                          {fmtDate(c.date)} · {c.ref} · {c.client} · <b style={sg}>{fmtINR(c.amount)}</b>
                        </button>
                      ))}
                    </td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        )}
        {bank.length > 25 && <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 8 }}>+ {bank.length - 25} more.</div>}
      </Card>
    </div>
  )
}

/* ── Tasks (add / delete / mark done) ── */
const FREQ_LABEL = { daily: 'Daily', every2days: 'Every 2 days', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', oneoff: 'One-off' }
function TasksTab() {
  const [tasks, setTasks] = useState([]); const [loading, setLoading] = useState(true)
  const [nt, setNt] = useState(''); const [nfreq, setNfreq] = useState('monthly'); const [nchan, setNchan] = useState('push'); const [ndue, setNdue] = useState('')
  const load = useCallback(() => { supabase.from('finance_tasks').select('*').order('frequency').then(({ data }) => { setTasks(data || []); setLoading(false) }) }, [])
  useEffect(() => { load() }, [load])

  const addTask = async () => {
    const title = nt.trim(); if (!title) return
    const { error } = await supabase.from('finance_tasks').insert({ title, frequency: nfreq, reminder_channel: nchan, next_due: ndue || null, status: 'open', is_active: true })
    if (error) return toastError(error, 'Could not add — maybe a task with that name already exists.')
    setNt(''); setNdue(''); load(); toastSuccess('Task added.')
  }
  const delTask = async (id) => { await supabase.from('finance_tasks').delete().eq('id', id); load() }
  const toggleStatus = async (t) => {
    const st = t.status === 'done' ? 'open' : 'done'
    setTasks(ts => ts.map(x => x.id === t.id ? { ...x, status: st } : x))
    const { error } = await supabase.from('finance_tasks').update({ status: st }).eq('id', t.id); if (error) load()
  }
  if (loading) return <Spin />
  const recurring = tasks.filter(t => t.frequency !== 'oneoff')
  const oneoff = tasks.filter(t => t.frequency === 'oneoff')
  const Pill = ({ t }) => <span onClick={() => toggleStatus(t)} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '3px 9px', borderRadius: 999, background: t.status === 'done' ? 'var(--success-soft, rgba(16,185,129,.12))' : 'var(--surface-2)', color: t.status === 'done' ? 'var(--success)' : 'var(--text-muted)' }}>{t.status === 'done' ? 'done' : 'open'}</span>
  const DelBtn = ({ id }) => <span onClick={() => delTask(id)} style={{ cursor: 'pointer', color: 'var(--text-subtle)', display: 'inline-flex' }} title="Delete"><Trash2 size={14} /></span>

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <Card>
        <CH>Add a task or reminder</CH>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input value={nt} onChange={e => setNt(e.target.value)} onKeyDown={e => e.key === 'Enter' && addTask()} placeholder="Task (e.g. Pay electricity bill)" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 11px', color: 'var(--text)', fontSize: 13, minWidth: 240 }} />
          <select value={nfreq} onChange={e => setNfreq(e.target.value)} style={selStyle}><option value="daily">Daily</option><option value="every2days">Every 2 days</option><option value="weekly">Weekly</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option><option value="oneoff">One-off</option></select>
          <select value={nchan} onChange={e => setNchan(e.target.value)} style={selStyle}><option value="push">Push</option><option value="push_wa">Push + WhatsApp</option></select>
          <input type="date" value={ndue} onChange={e => setNdue(e.target.value)} style={{ ...selStyle, colorScheme: 'dark' }} />
          <button onClick={addTask} style={{ background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', borderRadius: 999, padding: '8px 18px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>Add task</button>
        </div>
      </Card>

      <Card>
        <CH><RefreshCw size={15} style={{ verticalAlign: -2 }} /> Recurring</CH>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <thead><tr><th style={thL}>Task</th><th style={thL}>Frequency</th><th style={thL}>Reminder</th><th style={thR}>Status</th><th style={thL}></th></tr></thead>
          <tbody>
            {recurring.map(t => <tr key={t.id}><td style={tdL}>{t.title}{t.next_due ? <span style={{ color: 'var(--text-subtle)', fontSize: 12, marginLeft: 8 }}>next {fmtDate(t.next_due)}</span> : <span style={{ color: 'var(--warning)', fontSize: 12, marginLeft: 8 }}>set a date to arm</span>}</td><td style={tdL}>{FREQ_LABEL[t.frequency] || t.frequency}{t.remind_hour === 18 ? <span style={{ color: 'var(--text-subtle)', fontSize: 12, marginLeft: 6 }}>6 PM</span> : null}</td>
              <td style={tdL}><span style={{ fontSize: 12, padding: '3px 8px', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-muted)' }}>{t.reminder_channel === 'push_wa' ? 'Push + WA' : 'Push'}</span></td>
              <td style={tdR}><Pill t={t} /></td><td style={tdL}><DelBtn id={t.id} /></td></tr>)}
            {recurring.length === 0 && <tr><td colSpan={5} style={{ ...tdL, color: 'var(--text-subtle)' }}>No recurring tasks yet.</td></tr>}
          </tbody>
        </table>
        <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 10 }}>Set a due date to arm a reminder — a push fires at 10 AM IST (or 6 PM where shown) on the due date to the accounts person, and recurring tasks roll to the next date automatically. (WhatsApp reminders come later.)</div>
      </Card>

      {oneoff.length > 0 && <Card><CH>One-off</CH>{oneoff.map(t => <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 2px', borderBottom: '1px solid var(--border-soft, rgba(255,255,255,.06))' }}><div style={{ flex: 1, fontSize: 13.5, textDecoration: t.status === 'done' ? 'line-through' : 'none', color: t.status === 'done' ? 'var(--text-subtle)' : 'var(--text)' }}>{t.title}{t.next_due ? <span style={{ color: 'var(--text-subtle)', fontSize: 12, marginLeft: 8 }}>{fmtDate(t.next_due)}</span> : ''}</div><Pill t={t} /><DelBtn id={t.id} /></div>)}</Card>}
    </div>
  )
}

/* ── Import (real: upload → map columns → classify → save) ── */
const IMP_HCAT = { 'Vehicle Expense': 'Vehicle Expense', 'Refreshments': 'Refreshments', 'Travel & Transportation': 'Travel & Conveyance', 'Office Expense': 'Office Expense', 'Labour charges': 'Labour charges', 'Rent Expense': 'Rent & Utilities' }
function classifyImport(tag, dir, desc, hcat, bankco, rules) {
  const t = (tag || '').toUpperCase().trim(), du = (desc || '').toUpperCase()
  let b = 'review', co = null, seg = null, media = null, head = null
  if (t === 'SWEEP') b = 'internal_transfer'
  else if (t === 'PERSONAL') b = 'owner_drawings'
  else if (t === 'LOAN FROM FRIEND') b = dir === 'in' ? 'loan_in' : 'loan_out'
  else if (t === 'TAX') { b = 'tax'; head = 'Duties & Taxes' }
  else if (t === 'COMMON EXPENSE') { b = 'common_expense'; head = IMP_HCAT[hcat] || null }
  // Media type fixes the SEGMENT; company ALWAYS follows the bank account (owner 2026-08-07):
  //   GSRTC_LED / AUTO_HOOD   -> Govt
  //   OTHER_MEDIA / LED_OTHER -> Pvt
  // co stays null → defaults to the selected bank account's company (line 531).
  else if (t === 'GSRTC') { b = dir === 'in' ? 'income' : 'direct_cost'; seg = 'GOVERNMENT'; media = 'GSRTC_LED' }
  else if (t === 'AUTO HOOD') { b = dir === 'in' ? 'income' : 'direct_cost'; seg = 'GOVERNMENT'; media = 'AUTO_HOOD'; if (dir === 'out') head = 'Vendor Payment' }
  else if (t === 'OTHER MEDIA') { b = dir === 'in' ? 'income' : 'direct_cost'; seg = 'PRIVATE'; media = 'OTHER_MEDIA'; if (dir === 'out') head = 'Vendor Payment' }
  else if (t === 'PRIVATE LED' || t === 'LED' || t === 'LED CITIES') { b = dir === 'in' ? 'income' : 'direct_cost'; seg = 'PRIVATE'; media = 'LED_OTHER'; if (dir === 'out') head = 'Vendor Payment' }
  else if (t === 'COMMISSION') { b = 'common_expense'; head = 'Commission' }  // §169.1 settlement — netted vs the govt % accrual (not a 2nd cost)
  else if (t === 'UNTITLED ADVERTISING') { co = 'Untitled Advertising'; b = dir === 'in' ? 'income' : 'review' }
  else if (t === 'UNTITLED ADFLUX PVT LTD') { co = 'Untitled Adflux Pvt Ltd'; b = dir === 'in' ? 'income' : 'review' }
  else if (t === 'OTHER EXPENSE') { b = 'common_expense'; head = IMP_HCAT[hcat] || 'Other' }
  if (!head && (b === 'common_expense' || b === 'direct_cost' || b === 'review')) {
    // Narration match (owner 2026-08-07): a DEBIT whose particulars say "commission"
    // is a commission payout → Commission head. The P&L treats the Commission head as
    // a SETTLEMENT (cash out, NOT a fresh cost — the govt % accrual §169 is the cost),
    // so this never double-counts. No manual tag needed.
    if (dir === 'out' && du.includes('COMMISSION')) { head = 'Commission'; if (b === 'review') b = 'common_expense' }
    else if (du.includes('SALARY')) { head = 'Staff Salaries & Benefits'; if (b === 'review') b = 'common_expense' }
    else if (du.includes('FACEBOOK') || du.includes('GOOGLE')) head = 'Marketing & Promotion'
    else if (du.includes('TORRENT POWER')) head = 'Rent & Utilities'
  }
  // your own rules — only rescue rows the tag left as 'review'
  if (b === 'review' && rules && rules.length) {
    const hit = rules.find(rl => rl.is_active !== false && rl.pattern && du.includes(String(rl.pattern).toUpperCase()))
    if (hit) { if (hit.set_bucket) b = hit.set_bucket; if (hit.set_head) head = hit.set_head; if (hit.set_segment) seg = hit.set_segment }
  }
  if (!co) co = bankco   // every row in this account belongs to the account's company
  return { bucket: b, company: co, segment: seg, media_type: media, head }
}
// text date "dd/mm/yyyy" (or mm/dd) → Date. dd/mm tried first (Indian banks); `last`
// disambiguates the ambiguous ones by chronology. Returns null for non-text (Date/number).
function impDateText(v, last) {
  const m = String(v == null ? '' : v).trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (!m) return null
  let a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000
  const today = new Date(); const cands = []
  for (const [mo, d] of [[b, a], [a, b]]) { const dt = new Date(y, mo - 1, d); if (dt.getMonth() === mo - 1 && dt <= today) cands.push(dt) }
  if (!cands.length) return null
  if (last) cands.sort((p, q) => ((p < last) - (q < last)) || (Math.abs(p - last) - Math.abs(q - last)))
  return cands[0]
}
function impDate(v, last) {
  if (v == null || v === '') return null
  if (v instanceof Date) return (isNaN(v) || v > new Date()) ? null : v  // cellDates:true → real date; trust it (skip future/invalid)
  if (typeof v === 'number') return null // bare serial → untrusted, carry forward from neighbours
  return impDateText(v, last)
}
const impIso = (dt) => dt ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}` : null

function ImportTab() {
  const [banks, setBanks] = useState([]); const [heads, setHeads] = useState([])
  const [raw, setRaw] = useState(null); const [hdr, setHdr] = useState(0)
  const [map, setMap] = useState({}); const [bankId, setBankId] = useState('')
  const [busy, setBusy] = useState(false); const [result, setResult] = useState(null); const [err, setErr] = useState(null)
  const [rules, setRules] = useState([]); const [impCompany, setImpCompany] = useState('')
  const [nkw, setNkw] = useState(''); const [nbucket, setNbucket] = useState('common_expense'); const [nhead, setNhead] = useState('')
  const loadRules = useCallback(() => { supabase.from('finance_rules').select('*').order('priority').then(({ data }) => setRules(data || [])) }, [])

  useEffect(() => {
    supabase.from('bank_accounts').select('id, name').order('display_order').then(({ data }) => { setBanks(data || []); if (data && data[0]) setBankId(data[0].id) })
    supabase.from('finance_expense_heads').select('id, name').then(({ data }) => setHeads(data || []))
    loadRules()
  }, [loadRules])

  const addRule = async () => {
    const kw = nkw.trim(); if (!kw) return
    const { error } = await supabase.from('finance_rules').insert({ pattern: kw.toUpperCase(), match_type: 'contains', priority: 50, set_bucket: nbucket, set_head: nhead || null, is_active: true })
    if (error) return toastError(error, 'Could not add rule.')
    setNkw(''); setNhead(''); loadRules(); toastSuccess('Rule added.')
  }
  const delRule = async (id) => { await supabase.from('finance_rules').delete().eq('id', id); loadRules() }
  const reapply = async () => {
    setBusy(true)
    const { data } = await supabase.from('finance_transactions').select('id, description').eq('bucket', 'review').limit(5000)
    const headByName = Object.fromEntries(heads.map(h => [h.name, h.id]))
    // Phase 321 — group review rows by the target (bucket/segment/head) their
    // matching rule assigns, then ONE update per distinct set (chunked) instead
    // of one update per row (was up to 5000 sequential round-trips).
    const groups = new Map()
    for (const r of (data || [])) {
      const du = (r.description || '').toUpperCase()
      const hit = rules.find(rl => rl.is_active !== false && rl.pattern && du.includes(String(rl.pattern).toUpperCase()))
      if (!hit || !hit.set_bucket) continue
      const vals = { bucket: hit.set_bucket, segment: hit.set_segment || null, expense_head_id: hit.set_head ? (headByName[hit.set_head] || null) : null }
      const key = `${vals.bucket}|${vals.segment || ''}|${vals.expense_head_id || ''}`
      let g = groups.get(key)
      if (!g) { g = { vals, ids: [] }; groups.set(key, g) }
      g.ids.push(r.id)
    }
    let n = 0
    for (const { vals, ids } of groups.values()) {
      for (let i = 0; i < ids.length; i += 200) {
        const chunk = ids.slice(i, i + 200)
        const { error } = await supabase.from('finance_transactions').update(vals).in('id', chunk)
        if (!error) n += chunk.length
      }
    }
    setBusy(false); toastSuccess(`Re-tagged ${n} rows.`)
  }

  const onFile = async (file) => {
    setErr(null); setResult(null)
    try {
      const XLSX = await import('xlsx')
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })  // date cells → real Date objects (not corrupt serials)
      const ws = wb.Sheets[wb.SheetNames[0]]
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, blankrows: false })
      let h = 0
      for (let i = 0; i < Math.min(rows.length, 8); i++) { if ((rows[i] || []).filter(c => String(c == null ? '' : c).trim()).length >= 4) { h = i; break } }
      const header = (rows[h] || []).map(c => String(c == null ? '' : c).toLowerCase())
      const find = (...kw) => { const i = header.findIndex(c => kw.some(k => c.includes(k))); return i < 0 ? '' : i }
      const findAll = (...kw) => header.map((c, i) => (kw.some(k => c.includes(k)) ? i : -1)).filter(i => i >= 0)
      const drI = findAll('dr', 'debit'), crI = findAll('cr', 'credit'), tyI = findAll('expense type', 'type')
      setRaw(rows); setHdr(h)
      setMap({ date: find('date', 'tran date'), desc: find('narration', 'particular', 'description'),
        dr: drI[0] == null ? '' : drI[0], drtag: tyI[0] == null ? '' : tyI[0],
        cr: crI[0] == null ? '' : crI[0], crtag: (tyI[1] == null ? tyI[0] : tyI[1]) == null ? '' : (tyI[1] == null ? tyI[0] : tyI[1]),
        cat: find('category', 'expense catego'), receipt: find('receipt', 'chqno', 'cheque', 'ref') })
    } catch (e) { setErr('Could not read the file: ' + (e.message || e)) }
  }

  const doImport = async () => {
    setBusy(true); setErr(null)
    try {
      const bank = banks.find(b => b.id === bankId)
      const bankco = impCompany || (/adflux/i.test(bank && bank.name || '') ? 'Untitled Adflux Pvt Ltd' : 'Untitled Advertising')
      const headByName = Object.fromEntries(heads.map(h => [h.name, h.id]))
      const data = raw.slice(hdr + 1)
      const dcol = map.date
      // DATES — text cells are literal + reliable; some banks export CORRUPT serials that
      // SheetJS decodes to garbage Date objects (e.g. 1-Apr stored as the 3-Jan serial).
      // Anchor on the text dates, then pick the reading of the serial cells that keeps the
      // whole statement ASCENDING (bank rows are date-sorted): trust as-is (clean file) →
      // else reverse the DD/MM export swap (recovers exact dates) → else carry as estimated.
      let lastT = null
      const textDates = data.map(r => { const dt = impDateText(r[dcol], lastT); if (dt) lastT = dt; return dt })
      const nowD = new Date()
      const buildSeq = ms => data.map((r, i) => {
        if (textDates[i]) return textDates[i]
        const v = r[dcol]; if (!(v instanceof Date) || isNaN(v)) return null
        const o = ms(v); return (o && !isNaN(o) && o <= nowD) ? o : null
      })
      const isAsc = arr => { let p = null; for (const d of arr) { if (d) { if (p && d < p) return false; p = d } } return true }
      let dates
      if (textDates.some(Boolean)) {
        const trust = buildSeq(v => v)
        const unswap = buildSeq(v => new Date(v.getFullYear(), v.getDate(), v.getMonth() + 1))
        dates = isAsc(trust) ? trust : isAsc(unswap) ? unswap : buildSeq(() => null)
      } else {
        let last = null; dates = data.map(r => { const gd = impDate(r[dcol], last); if (gd) last = gd; return gd })
      }
      const filled = dates.slice(); let lg = null
      for (let i = 0; i < filled.length; i++) { if (filled[i]) lg = filled[i]; else if (lg) filled[i] = lg }
      let ng = null; for (let i = filled.length - 1; i >= 0; i--) { if (filled[i]) ng = filled[i]; else if (ng) filled[i] = ng }
      const num = v => { const n = parseFloat(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0 }
      const out = []; const occ = {}
      data.forEach((r, idx) => {
        const d = filled[idx]; if (!d) return
        const desc = String(r[map.desc] == null ? '' : r[map.desc])
        const hcat = map.cat !== '' ? String(r[map.cat] == null ? '' : r[map.cat]) : ''
        const est = dates[idx] == null
        const sides = []
        if (map.dr !== '' && num(r[map.dr])) sides.push(['out', num(r[map.dr]), map.drtag !== '' ? String(r[map.drtag] == null ? '' : r[map.drtag]) : ''])
        if (map.cr !== '' && num(r[map.cr])) sides.push(['in', num(r[map.cr]), map.crtag !== '' ? String(r[map.crtag] == null ? '' : r[map.crtag]) : ''])
        sides.forEach(([dir, amt, tag], si) => {
          const c = classifyImport(tag, dir, desc, hcat, bankco, rules)
          // P4 — content-based occurrence key (NOT the ephemeral row index): the Nth
          // identical (date, amount, direction, desc) row keeps the same key on every
          // import, so re-importing the SAME statement is idempotent (ignoreDuplicates
          // skips it) while two genuinely-different same-content rows both survive.
          const ck = `${impIso(d)}|${amt}|${dir}|${desc.slice(0, 26)}|${si}`
          const occN = occ[ck] || 0; occ[ck] = occN + 1
          out.push({ bank_account_id: bankId, txn_date: impIso(d), ref_no: map.receipt !== '' ? (String(r[map.receipt] == null ? '' : r[map.receipt]).trim() || null) : null, description: desc, amount: amt, direction: dir,
            bucket: c.bucket, company: c.company, segment: c.segment, media_type: c.media_type,
            expense_head_id: c.head ? (headByName[c.head] || null) : null, raw_tag: tag || null, source: 'import',
            dedupe_key: `${bank && bank.name}|${ck}|${occN}`,
            note: est ? 'date estimated (statement order)' : null })
        })
      })
      if (!out.length) { setErr('No rows found with that mapping — check the Date + Money In/Out columns.'); setBusy(false); return }
      // P1 re-import guard — the dedupe_key changed since the old backfill (content
      // vs row-index), so re-importing the SAME statement would NOT dedupe on the
      // key → silent double-count. Make it deterministic: if this bank already has
      // rows in the incoming date range, REPLACE that period (delete the prior
      // imported rows for this bank+range, keep the accountant's manual entries)
      // before inserting fresh. No "import anyway" click-through → no duplication.
      const isos = out.map(o => o.txn_date).sort()
      const { count: existing } = await supabase.from('finance_transactions')
        .select('id', { count: 'exact', head: true })
        .eq('bank_account_id', bankId).gte('txn_date', isos[0]).lte('txn_date', isos[isos.length - 1])
      if (existing && existing > 0) {
        const ok = await confirmDialog({
          title: 'This period is already loaded',
          message: `This account already has ${existing} transaction${existing > 1 ? 's' : ''} between ${fmtDate(isos[0])} and ${fmtDate(isos[isos.length - 1])}. Replace that period with this import? Manually-added rows are kept.`,
          confirmLabel: 'Replace this period', cancelLabel: 'Cancel', danger: true,
        })
        if (!ok) { setBusy(false); return }
        // Clear prior imported/backfilled rows for this bank+range; keep manual entries.
        const { error: delErr } = await supabase.from('finance_transactions')
          .delete()
          .eq('bank_account_id', bankId)
          .gte('txn_date', isos[0]).lte('txn_date', isos[isos.length - 1])
          .or('source.neq.manual,source.is.null')
        if (delErr) throw delErr
      }
      for (let i = 0; i < out.length; i += 200) {
        const { error } = await supabase.from('finance_transactions').upsert(out.slice(i, i + 200), { onConflict: 'dedupe_key', ignoreDuplicates: true })
        if (error) throw error
      }
      setResult({ total: out.length }); toastSuccess(`Imported ${out.length} rows.`)
    } catch (e) { setErr(e.message || String(e)) }
    setBusy(false)
  }

  const cols = raw ? (raw[hdr] || []).map((c, i) => ({ i, name: String(c == null ? '' : c) || `Col ${i + 1}` })) : []
  const ColSel = ({ field, label }) => (
    <div style={{ marginBottom: 9 }}>
      <label style={{ display: 'block', fontSize: 12, textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>{label}</label>
      <select value={map[field] === '' || map[field] == null ? '' : map[field]} onChange={e => setMap(m => ({ ...m, [field]: e.target.value === '' ? '' : +e.target.value }))} style={{ ...selStyle, width: '100%' }}>
        <option value="">— none —</option>{cols.map(c => <option key={c.i} value={c.i}>{c.name}</option>)}
      </select>
    </div>
  )

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 14 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>Smart auto-tagging <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>keyword → category, applied on every import</span></div>
          <button onClick={reapply} disabled={busy} style={{ background: 'var(--surface-2)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 999, padding: '6px 12px', fontSize: 12, fontWeight: 600, cursor: busy ? 'default' : 'pointer' }}>{busy ? 'Working…' : 'Re-apply to Review rows'}</button>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          {rules.map(rl => (
            <span key={rl.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, padding: '4px 9px', borderRadius: 6, background: 'var(--surface-2)', color: 'var(--text-muted)' }}>
              {rl.pattern} → {(BUCKET_OPTS.find(([k]) => k === rl.set_bucket) || [null, rl.set_bucket || '?'])[1]}{rl.set_head ? ' · ' + rl.set_head : ''}
              <span onClick={() => delRule(rl.id)} style={{ cursor: 'pointer', color: 'var(--text-subtle)', display: 'inline-flex' }}><Trash2 size={12} /></span>
            </span>
          ))}
          {rules.length === 0 && <span style={{ color: 'var(--text-subtle)', fontSize: 12.5 }}>No custom rules yet — built-in keyword rules still apply.</span>}
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input value={nkw} onChange={e => setNkw(e.target.value)} placeholder="Keyword in description (e.g. ZERODHA)" style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 6, padding: '7px 10px', color: 'var(--text)', fontSize: 13, minWidth: 210 }} />
          <span style={{ color: 'var(--text-subtle)' }}>→</span>
          <select value={nbucket} onChange={e => setNbucket(e.target.value)} style={selStyle}>{BUCKET_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <select value={nhead} onChange={e => setNhead(e.target.value)} style={selStyle}><option value="">Head (optional)</option>{heads.map(h => <option key={h.id} value={h.name}>{h.name}</option>)}</select>
          <button onClick={addRule} style={{ background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', borderRadius: 999, padding: '7px 16px', fontWeight: 700, fontSize: 13, cursor: 'pointer' }}>Add rule</button>
        </div>
      </Card>
      {!raw && (
        <label style={{ border: '2px dashed var(--border-strong, #475569)', borderRadius: 14, padding: '48px 20px', textAlign: 'center', color: 'var(--text-muted)', background: 'var(--surface)', cursor: 'pointer', display: 'block' }}>
          <input type="file" accept=".xlsx,.xls,.csv" style={{ display: 'none' }} onChange={e => e.target.files[0] && onFile(e.target.files[0])} />
          <div style={{ width: 64, height: 64, borderRadius: 14, margin: '0 auto 14px', display: 'grid', placeItems: 'center', background: 'var(--accent-soft, rgba(255,230,0,.14))', color: 'var(--accent, #FFE600)' }}><Upload size={30} /></div>
          <div style={{ fontSize: 16, fontWeight: 600, color: 'var(--text)' }}>Click to choose a bank statement</div>
          <div style={{ fontSize: 12.5, marginTop: 6 }}>Excel (.xlsx / .xls) or CSV &middot; already-imported rows are skipped automatically</div>
          {err && <div style={{ color: 'var(--danger)', fontSize: 13, marginTop: 10 }}>{err}</div>}
        </label>
      )}
      {raw && !result && (
        <>
          <Card>
            <CH>Tell me which column is which</CH>
            <div style={g2}>
              <div><ColSel field="date" label="Date" /><ColSel field="desc" label="Description" /><ColSel field="cr" label="Money In (Credit)" /><ColSel field="crtag" label="In category" /></div>
              <div><ColSel field="dr" label="Money Out (Debit)" /><ColSel field="drtag" label="Out category" /><ColSel field="cat" label="Expense head column (optional)" /><ColSel field="receipt" label="Receipt No (optional)" />
                <div style={{ marginBottom: 9 }}><label style={{ display: 'block', fontSize: 12, textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>Which bank</label>
                  <select value={bankId} onChange={e => setBankId(e.target.value)} style={{ ...selStyle, width: '100%' }}>{banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
                <div style={{ marginBottom: 9 }}><label style={{ display: 'block', fontSize: 12, textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>Company</label>
                  <select value={impCompany} onChange={e => setImpCompany(e.target.value)} style={{ ...selStyle, width: '100%' }}><option value="">Auto (from bank / tag)</option>{COMPANIES.map(c => <option key={c} value={c}>{c}</option>)}</select></div>
              </div>
            </div>
          </Card>
          <Card style={{ padding: 0, overflow: 'hidden' }}>
            <div style={{ padding: '12px 16px 0', fontSize: 12, color: 'var(--text-subtle)' }}>Preview (first 6 rows)</div>
            <div style={{ overflowX: 'auto', padding: 8 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                <thead><tr>{cols.map(c => <th key={c.i} style={thL}>{c.name}</th>)}</tr></thead>
                <tbody>{raw.slice(hdr + 1, hdr + 7).map((r, i) => <tr key={i}>{cols.map(c => <td key={c.i} style={tdL}>{String(r[c.i] == null ? '' : r[c.i]).slice(0, 18)}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </Card>
          {err && <div style={{ color: 'var(--danger)', fontSize: 13 }}>{err}</div>}
          <div style={{ display: 'flex', gap: 10 }}>
            <button onClick={doImport} disabled={busy || map.date === '' || (map.dr === '' && map.cr === '')} style={{ background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', borderRadius: 999, padding: '10px 20px', fontWeight: 700, fontSize: 14, cursor: busy ? 'default' : 'pointer', opacity: busy ? 0.6 : 1 }}>{busy ? 'Importing…' : 'Import transactions'}</button>
            <button onClick={() => { setRaw(null); setErr(null) }} style={{ background: 'transparent', color: 'var(--text-muted)', border: '1px solid var(--border)', borderRadius: 999, padding: '10px 20px', fontWeight: 600, fontSize: 14, cursor: 'pointer' }}>Choose another file</button>
          </div>
        </>
      )}
      {result && (
        <Card style={{ textAlign: 'center', padding: 40 }}>
          <div style={{ color: 'var(--success)', marginBottom: 10 }}><CheckCircle2 size={40} /></div>
          <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text)' }}>Imported {result.total} rows</div>
          <div style={{ fontSize: 13, color: 'var(--text-subtle)', marginTop: 6 }}>Open the Register to review + tag. Duplicates were skipped automatically.</div>
          <button onClick={() => { setRaw(null); setResult(null) }} style={{ marginTop: 16, background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', borderRadius: 999, padding: '9px 18px', fontWeight: 700, cursor: 'pointer' }}>Import another</button>
        </Card>
      )}
    </div>
  )
}

/* ── Register (detailed, month-grouped, all dropdowns) ── */
const COMPANIES = ['Untitled Advertising', 'Untitled Adflux Pvt Ltd', 'Trade Venture']
// manual add-transaction: the accountant's Type dropdown (classifyImport derives the rest)
const MANUAL_TAGS = ['Untitled Advertising', 'GSRTC', 'AUTO HOOD', 'Other Media', 'Private LED',
  'Personal', 'Common Expense', 'Other Expense', 'Commission', 'SWEEP', 'LOAN FROM FRIEND', 'TAX']
// reverse of classifyImport: a row's bucket/media/company/head → its Type tag (for the Register's one-column view)
function tagOf(r, headName) {
  const b = r.bucket, m = r.media_type
  if (b === 'internal_transfer') return 'SWEEP'
  if (b === 'owner_drawings') return 'Personal'
  if (b === 'loan_in' || b === 'loan_out') return 'LOAN FROM FRIEND'
  if (b === 'tax') return 'TAX'
  if (b === 'income' || b === 'direct_cost') {
    if (m === 'GSRTC_LED') return 'GSRTC'
    if (m === 'AUTO_HOOD') return 'AUTO HOOD'
    if (m === 'OTHER_MEDIA') return 'Other Media'
    if (m === 'LED_OTHER') return 'Private LED'
    if (r.company === 'Untitled Advertising') return 'Untitled Advertising'
    return ''
  }
  if (b === 'common_expense') return headName === 'Commission' ? 'Commission' : 'Common Expense'
  return ''
}
const BUCKET_OPTS = [
  ['income', 'Income'], ['direct_cost', 'Direct Cost'], ['common_expense', 'Common / Overhead'],
  ['owner_drawings', 'Owner Drawings'], ['investment', 'Investment'], ['asset', 'Asset'],
  ['loan_in', 'Loan In'], ['loan_out', 'Loan Out'], ['internal_transfer', 'Transfer'], ['tax', 'Tax'], ['review', 'Review'],
]
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
function monthLabel(ym) { const [y, m] = (ym || '').split('-'); return m ? `${MONTHS[+m - 1]}-${y.slice(2)}` : ym }

function RegisterTab() {
  const [rows, setRows] = useState([]); const [banks, setBanks] = useState([]); const [heads, setHeads] = useState([])
  const [limit, setLimit] = useState(500) // Phase 323 (audit M2) — render only the first N rows (grows to the 1060+ fetch)
  const [loading, setLoading] = useState(true); const [fBucket, setFBucket] = useState('all'); const [fBank, setFBank] = useState('all'); const [q, setQ] = useState('')
  const [fCompany, setFCompany] = useState('all'); const [fSegment, setFSegment] = useState('all'); const [fMonth, setFMonth] = useState('all')
  const [hideSweep, setHideSweep] = useState(false)   // show all by default (hiding all-transfer imports looked empty); chip to declutter
  const [selected, setSelected] = useState(() => new Set())
  const EMPTY_AF = { date: istTodayISO(), desc: '', amount: '', dir: 'out', tag: '', bank: '' }
  const [addOpen, setAddOpen] = useState(false); const [af, setAf] = useState(EMPTY_AF)
  const [saving, setSaving] = useState(false); const savingRef = useRef(false)

  const load = useCallback(async () => {
    setLoading(true)
    const [baRes, hRes] = await Promise.all([
      supabase.from('bank_accounts').select('id, name').order('display_order'),
      supabase.from('finance_expense_heads').select('id, name').order('display_order'),
    ])
    setBanks(baRes.data || []); setHeads(hRes.data || [])
    const PAGE = 1000; let all = []; let from = 0
    for (;;) {
      const { data, error } = await supabase.from('finance_transactions')
        .select('id, txn_date, ref_no, description, amount, direction, bucket, company, segment, media_type, expense_head_id, bank_account_id, raw_tag, note, counts_as_revenue')
        .order('txn_date', { ascending: false }).range(from, from + PAGE - 1)
      if (error) { toastError(error, 'Could not load.'); break }
      all = all.concat(data || [])
      if (!data || data.length < PAGE) break
      from += PAGE; if (from >= 20000) break
    }
    setRows(all); setLoading(false)
  }, [])
  useEffect(() => { load() }, [load])

  const patch = async (id, obj) => {
    setRows(rs => rs.map(r => r.id === id ? { ...r, ...obj } : r))
    const { error } = await supabase.from('finance_transactions').update(obj).eq('id', id)
    if (error) { toastError(error, 'Could not save.'); load() }
  }
  const del = async (r) => {
    if (!(await confirmDialog({ title: 'Delete this transaction?', message: r.description || '', confirmLabel: 'Delete', danger: true }))) return
    const { error } = await supabase.from('finance_transactions').delete().eq('id', r.id)
    if (error) toastError(error, 'Could not delete.'); else { setRows(rs => rs.filter(x => x.id !== r.id)); setSelected(s => { const n = new Set(s); n.delete(r.id); return n }); toastSuccess('Deleted.') }
  }
  const toggle = (id) => setSelected(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  const bulkDel = async () => {
    const ids = [...selected]; if (!ids.length) return
    if (!(await confirmDialog({ title: `Delete ${ids.length} transactions?`, message: 'This permanently removes them. Cannot be undone.', confirmLabel: `Delete ${ids.length}`, danger: true }))) return
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await supabase.from('finance_transactions').delete().in('id', ids.slice(i, i + 200))
      if (error) { toastError(error, 'Could not delete.'); load(); setSelected(new Set()); return }
    }
    const gone = new Set(ids)
    setRows(rs => rs.filter(x => !gone.has(x.id))); setSelected(new Set()); toastSuccess(`Deleted ${ids.length}.`)
  }

  const saveAdd = async () => {
    if (savingRef.current || saving) return
    const amt = parseFloat(String(af.amount).replace(/,/g, ''))
    if (!af.date || !isFinite(amt) || amt <= 0 || !af.bank) { toastError(null, 'Enter date, amount, and bank.'); return }
    savingRef.current = true; setSaving(true)
    const bank = banks.find(b => String(b.id) === String(af.bank))
    const bankco = /adflux/i.test((bank && bank.name) || '') ? 'Untitled Adflux Pvt Ltd' : 'Untitled Advertising'
    const c = classifyImport(af.tag, af.dir, af.desc, '', bankco, [])   // derive bucket/segment/media/head from the tag
    const headByName = Object.fromEntries(heads.map(h => [h.name, h.id]))
    const uid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
    const row = {
      bank_account_id: af.bank, txn_date: af.date, description: af.desc || null, amount: amt, direction: af.dir,
      bucket: c.bucket, company: c.company, segment: c.segment, media_type: c.media_type,
      expense_head_id: c.head ? (headByName[c.head] || null) : null,
      raw_tag: af.tag || null, source: 'manual', dedupe_key: `manual|${uid}`,
    }
    const { data, error } = await supabase.from('finance_transactions').insert(row)
      .select('id, txn_date, ref_no, description, amount, direction, bucket, company, segment, media_type, expense_head_id, bank_account_id, raw_tag, note').single()
    savingRef.current = false; setSaving(false)
    if (error) { toastError(error, 'Could not add transaction.'); return }
    setRows(rs => [data, ...rs]); setAf({ ...EMPTY_AF }); setAddOpen(false); toastSuccess('Transaction added.')
  }

  const headById = useMemo(() => Object.fromEntries(heads.map(h => [h.id, h.name])), [heads])
  const bulkRetag = async (tag) => {   // Set Type on all selected (per-row derive: direction/bank differ)
    const ids = [...selected]; if (!ids.length) return
    const headByName = Object.fromEntries(heads.map(h => [h.name, h.id])); const sel = new Set(ids)
    const upd = rows.filter(r => sel.has(r.id)).map(r => {
      const bank = banks.find(b => String(b.id) === String(r.bank_account_id))
      const bankco = /adflux/i.test((bank && bank.name) || '') ? 'Untitled Adflux Pvt Ltd' : 'Untitled Advertising'
      const c = classifyImport(tag, r.direction, r.description, '', bankco, [])
      return { id: r.id, bucket: c.bucket, company: c.company, segment: c.segment, media_type: c.media_type, expense_head_id: c.head ? (headByName[c.head] || null) : null, raw_tag: tag || null }
    })
    const byId = Object.fromEntries(upd.map(u => [u.id, u]))
    setRows(rs => rs.map(r => byId[r.id] ? { ...r, ...byId[r.id] } : r))
    // Phase 321 — group by the derived value-set (rows with the same direction/
    // bank classify identically) → one update per distinct set (chunked) instead
    // of one update per selected row.
    const groups = new Map()
    for (const u of upd) {
      const { id, ...obj } = u
      const key = JSON.stringify(obj)
      let g = groups.get(key)
      if (!g) { g = { obj, ids: [] }; groups.set(key, g) }
      g.ids.push(id)
    }
    for (const { obj, ids: gids } of groups.values()) {
      for (let i = 0; i < gids.length; i += 200) {
        const { error } = await supabase.from('finance_transactions').update(obj).in('id', gids.slice(i, i + 200))
        if (error) { toastError(error, 'Could not update.'); load(); return }
      }
    }
    toastSuccess(`Re-tagged ${upd.length}.`)
  }
  const retag = (r, tag) => {   // one Type dropdown → re-derive bucket/segment/company/media/head
    const bank = banks.find(b => String(b.id) === String(r.bank_account_id))
    const bankco = /adflux/i.test((bank && bank.name) || '') ? 'Untitled Adflux Pvt Ltd' : 'Untitled Advertising'
    const c = classifyImport(tag, r.direction, r.description, '', bankco, [])
    const headByName = Object.fromEntries(heads.map(h => [h.name, h.id]))
    patch(r.id, { bucket: c.bucket, company: c.company, segment: c.segment, media_type: c.media_type,
      expense_head_id: c.head ? (headByName[c.head] || null) : null, raw_tag: tag || null,
      ...(c.bucket !== 'income' ? { counts_as_revenue: false } : {}) })
  }

  const months = useMemo(() => [...new Set(rows.map(r => (r.txn_date || '').slice(0, 7)).filter(Boolean))].sort((a, b) => b.localeCompare(a)), [rows])
  const filtered = useMemo(() => rows.filter(r => {
    if (hideSweep && fBucket !== 'internal_transfer' && r.bucket === 'internal_transfer') return false  // own-account transfers = noise, hidden by default
    if (fBucket !== 'all' && r.bucket !== fBucket) return false
    if (fBank !== 'all' && String(r.bank_account_id) !== fBank) return false
    if (fCompany !== 'all' && r.company !== fCompany) return false
    if (fSegment !== 'all' && r.segment !== fSegment) return false
    if (fMonth !== 'all' && (r.txn_date || '').slice(0, 7) !== fMonth) return false
    if (q && !((r.description || '') + ' ' + (r.ref_no || '')).toLowerCase().includes(q.toLowerCase())) return false
    return true
  }), [rows, hideSweep, fBucket, fBank, fCompany, fSegment, fMonth, q])
  const sweepCount = rows.filter(r => r.bucket === 'internal_transfer').length
  // Phase 323 (audit M2) — accurate per-month subtotals from the FULL filtered
  // set, but render only the first `limit` rows: the Register grew to 1060+ rows,
  // each with two <select> dropdowns (~30k DOM nodes) + a full re-render on every
  // retag. Subtotals stay correct because they read monthTotals (full), not the
  // sliced rows.
  const monthTotals = useMemo(() => {
    const t = {}
    filtered.forEach(r => { const m = (r.txn_date || '').slice(0, 7); const g = (t[m] = t[m] || { inn: 0, out: 0, n: 0 }); const a = +r.amount || 0; if (r.direction === 'in') g.inn += a; else g.out += a; g.n += 1 })
    return t
  }, [filtered])
  const groups = useMemo(() => {
    const g = {}
    filtered.slice(0, limit).forEach(r => { const m = (r.txn_date || '').slice(0, 7); (g[m] = g[m] || []).push(r) })
    return Object.entries(g).sort((a, b) => b[0].localeCompare(a[0]))
  }, [filtered, limit])
  useEffect(() => { setLimit(500) }, [hideSweep, fBucket, fBank, fCompany, fSegment, fMonth, q]) // reset paging on filter change
  const reviewCount = rows.filter(r => r.bucket === 'review').length
  if (loading) return <Spin />

  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: 14, borderBottom: '1px solid var(--border)' }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{filtered.length} transactions <span style={{ color: 'var(--text-subtle)', fontWeight: 400 }}>&middot; edit any dropdown, dashboard updates live</span></div>
        {reviewCount > 0 && <span onClick={() => setFBucket('review')} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '4px 10px', borderRadius: 999, background: 'var(--danger-soft, rgba(239,68,68,.12))', color: 'var(--danger)' }}>{reviewCount} to sort</span>}
        {sweepCount > 0 && <span onClick={() => setHideSweep(h => !h)} style={{ cursor: 'pointer', fontSize: 12, fontWeight: 600, padding: '4px 10px', borderRadius: 999, background: 'var(--surface-2)', color: 'var(--text-muted)' }}>{hideSweep ? `${sweepCount} transfers hidden · show` : 'hide transfers'}</span>}
        {selected.size > 0 ? (
          <>
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent, #FFE600)' }}>{selected.size} selected:</span>
            <select value="" onChange={e => { if (e.target.value) bulkRetag(e.target.value === '__rev__' ? '' : e.target.value) }} style={selStyle}><option value="">Set type…</option>{MANUAL_TAGS.map(t => <option key={t} value={t}>{t}</option>)}<option value="__rev__">Review / to sort</option></select>
            <button onClick={bulkDel} style={{ background: 'var(--danger, #EF4444)', color: '#fff', border: 'none', borderRadius: 999, padding: '5px 13px', fontSize: 12, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}><Trash2 size={13} />Delete {selected.size}</button>
            <span onClick={() => setSelected(new Set())} style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-muted)' }}>clear</span>
          </>
        ) : (
          <span onClick={() => setSelected(new Set(filtered.map(r => r.id)))} style={{ cursor: 'pointer', fontSize: 12, color: 'var(--text-subtle)' }}>select all ({filtered.length})</span>
        )}
        <div style={{ flex: 1 }} />
        <button onClick={() => setAddOpen(o => !o)} style={{ background: addOpen ? 'var(--surface-2)' : 'var(--accent, #FFE600)', color: addOpen ? 'var(--text)' : 'var(--accent-fg, #0f172a)', border: '1px solid ' + (addOpen ? 'var(--border)' : 'transparent'), borderRadius: 999, padding: '6px 13px', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', display: 'inline-flex', gap: 6, alignItems: 'center' }}><Plus size={14} />{addOpen ? 'Close' : 'Add transaction'}</button>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7, background: 'var(--surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px' }}>
          <Search size={14} style={{ color: 'var(--text-subtle)' }} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search..." style={{ background: 'transparent', border: 'none', outline: 'none', color: 'var(--text)', fontSize: 13, width: 150 }} />
        </div>
        <select value={fMonth} onChange={e => setFMonth(e.target.value)} style={selStyle}><option value="all">Month: All</option>{months.map(m => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
        <select value={fCompany} onChange={e => setFCompany(e.target.value)} style={selStyle}><option value="all">Company: All</option>{COMPANIES.map(c => <option key={c} value={c}>{c}</option>)}</select>
        <select value={fSegment} onChange={e => setFSegment(e.target.value)} style={selStyle}><option value="all">Segment: All</option>{SEGMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={fBucket} onChange={e => setFBucket(e.target.value)} style={selStyle}><option value="all">Bucket: All</option>{BUCKET_OPTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <select value={fBank} onChange={e => setFBank(e.target.value)} style={selStyle}><option value="all">Bank: All</option>{banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
      </div>
      {addOpen && (() => {
        const inp = { background: 'var(--surface, #1e293b)', border: '1px solid var(--border)', borderRadius: 8, padding: '7px 10px', color: 'var(--text)', fontSize: 13, outline: 'none' }
        const lbl = { display: 'block', fontSize: 12, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }
        const dirBtn = (v, txt) => <button onClick={() => setAf(a => ({ ...a, dir: v }))} style={{ flex: 1, padding: '7px 0', fontSize: 12.5, fontWeight: 700, cursor: 'pointer', border: '1px solid var(--border)', background: af.dir === v ? (v === 'in' ? 'var(--success)' : 'var(--danger)') : 'transparent', color: af.dir === v ? '#fff' : 'var(--text-muted)', borderRadius: v === 'in' ? '8px 0 0 8px' : '0 8px 8px 0' }}>{txt}</button>
        return (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end', padding: '13px 14px', borderBottom: '1px solid var(--border)', background: 'var(--surface-2, #334155)' }}>
            <div><label style={lbl}>Date</label><input type="date" value={af.date} onChange={e => setAf(a => ({ ...a, date: e.target.value }))} style={{ ...inp, width: 150 }} /></div>
            <div><label style={lbl}>Money in / out</label><div style={{ display: 'flex', width: 140 }}>{dirBtn('in', 'In')}{dirBtn('out', 'Out')}</div></div>
            <div><label style={lbl}>Amount ₹</label><input inputMode="decimal" value={af.amount} onChange={e => setAf(a => ({ ...a, amount: e.target.value }))} placeholder="0" style={{ ...inp, width: 130, fontFamily: 'Space Grotesk' }} /></div>
            <div><label style={lbl}>Type (tag)</label><select value={af.tag} onChange={e => setAf(a => ({ ...a, tag: e.target.value }))} style={{ ...selStyle, minWidth: 160 }}><option value="">— review (sort later) —</option>{MANUAL_TAGS.map(t => <option key={t} value={t}>{t}</option>)}</select></div>
            <div><label style={lbl}>Bank</label><select value={af.bank} onChange={e => setAf(a => ({ ...a, bank: e.target.value }))} style={{ ...selStyle, minWidth: 150 }}><option value="">— pick bank —</option>{banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></div>
            <div style={{ flex: 1, minWidth: 180 }}><label style={lbl}>Description</label><input value={af.desc} onChange={e => setAf(a => ({ ...a, desc: e.target.value }))} placeholder="what was it for" style={{ ...inp, width: '100%' }} /></div>
            <button onClick={saveAdd} disabled={saving} style={{ background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', border: 'none', borderRadius: 999, padding: '8px 16px', fontSize: 13, fontWeight: 700, cursor: saving ? 'default' : 'pointer', opacity: saving ? 0.6 : 1 }}>{saving ? 'Saving…' : 'Save'}</button>
            <button onClick={() => { setAddOpen(false); setAf({ ...EMPTY_AF }) }} style={{ background: 'transparent', color: 'var(--text-muted)', border: '1px solid var(--border)', borderRadius: 999, padding: '8px 14px', fontSize: 13, cursor: 'pointer' }}>Cancel</button>
          </div>
        )
      })()}
      <div style={{ overflowX: 'auto', maxHeight: '72vh', overflowY: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 780 }}>
          <thead><tr style={{ position: 'sticky', top: 0, background: 'var(--surface)', zIndex: 2 }}>
            <th style={{ ...thL, width: 30 }}><input type="checkbox" checked={filtered.length > 0 && filtered.every(r => selected.has(r.id))} onChange={e => setSelected(e.target.checked ? new Set(filtered.map(r => r.id)) : new Set())} /></th>
            <th style={thL}>Date</th><th style={thL}>Description</th><th style={thR}>Amount</th>
            <th style={thL}>Type</th><th style={thL}>Bank</th><th style={thL}></th>
          </tr></thead>
          <tbody>
            {groups.flatMap(([m, rs]) => {
              // Phase 323 (audit M2) — subtotals + count from the FULL month, not the sliced rows.
              const mt = monthTotals[m] || { inn: 0, out: 0, n: rs.length }
              const inn = mt.inn, out = mt.out
              const head = (
                <tr key={'h' + m} style={{ background: 'var(--surface-2, #334155)' }}>
                  <td style={{ ...tdL, fontWeight: 700, color: 'var(--accent, #FFE600)', fontFamily: 'Space Grotesk', whiteSpace: 'nowrap' }} colSpan={4}>{monthLabel(m)} <span style={{ color: 'var(--text-subtle)', fontWeight: 400, fontSize: 12 }}>&middot; {mt.n} txns</span></td>
                  <td style={{ ...tdL, fontSize: 12 }} colSpan={3}><span style={{ color: 'var(--success)' }}>In {fmtINR(inn)}</span> &nbsp; <span style={{ color: 'var(--danger)' }}>Out {fmtINR(out)}</span> &nbsp; <b>Net {fmtINR(inn - out)}</b></td>
                </tr>
              )
              const trs = rs.map(r => {
                const bLbl = (BUCKET_OPTS.find(([k]) => k === r.bucket) || [, '—'])[1]
                const segTxt = r.segment ? (r.segment === 'GOVERNMENT' ? 'Govt' : 'Pvt') + (r.media_type ? '·' + r.media_type : '') : ''
                const bHint = bLbl + (segTxt ? ' · ' + segTxt : '')
                return (
                  <tr key={r.id} style={{ background: selected.has(r.id) ? 'rgba(255,230,0,.08)' : r.bucket === 'review' ? 'rgba(245,158,11,.06)' : undefined }}>
                    <td style={tdL}><input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} /></td>
                    <td style={{ ...tdL, whiteSpace: 'nowrap', fontFamily: 'Space Grotesk' }}>{fmtDate(r.txn_date)}{r.note ? <span title={r.note} style={{ color: 'var(--warning)', marginLeft: 4 }}>~</span> : ''}</td>
                    <td style={{ ...tdL, maxWidth: 260 }} title={r.description}><div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.description}</div>{r.ref_no ? <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>Receipt {r.ref_no}</div> : null}</td>
                    <td style={{ ...tdR, color: r.direction === 'in' ? 'var(--success)' : 'var(--text)' }}>{r.direction === 'in' ? '+' : ''}{fmtINR(r.amount)}</td>
                    <td style={tdL}>
                      <select value={tagOf(r, headById[r.expense_head_id])} onChange={e => retag(r, e.target.value)} style={selStyle}><option value="">Review / to sort</option>{MANUAL_TAGS.map(t => <option key={t} value={t}>{t}</option>)}</select>
                      <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 2 }}>{bHint}</div>
                      {r.bucket === 'income' && r.direction === 'in' && (
                        <label style={{ display: 'flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-muted)', marginTop: 3, cursor: 'pointer' }} title="A payment received before the CRM was used: count it as revenue (amount as typed, no GST removed)">
                          <input type="checkbox" checked={!!r.counts_as_revenue} onChange={e => patch(r.id, { counts_as_revenue: e.target.checked, reconcile_ignored: e.target.checked ? true : r.reconcile_ignored })} />
                          Old payment (before CRM) - count as revenue
                        </label>
                      )}
                    </td>
                    <td style={tdL}><select value={r.bank_account_id || ''} onChange={e => patch(r.id, { bank_account_id: e.target.value })} style={selStyle}>{banks.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></td>
                    <td style={tdL}><span onClick={() => del(r)} style={{ cursor: 'pointer', color: 'var(--text-subtle)', display: 'inline-flex' }} title="Delete"><Trash2 size={15} /></span></td>
                  </tr>
                )
              })
              return [head, ...trs]
            })}
          </tbody>
        </table>
        {filtered.length === 0 && <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-subtle)' }}>No transactions match.</div>}
        {/* Phase 323 (audit M2) — reveal the rest of the sliced rows on demand. */}
        {filtered.length > limit && (
          <div style={{ padding: 14, textAlign: 'center', borderTop: '1px solid var(--border)', display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <span style={{ color: 'var(--text-subtle)', fontSize: 12, alignSelf: 'center' }}>Showing {limit} of {filtered.length}</span>
            <button onClick={() => setLimit(l => l + 500)} style={{ padding: '6px 14px', borderRadius: 8, border: '1px solid var(--border)', background: 'var(--surface)', color: 'var(--text)', cursor: 'pointer', fontSize: 12.5 }}>Show more</button>
            <button onClick={() => setLimit(filtered.length)} style={{ padding: '6px 14px', borderRadius: 8, border: 'none', background: 'var(--accent, #FFE600)', color: 'var(--accent-fg, #0f172a)', cursor: 'pointer', fontSize: 12.5, fontWeight: 600 }}>Show all {filtered.length}</button>
          </div>
        )}
      </div>
    </Card>
  )
}
