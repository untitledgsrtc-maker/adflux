// =============================================================================
// MondayMeetingV2 — HR's Monday meeting page (Phase 800). Two tabs:
//   Thank-you   : who thanked whom (people and/or whole teams), most-thanked chart
//                 (This month / All time), today's list, not thanked in 4 weeks.
//   One-on-one  : replaces HR's Excel sheet — issue / solution / open-resolved / remarks.
// Design: _design_reference/monday_meeting_mockup.html. Hero uses the HR department
// colour from the brand guideline (section 14). Tables: supabase_phase800_monday_meeting.sql.
// New page + new tables only (CLAUDE.md §45): touches no existing flow.
// =============================================================================
import { Face } from '../../components/work/Face'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Heart, Users, BarChart3, X, Plus, Loader2, CheckCircle2, AlertTriangle, Trash2, MessageSquare } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { istTodayISO, istCurrentMonthYM } from '../../utils/istDate'
import { toastError, toastSuccess } from '../../components/v2/Toast'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'

// Team label per users.team_role (a team is thanked once, not once per member).
const TEAMS = {
  sales: 'Sales team', sales_manager: 'Sales team', designer: 'Design team', video_editor: 'Video team',
  telecaller: 'Telecalling team', ops_execution: 'Operations team', accounts: 'Accounts team',
  office_admin: 'Office team', hr: 'HR team',
}
const teamKey = (r) => (r === 'sales_manager' ? 'sales' : r)
// HR department hero (brand guideline section 14): bright rose, same recipe as the Sales incentive card.
const HR_HERO = 'radial-gradient(120% 80% at 90% 0%, rgba(255,255,255,.18), transparent 55%), linear-gradient(135deg, #881337 0%, #be123c 45%, #e11d48 100%)'
const dShort = (d) => new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
// UTC maths on a date-only string, so an IST browser never shifts it back a day.
const daysAgoISO = (n) => { const d = new Date(istTodayISO() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }
// Monday of the IST week holding `iso` (one-on-ones are counted per week).
const weekStart = (iso) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7)); return d.toISOString().slice(0, 10) }
// Phase 803.2: both tabs open on the latest Monday (today if it is Monday), not today.
const lastMonday = () => weekStart(istTodayISO())

export default function MondayMeetingV2() {
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'oneonone' ? 'oneonone' : 'thanks'
  const [users, setUsers] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    supabase.from('users').select('id, name, designation, city, team_role, role').eq('is_active', true).order('name')
      .then(({ data, error }) => {
        if (error) { setErr(error.message); setUsers([]); return }
        setUsers((data || []).filter(u => !['admin', 'co_owner', 'agency'].includes(u.role)))
      })
  }, [])

  return (
    <div className="v2d-page mm">
      <div className="v2d-page-head">
        <div>
          <div className="v2d-page-kicker">HR workspace</div>
          <h1 className="v2d-page-title">Monday meeting</h1>
          <div className="v2d-page-sub">Thank-yous and one-on-ones, in one place.</div>
        </div>
      </div>

      <div className="mm-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'thanks'} className={tab === 'thanks' ? 'on' : ''} onClick={() => setParams({})}><Heart size={16} /> Thank-you</button>
        <button role="tab" aria-selected={tab === 'oneonone'} className={tab === 'oneonone' ? 'on' : ''} onClick={() => setParams({ tab: 'oneonone' })}><MessageSquare size={16} /> One-on-one</button>
      </div>

      {err && <div className="mm-err">Could not load the team ({err}). <button type="button" className="v2d-ghost" onClick={() => window.location.reload()}>Retry</button></div>}
      {!users ? <div className="mm-loading"><Loader2 size={16} className="spin" /> Loading…</div>
        : tab === 'thanks' ? <ThanksTab users={users} /> : <OneOnOneTab users={users} />}

      <style>{CSS}</style>
    </div>
  )
}

