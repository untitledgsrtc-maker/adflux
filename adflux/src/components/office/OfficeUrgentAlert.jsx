// src/components/office/OfficeUrgentAlert.jsx - full-screen "Urgent job" alert for the new office pages (owner 16 Dec 2026:
// on every office page, not only Today). Listens for a new job given to this person; urgent ones pop up, vibrate and,
// inside the Windows app, bring the window to the front. Start now = the same work_clock_start save as the Today page.
import { useEffect, useRef, useState } from 'react'
import { Play, AlertTriangle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { workRpc } from '../../utils/workFinish'
import { useAuth } from '../../hooks/useAuth'
import { istTodayISO } from '../../utils/istDate'
import { toastError, toastSuccess } from '../v2/Toast'
import { fmtDay, fmtDue12 } from './officeDates'

export default function OfficeUrgentAlert({ onStarted }) {
  const { profile } = useAuth()
  const uid = profile?.id
  const [job, setJob] = useState(null)
  const [busy, setBusy] = useState(false)
  const startedRef = useRef(onStarted)
  useEffect(() => { startedRef.current = onStarted }, [onStarted])

  useEffect(() => {
    if (!uid) return undefined
    const ch = supabase.channel(`office-urgent-${uid}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'work_task_parts', filter: `assignee_id=eq.${uid}` }, async (ev) => {
        const { data } = await supabase.from('work_tasks').select('title,created_by,is_urgent,project_id,due_date').eq('id', ev.new?.task_id).maybeSingle()
        if (!data?.is_urgent || data.created_by === uid) return
        const [{ data: by }, { data: pr }] = await Promise.all([
          supabase.from('users').select('name').eq('id', data.created_by).maybeSingle(),
          data.project_id ? supabase.from('work_projects').select('name').eq('id', data.project_id).maybeSingle() : Promise.resolve({ data: null }),
        ])
        setJob({ partId: ev.new?.id, title: data.title || 'A new job', by: by?.name || 'Someone', project: pr?.name || '', due: ev.new?.due_date || data.due_date, dueTime: ev.new?.due_time })
        try { navigator.vibrate?.([120, 60, 120]) } catch { /* not supported */ }
        // owner 15 Dec 2026: inside the Windows app, bring the window to the front over whatever she is working in
        const tauri = window.__TAURI_INTERNALS__
        if (tauri) { tauri.invoke('show_window', { label: 'main' }).catch(() => {}); tauri.invoke('bring_to_front', { label: 'main' }).catch(() => {}) }
      })
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [uid])

  if (!job) return null
  const today = istTodayISO()
  const due = job.due ? fmtDay(job.due, today) + (job.dueTime ? ` ${fmtDue12(Number(job.dueTime.slice(0, 2)) * 60 + Number(job.dueTime.slice(3, 5)))}` : '') : ''
  const start = async () => {
    if (busy) return
    setBusy(true)
    const { error } = await workRpc('work_clock_start', { p_project: null, p_label: null, p_part: job.partId })
    setBusy(false)
    if (error) { toastError(error, 'Could not start the job.'); return }
    toastSuccess(`Started ${job.title}`); setJob(null); startedRef.current?.()
  }
  return (
    <div className="urgx on" role="alertdialog" aria-label="Urgent job"><div className="ub">
      <span className="ur"><AlertTriangle size={32} strokeWidth={1.6} aria-hidden="true" /></span>
      <span className="ue">Urgent job · from {job.by.split(' ')[0]}</span>
      <h2>{job.title}</h2>
      <p>{job.project || 'No client'}{due ? ` · due ${due}` : ''}</p>
      <button type="button" className="btn y" autoFocus disabled={busy} onClick={start}><Play size={18} strokeWidth={1.6} aria-hidden="true" />Start now</button>
      <button type="button" className="btn o" onClick={() => { setJob(null); toastSuccess('Kept at the top of Assigned') }}>After my current job</button>
    </div></div>
  )
}
