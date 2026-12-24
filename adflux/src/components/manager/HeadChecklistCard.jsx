// Phase 656 - sales head's daily routine on his Today page (owner 23 Nov 2026).
// Hand-ticked items are saved in head_checklist (owner can see them); the rest
// are read live from team data (Phase 799: meetings, follow-ups, stalled quotes).
// Renders only for team_role = 'sales_manager'. Hidden on Sunday.
import { Face } from '../work/Face'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { CheckCircle2, Circle, AlertTriangle, ListChecks, ChevronRight } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO } from '../../utils/istDate'
import { toastError } from '../v2/Toast'
import useAutoRefresh from '../../hooks/useAutoRefresh'

const istParts = () => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
  const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]))
  return { mins: Number(p.hour) * 60 + Number(p.minute), sunday: p.weekday === 'Sun' }
}

// time = when it should be done; lateAt = minutes after midnight IST when an undone item turns red.
// Phase 799 (owner 7 Dec 2026): meeting-focused routine. auto items are read live from team data,
// so they can't be ticked by hand; only the morning meeting + WhatsApp report are hand ticks.
const ITEMS = [
  { key: 'checkin',     time: '9:45',  label: 'Team checked in',                                      auto: true, at: 585, to: '/team-dashboard', lateAt: 630 },
  { key: 'meeting',     time: '9:50',  label: 'Morning meeting: each field rep names 3 meetings for today',                            lateAt: 615 },
  { key: 'approvals',   time: '10:00', label: 'Quote prices cleared',                                 auto: true, at: 600, to: '/quote-approvals', lateAt: 660 },
  { key: 'followups',   time: '10:30', label: 'Old follow-ups cleared (20 per rep)',                  auto: true, at: 630, to: '/manager',         lateAt: 1080 },
  { key: 'mtg_1230',    time: '12:30', label: 'Every field rep has 1+ meeting done',                  auto: true, at: 750, to: '/team-dashboard', lateAt: 810 },
  { key: 'joint',       time: '2:00',  label: 'Your own joint meeting with the weakest rep',          auto: true, at: 840,                         lateAt: 1020 },
  { key: 'mtg_4pm',     time: '4:00',  label: 'Every field rep has 2+ meetings done',                 auto: true, at: 960, to: '/team-dashboard', lateAt: 1020 },
  { key: 'review',      time: '6:00',  label: "Today's meetings: quote sent or next date set",        auto: true, at: 1080,                         lateAt: 1170 },
  { key: 'stalled',     time: '6:30',  label: 'Chase 5 stalled quotes (no update 14+ days)',          auto: true, at: 1110, to: '/quotes',          lateAt: 1200 },
  { key: 'wa_report',   time: '8:00',  label: 'WhatsApp report to owner: meetings, quotes, follow-ups',                                 lateAt: 1290 },
]

const NONE = ['00000000-0000-0000-0000-000000000000']
// §33 done-meeting rule: these meeting rows are not real meetings
const isRealMeeting = (a) => ['meeting', 'site_visit'].includes(a.activity_type)
  && !["I'm here · auto-check-in", 'Meeting scheduled', 'Over monthly limit'].some((p) => (a.notes || '').startsWith(p))   // keep in step with GpsTrackV2

