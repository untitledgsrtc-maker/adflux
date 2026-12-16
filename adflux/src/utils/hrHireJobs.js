// HR joining jobs = the work tasks hr_hire_tasks() makes when a candidate is marked hired:
// title "Hire: <hr_candidates.name, first 60> - <job>", one part each (HR, the bank one to accounts).
// One reader for the Joining list, the Hiring status line and the People reminders, so they agree with My Work.
import { supabase } from '../lib/supabase'

export const hireKey = (name) => String(name || '').trim().slice(0, 60).toLowerCase()

// "Hire: Devang Patel - map the WhatsApp number" -> ['devang patel', 'Map the WhatsApp number']
export function parseHireTitle(title) {
  const m = /^Hire: (.+?) - (.+)$/s.exec(title || '')
  return m ? [hireKey(m[1]), m[2].charAt(0).toUpperCase() + m[2].slice(1)] : null
}

// -> { [hireKey(name)]: [{ partId, assignee, title, status, due }] } sorted by due date
export async function loadHireJobs() {
  const { data, error } = await supabase.from('work_tasks')
    .select('title, work_task_parts(id, assignee_id, status, due_date)')
    .like('title', 'Hire: %').limit(5000)
  if (error) throw error
  const out = {}
  for (const t of data) {
    const p = parseHireTitle(t.title)
    if (!p) continue
    for (const x of t.work_task_parts || []) {
      (out[p[0]] ||= []).push({ partId: x.id, assignee: x.assignee_id, title: p[1], status: x.status, due: x.due_date })
    }
  }
  for (const k in out) out[k].sort((a, b) => (a.due || '').localeCompare(b.due || ''))
  return out
}

export const jobsDone = (jobs) => (jobs || []).filter(j => j.status === 'finished').length
