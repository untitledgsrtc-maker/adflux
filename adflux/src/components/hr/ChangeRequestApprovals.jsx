// Phase 889 - owner's yes / no on pay, title and reporting changes HR asks for (hr_change_requests, Phase 880).
// Mounted on /pending-approvals for admin only (co_owner is government-scoped, section 42; accounts cannot read the table).
// Yes = mark approved (the DB guard stamps who / when), then apply on or after the "from" date:
//   title -> users.designation, reports to -> users.manager_id, salary -> staff_incentive_profiles.monthly_salary.
// Pay is read live for any month, so a change dated in the future waits here with "Apply on <date>" until that day.
// "Applied" = the person's current values already equal the request (no extra column, safe to retry).
// A title that changes the login type, or "Sales Head", is not applied here: those need Edit member / Make Sales Head.
import { Face } from '../work/Face'
import { useCallback, useEffect, useRef, useState } from 'react'
import { UserCog, Check, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'

const rupees = (n) => '₹' + Number(n || 0).toLocaleString('en-IN')
const dmy = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

async function loadRequests() {
  const since = new Date(Date.now() - 120 * 86400000).toISOString()
  const { data: reqs, error } = await supabase.from('hr_change_requests')
    .select('id, user_id, new_role, new_salary, new_manager_id, from_date, note, status, asked_by, created_at')
    .or(`status.eq.pending,created_at.gte.${since}`).order('created_at')
  if (error) throw error
  if (!reqs.length) return []
  const ids = [...new Set(reqs.flatMap(r => [r.user_id, r.asked_by, r.new_manager_id]).filter(Boolean))]
  const [ur, sr, dr] = await Promise.all([
    supabase.from('users').select('id, name, role, designation, manager_id').in('id', ids),
    supabase.from('staff_incentive_profiles').select('user_id, monthly_salary').in('user_id', reqs.map(r => r.user_id)),
    supabase.from('designations').select('name, auth_role'),
  ])
  const e = ur.error || sr.error || dr.error
  if (e) throw e
  const u = Object.fromEntries(ur.data.map(x => [x.id, x]))
  const sal = Object.fromEntries(sr.data.map(x => [x.user_id, Number(x.monthly_salary) || 0]))
  const loginOf = Object.fromEntries(dr.data.map(d => [d.name, d.auth_role]))
  const newest = {} // created_at of the latest request per person: an older approved one must never re-apply over it
  for (const r of reqs) newest[r.user_id] = r.created_at
  const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10)
  return reqs.filter(r => r.status === 'pending' || (r.status === 'approved' && newest[r.user_id] === r.created_at && r.from_date >= weekAgo)).map(r => {
    const p = u[r.user_id] || { name: 'Former staff' }
    const changes = []
    const newLogin = r.new_role && loginOf[r.new_role]
    const titleChange = r.new_role && r.new_role !== (p.designation || '')
    const block = titleChange && (r.new_role === 'Sales Head'
      ? `Title "Sales Head" is not changed here: switch it on with "Make Sales Head" in their People file.`
      : newLogin && newLogin !== p.role ? `Title "${r.new_role}" changes their login type, so it is not changed here: use Edit member on the Team page.` : null)
    if (titleChange && !block) changes.push(['Title', p.designation || 'none', r.new_role])
    if (r.new_salary != null && Number(r.new_salary) !== (sal[r.user_id] || 0)) changes.push(['Salary', rupees(sal[r.user_id]), rupees(r.new_salary)])
    if (r.new_manager_id && r.new_manager_id !== p.manager_id && r.new_manager_id !== r.user_id) changes.push(['Reports to', u[p.manager_id]?.name || 'no one', u[r.new_manager_id]?.name || 'someone'])
    return { ...r, name: p.name, asker: u[r.asked_by]?.name || 'HR', changes, block, current: { designation: p.designation, manager_id: p.manager_id, salary: sal[r.user_id] || 0 } }
  }).filter(r => r.status === 'pending' || r.changes.length) // approved and already applied = done, drop it
}

// Writes only what still differs, so a retry after a half-finished apply is safe.
async function apply(r) {
  const up = {}
  if (r.changes.some(c => c[0] === 'Title')) up.designation = r.new_role
  if (r.new_manager_id && r.new_manager_id !== r.current.manager_id && r.new_manager_id !== r.user_id) up.manager_id = r.new_manager_id
  if (Object.keys(up).length) {
    const { error } = await supabase.from('users').update(up).eq('id', r.user_id)
    if (error) throw error
  }
  if (r.new_salary != null && Number(r.new_salary) !== r.current.salary) {
    const { data, error } = await supabase.from('staff_incentive_profiles').update({ monthly_salary: r.new_salary }).eq('user_id', r.user_id).select('user_id')
    if (error) throw error
    if (!data?.length) throw new Error('No pay profile found for ' + r.name + '. Set the salary on the Incentives page.')
  }
}

