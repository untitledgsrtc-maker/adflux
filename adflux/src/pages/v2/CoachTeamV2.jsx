// src/pages/v2/CoachTeamV2.jsx
//
// Phase 574 — Team Evening. Admin sees every sales + telecaller rep; a sales
// manager sees his assigned reps (coach_team_view decides, server-side).
// Per person: today's score, today's actions done, 14-day done-rate, and the
// 3 actions they got for the next working day. Worst done-rate first.

import { Face } from '../../components/work/Face'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle } from 'lucide-react'
import '../../styles/office-new.css'
import UserAvatar from '../../components/common/UserAvatar'
import { useAuthStore } from '../../store/authStore'
import { ShotView } from '../../components/office/FinishShot'
import { dayChecks } from '../../utils/opsChecks'
import { CHECK_TONE, checkLabel, checkStatus, checkCount } from '../../utils/opsEveningText'
import { supabase } from '../../lib/supabase'
import { istTodayISO } from '../../utils/istDate'
import { coachText, coachLink } from '../../utils/coachText'
import { openWhatsApp } from '../../utils/whatsapp'
import { addDaysISO, fmtDateShort } from '../../utils/workUtils'
import { offLabel } from '../../utils/teamCounts'
import { loadOfficeScores } from '../../components/work/OnTimeScoreCard'
import DateField from '../../components/work/DateField'

const SECTIONS = [['day', 'Sales and telecallers'], ['ontime', 'Office team'], ['uptime', 'Ops']]

// Phase 687 - readable role tag (was the raw code, e.g. OPERATION_EXECUTIVE)
const ROLE_LABEL = { operation_executive: 'Ops executive', operation_head: 'Ops head', office_admin: 'Office admin', staff: 'Work team', hr: 'HR' }

function tone(v, good, ok) {
  if (v == null) return 'var(--v2-ink-2, #94a3b8)'
  if (v >= good) return 'var(--v2-green, #10B981)'
  if (v >= ok) return 'var(--v2-amber, #F59E0B)'
  return 'var(--v2-rose, #EF4444)'
}