/* ─────────────────────────── Thank-you tab ─────────────────────────── */
function ThanksTab({ users }) {
  const [date, setDate] = useState(lastMonday)
  const [rows, setRows] = useState(null)        // thank_yous with recipients[]
  const [range, setRange] = useState('month')
  const [from, setFrom] = useState('')
  const [picked, setPicked] = useState([])      // [{ kind:'user'|'team', id, label }]
  const [q, setQ] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const byId = useMemo(() => Object.fromEntries(users.map(u => [u.id, u])), [users])

  async function load() {
    // Recipients come embedded per thank-you, so the server row cap can never split them apart.
    const { data, error } = await supabase.from('thank_yous')
      .select('id, meeting_date, from_user_id, reason, created_at, thank_you_recipients(user_id, team_role)')
      .order('created_at', { ascending: false }).limit(1000)
    if (error) { toastError(error, 'Could not load thank-yous.'); setRows([]); return }
    setRows((data || []).map(({ thank_you_recipients, ...t }) => ({ ...t, to: thank_you_recipients || [] })))
  }
  useEffect(() => { load() }, [])

  const teamsPresent = useMemo(() => [...new Set(users.map(u => teamKey(u.team_role)).filter(k => TEAMS[k]))], [users])
  const suggestions = useMemo(() => {
    const s = q.trim().toLowerCase()
    const has = (kind, id) => picked.some(p => p.kind === kind && p.id === id)
    const teams = teamsPresent.filter(k => !has('team', k) && (!s || TEAMS[k].toLowerCase().includes(s)))
      .map(k => ({ kind: 'team', id: k, label: TEAMS[k], sub: `${users.filter(u => teamKey(u.team_role) === k).length} people` }))
    const people = users.filter(u => !has('user', u.id) && u.id !== from && (!s || (u.name || '').toLowerCase().includes(s)))
      .map(u => ({ kind: 'user', id: u.id, label: u.name, sub: u.designation || '' }))
    return s ? [...teams, ...people].slice(0, 8) : []
  }, [q, picked, users, teamsPresent, from])

  const add = (sg) => { setPicked(p => [...p, sg]); setQ('') }

  async function save() {
    if (savingRef.current || saving) return
    if (!from) return toastError(null, 'Pick who is thanking.')
    if (!picked.length) return toastError(null, 'Add at least one name or team.')
    if (!reason.trim()) return toastError(null, 'Write the reason in one line.')
    savingRef.current = true; setSaving(true)
    const { data, error } = await supabase.from('thank_yous').insert({ meeting_date: date, from_user_id: from, reason: reason.trim() }).select('id').single()
    if (!error) {
      const { error: e2 } = await supabase.from('thank_you_recipients').insert(
        picked.map(p => (p.kind === 'team' ? { thank_you_id: data.id, team_role: p.id } : { thank_you_id: data.id, user_id: p.id })))
      if (e2) { await supabase.from('thank_yous').delete().eq('id', data.id); toastError(e2, 'Could not save the names.') }
      else { toastSuccess('Thank-you added.'); setPicked([]); setReason(''); setFrom(''); await load() }
    } else toastError(error, 'Could not save.')
    setSaving(false); savingRef.current = false
  }

  async function remove(t) {
    if (!(await confirmDialog({ title: 'Delete thank-you?', message: `Delete "${t.reason}"? This cannot be undone.`, confirmLabel: 'Delete', danger: true }))) return
    const { error } = await supabase.from('thank_yous').delete().eq('id', t.id)
    if (error) toastError(error, 'Could not delete.'); else load()
  }

  const nameOf = (r) => (r.user_id ? byId[r.user_id]?.name || 'Former staff' : TEAMS[r.team_role] || r.team_role)
  const today = (rows || []).filter(t => t.meeting_date === date)
  const ym = istCurrentMonthYM()
  const counts = useMemo(() => {
    const c = {}
    for (const t of rows || []) {
      if (range === 'month' && !t.meeting_date.startsWith(ym)) continue
      for (const r of t.to) { const k = r.user_id || 'team:' + r.team_role; c[k] = (c[k] || 0) + 1 }
    }
    return Object.entries(c).map(([k, n]) => ({ k, n, team: k.startsWith('team:'), label: k.startsWith('team:') ? (TEAMS[k.slice(5)] || k.slice(5)) : byId[k]?.name || 'Former staff' }))
      .sort((a, b) => b.n - a.n).slice(0, 10)
  }, [rows, range, ym, byId])
  const max = counts[0]?.n || 1

  const since = daysAgoISO(28)
  const recentUsers = new Set(), recentTeams = new Set()
  for (const t of rows || []) if (t.meeting_date >= since) for (const r of t.to) r.user_id ? recentUsers.add(r.user_id) : recentTeams.add(r.team_role)
  const notThanked = users.filter(u => !recentUsers.has(u.id))
  const gaveToday = new Set(today.map(t => t.from_user_id)).size
  const thankedToday = new Set(today.flatMap(t => t.to.map(r => r.user_id || 'team:' + r.team_role))).size

  if (!rows) return <div className="mm-loading"><Loader2 size={16} className="spin" /> Loading…</div>
  return (
    <>
      <section className="mm-hero" style={{ background: HR_HERO }}>
        <div><div className="big tabular-nums">{today.length}</div><div className="lbl">thank-yous on {dShort(date)}</div></div>
        <div className="side">
          <div><div className="n">{thankedToday}</div><div className="l">thanked</div></div>
          <div><div className="n">{gaveToday}</div><div className="l">gave thanks</div></div>
          <div><div className="n">{notThanked.length}</div><div className="l">not thanked in 4 weeks</div></div>
        </div>
      </section>

      <div className="mm-grid">
        <section className="mm-card">
          <div className="mm-row2">
            <label className="mm-lbl">Meeting date<input type="date" value={date} max={istTodayISO()} onChange={e => setDate(e.target.value || istTodayISO())} /></label>
            <label className="mm-lbl">Who is thanking
              <select value={from} onChange={e => setFrom(e.target.value)}>
                <option value="">Pick a person</option>
                {users.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
          </div>
          <div className="mm-lbl">Thanks to
            <div className="mm-tags">
              {picked.map(p => (
                <span key={p.kind + p.id} className="mm-tag">{p.kind === 'team' && <Users size={14} />}{p.label}
                  <button type="button" aria-label={`Remove ${p.label}`} onClick={() => setPicked(ps => ps.filter(x => x !== p))}><X size={14} /></button>
                </span>
              ))}
              <input aria-label="Thanks to" value={q} onChange={e => setQ(e.target.value)} placeholder={picked.length ? 'Add more' : 'Type a name or team'}
                onKeyDown={e => { if (e.key === 'Enter' && suggestions[0]) { e.preventDefault(); add(suggestions[0]) } }} />
            </div>
            {suggestions.length > 0 && (
              <div className="mm-sugg">
                {suggestions.map(sg => (
                  <button type="button" key={sg.kind + sg.id} onClick={() => add(sg)}>
                    <span>{sg.kind === 'team' && <Users size={14} />}{sg.label}</span><span className="sub">{sg.sub}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="mm-lbl">Reason<input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="e.g. Got the Patel Motors quote out in one day" /></label>
          <div className="mm-actions">
            <span className="mm-hint">One line, many names. A team counts once.</span>
            <button type="button" className="v2d-cta" disabled={saving} onClick={save}>{saving ? <Loader2 size={16} className="spin" /> : <Plus size={16} />}<span>Add thank-you</span></button>
          </div>
        </section>

        <section className="mm-card">
          <div className="mm-head"><span><BarChart3 size={16} /> Most thanked</span>
            <div className="mm-seg">
              <button className={range === 'month' ? 'on' : ''} onClick={() => setRange('month')}>This month</button>
              <button className={range === 'all' ? 'on' : ''} onClick={() => setRange('all')}>All time</button>
            </div>
          </div>
          {counts.length === 0 ? <div className="mm-empty">No thank-yous {range === 'month' ? 'this month' : 'yet'}.</div> : counts.map(c => (
            <div key={c.k} className="mm-bar">
              <span className="nm">{c.team && <Users size={14} />}{c.label}</span>
              <span className="tr"><i style={{ width: `${(c.n / max) * 100}%` }} /></span>
              <b className="tabular-nums">{c.n}</b>
            </div>
          ))}
          <div className="mm-hint">Team rows count the team once, not each member.</div>
        </section>
      </div>

      <div className="mm-grid">
        <section className="mm-card">
          <div className="mm-head"><span><Heart size={16} /> {dShort(date)}</span></div>
          {today.length === 0 ? <div className="mm-empty">No thank-yous for this date yet.</div> : today.map(t => (
            <div key={t.id} className="mm-item">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="t">"{t.reason}"</div>
                <div className="s"><Face id={t.from_user_id} name={byId[t.from_user_id]?.name} size={20} />{byId[t.from_user_id]?.name || 'Former staff'} thanked {t.to.map(nameOf).join(', ')}</div>
              </div>
              <button type="button" className="mm-icon" aria-label="Delete" onClick={() => remove(t)}><Trash2 size={16} /></button>
            </div>
          ))}
        </section>
        <section className="mm-card">
          <div className="mm-head"><span><AlertTriangle size={16} /> Not thanked in 4 weeks</span></div>
          {notThanked.length === 0 ? <div className="mm-empty">Everyone was thanked in the last 4 weeks.</div> : notThanked.map(u => (
            <div key={u.id} className="mm-item"><span><Face id={u.id} name={u.name} size={24} />{u.name}</span><span className="s">{u.designation || ''}</span></div>
          ))}
          <div className="mm-hint">For HR only. Not shown to the team.</div>
        </section>
      </div>
    </>
  )
}

/* ─────────────────────────── One-on-one tab ─────────────────────────── */
function OneOnOneTab({ users: allUsers }) {
  // HR does not hold a one-on-one with herself.
  const meId = useAuthStore(s => s.profile?.id)
  const users = useMemo(() => allUsers.filter(u => u.id !== meId), [allUsers, meId])
  const [date, setDate] = useState(lastMonday)
  const [rows, setRows] = useState(null)
  const [filter, setFilter] = useState('all')
  const [draft, setDraft] = useState({})        // user_id -> edited fields
  const [savingId, setSavingId] = useState(null)
  const savingIdRef = useRef(false)
  const [histFor, setHistFor] = useState(null)   // user_id whose past one-on-ones are open
  const byId = useMemo(() => Object.fromEntries(users.map(u => [u.id, u])), [users])

  async function load() {
    const { data, error } = await supabase.from('one_on_ones').select('*').order('meeting_date', { ascending: false }).limit(1000)
    if (error) { toastError(error, 'Could not load one-on-ones.'); setRows([]); return }
    setRows(data || [])
  }
  useEffect(() => { load() }, [])
  // Warn before closing the tab with typed-but-unsaved one-on-ones.
  const unsaved = Object.keys(draft).length
  useEffect(() => {
    if (!unsaved) return
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [unsaved])

  const wk = weekStart(date)
  const thisDay = useMemo(() => Object.fromEntries((rows || []).filter(r => r.meeting_date === date).map(r => [r.user_id, r])), [rows, date])
  const metWeek = new Set((rows || []).filter(r => r.meeting_date >= wk && r.meeting_date <= date).map(r => r.user_id))
  const open = (rows || []).filter(r => r.status === 'open')
  const lastOf = (uid) => (rows || []).find(r => r.user_id === uid && r.meeting_date < date)

  const val = (u) => ({ has_issue: null, issue: '', solution: '', remarks: '', status: null, ...(thisDay[u.id] || {}), ...(draft[u.id] || {}) })
  const edit = (uid, patch) => setDraft(d => ({ ...d, [uid]: { ...(d[uid] || {}), ...patch } }))

  async function save(u) {
    if (savingIdRef.current) return
    const v = val(u)
    if (v.has_issue == null) return toastError(null, 'Pick No issue or Has an issue first.')
    if (v.has_issue && !String(v.issue || '').trim()) return toastError(null, 'Write the issue first.')
    savingIdRef.current = true
    setSavingId(u.id)
    const row = {
      user_id: u.id, meeting_date: date, has_issue: v.has_issue,
      issue: v.has_issue ? (v.issue || '').trim() || null : null,
      solution: v.has_issue ? (v.solution || '').trim() || null : null,
      status: v.has_issue ? (v.status || 'open') : null,
      resolved_at: v.has_issue && v.status === 'resolved' ? (v.resolved_at || new Date().toISOString()) : null,
      remarks: (v.remarks || '').trim() || null, updated_at: new Date().toISOString(),
    }
    const { error } = await supabase.from('one_on_ones').upsert(row, { onConflict: 'user_id,meeting_date' })
    if (!error) await load()
    savingIdRef.current = false
    setSavingId(null)
    if (error) return toastError(error, 'Could not save.')
    toastSuccess(`Saved for ${u.name}.`)
    setDraft(d => { const n = { ...d }; delete n[u.id]; return n })
  }

  async function resolve(r) {
    const { error } = await supabase.from('one_on_ones').update({ status: 'resolved', resolved_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('id', r.id)
    if (error) toastError(error, 'Could not update.'); else { toastSuccess('Marked resolved.'); load() }
  }

  const list = users.filter(u => {
    const r = thisDay[u.id]
    if (filter === 'notmet') return !metWeek.has(u.id)
    if (filter === 'open') return open.some(o => o.user_id === u.id)
    if (filter === 'noissue') return r && !r.has_issue
    return true
  })

  if (!rows) return <div className="mm-loading"><Loader2 size={16} className="spin" /> Loading…</div>
  return (
    <>
      <div className="mm-priv">Only HR and the owner can see this tab.</div>
      <section className="mm-hero" style={{ background: HR_HERO }}>
        <div><div className="big tabular-nums">{metWeek.size} <span className="of">of {users.length}</span></div><div className="lbl">people met this week (from {dShort(wk)})</div></div>
        <div className="side">
          <div><div className="n">{open.length}</div><div className="l">open issues</div></div>
          <div><div className="n">{users.length - metWeek.size}</div><div className="l">not met yet</div></div>
        </div>
      </section>

      <div className="mm-toolbar">
        <label className="mm-lbl inline">Meeting date<input type="date" value={date} max={istTodayISO()} onChange={e => { setDate(e.target.value || istTodayISO()); setDraft({}) }} /></label>
        <div className="mm-seg">
          {[['all', 'All'], ['notmet', 'Not met yet'], ['open', 'Open issues'], ['noissue', 'No issue']].map(([k, l]) => (
            <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{l}</button>
          ))}
        </div>
      </div>

      <div className="mm-grid wide">
        <div>
          {list.length === 0 && <div className="mm-card mm-empty">Nobody in this filter.</div>}
          {list.map(u => {
            const v = val(u), saved = thisDay[u.id], last = lastOf(u.id), dirty = !!draft[u.id]
            const past = (rows || []).filter(r => r.user_id === u.id && r.meeting_date < date)
            return (
              <section key={u.id} className="mm-card mm-person">
                <div className="mm-phead">
                  <div><div className="t"><Face id={u.id} name={u.name} size={28} />{u.name}</div><div className="s">{[u.designation, u.city].filter(Boolean).join(' · ')}{last ? ` · last met ${dShort(last.meeting_date)}` : ''}</div></div>
                  {saved && !dirty && <span className="mm-chip ok"><CheckCircle2 size={14} /> Saved</span>}
                </div>
                <div className="mm-seg sm">
                  <button className={v.has_issue === false ? 'on' : ''} onClick={() => edit(u.id, { has_issue: false })}>No issue</button>
                  <button className={v.has_issue === true ? 'on' : ''} onClick={() => edit(u.id, { has_issue: true })}>Has an issue</button>
                </div>
                {v.has_issue && (
                  <>
                    <label className="mm-lbl">Issue<textarea rows={2} value={v.issue || ''} onChange={e => edit(u.id, { issue: e.target.value })} /></label>
                    <label className="mm-lbl">Solution<textarea rows={2} value={v.solution || ''} onChange={e => edit(u.id, { solution: e.target.value })} /></label>
                    <div className="mm-seg sm">
                      <button className={v.status !== 'resolved' ? 'on warn' : ''} onClick={() => edit(u.id, { status: 'open' })}>Open</button>
                      <button className={v.status === 'resolved' ? 'on ok' : ''} onClick={() => edit(u.id, { status: 'resolved' })}>Resolved</button>
                    </div>
                  </>
                )}
                <label className="mm-lbl">Remarks<textarea rows={2} value={v.remarks || ''} onChange={e => edit(u.id, { remarks: e.target.value })} /></label>
                {histFor === u.id && (
                  <div className="mm-hist">
                    {past.length === 0 ? <div className="s">No earlier one-on-ones.</div> : past.map(r => (
                      <div key={r.id} className="mm-hrow">
                        <span className="d">{dShort(r.meeting_date)}</span>
                        <span>{r.has_issue ? `${r.issue || 'Issue'} · ${r.status === 'resolved' ? 'Resolved' : 'Open'}` : 'No issue'}{r.remarks ? ` · ${r.remarks}` : ''}</span>
                      </div>
                    ))}
                  </div>
                )}
                <div className="mm-actions">
                  <button type="button" className="v2d-ghost" aria-expanded={histFor === u.id} onClick={() => setHistFor(h => h === u.id ? null : u.id)}>{histFor === u.id ? 'Hide past weeks' : `Past weeks (${past.length})`}</button>
                  <button type="button" className="v2d-cta" disabled={savingId === u.id} onClick={() => save(u)}>{savingId === u.id ? <Loader2 size={16} className="spin" /> : <CheckCircle2 size={16} />}<span>Save</span></button>
                </div>
              </section>
            )
          })}
        </div>
        <section className="mm-card mm-side">
          <div className="mm-head"><span><AlertTriangle size={16} /> Open issues</span></div>
          {open.length === 0 ? <div className="mm-empty">No open issues.</div> : open.map(r => (
            <div key={r.id} className="mm-item col">
              <div className="t"><Face id={r.user_id} name={byId[r.user_id]?.name} size={24} />{byId[r.user_id]?.name || 'Former staff'} <span className="s">· {dShort(r.meeting_date)}</span></div>
              <div className="s">{r.issue}</div>
              <button type="button" className="v2d-ghost" onClick={() => resolve(r)}>Mark resolved</button>
            </div>
          ))}
        </section>
      </div>
    </>
  )
}

const CSS = `
.mm-hist{display:grid;gap:6px;padding:10px 12px;border-radius:10px;background:var(--v2-bg-2,#1a2742);font-size:14px;color:var(--v2-ink-1,#a9b3c7)}
.mm-hrow{display:flex;gap:10px}
.mm-hrow .d{flex:none;width:64px;color:var(--v2-ink-2,#6a7590);font-variant-numeric:tabular-nums}
.mm-tabs{display:flex;gap:6px;margin-bottom:14px}
.mm-tabs button,.mm-seg button{display:inline-flex;align-items:center;gap:6px;min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--v2-line,#1f2b47);background:var(--v2-bg-1,#111a2e);color:var(--v2-ink-1,#a9b3c7);font:inherit;font-size:14px;font-weight:600;cursor:pointer}
.mm-tabs button:hover,.mm-seg button:hover{color:var(--v2-ink-0,#f5f7fb)}
.mm-tabs button.on,.mm-seg button.on{background:var(--accent-soft,rgba(255,230,0,.14));color:var(--v2-ink-0,#f5f7fb);border-color:var(--v2-yellow,#FFE600)}
.mm-seg button.on.warn{background:var(--warning-soft,rgba(245,158,11,.12))}
.mm-seg button.on.ok{background:var(--success-soft,rgba(16,185,129,.12))}
.mm-seg{display:inline-flex;gap:4px;flex-wrap:wrap}
.mm-seg.sm button{min-height:40px;font-size:13px}
.mm-seg button.on.warn{border-color:var(--warning,#F59E0B);color:var(--warning,#F59E0B)}
.mm-seg button.on.ok{border-color:var(--success,#10B981);color:var(--success,#10B981)}
.mm-tabs button:focus-visible,.mm-seg button:focus-visible,.mm-icon:focus-visible,.mm-sugg button:focus-visible,.mm-tag button:focus-visible{outline:2px solid var(--v2-yellow,#FFE600);outline-offset:2px}
.mm-hero{border-radius:20px;padding:20px;color:#fff;display:flex;gap:24px;flex-wrap:wrap;align-items:center;margin-bottom:14px}
.mm-hero .big{font:700 46px/1 var(--v2-display,'Space Grotesk');color:#fff}
.mm-hero .big .of{font-size:22px;color:rgba(255,255,255,.8)}
.mm-hero .lbl,.mm-hero .l{font-size:13px;color:rgba(255,255,255,.82);margin-top:4px}
.mm-hero .side{display:flex;gap:24px;flex-wrap:wrap;margin-left:auto}
.mm-hero .n{font:600 22px/1.1 var(--v2-display,'Space Grotesk')}
.mm-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:14px;margin-bottom:14px;align-items:start}
.mm-grid.wide{grid-template-columns:minmax(0,2fr) minmax(260px,1fr)}
.mm-card{background:var(--v2-bg-1,#111a2e);border:1px solid var(--v2-line,#1f2b47);border-radius:14px;padding:16px;display:grid;gap:12px;position:relative}
.mm-person{margin-bottom:12px}
.mm-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-weight:700;font-size:15px}
.mm-head span{display:inline-flex;align-items:center;gap:8px}
.mm-row2{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:12px}
.mm-lbl{display:grid;gap:6px;font-size:13px;font-weight:600;color:var(--v2-ink-1,#a9b3c7)}
.mm-lbl.inline{display:inline-grid}
.mm-lbl input,.mm-lbl select,.mm-lbl textarea,.mm-tags{min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--v2-line,#1f2b47);background:var(--v2-bg-0,#0b1220);color:var(--v2-ink-0,#f5f7fb);font:inherit;font-size:14px;font-weight:400}
.mm-lbl textarea{resize:vertical}
.mm-lbl input:focus,.mm-lbl select:focus,.mm-lbl textarea:focus,.mm-tags:focus-within{outline:2px solid var(--v2-yellow,#FFE600);outline-offset:1px}
.mm-tags{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.mm-tags input{flex:1;min-width:120px;min-height:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;outline:none}
.mm-tags input:focus{outline:none}
.mm-lbl input[type=date]{color-scheme:dark}
.mm-tag{display:inline-flex;align-items:center;gap:6px;padding:4px 4px 4px 10px;border-radius:999px;background:var(--v2-bg-2,#1a2742);color:var(--v2-ink-0,#f5f7fb);font-size:13px;font-weight:600}
.mm-tag svg{color:var(--v2-blue,#60a5fa)}
.mm-tag button{display:grid;place-items:center;width:28px;height:28px;border-radius:999px;border:0;background:transparent;color:var(--v2-ink-1,#a9b3c7);cursor:pointer}
.mm-tag button:hover{background:var(--v2-bg-1,#111a2e);color:var(--v2-ink-0,#f5f7fb)}
.mm-sugg{display:grid;border:1px solid var(--v2-line,#1f2b47);border-radius:10px;overflow:hidden;background:var(--v2-bg-2,#1a2742)}
.mm-sugg button{display:flex;justify-content:space-between;gap:8px;min-height:44px;padding:0 12px;border:0;background:transparent;color:var(--v2-ink-0,#f5f7fb);font:inherit;font-size:14px;cursor:pointer;text-align:left}
.mm-sugg button span{display:inline-flex;align-items:center;gap:6px}
.mm-sugg button:hover{background:var(--v2-bg-1,#111a2e)}
.mm-sugg .sub{color:var(--v2-ink-2,#6a7590);font-size:12px}
.mm-actions{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}
.mm-hint{font-size:12px;color:var(--v2-ink-2,#6a7590)}
.mm-bar{display:grid;grid-template-columns:minmax(90px,150px) 1fr 28px;gap:10px;align-items:center;font-size:13px}
.mm-bar .nm{display:inline-flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-bar .nm svg{color:var(--v2-blue,#60a5fa);flex-shrink:0}
.mm-bar .tr{height:8px;border-radius:999px;background:var(--v2-bg-2,#1a2742);overflow:hidden;display:block}
.mm-bar .tr i{display:block;height:100%;border-radius:999px;background:var(--v2-ink-1,#a9b3c7)}
.mm-bar:first-of-type .tr i{background:var(--v2-yellow,#FFE600)}
.mm-bar b{text-align:right;font-family:var(--v2-display,'Space Grotesk')}
.mm-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--v2-line,#1f2b47);font-size:14px}
.mm-item.col{flex-direction:column;align-items:flex-start}
.mm-item .t{font-weight:600}
.mm-item .s,.mm-phead .s{font-size:12px;color:var(--v2-ink-2,#6a7590);margin-top:2px}
.mm-phead{display:flex;justify-content:space-between;gap:10px;align-items:flex-start}
.mm-phead .t{font-weight:700;font-size:15px}
.mm-chip{display:inline-flex;align-items:center;gap:4px;padding:3px 10px;border-radius:999px;font-size:12px;font-weight:600}
.mm-chip.ok{background:var(--v2-tint-success,rgba(16,185,129,.14));border:1px solid var(--v2-tint-success-bd,rgba(16,185,129,.4));color:var(--success,#10B981)}
.mm-icon{display:grid;place-items:center;width:44px;height:44px;border-radius:10px;border:0;background:transparent;color:var(--v2-ink-2,#6a7590);cursor:pointer;flex-shrink:0}
.mm-icon:hover{background:var(--v2-bg-2,#1a2742);color:var(--danger,#EF4444)}
.mm-empty{padding:16px 0;color:var(--v2-ink-2,#6a7590);font-size:14px}
.mm-loading{display:flex;align-items:center;gap:8px;padding:24px;color:var(--v2-ink-1,#a9b3c7)}
.mm-err{margin-bottom:14px;padding:12px 14px;border-radius:10px;border:1px solid var(--danger,#EF4444);background:var(--danger-soft,rgba(239,68,68,.12));color:var(--danger,#EF4444);font-size:13px}
.mm-priv{font-size:13px;color:var(--v2-ink-1,#a9b3c7);margin-bottom:10px}
.mm-toolbar{display:flex;justify-content:space-between;align-items:end;gap:12px;flex-wrap:wrap;margin-bottom:14px}
.mm .spin{animation:spin 1s linear infinite}
@media (max-width:900px){.mm-grid.wide{grid-template-columns:1fr}.mm-hero .side{margin-left:0}}
`
