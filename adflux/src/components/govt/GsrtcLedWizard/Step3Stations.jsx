// src/components/govt/GsrtcLedWizard/Step3Stations.jsx
//
// Wizard Step 3 — pick GSRTC stations + edit per-row overrides.
//
// Defaults: daily_spots=100, spot_duration=10s, days=30 (the standard
// GSRTC contract). Owner can override per station per proposal — useful
// when a special tender lets us run more spots/day or a 60-day campaign
// at a specific station.
//
// Monthly cost per station = screens × daily_spots × days × DAVP rate.
// Live recalc as overrides change.

import { useMemo, useState } from 'react'
import { Search, X, ChevronDown } from 'lucide-react'
import { useGsrtcStations } from '../../../hooks/useGovtMasters'
import { formatINREnglish } from '../../../utils/gujaratiNumber'

const DEFAULT_DAILY = 100
const DEFAULT_DURATION = 10
const DEFAULT_DAYS = 30

// quote_cities.screens is an integer column: keep whole numbers of 1 or more, else empty.
const wholeNumber = v => { const n = Math.floor(Number(v)); return n >= 1 ? String(n) : '' }

/* Derive effective daily_spots / days / duration / monthly_cost
   for a single station given the current overrides for that station. */
export function effectiveValues(s, override) {
  const daily    = (override?.daily_spots_override   ?? null) || DEFAULT_DAILY
  const duration = (override?.spot_duration_sec_override ?? null) || DEFAULT_DURATION
  const days     = (override?.days_override          ?? null) || DEFAULT_DAYS
  // Per-proposal screens; empty / 0 falls back to the station master.
  const screens  = (override?.screens_override ?? null) || Number(s.screens_count) || 0
  // Phase 195 — per-proposal rate override (offer a discount off the master
  // DAVP grade rate). NULL / 0 falls back to the station master's rate.
  const rate     = (override?.rate_override ?? null) || Number(s.davp_per_slot_rate) || 0
  // Phase 247.4 — spot-duration multiplier: rate is per 10s slot → 20/30/40s = ×2/×3/×4.
  const monthly  = screens * daily * days * rate * ((duration > 0 ? duration : DEFAULT_DURATION) / DEFAULT_DURATION)
  return { daily, duration, days, screens, rate, monthly }
}