// adminView (Phase 799.2): owner reads one head's checklist, any date, read-only. Only saved
// rows count in his score, so the admin view marks an item done only when it is saved.
export default function HeadChecklistCard({ headId, headName, adminView = false }) {
  const profile = useAuthStore((s) => s.profile)
  const navigate = useNavigate()
  const uid = adminView ? headId : profile?.id
  const isHead = adminView ? !!headId : profile?.team_role === 'sales_manager'
  const [ticks, setTicks] = useState({})        // item -> done_at
  const [auto, setAuto] = useState(null)        // item -> { done, note }
  const [now, setNow] = useState(istParts())
  const [day, setDay] = useState(istTodayISO())
  const [score, setScore] = useState(null)

  const load = useCallback(async () => {
    if (!isHead || !uid) return
    const today = istTodayISO()
    if (adminView) {
      const [tk, sc] = await Promise.all([
        supabase.from('head_checklist').select('item, done_at').eq('user_id', uid).eq('day', day),
        supabase.from('daily_performance').select('score_pct, is_excluded, excluded_reason').eq('user_id', uid).eq('work_date', day).maybeSingle(),
      ])
      if (tk.error) { toastError(tk.error, 'Could not load the head checklist'); return }
      setTicks(Object.fromEntries((tk.data || []).map((r) => [r.item, r.done_at])))
      setScore(sc.data || null)
      setNow(istParts())
      if (day !== today) { setAuto(null); return }   // past day: only what was saved
    }
    const dayStart = `${today}T00:00:00+05:30`
    const staleCut = new Date(Date.now() - 14 * 864e5).toISOString()
    const { data: reps } = await supabase.from('users').select('id, name, role').eq('manager_id', uid).eq('is_active', true)
    const ids = (reps || []).map((r) => r.id)
    const idsQ = ids.length ? ids : NONE
    const [tk, ses, lv, pq, fuDone, fuOver, acts, qToday, qStale, qTouched, fuQuote] = await Promise.all([
      supabase.from('head_checklist').select('item, done_at').eq('user_id', uid).eq('day', today),
      supabase.from('work_sessions').select('user_id, check_in_at, evening_summary_sent_at').eq('work_date', today).in('user_id', idsQ),
      supabase.from('leaves').select('user_id').eq('leave_date', today).eq('status', 'approved').eq('is_half_day', false).in('user_id', idsQ),
      supabase.from('quote_price_approvals').select('id', { count: 'exact', head: true }).eq('status', 'pending').neq('requested_by', uid),
      supabase.from('follow_ups').select('id', { count: 'exact', head: true }).in('assigned_to', idsQ).eq('is_done', true).gte('done_at', dayStart),
      supabase.from('follow_ups').select('id', { count: 'exact', head: true }).in('assigned_to', idsQ).eq('is_done', false).lt('follow_up_date', today),
      supabase.from('lead_activities').select('id, lead_id, created_by, activity_type, notes').in('created_by', [...ids, uid]).in('activity_type', ['meeting', 'site_visit']).gte('created_at', dayStart),
      supabase.from('quotes').select('lead_id').in('created_by', idsQ).gte('created_at', dayStart),
      // open quotes older than 14 days (~80 rows), plus hand-set next dates made today
      supabase.from('quotes').select('id, updated_at').in('created_by', idsQ).in('status', ['sent', 'negotiating']).lt('created_at', staleCut),
      supabase.from('quotes').select('id').in('created_by', idsQ).in('status', ['won', 'lost']).lt('created_at', staleCut).gte('updated_at', dayStart),
      supabase.from('follow_ups').select('quote_id').in('assigned_to', idsQ).not('quote_id', 'is', null).eq('auto_generated', false).gte('created_at', dayStart),
    ])
    const failed = [tk, ses, lv, fuDone, fuOver, acts, qToday, qStale, qTouched, fuQuote].find((r) => r.error)
    if (failed) { toastError(failed.error, 'Could not load your checklist'); return }
    if (!adminView) setTicks(Object.fromEntries((tk.data || []).map((r) => [r.item, r.done_at])))
    const onLeave = new Set((lv.data || []).map((r) => r.user_id))
    const expected = ids.filter((id) => !onLeave.has(id)).length
    const sessions = ses.data || []
    const inIds = new Set(sessions.filter((s) => s.check_in_at && !onLeave.has(s.user_id)).map((s) => s.user_id))
    const pending = pq.count || 0

    // meetings: count unique leads per rep (revisit = 1), field reps who checked in only
    const real = (acts.data || []).filter(isRealMeeting)
    const metBy = {}
    for (const a of real) (metBy[a.created_by] ||= new Set()).add(a.lead_id || a.id)
    const field = (reps || []).filter((r) => r.role === 'sales' && inIds.has(r.id))
    const first = (n) => (n || '').split(' ')[0]
    const below = (min) => field.filter((r) => (metBy[r.id]?.size || 0) < min)
    const meetingItem = (min) => {
      const b = below(min)
      return { done: field.length > 0 && b.length === 0, note: b.length ? `below ${min}: ${b.map((r) => first(r.name)).join(', ')}` : `${field.length} of ${field.length} reps` }
    }

    // follow-ups: 20 closed per checked-in rep
    const fuTarget = expected * 20
    const closed = fuDone.count || 0

    // review: leads met today by reps with no quote today and no open next date
    const quoted = new Set((qToday.data || []).map((q) => q.lead_id).filter(Boolean))
    const metLeads = new Set(real.filter((a) => a.created_by !== uid && a.lead_id).map((a) => a.lead_id))
    const fuMet = metLeads.size
      ? await supabase.from('follow_ups').select('lead_id').in('lead_id', [...metLeads]).eq('is_done', false).gte('follow_up_date', today)
      : { data: [] }
    if (fuMet.error) { toastError(fuMet.error, 'Could not load your checklist'); return }
    const nextDated = new Set((fuMet.data || []).map((f) => f.lead_id))
    const open = [...metLeads].filter((l) => !quoted.has(l) && !nextDated.has(l)).length

    // stalled quotes: old quotes touched today (updated, or given a next date today)
    const openOld = qStale.data || []
    const dated = new Set((fuQuote.data || []).map((f) => f.quote_id))
    // chased today = old quote closed Won/Lost today, or an open old quote updated / given a next date today
    const touchedToday = (qTouched.data || []).length + openOld.filter((q) => q.updated_at >= dayStart || dated.has(q.id)).length
    const stale = openOld.filter((q) => q.updated_at < staleCut && !dated.has(q.id)).length

    const own = metBy[uid]?.size || 0
    const nextAuto = {
      checkin:   { done: expected > 0 && inIds.size >= expected, note: `${inIds.size} of ${expected}` },
      approvals: { done: pending === 0, note: pending ? `${pending} waiting` : 'none waiting' },
      followups: { done: fuTarget > 0 && closed >= fuTarget, note: `${closed} of ${fuTarget} closed · ${fuOver.count || 0} overdue left` },
      mtg_1230:  meetingItem(1),
      joint:     { done: own > 0, note: own ? `${own} logged` : 'none logged yet' },
      mtg_4pm:   meetingItem(2),
      review:    { done: metLeads.size > 0 && open === 0, note: open ? `${open} with no quote or next date` : `${metLeads.size} met, all handled` },
      stalled:   { done: touchedToday >= 5 || stale === 0, note: `${touchedToday} of 5 done · ${stale} stalled left` },
    }
    setAuto(nextAuto)
    // Phase 799: an auto item that is done (at/after its time) is saved, so it counts in his score.
    // Saved once; it stays done for the day even if the live number moves later.
    const mins = istParts().mins
    const saved = new Set((tk.data || []).map((r) => r.item))
    const toSave = ITEMS.filter((it) => it.auto && mins >= it.at && nextAuto[it.key]?.done && !saved.has(it.key)).map((it) => it.key)
    if (toSave.length && !adminView) {
      const { error } = await supabase.from('head_checklist')
        .upsert(toSave.map((item) => ({ user_id: uid, day: today, item })), { onConflict: 'user_id,day,item', ignoreDuplicates: true })
      if (!error) setTicks((t) => ({ ...t, ...Object.fromEntries(toSave.map((k) => [k, new Date().toISOString()])) }))
    }
    setNow(istParts())
  }, [isHead, uid, adminView, day])

  useEffect(() => { load() }, [load])
  // every 2 min while visible + on tab resume; realtime limited to his own rows (no reload on every rep's punch)
  useAutoRefresh(load, { enabled: isHead, pollSeconds: 120, userId: uid })

  async function toggle(key) {
    if (adminView) return // owner view is read-only
    const today = istTodayISO()
    const was = ticks[key]
    setTicks((t) => { const n = { ...t }; if (was) delete n[key]; else n[key] = new Date().toISOString(); return n })
    const { error } = was
      ? await supabase.from('head_checklist').delete().eq('user_id', uid).eq('day', today).eq('item', key)
      : await supabase.from('head_checklist').insert({ user_id: uid, day: today, item: key })
    if (error && error.code !== '23505') {
      setTicks((t) => { const n = { ...t }; if (was) n[key] = was; else delete n[key]; return n })
      toastError(error, 'Could not save the tick')
    }
  }

  if (!isHead || (!adminView && now.sunday)) return null

  const past = adminView && day < istTodayISO()
  const hhmm = (ts) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ts))
  const rows = ITEMS.map((it) => {
    const done = adminView ? !!ticks[it.key] : (!!ticks[it.key] || (it.auto && !!auto?.[it.key]?.done))
    const liveNote = it.auto ? auto?.[it.key]?.note : null
    const note = adminView ? [ticks[it.key] ? `done ${hhmm(ticks[it.key])}` : (past ? 'not done' : null), liveNote].filter(Boolean).join(' · ') : liveNote
    return { ...it, done, late: !done && (past || now.mins >= it.lateAt), note }
  })
  const doneCount = rows.filter((r) => r.done).length

  return (
    <div className="v2d-panel" style={{ padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <span style={{ display: 'inline-flex', width: 36, height: 36, alignItems: 'center', justifyContent: 'center',
          borderRadius: 10, background: 'var(--accent-soft)', color: 'var(--v2-yellow, #FFE600)' }}>
          <ListChecks size={18} strokeWidth={1.6} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 600, color: 'var(--v2-ink-0)' }}>{adminView && <Face id={headId} name={headName} size={28} />}{adminView ? `${headName || 'Sales head'} · head checklist` : 'Head checklist'}</div>
          <div style={{ fontSize: 12, color: 'var(--v2-ink-2)' }}>
            {doneCount} of {rows.length} done{adminView ? '' : ' today'}
            {adminView && score && (score.is_excluded ? ` · no score (${score.excluded_reason || 'excluded'})` : ` · day score ${Math.round(Number(score.score_pct) || 0)}%`)}
          </div>
        </div>
        {adminView && (
          <input type="date" value={day} max={istTodayISO()} onChange={(e) => e.target.value && setDay(e.target.value)}
            aria-label="Checklist date"
            style={{ minHeight: 40, padding: '8px 10px', background: 'var(--v2-bg-2)', border: '1px solid var(--v2-line)',
              borderRadius: 'var(--v2-r-sm, 10px)', color: 'var(--v2-ink-0)', fontSize: 13 }} />
        )}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {rows.map((r) => (
          <div key={r.key} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, padding: '6px 10px',
            borderRadius: 10, background: 'var(--v2-bg-2)',
            border: `1px solid ${r.late ? 'var(--v2-rose, #f43f5e)' : 'transparent'}` }}>
            <button type="button" disabled={adminView} onClick={() => (r.auto ? r.to && navigate(r.to) : toggle(r.key))}
              aria-label={r.auto ? `${r.label}, ${r.note || ''}` : `${r.done ? 'Untick' : 'Tick'} ${r.label}`}
              style={{ display: 'inline-flex', minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', background: 'none', border: 0, padding: 0, cursor: adminView ? 'default' : 'pointer',
                color: r.done ? 'var(--v2-green, #10B981)' : r.late ? 'var(--v2-rose, #f43f5e)' : 'var(--v2-ink-2)' }}>
              {r.done ? <CheckCircle2 size={22} strokeWidth={1.6} /> : r.late ? <AlertTriangle size={22} strokeWidth={1.6} /> : <Circle size={22} strokeWidth={1.6} />}
            </button>
            <span className="tabular-nums" style={{ width: 44, fontSize: 12, color: 'var(--v2-ink-2)', fontFamily: 'var(--v2-display, inherit)' }}>{r.time}</span>
            <span style={{ flex: 1, minWidth: 0, fontSize: 13, color: r.done ? 'var(--v2-ink-2)' : 'var(--v2-ink-0)',
              textDecoration: r.done && !r.auto && !adminView ? 'line-through' : 'none' }}>
              {r.label}
              {r.note && <span style={{ marginLeft: 6, fontSize: 12, color: r.late ? 'var(--v2-rose, #f43f5e)' : 'var(--v2-ink-2)' }}>· {r.note}</span>}
            </span>
            {r.to && !adminView && (
              <button type="button" onClick={() => navigate(r.to)} aria-label={`Open ${r.label}`}
                style={{ display: 'inline-flex', minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center',
                  background: 'none', border: 0, cursor: 'pointer', color: 'var(--v2-ink-2)' }}>
                <ChevronRight size={16} strokeWidth={1.6} />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

// Phase 799.2 - owner's dashboard: one read-only checklist per active sales head.
export function HeadChecklistAdmin() {
  const [heads, setHeads] = useState([])
  useEffect(() => {
    supabase.from('users').select('id, name').eq('team_role', 'sales_manager').eq('is_active', true)
      .then(({ data, error }) => { if (error) toastError(error, 'Could not load sales heads'); else setHeads(data || []) })
  }, [])
  return heads.map((h) => <HeadChecklistCard key={h.id} adminView headId={h.id} headName={h.name} />)
}