// plain: the owner's new Team page (design tm_eve): no top card, a one-line note, chart in the design's two line styles
export default function CoachTeamV2({ plain }) {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [lang, setLang] = useState('en')
  const [tips, setTips] = useState({})   // Phase 577: user_id -> latest AI tip
  const [phones, setPhones] = useState({})   // Phase 616: user_id -> whatsapp_number
  const [uptime, setUptime] = useState({})   // Phase 963.76: user_id -> real % of screens on that day (Ops)
  const [checks, setChecks] = useState({})   // Phase 963.79: `${day}|${user_id}` -> that day's screen checks (technicians)
  const [open, setOpen] = useState({})   // Phase 923: user_id -> tip opened
  const [photos, setPhotos] = useState({})   // Phase 921: user_id -> profile photo
  const [group, setGroup] = useState('all')   // Phase 575/576: all | sales | office | ops
  // Phase 688: pick the day, one person, and see the movement over the last N days
  const today = istTodayISO()
  const [day, setDay] = useState(today)
  const [person, setPerson] = useState('')
  const [span, setSpan] = useState(14)
  const [hist, setHist] = useState([])
  const [histErr, setHistErr] = useState('')
  const [off, setOff] = useState({ holidays: new Set(), leave: new Set() })
  // Phase 690: office team month score (tasks given 20 + hours 50 + in by 10:15 30), 1st of the month up to the picked day (today = up to yesterday)
  const [office, setOffice] = useState({})
  useEffect(() => {
    let alive = true
    const to = day === today ? addDaysISO(today, -1) : day
    const from = to.slice(0, 8) + '01'
    if (to < from) { setOffice({}); return undefined }
    loadOfficeScores(from, to).then((rows) => { if (alive) setOffice(Object.fromEntries((rows || []).map((x) => [x.user_id, x]))) })
    return () => { alive = false }
  }, [day, today])

  const load = useCallback(async () => {
    setLoading(true); setError('')
    const { data, error: err } = await supabase.rpc('coach_team_view', { p_date: day })
    if (err) setError(err.message || 'Could not load the team')
    else {
      setRows(data || [])
      // Phase 577 — latest AI tip per person (RLS: admin all, sales manager his reps)
      const ids = (data || []).map(r => r.id)
      if (ids.length) {
        const { data: t } = await supabase.from('coach_tips').select('user_id, en, gu, tip_date')
          .in('user_id', ids).order('tip_date', { ascending: false })
        const map = {}
        ;(t || []).forEach(x => { if (!map[x.user_id]) map[x.user_id] = x })
        setTips(map)
        // The Ops day score is the pay score (0 at 75% screens on, 100 at 95%), so show the real uptime beside it
        const opsIds = data.filter(r => r.score_kind === 'uptime').map(r => r.id)
        const { data: up } = opsIds.length
          ? await supabase.from('ops_uptime_daily').select('user_id, uptime_pct, screens_total').in('user_id', opsIds).eq('work_date', day)
          : { data: [] }
        setUptime(Object.fromEntries((up || []).filter(x => x.screens_total > 0).map(x => [x.user_id, Math.round(Number(x.uptime_pct))])))
        const { data: ck } = opsIds.length
          ? await supabase.from('work_task_parts').select('assignee_id, status, due_date, due_time, finished_at, finish_image, task:work_tasks(title, needs_proof)')
            .in('assignee_id', opsIds).not('due_time', 'is', null).gte('due_date', addDaysISO(day, -7)).lte('due_date', day)
          : { data: [] }
        setChecks(prev => ({ ...prev, ...Object.fromEntries(opsIds.map(id => [`${day}|${id}`, dayChecks((ck || []).filter(p => p.assignee_id === id), day)])) }))
        const { data: u } = await supabase.from('users').select('id, whatsapp_number, profile_image_url').in('id', ids)
        setPhones(Object.fromEntries((u || []).map(x => [x.id, x.whatsapp_number])))
        setPhotos(Object.fromEntries((u || []).map(x => [x.id, x.profile_image_url])))
      }
    }
    setLoading(false)
  }, [day])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    let alive = true
    setHistErr('')
    const from = addDaysISO(day, -(span - 1))
    Promise.all([
      supabase.rpc('coach_history', { p_from: from, p_to: day }),
      supabase.from('holidays').select('holiday_date').eq('is_active', true).gte('holiday_date', from).lte('holiday_date', day),
      supabase.from('leaves').select('user_id, leave_date, is_half_day').eq('status', 'approved').gte('leave_date', from).lte('leave_date', day),
    ]).then(([{ data, error: he }, hol, lv]) => {
      if (!alive) return
      const e = he || hol.error || lv.error
      setOff({ holidays: new Set((hol.data || []).map((h) => h.holiday_date)), leave: new Set((lv.data || []).filter((l) => !l.is_half_day).map((l) => l.user_id + '|' + l.leave_date)) })
      if (e) { setHistErr(e.message || 'Could not load the chart'); setHist([]) } else setHist(data || [])
    })
    return () => { alive = false }
  }, [day, span])
  const series = useMemo(() => {
    const days = Array.from({ length: span }, (_, i) => addDaysISO(day, i - (span - 1)))
    const pick = hist.filter((h) => (!person || h.user_id === person) && !offLabel(h.day, h.user_id, off))
    const avg = (arr) => { const v = arr.filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null }
    return days.map((d) => {
      const rowsD = pick.filter((h) => h.day === d)
      return {
        day: d,
        score: avg(rowsD.map((h) => h.score)),
        done: avg(rowsD.map((h) => (h.checked > 0 ? Math.round(100 * h.done / h.checked) : null))),
      }
    })
  }, [hist, person, day, span, off])

  // Phase 616 - send this person their AI tip + next-day actions on WhatsApp (in the page language)
  const shareOnWhatsApp = (r) => {
    const tip = tips[r.id]?.[lang]
    const acts = (r.next_actions || []).map((a, i) => `${i + 1}. ${coachText(a.kind, a.detail)[lang]}`)
    const gu = lang === 'gu'
    const lines = [
      gu ? `નમસ્તે ${r.name},` : `Hi ${r.name},`,
      ...(tip ? ['', gu ? '*આજની ટીપ*' : '*Tip for you*', tip] : []),
      ...(acts.length ? ['', gu ? '*આવતા કામના દિવસે*' : '*Next working day*', ...acts] : []),
    ]
    openWhatsApp(phones[r.id] || '', lines.join('\n'))
  }

  // Phase 921: new office look (admin_minimal.html tm_eve). Same data, same buttons; only the look changed.
  // off day or approved leave: the saved day score is a 0 that means nothing (office cards show the month, so not them)
  const away = (r) => (r.score_kind === 'ontime' ? null : offLabel(day, r.id, off))
  const mainScore = (r) => (r.score_kind === 'ontime'
    ? { v: office[r.id]?.score == null ? null : Math.round(Number(office[r.id].score)), good: 85, ok: 60 }
    : { v: away(r) ? null : r.score_today, good: 70, ok: 40 })
  const band = (r) => {
    const { v, good, ok } = mainScore(r)
    if (v == null) return null
    return v >= good ? ['Good', 't-green'] : v >= ok ? ['Okay', 't-amber'] : ['Needs help', 't-red']
  }
  // Phase 923: Needs help first, then Okay, Good, no score; lowest score first inside each
  const RANK = { 'Needs help': 0, Okay: 1, Good: 2 }
  const byNeed = (a, b) => {
    const ra = RANK[band(a)?.[0]] ?? 3, rb = RANK[band(b)?.[0]] ?? 3
    if (ra !== rb) return ra - rb
    const sa = mainScore(a).v, sb = mainScore(b).v
    if (sa != null && sb != null && sa !== sb) return sa - sb
    return String(a.name).localeCompare(String(b.name))
  }
  const shown = rows.filter((r) => !person || r.id === person).filter((r) => group === 'all' || (group === 'office' ? r.score_kind === 'ontime' : group === 'ops' ? r.score_kind === 'uptime' : r.score_kind === 'day'))
  const rates = rows.map((r) => r.done_rate_14d).filter((v) => v != null)
  const avgRate = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null
  const needHelp = rows.filter((r) => band(r)?.[0] === 'Needs help').length
  const chip = (on) => `chip${on ? ' on' : ''}`
  // Phase 922: IST clock - next-day actions are made at 18:45, today's are ticked at 23:45
  const hm = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())
  const beforeBuild = hm < '18:45'
  const beforeCheck = day === today && hm < '23:45'

  return (
    <div className="v2" style={{ padding: '0 20px 24px', maxWidth: 1280, margin: '0 auto' }}>
      <div className="ofn" style={{ background: 'transparent' }}>
        <header className="hd">
          <div><h1>Team Evening</h1><div className="d">Score and next-day actions</div></div>
          <div className="sp" />
          <div className="chips">
            <button type="button" className={chip(lang === 'en')} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>English</button>
            <button type="button" className={chip(lang === 'gu')} aria-pressed={lang === 'gu'} onClick={() => setLang('gu')}>ગુજરાતી</button>
          </div>
        </header>

        {plain ? <p className="note" style={{ margin: '0 0 12px' }}>Actions are made at 6:45 PM and checked at 11:45 PM.</p> : <section className="hero mgmt solo">
          <span className="eb">Actions done · 14 days{day === today ? '' : ` to ${fmtDateShort(day)}`}</span>
          <b className="hn num">{avgRate == null ? '–' : `${avgRate}%`} <small>team average · {rows.length} {rows.length === 1 ? 'person' : 'people'}</small></b>
          <span className="hc">{loading ? 'Loading…' : needHelp ? `${needHelp} ${needHelp === 1 ? 'person needs' : 'people need'} help` : 'No one below the line'} · actions are made at 6:45 pm and checked at 11:45 pm</span>
        </section>}

        <div className="tbar">
          <DateField value={day} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Pick the day"
            style={{ width: 170, height: 44 }} className="fld" />
          {day !== today && <button type="button" className="btn o sm" onClick={() => setDay(today)}>Today</button>}
          <select className="fld" style={{ height: 44, width: 'auto', maxWidth: '100%' }} value={person} onChange={(e) => setPerson(e.target.value)} aria-label="Pick a person">
            <option value="">Everyone</option>
            {[...rows].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>

        {/* Phase 688: movement chart - day score % and actions done % */}
        <div className="box" style={{ marginBottom: 16 }}>
          <h3><Face id={person} name={rows.find((r) => r.id === person)?.name} size={28} />{person ? (rows.find((r) => r.id === person)?.name || 'Person') : 'Team average'}<span>last {span} days to {fmtDateShort(day)}</span></h3>
          <div className="chips" style={{ marginBottom: 10 }}>
            {[7, 14, 30].map((n) => <button key={n} type="button" className={chip(span === n)} aria-pressed={span === n} onClick={() => setSpan(n)}>{n} days</button>)}
          </div>
          {histErr ? <p className="err">{histErr}</p> : <MoveChart data={series} plain={plain} />}
        </div>

        {loading && (
          <div className="tp" aria-busy="true">
            {[0, 1, 2, 3].map((i) => <div key={i} className="skel" style={{ height: 220 }} />)}
          </div>
        )}

        {!loading && error && (
          <div className="alert rose">
            <div className="tx"><b>Could not load the team</b><span>{error}</span></div>
            <button type="button" className="btn o sm" onClick={load}>Retry</button>
          </div>
        )}

        {!loading && !error && rows.some((r) => r.score_kind !== 'day') && (
          <div className="fc">
            {[['all', 'All'], ['sales', 'Sales and telecallers'], ['office', 'Office team'], ['ops', 'Ops']].map(([k, l]) => (
              <button key={k} type="button" className={chip(group === k)} aria-pressed={group === k} onClick={() => setGroup(k)}>{l}</button>
            ))}
          </div>
        )}

        {!loading && !error && rows.length === 0 && <div className="box"><p className="emp">No one to show yet.</p></div>}
        {!loading && !error && rows.length > 0 && shown.length === 0 && <div className="box"><p className="emp">No one to show for this filter.</p></div>}

        {!loading && !error && shown.length > 0 && (
          SECTIONS.map(([kind, title]) => {
            // Phase 923: one section per team (each number means one thing), worst first inside it
            const list = shown.filter((r) => r.score_kind === kind).sort(byNeed)
            if (!list.length) return null
            const help = list.filter((r) => band(r)?.[0] === 'Needs help').length
            return (
          <section key={kind} style={{ marginBottom: 20 }}>
          <div className="gh"><h2>{title}</h2><span className="c">{list.length}{help ? ` · ${help} need${help === 1 ? 's' : ''} help` : ''}</span></div>
          <div className="tp" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(340px, 100%), 1fr))' }}>
            {list.map((r, j) => {
              const b = band(r)
              const off = office[r.id]
              return (
                <div key={r.id} className="pc" style={{ '--i': j, minWidth: 0 }}>
                  <div className="t" style={{ flexWrap: 'wrap' }}>
                    <UserAvatar className="av2" name={r.name} url={photos[r.id]} userId={r.id} size={40} />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <b style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.name}</b>
                      <span>{ROLE_LABEL[r.role] || String(r.role || '').replace(/_/g, ' ')}</span>
                    </div>
                    {b && <span className={`tag ${b[1]}`}>{b[0]}</span>}
                    {away(r) && <span className="tag t-grey">{away(r)}</span>}
                    {(tips[r.id] || (r.next_actions || []).length > 0) && (
                      <button type="button" className="btn o sm" onClick={() => shareOnWhatsApp(r)}
                        title={phones[r.id] ? `Send to ${r.name} on WhatsApp` : 'No WhatsApp number saved - pick the chat'}
                        aria-label={`Send ${r.name} the tip on WhatsApp`}>
                        <MessageCircle size={16} strokeWidth={1.6} aria-hidden="true" />WhatsApp
                      </button>
                    )}
                  </div>

                  <div className="minis" style={{ marginTop: 12, ...(uptime[r.id] != null ? { gridTemplateColumns: 'repeat(2, 1fr)' } : {}) }}>
                    {[
                      ...(uptime[r.id] != null ? [['screens on', `${uptime[r.id]}%`, tone(uptime[r.id], 95, 85)]] : []),
                      r.score_kind === 'ontime'
                        ? ['month score', off?.score == null ? '–' : `${Math.round(off.score)}`, tone(off?.score == null ? null : Number(off.score), 85, 60)]
                        : [r.score_kind === 'uptime' ? 'pay score' : day === today ? 'score today' : 'day score', mainScore(r).v == null ? '–' : `${mainScore(r).v}%`, tone(mainScore(r).v, 70, 40)],
                      beforeCheck ? ['to do today', r.actions_today ? `${r.actions_today}` : '–', undefined] : [day === today ? 'done today' : 'done that day', r.actions_today ? `${r.done_today}/${r.actions_today}` : '–', undefined],
                      ['done in 14 days', r.done_rate_14d == null ? '–' : `${r.done_rate_14d}%`, tone(r.done_rate_14d, 70, 40)],
                    ].map(([label, val, color]) => (
                      <div key={label} className="mini"><b className="num" style={color ? { color } : undefined}>{val}</b><span>{label}</span></div>
                    ))}
                  </div>

                  {r.score_kind === 'ontime' && off && off.score != null && (
                    <p className="note">
                      Tasks given {Math.round(off.task_pts)}/20 ({off.given_on_time} of {off.given} on time) · Hours {Math.round(off.hours_pts)}/50 ({Math.round(off.hours)}h) · In by 10:15 {Math.round(off.punct_pts)}/30 ({off.on_time_days} of {off.full_days} days)
                    </p>
                  )}

                  {checks[`${day}|${r.id}`]?.some((c) => !c.prev) && <CheckList checks={checks[`${day}|${r.id}`]} lang={lang} />}

                  {tips[r.id] && (
                    <div className="note" style={{ color: 'var(--ink-2)' }}>
                      {/* Phase 923: tip folded to 2 lines with its date; tips are made weekly */}
                      <p style={open[r.id] ? undefined : { display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {lang === 'gu' ? 'સૂચન: ' : 'Tip: '}{tips[r.id][lang]}
                      </p>
                      <button type="button" className="link" style={{ fontSize: 12, minHeight: 32 }} aria-expanded={!!open[r.id]}
                        onClick={() => setOpen((o) => ({ ...o, [r.id]: !o[r.id] }))}>
                        {open[r.id] ? 'Less' : 'More'}
                      </button>
                      <span style={{ color: 'var(--subtle)' }}> · made {fmtDateShort(tips[r.id].tip_date)}</span>
                    </div>
                  )}

                  {/* Phase 922: today's actions (made last evening) + next working day's (made at 6:45 pm) */}
                  {(r.today_actions || []).length > 0 && (
                    <>
                      <div className="lbl">{day === today ? 'Today' : `On ${fmtDateShort(day)}`}</div>
                      <ActList list={r.today_actions} lang={lang} navigate={navigate} />
                    </>
                  )}
                  <div className="lbl">Next working day</div>
                  {(r.next_actions || []).length === 0 ? (
                    <p className="note" style={{ marginTop: 0 }}>{day === today && beforeBuild ? 'Made at 6:45 pm.' : 'No actions (nothing pending).'}</p>
                  ) : <ActList list={r.next_actions} lang={lang} navigate={navigate} />}
                </div>
              )
            })}
          </div>
          </section>
            )
          })
        )}
      </div>
    </div>
  )
}