export function Step3Stations({ data, onChange }) {
  const { stations, loading } = useGsrtcStations()
  const selected  = data.selected_station_ids || []
  const overrides = data.station_overrides || {}   // { station_id: { daily_spots_override, days_override, spot_duration_sec_override } }
  // Phase 11k — search filter. Owner request (5 May 2026): "need
  // serch option" for the station list so reps can find Anand,
  // Vadodara etc. without scrolling through all 20. Matches against
  // both English and Gujarati names + category. Only filters the
  // VISIBLE rows — selection state and totals stay across all stations.
  const [search, setSearch] = useState('')
  // Phase 147.1 — bulk-set Daily applied to ALL selected stations at once.
  const [bulkDaily, setBulkDaily] = useState('')
  // Phase 195 — bulk-set the per-slot RATE by grade (A/B/C). Empty grade box =
  // leave that grade's rate at the master default. Owner: "change rate in bulk
  // according grade" — this proposal only (override), master untouched.
  const [bulkRates, setBulkRates] = useState({ A: '', B: '', C: '' })
  // Phase 247.5 — collapse the bulk tools (Daily / Duration / Rate) behind one
  // "Bulk edit" toggle so the header stays short; open only when needed. Plus a
  // bulk-set SPOT DURATION (owner request).
  const [bulkOpen, setBulkOpen] = useState(false)
  const [bulkDuration, setBulkDuration] = useState('')
  const [bulkScreens, setBulkScreens] = useState('')

  if (!loading && data.selected_station_ids === undefined && stations.length) {
    onChange({ selected_station_ids: stations.map(s => s.id) })
  }

  const filteredStations = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return stations
    return stations.filter(s => {
      const en = (s.station_name_en || '').toLowerCase()
      const gu = (s.station_name_gu || '').toLowerCase()
      const cat = (s.category || '').toLowerCase()
      return en.includes(q) || gu.includes(q) || cat.includes(q)
    })
  }, [stations, search])

  const monthlySum = useMemo(() => {
    return stations
      .filter(s => selected.includes(s.id))
      .reduce((sum, s) => sum + effectiveValues(s, overrides[s.id]).monthly, 0)
  }, [stations, selected, overrides])

  function toggle(id) {
    const has = selected.includes(id)
    onChange({
      selected_station_ids: has ? selected.filter(x => x !== id) : [...selected, id],
    })
  }
  function selectAll()  { onChange({ selected_station_ids: stations.map(s => s.id) }) }
  function selectNone() { onChange({ selected_station_ids: [] }) }

  function setOverride(stationId, field, value) {
    const num = value === '' ? null : Number(value)
    onChange({
      station_overrides: {
        ...overrides,
        [stationId]: { ...(overrides[stationId] || {}), [field]: num },
      },
    })
  }

  function resetOverrides(stationId) {
    const next = { ...overrides }
    delete next[stationId]
    onChange({ station_overrides: next })
  }

  // Phase 147.1 — apply the bulk Daily value to EVERY selected station's
  // override in one shot. Per-row overrides + the 100/10/30 defaults stay
  // intact; live recalc fires via the same station_overrides state.
  function applyBulk() {
    if (!selected.length || bulkDaily === '') return
    const next = { ...overrides }
    for (const id of selected) {
      next[id] = { ...(next[id] || {}), daily_spots_override: Number(bulkDaily) }
    }
    onChange({ station_overrides: next })
  }

  // Phase 247.5 — bulk-set the SPOT DURATION for every selected station.
  // Picking the default (10) stores null (no override); else the value.
  function applyBulkDuration() {
    if (!selected.length || bulkDuration === '') return
    const dur = Number(bulkDuration)
    const next = { ...overrides }
    for (const id of selected) {
      next[id] = { ...(next[id] || {}), spot_duration_sec_override: dur === DEFAULT_DURATION ? null : dur }
    }
    onChange({ station_overrides: next })
  }

  // Bulk-set screens for every selected station (this proposal only, master untouched).
  function applyBulkScreens() {
    if (!selected.length || !bulkScreens) return
    const next = { ...overrides }
    for (const id of selected) {
      next[id] = { ...(next[id] || {}), screens_override: Number(bulkScreens) }
    }
    onChange({ station_overrides: next })
  }

  // Phase 195 — apply the per-grade rate to every SELECTED station whose
  // category matches a filled grade box. Only touches rate_override; the
  // daily/days/duration overrides + master rate for other grades stay intact.
  function applyBulkRate() {
    const filled = Object.entries(bulkRates)
      .filter(([, v]) => v !== '' && !Number.isNaN(Number(v)))
    if (!selected.length || !filled.length) return
    const byGrade = Object.fromEntries(filled.map(([g, v]) => [g, Number(v)]))
    const next = { ...overrides }
    for (const s of stations) {
      if (!selected.includes(s.id)) continue
      const g = (s.category || '').toUpperCase()
      if (byGrade[g] == null) continue
      next[s.id] = { ...(next[s.id] || {}), rate_override: byGrade[g] }
    }
    onChange({ station_overrides: next })
  }

  if (loading) return <div className="govt-field__hint">Loading stations…</div>

  return (
    <div>
      <h2 className="govt-step__title">Select GSRTC Stations &amp; Adjust Per-Row</h2>
      <p className="govt-step__sub">
        Pick which stations to include. {selected.length} of {stations.length} selected.
        Combined monthly cost (1 month, before GST): <strong>₹{formatINREnglish(monthlySum)}</strong>.
        Change Screens / Daily / Duration / Days per row if this proposal differs from the station's own screens and the standard 100&nbsp;/&nbsp;10s&nbsp;/&nbsp;30d.
      </p>

      <div className="govt-list">
        <div className="govt-list__bulk" style={{ gap: 10 }}>
          <span style={{ color: 'var(--text-muted)' }}>Bulk:</span>
          {/* Phase 11k — search input */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            flex: '1 1 auto', maxWidth: 360,
            background: 'var(--surface-2)',
            border: '1px solid var(--surface-3)',
            borderRadius: 6,
            padding: '4px 10px',
          }}>
            <Search size={14} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              type="text"
              placeholder="Search station name (English or Gujarati) or category"
              value={search}
              onChange={e => setSearch(e.target.value)}
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: 'var(--text)',
                fontSize: 13,
                padding: 0,
              }}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                title="Clear search"
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                  padding: 0,
                  display: 'flex',
                }}
              >
                <X size={14} />
              </button>
            )}
          </div>
          <button type="button" onClick={selectAll}>Select all</button>
          <button type="button" onClick={selectNone}>Select none</button>
          <button
            type="button"
            onClick={() => setBulkOpen(o => !o)}
            style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 4 }}
          >
            Bulk edit
            <ChevronDown size={13} style={{ transform: bulkOpen ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
          </button>
        </div>

        {/* Phase 247.5 — bulk tools collapsed behind the "Bulk edit" toggle.
            Daily + Duration in one compact row; Rate-by-grade below. */}
        {bulkOpen && (<>
        <div className="govt-list__bulk" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--text)', fontWeight: 600 }}>Screens:</span>
          <input
            type="number" min="1" step="1" placeholder="10" aria-label="Screens for all selected stations"
            value={bulkScreens}
            onChange={e => setBulkScreens(wholeNumber(e.target.value))}
            style={{
              width: 90, textAlign: 'right',
              background: 'var(--surface-2)',
              border: '1px solid var(--border-strong, #475569)',
              borderRadius: 6, padding: '7px 10px',
              color: 'var(--text)', fontSize: 14, outline: 'none',
            }}
          />
          <button
            type="button"
            onClick={applyBulkScreens}
            disabled={selected.length === 0 || !bulkScreens}
          >
            Apply to {selected.length} selected
          </button>

          <span style={{ color: 'var(--text)', fontWeight: 600, marginLeft: 14 }}>Daily:</span>
          <input
            type="number" min="1" placeholder="150"
            value={bulkDaily}
            onChange={e => setBulkDaily(e.target.value)}
            style={{
              width: 90, textAlign: 'right',
              background: 'var(--surface-2)',
              border: '1px solid var(--border-strong, #475569)',
              borderRadius: 6, padding: '7px 10px',
              color: 'var(--text)', fontSize: 14, outline: 'none',
            }}
          />
          <button
            type="button"
            onClick={applyBulk}
            disabled={selected.length === 0 || bulkDaily === ''}
          >
            Apply
          </button>

          <span style={{ color: 'var(--text)', fontWeight: 600, marginLeft: 14 }}>Duration:</span>
          <select
            value={bulkDuration}
            onChange={e => setBulkDuration(e.target.value)}
            style={{
              background: 'var(--surface-2)',
              border: '1px solid var(--border-strong, #475569)',
              borderRadius: 6, padding: '7px 10px',
              color: 'var(--text)', fontSize: 14, outline: 'none',
            }}
          >
            <option value="">— sec —</option>
            {[10, 20, 30, 40, 50, 60].map(v => <option key={v} value={String(v)}>{v}s</option>)}
          </select>
          <button
            type="button"
            onClick={applyBulkDuration}
            disabled={selected.length === 0 || bulkDuration === ''}
          >
            Apply to {selected.length} selected
          </button>
        </div>

        {/* Phase 195 — bulk-set the per-slot RATE by grade. Fill any of A/B/C
            and Apply → every selected station of that grade gets the rate as a
            per-proposal override (master untouched). Empty grade box = leave it
            at the master DAVP rate. */}
        <div className="govt-list__bulk" style={{ gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--text)', fontWeight: 600 }}>
            Bulk set Rate by grade:
          </span>
          {['A', 'B', 'C'].map(g => (
            <span key={g} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className={`govt-pill govt-pill--${g}`}>{g}</span>
              <input
                type="number" min="0" step="0.01" placeholder="rate"
                value={bulkRates[g]}
                onChange={e => setBulkRates(prev => ({ ...prev, [g]: e.target.value }))}
                style={{
                  width: 84, textAlign: 'right',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border-strong, #475569)',
                  borderRadius: 6, padding: '7px 10px',
                  color: 'var(--text)', fontSize: 14, outline: 'none',
                }}
              />
            </span>
          ))}
          <button
            type="button"
            onClick={applyBulkRate}
            disabled={selected.length === 0
              || !['A', 'B', 'C'].some(g => bulkRates[g] !== '')}
          >
            Apply rate to selected
          </button>
        </div>
        </>)}

        {/* Header row */}
        <div
          className="govt-list__row govt-list__row--head gsrtc-row"
        >
          <span></span>
          <span>Station</span>
          <span style={{ textAlign: 'center' }}>Cat</span>
          <span style={{ textAlign: 'right' }}>Screens</span>
          <span style={{ textAlign: 'right' }}>Daily</span>
          <span style={{ textAlign: 'right' }}>Spot (s)</span>
          <span style={{ textAlign: 'right' }}>Days</span>
          <span style={{ textAlign: 'right' }}>Rate</span>
          <span style={{ textAlign: 'right' }}>Monthly</span>
        </div>

        {filteredStations.length === 0 && (
          <div
            className="govt-list__row"
            style={{
              gridTemplateColumns: '1fr',
              padding: '20px',
              textAlign: 'center',
              color: 'var(--text-muted)',
              fontStyle: 'italic',
            }}
          >
            No stations match "{search}". Clear the search to see all.
          </div>
        )}
        {filteredStations.map(s => {
          const isChecked = selected.includes(s.id)
          const ov = overrides[s.id] || {}
          const v = effectiveValues(s, ov)
          const hasOverride =
            ov.screens_override != null ||
            ov.daily_spots_override != null ||
            ov.spot_duration_sec_override != null ||
            ov.days_override != null ||
            ov.rate_override != null
          return (
            <div
              key={s.id}
              className="govt-list__row gsrtc-row"
              style={{ opacity: isChecked ? 1 : 0.55 }}
            >
              <span className="govt-list__check">
                <input type="checkbox" checked={isChecked} onChange={() => toggle(s.id)} />
              </span>
              <span className="govt-list__name">
                {s.station_name_en}
                <span className="govt-list__name-gu">{s.station_name_gu}</span>
                {hasOverride && (
                  <button
                    type="button"
                    onClick={() => resetOverrides(s.id)}
                    style={{
                      marginLeft: 8,
                      fontSize: 12,
                      padding: '1px 6px',
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                      background: 'transparent',
                      color: 'var(--accent)',
                      cursor: 'pointer',
                    }}
                  >
                    reset
                  </button>
                )}
              </span>
              <span className="gsrtc-cell" data-label="Cat" style={{ textAlign: 'center' }}>
                <span className={`govt-pill govt-pill--${s.category}`}>{s.category}</span>
              </span>
              {/* Placeholder = the station's own screens; type a value for this proposal only. */}
              <span className="gsrtc-cell" data-label="Screens">
                <input
                  type="number"
                  min="1"
                  step="1"
                  aria-label={`Screens at ${s.station_name_en}`}
                  placeholder={String(Number(s.screens_count) || 0)}
                  value={ov.screens_override ?? ''}
                  onChange={e => setOverride(s.id, 'screens_override', wholeNumber(e.target.value))}
                  disabled={!isChecked}
                  className="govt-input-cell"
                  style={{ maxWidth: 70, textAlign: 'right' }}
                />
              </span>
              <span className="gsrtc-cell" data-label="Daily">
                <input
                  type="number"
                  min="1"
                  placeholder={String(DEFAULT_DAILY)}
                  value={ov.daily_spots_override ?? ''}
                  onChange={e => setOverride(s.id, 'daily_spots_override', e.target.value)}
                  disabled={!isChecked}
                  className="govt-input-cell"
                  style={{ maxWidth: 70, textAlign: 'right' }}
                />
              </span>
              {/* Phase 247.4 — spot duration is a 10–60s dropdown; the rate is
                  per 10s slot so 20/30/40s multiply the cost ×2/×3/×4. Picking
                  the default (10) stores null = "no override". */}
              <span className="gsrtc-cell" data-label="Spot">
                <select
                  value={String(ov.spot_duration_sec_override ?? DEFAULT_DURATION)}
                  onChange={e => setOverride(s.id, 'spot_duration_sec_override', e.target.value === String(DEFAULT_DURATION) ? '' : e.target.value)}
                  disabled={!isChecked}
                  className="govt-input-cell"
                  style={{ maxWidth: 70, textAlign: 'right' }}
                >
                  {[10, 20, 30, 40, 50, 60].map(v => (
                    <option key={v} value={String(v)}>{v}s</option>
                  ))}
                </select>
              </span>
              <span className="gsrtc-cell" data-label="Days">
                <input
                  type="number"
                  min="1"
                  placeholder={String(DEFAULT_DAYS)}
                  value={ov.days_override ?? ''}
                  onChange={e => setOverride(s.id, 'days_override', e.target.value)}
                  disabled={!isChecked}
                  className="govt-input-cell"
                  style={{ maxWidth: 70, textAlign: 'right' }}
                />
              </span>
              {/* Phase 195 — per-slot rate. Placeholder = the master DAVP grade
                  rate; type a value to override it for this proposal only. */}
              <span className="gsrtc-cell" data-label="Rate">
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={String(Number(s.davp_per_slot_rate) || 0)}
                  value={ov.rate_override ?? ''}
                  onChange={e => setOverride(s.id, 'rate_override', e.target.value)}
                  disabled={!isChecked}
                  className="govt-input-cell"
                  style={{ maxWidth: 70, textAlign: 'right' }}
                />
              </span>
              <span className="govt-list__qty gsrtc-cell" data-label="Monthly">
                {isChecked ? `₹${formatINREnglish(v.monthly)}` : '—'}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function validateStep3Gsrtc(data) {
  if (!data.selected_station_ids?.length) return 'Pick at least one station.'
  return null
}
