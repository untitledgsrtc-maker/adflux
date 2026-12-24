// src/components/work/PhoneHealthCard.jsx
//
// Phase 725 — "whose phone is set up wrong", from the new app's own report
// (device_health_status view, Phase 710). Admin / co_owner. Shows nothing until
// at least one phone runs the new app, so it adds no noise before the rollout.
// One line per person: OK, or the first thing to fix on that phone.

import { Face } from './Face'
import { useCallback, useEffect, useState } from 'react'
import { Smartphone, CheckCircle2, AlertTriangle, ChevronDown } from 'lucide-react'
import { supabase } from '../../lib/supabase'

const WHEN = (iso) => iso
  ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false })
  : 'never'

const TEXT = {
  ok: 'Phone is set up correctly',
  old_app: 'Still on the old app - needs the new app installed',
  no_app: 'New app not installed yet',
}

export default function PhoneHealthCard() {
  const [rows, setRows] = useState(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)   // closed by default, tap the head to open

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('device_health_status')
      .select('user_id, name, role, status, fix_text, brand, model, reported_at, last_upload_at, queue_len, recorder_files_found')
      .order('name')
    if (error) { setFailed(true); return }
    setFailed(false)
    setRows(data || [])
  }, [])

  useEffect(() => { load() }, [load])

  if (failed || !rows) return null
  if (!rows.some(r => r.status === 'ok' || r.status === 'needs_fix')) return null   // nobody on the new app yet

  const order = { needs_fix: 0, old_app: 1, no_app: 2, ok: 3 }
  const sorted = [...rows].sort((a, b) => (order[a.status] - order[b.status]) || String(a.name).localeCompare(String(b.name)))
  const bad = rows.filter(r => r.status === 'needs_fix').length

  return (
    <div className="lead-card" style={{ marginBottom: 14 }}>
      <button type="button" className="lead-card-head" onClick={() => setOpen(o => !o)} aria-expanded={open}
        style={{ width: '100%', background: 'none', border: 0, color: 'inherit', textAlign: 'left', cursor: 'pointer', font: 'inherit', minHeight: 44 }}>
        <div>
          <div className="lead-card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Smartphone size={16} strokeWidth={1.6} /> Phone setup
          </div>
          <div className="lead-card-sub">
            {bad ? `${bad} phone${bad > 1 ? 's' : ''} need a setting changed` : 'Every phone on the new app is set up correctly'}
          </div>
        </div>
        <ChevronDown size={16} strokeWidth={1.6} style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' }} />
      </button>
      {open && <div style={{ display: 'grid', gap: 8 }}>
        {sorted.map(r => {
          const ok = r.status === 'ok'
          const tone = ok ? 'var(--success)' : r.status === 'needs_fix' ? 'var(--danger)' : 'var(--warning)'
          return (
            <div key={r.user_id} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', padding: '8px 0', borderTop: '1px solid var(--border)' }}>
              <span style={{ color: tone, display: 'inline-flex', marginTop: 2 }}>
                {ok ? <CheckCircle2 size={16} strokeWidth={1.6} /> : <AlertTriangle size={16} strokeWidth={1.6} />}
              </span>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)' }}><Face id={r.user_id} name={r.name} size={24} />{r.name}</div>
                <div style={{ fontSize: 13, color: ok ? 'var(--text-muted)' : 'var(--text)' }}>
                  {r.status === 'needs_fix' ? r.fix_text : TEXT[r.status]}
                </div>
                {(r.status === 'ok' || r.status === 'needs_fix') && (
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2, overflowWrap: 'anywhere' }}>
                    {[r.brand, r.model].filter(Boolean).join(' ')} · last sent {WHEN(r.last_upload_at)}
                    {r.queue_len ? ` · ${r.queue_len} waiting to send` : ''}
                    {r.recorder_files_found === 'yes' ? ' · call recordings found'
                      : r.recorder_files_found === 'no' ? ' · no call recordings on this phone' : ''}
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>}
    </div>
  )
}
