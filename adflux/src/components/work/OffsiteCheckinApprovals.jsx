// src/components/work/OffsiteCheckinApprovals.jsx
//
// Phase 725 — admin queue for "I am checking in away from the office" requests
// (office check-in fence, Phase 707). Mounted on /pending-approvals.
// The person keeps working while this waits. Approve / Reject only sets the
// label on that day's check-in; it never removes the check-in or their work.
// Decisions go through decide_offsite_checkin (admin, co_owner).

import { Face } from './Face'
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, XCircle, Building2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError } from '../v2/Toast'

const fmtDay = (d) => new Date(d + 'T00:00:00+05:30').toLocaleDateString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', weekday: 'short',
})

export default function OffsiteCheckinApprovals() {
  const [rows, setRows] = useState([])
  const [actingId, setActingId] = useState(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('offsite_checkin_requests')
      .select('id, user_id, work_date, reason, lat, lng, created_at')
      .eq('status', 'pending').order('created_at', { ascending: false })
    if (error || !data?.length) { setRows([]); return }
    const { data: us } = await supabase.from('users').select('id, name').in('id', [...new Set(data.map(r => r.user_id))])
    const nameById = Object.fromEntries((us || []).map(u => [u.id, u.name]))
    setRows(data.map(r => ({ ...r, name: nameById[r.user_id] || 'Team member' })))
  }, [])

  useEffect(() => { load() }, [load])

  async function decide(row, approve) {
    if (actingId) return
    setActingId(row.id)
    const { error } = await supabase.rpc('decide_offsite_checkin', { p_request_id: row.id, p_approve: approve })
    setActingId(null)
    if (error) { toastError(error, 'Could not save: ' + error.message); return }
    setRows(prev => prev.filter(r => r.id !== row.id))
  }

  if (!rows.length) return null

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
        <Building2 size={16} strokeWidth={1.6} /> Check-in away from the office · {rows.length}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {rows.map(r => {
          const busy = actingId === r.id
          return (
            <div key={r.id} className="v2d-panel" style={{ padding: 14 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}><Face id={r.user_id} name={r.name} size={24} />{r.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {fmtDay(r.work_date)}
                {r.lat != null && r.lng != null && (
                  <> · <a href={`https://www.google.com/maps?q=${r.lat},${r.lng}`} target="_blank" rel="noreferrer"
                          style={{ color: 'var(--text-muted)', textDecoration: 'underline' }}>where they were</a></>
                )}
              </div>
              <div style={{ fontSize: 13, color: 'var(--text)', marginTop: 8 }}>"{r.reason}"</div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                <button className="v2d-btn v2d-btn--danger" onClick={() => decide(r, false)} disabled={busy} style={{ flex: 1, minHeight: 44 }}>
                  <XCircle size={14} strokeWidth={1.6} /> Reject
                </button>
                <button className="v2d-btn" onClick={() => decide(r, true)} disabled={busy} style={{ flex: 1, minHeight: 44 }}>
                  <CheckCircle2 size={14} strokeWidth={1.6} /> Approve
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