// Phase 963.79: a technician's screen checks for the day; same words as their own report. Tap to see the screenshot.
const CHECK_TAG = { success: 't-green', warning: 't-amber', danger: 't-red', muted: 't-grey' }
function CheckList({ checks, lang }) {
  const [shot, setShot] = useState(null)
  const canOpen = useAuthStore((st) => ['admin', 'co_owner'].includes(st.profile?.role))   // others may not read the picture files
  const [done, due] = checkCount(checks)
  return (
    <>
      <div className="lbl">{lang === 'gu' ? 'સ્ક્રીન તપાસ' : 'Screen checks'} {done}/{due}</div>
      <div style={{ display: 'grid', gap: 6 }}>
        {checks.map((c) => {
          const k = c.day + c.time
          return (
            <div key={k} style={{ fontSize: 13, color: 'var(--ink-2)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <span className="num" style={{ flex: 1, whiteSpace: 'nowrap' }}>{checkLabel(c, lang)}</span>
                {canOpen && c.shot && <button type="button" className="link" style={{ fontSize: 12, minHeight: 32 }} aria-expanded={shot === k}
                  onClick={() => setShot(shot === k ? null : k)}>{shot === k ? 'Hide' : 'Screenshot'}</button>}
                <span className={`tag ${CHECK_TAG[CHECK_TONE[c.state]]}`} style={{ marginLeft: 'auto' }}>{checkStatus(c, lang)}</span>
              </div>
              {canOpen && c.shot && shot === k && <ShotView path={c.shot} />}
            </div>
          )
        })}
      </div>
    </>
  )
}

// Phase 922: one action list; a ticked action (checked at 11:45 pm) shows Done / Not done
function ActList({ list, lang, navigate }) {
  return (
    <ol style={{ margin: 0, paddingLeft: 18, display: 'grid', gap: 6 }}>
      {list.map((a, i) => {
        const to = coachLink(a)
        const text = coachText(a.kind, a.detail)[lang]
        return (
          <li key={i} style={{ fontSize: 13, lineHeight: 1.45, color: 'var(--ink-2)' }}>
            {to ? <button type="button" className="link" style={{ textAlign: 'left', fontWeight: 500 }} onClick={() => navigate(to)}>{text}</button> : text}
            {a.checked && <span className={`tag ${a.done ? 't-green' : 't-red'}`} style={{ marginLeft: 6 }}>{a.done ? 'Done' : 'Not done'}</span>}
          </li>
        )
      })}
    </ol>
  )
}

// Phase 688: two-line chart, 0-100 %, gaps where a day has no number (Sunday, holiday, no tasks due)
function MoveChart({ data, plain }) {
  // drawn at phone size on a phone, so the labels stay readable instead of shrinking with the picture
  const narrow = typeof window !== 'undefined' && window.innerWidth < 560
  const W = narrow ? 340 : 640, H = narrow ? 190 : 170, L = 34, R = 10, T = 10, B = 24
  const x = (i) => L + (data.length <= 1 ? 0 : (i * (W - L - R)) / (data.length - 1))
  const y = (v) => T + (H - T - B) * (1 - v / 100)
  const segs = (key) => {
    const out = []; let cur = []
    data.forEach((d, i) => { if (d[key] == null) { if (cur.length) out.push(cur); cur = [] } else cur.push([x(i), y(d[key])]) })
    if (cur.length) out.push(cur)
    return out
  }
  const lines = plain
    ? [['score', 'Day score %', 'var(--v2-yellow, #FFE600)'], ['done', 'Actions done %', 'var(--v2-blue, #3B82F6)', '5 4']]
    : [['score', 'Day score %', 'var(--v2-blue, #3B82F6)'], ['done', 'Actions done %', 'var(--v2-green, #10B981)']]
  const has = data.some((d) => d.score != null || d.done != null)
  const ticks = data.length > 1 ? [0, Math.floor((data.length - 1) / 2), data.length - 1] : [0]
  const last = (key) => [...data].reverse().find((d) => d[key] != null)?.[key]
  return (
    <div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, fontSize: 12, color: 'var(--v2-ink-2, #94a3b8)', marginBottom: 6 }}>
        {lines.map(([k, label, col]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 14, height: 3, borderRadius: 999, background: col }} aria-hidden="true" />
            {label}{last(k) != null ? ` · latest ${last(k)}%` : ''}
          </span>
        ))}
      </div>
      {!has ? (
        <div style={{ padding: 24, textAlign: 'center', fontSize: 13, color: 'var(--v2-ink-2, #94a3b8)' }}>No scores or actions in these days yet.</div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ width: '100%', height: 'auto', display: 'block' }} role="img" aria-label={`Day score and actions done over ${data.length} days`}>
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="var(--v2-line, #334155)" strokeWidth="1" />
              <text x={L - 6} y={y(v) + 4} fontSize="12" textAnchor="end" fill="var(--v2-ink-2, #94a3b8)">{v}%</text>
            </g>
          ))}
          {ticks.map((i) => (
            <text key={i} x={x(i)} y={H - 6} fontSize="12" textAnchor={i === 0 ? 'start' : i === data.length - 1 ? 'end' : 'middle'} fill="var(--v2-ink-2, #94a3b8)">{fmtDateShort(data[i].day).slice(0, 5)}</text>
          ))}
          {lines.map(([k, , col, dash]) => (
            <g key={k}>
              {segs(k).filter((pts) => pts.length > 1).map((pts, j) => (
                <polyline key={j} points={pts.map((p) => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')} fill="none" stroke={col} strokeDasharray={dash} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              ))}
              {data.map((d, i) => d[k] == null ? null : <circle key={i} cx={x(i)} cy={y(d[k])} r="3" fill={col}><title>{`${fmtDateShort(d.day)}: ${d[k]}%`}</title></circle>)}
            </g>
          ))}
        </svg>
      )}
    </div>
  )
}
