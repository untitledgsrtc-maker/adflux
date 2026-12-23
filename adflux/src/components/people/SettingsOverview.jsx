// src/components/people/SettingsOverview.jsx
//
// Phase 795 - People -> Settings overview (design board): the pay rules on one page.
// Every value is read live; nothing here changes how pay is worked out.
//  - Pay split + score: fixed in the pay engine (db/functions/monthly_score.sql: 70/30,
//    no variable below 50%, full from 75%); leave day-rate divisor from salary_policy.
//    Read-only on purpose - changing it is an owner-approved money change.
//  - Incentive: incentive_settings (edited in Settings -> Incentives); the "starts after
//    2 x salary" point is fixed in utils/incentiveCalc.js.
//  - Daily targets: score defaults (compute_daily_score: meetings 5, calls 50; connect 30%).
//  - Travel limits: city_da_ceilings, inline edit for admin / co-owner (same update the
//    Travel page makes; RLS ceilings_admin).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil, Loader2, Home } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { toastError, toastSuccess } from '../v2/Toast'
import { istCurrentMonthYM } from '../../utils/istDate'
import { peopleLink } from '../../utils/peopleLink'

const inr = n => '₹' + new Intl.NumberFormat('en-IN').format(Math.round(Number(n) || 0))

export default function SettingsOverview() {
  const navigate = useNavigate()
  const role = useAuthStore(s => s.profile?.role)
  const canEditCities = role === 'admin' || role === 'co_owner'
  const [d, setD] = useState(null)
  const [err, setErr] = useState('')

  async function load() {
    setErr('')
    const [pol, inc, cities] = await Promise.all([
      supabase.from('salary_policy').select('unpaid_divisor, unpaid_divisor_new, unpaid_divisor_from').order('effective_from', { ascending: false }).limit(1),
      supabase.from('incentive_settings').select('*').limit(1),
      supabase.from('city_da_ceilings').select('id, city_name, radius_km, bike_per_km, daily_da, hotel_rate, is_home, is_active, display_order').eq('is_active', true).order('display_order'),
    ])
    const e = pol.error || inc.error || cities.error
    if (e) { setErr(e.message); return }
    const p = pol.data?.[0]
    const ym = istCurrentMonthYM()
    const divisor = p?.unpaid_divisor_from && p?.unpaid_divisor_new && ym >= p.unpaid_divisor_from ? p.unpaid_divisor_new : (p?.unpaid_divisor || 26)
    setD({ divisor, inc: inc.data?.[0] || null, cities: cities.data || [] })
  }
  useEffect(() => { load() }, [])

  async function saveCity(row, field, raw) {
    const num = Math.max(0, Number(raw))
    if (raw === '' || Number.isNaN(num) || num === Number(row[field])) return
    const { error } = await supabase.from('city_da_ceilings').update({ [field]: num }).eq('id', row.id)
    if (error) { toastError(error, 'Could not save: ' + error.message); return }
    toastSuccess(`${row.city_name} updated.`)
    setD(o => ({ ...o, cities: o.cities.map(c => c.id === row.id ? { ...c, [field]: num } : c) }))
  }

  if (err) return <div className="so-err" role="alert">Could not load settings: {err} <button type="button" onClick={load}>Retry</button><style>{CSS}</style></div>
  if (!d) return <div className="so-card so-empty"><Loader2 size={18} strokeWidth={1.6} className="so-spin" /> Loading settings…<style>{CSS}</style></div>

  const inc = d.inc
  return (
    <div className="so">
      <div className="so-grid">
        <Card title="Pay split and score"
          rows={[['Base (always paid)', '70%'], ['Variable (by score)', '30%'], ['No variable below', '50% score'], ['Full variable from', '75% score'], ['Leave cut per day', `salary ÷ ${d.divisor}`], ['Sales and telecaller', 'salary ÷ 26']]}
          foot="Fixed in the pay engine. A change needs your sign-off, starts from a month you pick, and never moves months already paid." />
        <Card title="Incentive"
          action={<button type="button" className="so-btn" onClick={() => navigate(peopleLink('settings', { sub: 'incentives' }))}><Pencil size={14} strokeWidth={1.6} /> Edit</button>}
          rows={inc ? [
            ['Sales target', `${inc.default_multiplier} × salary`],
            ['Incentive starts after', '2 × salary'],
            ['New clients', `${Math.round(Number(inc.new_client_rate) * 1000) / 10}%`],
            ['Renewals', `${Math.round(Number(inc.renewal_rate) * 1000) / 10}%`],
            ['Bonus above target', inr(inc.default_flat_bonus)],
          ] : [['Not set', '—']]}
          foot="A person can have their own target on their profile." />
        <Card title="Daily targets (default)"
          rows={[['Meetings / day (sales)', '5'], ['Calls / day (telecaller)', '50'], ['Connect rate (telecaller)', '30%']]}
          foot="Used when a person has no target of their own. Set a person's own targets on their profile." />
      </div>

      <div className="so-card">
        <div className="so-ch">
          <h2>Travel limits by city · {d.cities.length}</h2>
          <span className="so-muted">{canEditCities ? 'Type a new value; it saves when you leave the box.' : 'Admin and co-owner can change these.'}</span>
        </div>
        <div className="so-scroll">
          <div className="so-row so-h"><span>City</span><span className="r">Home area</span><span className="r">Bike / km</span><span className="r">Daily DA</span><span className="r">Hotel limit</span></div>
          {d.cities.map(c => (
            <div key={c.id} className="so-row">
              <b className="so-city">{c.city_name}{c.is_home && <span className="so-chip"><Home size={12} strokeWidth={1.6} /> Home</span>}</b>
              <Num v={c.radius_km} suffix=" km" edit={canEditCities} label={`Home area for ${c.city_name} in km`} onSave={v => saveCity(c, 'radius_km', v)} />
              <Num v={c.bike_per_km} prefix="₹" edit={canEditCities} label={`Bike rate per km for ${c.city_name}`} onSave={v => saveCity(c, 'bike_per_km', v)} />
              <Num v={c.daily_da} prefix="₹" edit={canEditCities} label={`Daily DA for ${c.city_name}`} onSave={v => saveCity(c, 'daily_da', v)} />
              <Num v={c.hotel_rate} prefix="₹" edit={canEditCities} label={`Hotel limit for ${c.city_name}`} onSave={v => saveCity(c, 'hotel_rate', v)} />
            </div>
          ))}
        </div>
      </div>
      <div className="so-muted">DA and hotel are paid only through an approved claim, never automatically. A changed limit applies to days worked out after the change; for days already worked out use Recompute month on the Travel page.</div>
      <style>{CSS}</style>
    </div>
  )
}

