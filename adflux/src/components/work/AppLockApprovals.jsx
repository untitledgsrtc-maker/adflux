// src/components/work/AppLockApprovals.jsx
//
// Phase 748 - admin queue of people locked out of the app (GPS or internet off 3 times
// in a day). Mounted on /pending-approvals. Unlock goes through the unlock_app function;
// after it the person's count starts again from zero.

import { Face } from './Face'
import { useCallback, useEffect, useState } from 'react'
import { Lock, LockOpen } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'

const fmt = (iso) => new Date(iso).toLocaleString('en-IN', {
  timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
})

export default function AppLockApprovals() {
  const [rows, setRows] = useState([])
  const [actingId, setActingId] = useState(null)

  const load = useCallback(async () => {
    const { data: locks } = await supabase.from('app_locks')
      .select('id, user_id, locked_at, off_count, detail').is('unlocked_at', null).order('locked_at', { ascending: false })
    if (!locks?.length) { setRows([]); return }
    const { data: us } = await supabase.from('users').select('id, name').in('id', locks.map(l => l.user_id))
    const nameById = Object.fromEntries((us || []).map(u => [u.id, u.name]))
    setRows(locks.map(l => ({ ...l, name: nameById[l.user_id] || 'Rep' })))
  }, [])

  useEffect(() => { load() }, [load])

  async function unlock(row) {
    if (actingId) return
    if (!(await confirmDialog({
      title: `Unlock the app for ${row.name}?`,
      message: 'They can use the app again straight away. Their count starts again from zero.',
      confirmLabel: 'Unlock',
    }))) return
    setActingId(row.id)
    const { error } = await supabase.rpc('unlock_app', { p_lock_id: row.id, p_note: null })
    setActingId(null)
    if (error) { toastError(error, 'Could not unlock: ' + error.message); return }
    toastSuccess(`${row.name} is unlocked.`)
    load()
  }

  if (!rows.length) return null

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
        <Lock size={16} strokeWidth={1.6} /> App locked · {rows.length}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {rows.map(r => (
          <div key={r.id} className="v2d-panel" style={{ padding: 14 }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}><Face id={r.user_id} name={r.name} size={24} />{r.name}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              Locked {fmt(r.locked_at)} · GPS or internet off {r.off_count} times
            </div>
            {r.detail && <div style={{ fontSize: 13, color: 'var(--text)', marginTop: 8 }}>{r.detail}</div>}
            <button
              className="v2d-btn"
              onClick={() => unlock(r)}
              disabled={actingId === r.id}
              style={{ width: '100%', minHeight: 40, marginTop: 12, justifyContent: 'center' }}
            >
              <LockOpen size={14} strokeWidth={1.6} /> Unlock
            </button>
          </div>
        ))}
      </div>
    </div>
  )
}