export default function ChangeRequestApprovals() {
  const [rows, setRows] = useState([])
  const [acting, setActing] = useState(null)
  const busy = useRef(false)
  const today = istTodayISO()
  const load = useCallback(() => loadRequests().then(setRows, e => toastError(e, 'Could not load pay and role changes.')), [])
  useEffect(() => { load() }, [load])

  async function run(r, fn) {
    if (busy.current) return
    busy.current = true; setActing(r.id)
    try { await fn() } catch (e) { toastError(e, e.message || 'Could not save.') }
    busy.current = false; setActing(null); load()
  }
  const approve = (r) => run(r, async () => {
    const now = r.from_date <= today
    if (!(await confirmDialog({ title: `Approve the change for ${r.name}?`,
      message: [r.changes.map(c => `${c[0]}: ${c[1]} -> ${c[2]}`).join('. '), r.block, now ? 'It applies now.' : `It applies on ${dmy(r.from_date)}; this box reminds you that day.`,
        r.changes.some(c => c[0] === 'Salary') && 'Salary has one value, so the new amount counts for the whole month it is applied in, and any month not yet paid.'].filter(Boolean).join(' '),
      confirmLabel: 'Approve' }))) return
    const { data, error } = await supabase.from('hr_change_requests').update({ status: 'approved' }).eq('id', r.id).eq('status', 'pending').select('id')
    if (error) throw error
    if (!data?.length) throw new Error('This change was already decided. The list is refreshed.')
    if (now && r.changes.length) await apply(r)
    toastSuccess(!r.changes.length ? 'Approved. Nothing to change here.' : now ? 'Approved and applied.' : `Approved. Applies on ${dmy(r.from_date)}.`)
  })
  const reject = (r) => run(r, async () => {
    if (!(await confirmDialog({ title: `Say no to the change for ${r.name}?`, message: 'Nothing changes for them. HR sees it as not approved.', confirmLabel: 'Say no', danger: true }))) return
    const { data, error } = await supabase.from('hr_change_requests').update({ status: 'rejected' }).eq('id', r.id).eq('status', 'pending').select('id')
    if (error) throw error
    if (!data?.length) throw new Error('This change was already decided. The list is refreshed.')
    toastSuccess('Marked not approved.')
  })
  const applyNow = (r) => run(r, async () => {
    if (!(await confirmDialog({ title: `Apply the change for ${r.name}?`, message: r.changes.map(c => `${c[0]}: ${c[1]} -> ${c[2]}`).join('. ') + '.', confirmLabel: 'Apply' }))) return
    await apply(r); toastSuccess('Applied.')
  })

  if (!rows.length) return null
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
        <UserCog size={16} strokeWidth={1.6} /> Pay and role changes · {rows.length}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {rows.map(r => {
          const due = r.from_date <= today
          return (
            <div key={r.id} className="v2d-panel" style={{ padding: 14 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}><Face id={r.user_id} name={r.name} size={28} />{r.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                {r.status === 'pending' ? `Asked by ${r.asker} · from ${dmy(r.from_date)}` : `Approved · ${due ? 'not applied yet' : 'applies on ' + dmy(r.from_date)}`}
              </div>
              {r.changes.length ? r.changes.map(([l, a, b]) => (
                <div key={l} style={{ fontSize: 13, color: 'var(--text)', marginTop: 6 }}>{l}: {a} → <b>{b}</b></div>
              )) : <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>Already matches. Nothing to change.</div>}
              {r.note && <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 6 }}>Why: {r.note}</div>}
              {r.block && <div style={{ fontSize: 13, color: 'var(--warning)', marginTop: 6 }}>{r.block}</div>}
              {r.status === 'pending' ? (
                <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
                  <button className="v2d-ghost v2d-ghost--btn" disabled={acting === r.id} onClick={() => reject(r)} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
                    <X size={14} strokeWidth={1.6} /> Say no
                  </button>
                  <button className="v2d-btn" disabled={acting === r.id} onClick={() => approve(r)} style={{ flex: 1, minHeight: 44, justifyContent: 'center' }}>
                    <Check size={14} strokeWidth={1.6} /> Approve
                  </button>
                </div>
              ) : due && (
                <button className="v2d-btn" disabled={acting === r.id} onClick={() => applyNow(r)} style={{ width: '100%', minHeight: 44, marginTop: 12, justifyContent: 'center' }}>
                  <Check size={14} strokeWidth={1.6} /> Apply now
                </button>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