function Card({ title, rows, foot, action }) {
  return (
    <div className="so-card">
      <div className="so-ch"><h2>{title}</h2>{action}</div>
      <div className="so-list">
        {rows.map(([a, b]) => <div key={a} className="so-li"><span>{a}</span><b className="so-num">{b}</b></div>)}
      </div>
      {foot && <p className="so-foot">{foot}</p>}
    </div>
  )
}

function Num({ v, prefix = '', suffix = '', edit, label, onSave }) {
  if (!edit) return <span className="r so-num">{prefix}{v ?? '—'}{suffix}</span>
  return (
    <span className="r so-edit">
      {prefix && <i>{prefix}</i>}
      <input type="number" min="0" inputMode="decimal" defaultValue={v ?? ''} aria-label={label}
        onBlur={e => onSave(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
      {suffix && <i>{suffix.trim()}</i>}
    </span>
  )
}

const CSS = `
  .so{display:flex;flex-direction:column;gap:16px}
  .so-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:16px}
  .so-card{background:var(--v2-bg-1,var(--surface));border:1px solid var(--v2-line,var(--border));border-radius:14px;overflow:hidden}
  .so-ch{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding:14px 18px;border-bottom:1px solid var(--v2-line,#334155)}
  .so-ch h2{margin:0;font:600 16px var(--v2-display,var(--font-display))}
  .so-list{padding:6px 18px}
  .so-li{display:flex;justify-content:space-between;gap:12px;padding:10px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px;color:var(--v2-ink-1,#cbd5e1)}
  .so-li:last-child{border-bottom:0}
  .so-num{font-family:var(--v2-display,var(--font-display));font-weight:600;font-variant-numeric:tabular-nums;color:var(--v2-ink-0,#f1f5f9);white-space:nowrap}
  .so-foot{margin:0;padding:0 18px 14px;font-size:13px;color:var(--v2-ink-2,#94a3b8);line-height:1.5}
  .so-muted{font-size:13px;color:var(--v2-ink-2,#94a3b8)}
  .so-btn{min-height:36px;padding:0 12px;border-radius:10px;border:1px solid var(--v2-line,#475569);background:transparent;color:var(--v2-ink-0,#f1f5f9);font:600 13px var(--font-sans,inherit);display:inline-flex;gap:6px;align-items:center;cursor:pointer;transition:background 120ms}
  .so-btn:hover{background:var(--v2-bg-2,#334155)}
  .so-btn:focus-visible,.so-edit input:focus-visible{outline:2px solid var(--v2-ink-0,#f1f5f9);outline-offset:2px}
  .so-scroll{overflow-x:auto}
  .so-row{display:grid;grid-template-columns:minmax(170px,1.4fr) repeat(4,minmax(110px,1fr));gap:12px;align-items:center;padding:0 18px;min-height:56px;min-width:640px;border-bottom:1px solid rgba(255,255,255,.06)}
  .so-row:last-child{border-bottom:0}
  .so-h{min-height:44px;font:600 12px var(--font-sans,inherit);letter-spacing:.08em;text-transform:uppercase;color:var(--v2-ink-2,#94a3b8)}
  .so-row .r{text-align:right;justify-self:end}
  .so-city{display:flex;gap:8px;align-items:center;font-weight:600}
  .so-chip{display:inline-flex;gap:4px;align-items:center;padding:2px 8px;border-radius:999px;font:600 12px var(--font-sans,inherit);background:var(--accent-soft,rgba(255,230,0,.14));color:var(--v2-yellow,#FFE600)}
  .so-edit{display:inline-flex;align-items:center;gap:4px;color:var(--v2-ink-2,#94a3b8);font-size:13px}
  .so-edit i{font-style:normal}
  .so-edit input{width:76px;height:36px;padding:0 8px;text-align:right;border-radius:10px;border:1px solid var(--v2-line,#334155);background:var(--v2-bg-2,#334155);color:var(--v2-ink-0,#f1f5f9);font:600 14px var(--v2-display,var(--font-display));transition:border-color 120ms}
  .so-edit input:hover{border-color:var(--v2-line-2,#475569)}
  .so-empty{padding:28px;text-align:center;color:var(--v2-ink-2,#94a3b8);display:flex;gap:8px;justify-content:center;align-items:center}
  .so-err{padding:12px 14px;border-radius:10px;background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444);font-size:13px}
  .so-err button{margin-left:8px;min-height:32px;padding:0 10px;border-radius:10px;border:1px solid currentColor;background:transparent;color:inherit;cursor:pointer}
  .so-spin{animation:spin 1s linear infinite}
`
