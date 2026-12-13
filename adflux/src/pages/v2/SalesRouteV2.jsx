// src/pages/v2/SalesRouteV2.jsx
//
// Phase 857 - sales trial "Today's route" (design sales_minimal.html route()).
// Read only: km from daily_ta (the TA number), day start from work_sessions,
// done meetings from lead_activities minus the section 33 prefixes.
// Map = the shared RepMapPanel (own pins + today's GPS line; its km label is the same daily_ta number).

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import RepMapPanel from '../../components/leads/RepMapPanel'
import '../../styles/tc-new.css'

const time = t => new Date(t).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })   // 12:44 PM, as the design

export default function SalesRouteV2() {
  const profile = useAuthStore(s => s.profile)
  const [data, setData] = useState(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!profile?.id) return
    const day = istTodayISO()
    const start = `${day}T00:00:00+05:30`
    Promise.all([
      supabase.from('daily_ta').select('km_traveled').eq('user_id', profile.id).eq('ta_date', day).maybeSingle(),
      supabase.from('work_sessions').select('check_in_at').eq('user_id', profile.id).eq('work_date', day).maybeSingle(),
      supabase.from('lead_activities').select('id, created_at, notes, leads(name, company)').eq('created_by', profile.id)
        .in('activity_type', ['meeting', 'site_visit']).gte('created_at', start)
        .not('notes', 'like', 'Meeting scheduled%').not('notes', 'like', "I'm here · auto-check-in%")
        .order('created_at'),
    ]).then(([ta, ws, mt]) => {
      const e = ta.error || ws.error || mt.error
      if (e) { setErr(e.message); return }
      setData({ km: Number(ta.data?.km_traveled || 0), start: ws.data?.check_in_at, meetings: mt.data || [] })
    })
  }, [profile?.id])

  const rows = data ? [
    ...(data.start ? [[data.start, 'Day started', '']] : []),
    ...data.meetings.map(m => [m.created_at, 'Meeting', m.leads?.name || m.leads?.company || 'Lead']),
  ] : []
  return (
    <div className="tcn pg">
      <TcBar title="Today's route" sub={data ? `${data.km.toFixed(1)} km so far` : ''} back={['/tc/me', 'Back to Me']} />
      {profile?.id && <RepMapPanel userId={profile.id} defaultCollapsed={false} />}
      {err ? <div className="err" role="alert">Could not load your route: {err}</div>
        : !data ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : rows.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>Your day has not started yet.</span></div></div></div>
        : <div className="list">{rows.map(([t, a, b], i) => (
            <div key={i} className="row"><span className="time num">{time(t)}</span><div className="tx"><b>{b || a}</b>{b && <span>{a}</span>}</div></div>
          ))}</div>}
      <p className="lead-in" style={{ marginTop: 12 }}>Km is counted from GPS while the day is on. It pays travel at ₹3 a km.</p>
    </div>
  )
}
