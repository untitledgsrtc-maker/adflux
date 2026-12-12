// src/pages/v2/TcLeaveV2.jsx
//
// Telecaller redesign step 2 - "My Leave" (design: telecaller_minimal.html leave()).
// New address /tc/leave. Reads the same leaves rows as RepLeaveHistory (my-offer);
// "Request leave" opens the existing RequestLeaveModal (its own save, unchanged).

import { useEffect, useState } from 'react'
import { Loader2, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { RequestLeaveModal } from '../../components/leads/RepDayTools'
import { toastSuccess } from '../../components/v2/Toast'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const TYPE = { personal: 'Personal', sick: 'Sick', vacation: 'Vacation', bereavement: 'Bereavement', other: 'Other', casual: 'Casual', emergency: 'Emergency' }
const fmt = iso => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
const label = s => String(s || '').replace(/_/g, ' ').replace(/^./, ch => ch.toUpperCase())

export default function TcLeaveV2() {
  const profile = useAuthStore(s => s.profile)
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [open, setOpen] = useState(false)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    setErr('')
    supabase.from('leaves')
      .select('id, leave_date, leave_type, reason, status, is_half_day, is_paid_request')
      .eq('user_id', profile.id)
      .order('leave_date', { ascending: false })
      .limit(50)
      .then(({ data, error }) => { if (off) return; if (error) setErr(error.message); else setRows(data || []) })
    return () => { off = true }
  }, [profile?.id, tick])

  const allApproved = rows?.length > 0 && rows.every(r => r.status === 'approved')

  return (
    <div className="tcn pg">
      <TcBar title="My Leave" back={['/tc/pay', 'Back to My Pay']} />
      <button type="button" className="sec" style={{ width: '100%', marginBottom: 12 }} onClick={() => setOpen(true)}>
        <Plus size={16} strokeWidth={1.6} />Request leave
      </button>
      <div className="sh"><b>Your leave</b>{allApproved && <span>all approved</span>}</div>
      {err ? <div className="err" role="alert">Could not load your leave: {err}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : rows.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No leave taken yet.</span></div></div></div>
        : <div className="list">{rows.map(r => {
            const pending = r.status === 'pending'
            const rejected = r.status === 'rejected'
            const tag = pending ? ['Waiting for HR', 't-cb'] : rejected ? ['Not approved', 't-rose'] : r.is_paid_request ? ['Paid', 't-green'] : ['Unpaid', 't-old']
            return (
              <div key={r.id} className="row">
                <div className="tx"><b>{fmt(r.leave_date)}</b><span>{TYPE[r.leave_type] || label(r.leave_type) || 'Leave'}{r.is_half_day ? ' · half day' : ''}</span></div>
                <span className={`tag ${tag[1]}`}>{tag[0]}</span>
              </div>
            )
          })}</div>}
      {open && profile?.id && (
        <RequestLeaveModal userId={profile.id} onClose={() => setOpen(false)}
          onSaved={() => { toastSuccess('Leave request sent. HR or admin will approve.'); setOpen(false); setTick(t => t + 1) }} />
      )}
    </div>
  )
}
