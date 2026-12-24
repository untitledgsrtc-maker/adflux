// Phase 890 - owner moves a leaving person's open leads (HR marks the last day in hr_people; HR cannot move leads).
// Mounted on /pending-approvals for admin only. Uses the same reassign_leads_bulk RPC + 50-per-call batches as LeadsV2
// (useLeads.reassignBulk), so lane rules, follow-ups and pushes behave exactly as a normal bulk reassign.
import { Face } from '../work/Face'
import { useCallback, useEffect, useRef, useState } from 'react'
import { UserMinus, ArrowRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'
import { istTodayISO } from '../../utils/istDate'

const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const dmy = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })

async function loadLeaving() {
  const today = istTodayISO()
  const { data: hp, error } = await supabase.from('hr_people').select('user_id, left_on')
    .not('left_on', 'is', null).lte('left_on', addDays(today, 14)) // no lower bound: anyone gone with open leads stays listed
  if (error) throw error
  if (!hp.length) return { rows: [], people: [] }
  const ids = hp.map(h => h.user_id)
  // per person: one person's open leads per call (the server caps a reply at 1000 rows; anything over shows again after the move)
  const ur = await supabase.from('users').select('id, name, role, team_role, manager_id, is_active')
  if (ur.error) throw ur.error
  const per = await Promise.all(ids.flatMap(id => ['assigned_to', 'telecaller_id'].map(col =>
    supabase.from('leads').select('id').eq(col, id).not('stage', 'in', '(Won,Lost)').limit(1000).then(r => { if (r.error) throw r.error; return [id, r.data] }))))
  const ar = { data: per.flatMap(([id, d]) => d.map(l => ({ id: l.id, assigned_to: id }))) }
  const tr = { data: [] }
  const u = Object.fromEntries(ur.data.map(x => [x.id, x]))
  const rows = hp.map(h => {
    const leadIds = [...new Set([...ar.data.filter(l => l.assigned_to === h.user_id), ...tr.data.filter(l => l.telecaller_id === h.user_id)].map(l => l.id))]
    return { ...h, ...u[h.user_id], leadIds }
  }).filter(r => r.leadIds.length)
  return { rows, people: ur.data.filter(x => x.is_active) }
}

export default function LeavingLeadsApprovals() {
  const [d, setD] = useState({ rows: [], people: [] })
  const [to, setTo] = useState({})
  const [acting, setActing] = useState(null)
  const busy = useRef(false)
  const load = useCallback(() => loadLeaving().then(setD, e => toastError(e, 'Could not load leaving people.')), [])
  useEffect(() => { load() }, [load])

  // Same team first (the person's manager on top if still active), then everyone else who works leads.
  const choices = (r) => {
    const lane = (x) => x.team_role || x.role
    const ok = d.people.filter(x => x.id !== r.user_id && ['sales', 'telecaller', 'sales_manager', 'agency'].includes(lane(x)))
    const same = ok.filter(x => lane(x) === lane(r)), rest = ok.filter(x => lane(x) !== lane(r))
    const mgr = ok.find(x => x.id === r.manager_id)
    return [...(mgr ? [mgr] : []), ...same.filter(x => x !== mgr), ...rest.filter(x => x !== mgr)]
  }

  async function move(r) {
    const target = to[r.user_id] || choices(r)[0]?.id
    const name = d.people.find(x => x.id === target)?.name
    if (!target || busy.current) return
    busy.current = true // set before the confirm, so a double tap opens one box
    let moved = 0, failed = 0, err = null
    try {
      if (!(await confirmDialog({ title: `Move ${r.leadIds.length} open leads?`, confirmLabel: 'Move',
        message: `From ${r.name} (last day ${dmy(r.left_on)}) to ${name}. Their follow-ups move with the leads.` }))) return
      setActing(r.user_id)
      for (let i = 0; i < r.leadIds.length && !err; i += 50) {
        const res = await supabase.rpc('reassign_leads_bulk', { p_lead_ids: r.leadIds.slice(i, i + 50), p_new_owner: target,
          p_reason: `${r.name} left the company`, p_bulk_total: r.leadIds.length, p_last_batch: i + 50 >= r.leadIds.length })
        err = res.error
        if (!err) { moved += res.data?.succeeded || 0; failed += res.data?.failed || 0 }
      }
    } catch (e) { err = e } finally { busy.current = false; setActing(null) }
    if (err) toastError(null, `${moved} moved, then: ${err.message}`)
    else if (failed) toastError(null, `${moved} moved, ${failed} could not be moved. Open Leads to check them.`)
    else toastSuccess(`${moved} leads moved to ${name}.`)
    load()
  }

  if (!d.rows.length) return null
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '4px 0 10px', fontSize: 14, fontWeight: 700, color: 'var(--text)' }}>
        <UserMinus size={16} strokeWidth={1.6} /> Leaving with open leads · {d.rows.length}
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {d.rows.map(r => {
          const list = choices(r)
          return (
            <div key={r.user_id} className="v2d-panel" style={{ padding: 14 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text)' }}><Face id={r.user_id} name={r.name} size={28} />{r.name}</div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
                Last day {dmy(r.left_on)} · {r.leadIds.length} open leads{r.is_active ? '' : ' · login off'}
              </div>
              <label style={{ display: 'block', fontSize: 12, color: 'var(--text-muted)', marginTop: 10 }} htmlFor={'mv-' + r.user_id}>Move to</label>
              <select id={'mv-' + r.user_id} value={to[r.user_id] || list[0]?.id || ''} onChange={e => setTo({ ...to, [r.user_id]: e.target.value })}
                style={{ width: '100%', minHeight: 44, marginTop: 4 }}>
                {list.map(x => <option key={x.id} value={x.id}>{x.name}{x.id === r.manager_id ? ' (manager)' : ''}</option>)}
              </select>
              <button className="v2d-btn" disabled={acting === r.user_id || !list.length} onClick={() => move(r)}
                style={{ width: '100%', minHeight: 44, marginTop: 10, justifyContent: 'center' }}>
                <ArrowRight size={14} strokeWidth={1.6} /> {acting === r.user_id ? 'Moving…' : `Move ${r.leadIds.length} leads`}
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
