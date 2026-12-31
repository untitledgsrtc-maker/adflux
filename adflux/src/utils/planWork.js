// Work after an Other Media quote is Won (Phase 963.83): which steps a plan needs. Same steps as the Govt Auto quote for
// printed media, as the LED quote for LED cities. The database function work_give_plan knows the same keys.
import { LED, med } from './mediaPlan.js'

const add = (iso, n) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const workday = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0 ? add(iso, 1) : iso   // Sunday moves to Monday

export const GROUPS = { print: 'Printed media', led: LED, digital: 'Online' }
export const groupOf = (line) => { const n = line.plan?.m; return n === LED ? 'led' : med(n)?.g === 'Digital' ? 'digital' : 'print' }   // a line of the old form has no plan = printed

// lines = quote_cities rows. due = one task on that day, every = a repeating task till the campaign ends.
export function planSteps(lines, start, end, today) {
  const has = new Set(lines.map(groupOf)), late = d => (d < today ? today : d), s = []
  const one = (g, k, t, due) => s.push({ g, k, t, due }), rep = (g, k, t, every) => { if (end >= today) s.push({ g, k, t, every }) }
  if (has.has('print')) {
    one('print', 'plan_design', 'Design approved', workday(add(today, 1)))
    one('print', 'plan_qty', 'Quantity approved', workday(add(today, 2)))
    one('print', 'plan_vendor', 'Work given to vendor', workday(add(today, 3)))
    rep('print', 'plan_follow', 'Vendor follow-up', '11 AM, 3 PM, 6 PM every working day')
    rep('print', 'plan_report', 'Report making', 'Every working day of the campaign')
  }
  if (has.has('led')) {
    one('led', 'plan_video', 'Approve video from client', today)
    one('led', 'plan_start', 'Start-date photos and report', late(start))
    rep('led', 'plan_log', 'Log report', 'Every Monday')
    one('led', 'plan_end', 'End-date report and remove campaign', late(end))
  }
  if (has.has('digital')) {
    one('digital', 'plan_digital', 'Start the online work', workday(add(today, 1)))
    rep('digital', 'plan_monthly', 'Monthly report', 'Every month')
  }
  return s
}

// Titles as work_give_plan writes them.
const GIVEN = ['Design approved', 'Quantity approved', 'Work given to vendor', 'Approve video from client', 'Share start-date campaign photos and report', 'End-date report and remove campaign', 'Start the online work']

// What was given, for the list on the quote page. The 3 follow-up times show as one row.
export function givenRows(tasks, templates, today) {
  const name = t => t.title.replace(/ - .*$/, '')
  const one = tasks.flatMap(t => (t.work_task_parts || []).map(p => ({ id: p.id, plan: GIVEN.includes(name(t)), t: name(t), who: p.assignee_id, due: p.due_date, st: p.status, late: p.status !== 'finished' && !!p.due_date && p.due_date < today })))
  const rep = []
  for (const x of templates) {
    const k = x.govt_kind.replace(/_[123]$/, ''), same = rep.find(r => r.k === k)
    if (same) { same.tpl.push(x); continue }
    rep.push({ id: x.id, k, plan: k.startsWith('plan_'), t: x.title.replace(/ \(\d+ [AP]M\)/, '').replace(/ - .*$/, ''), who: x.assignee_id, tpl: [x], st: !x.is_active ? 'stopped' : x.paused_at ? 'paused' : x.end_date && x.end_date < today ? 'ended' : 'repeats', till: x.end_date })
  }
  return [...one.sort((a, b) => (a.due || '9').localeCompare(b.due || '9')), ...rep]
}
