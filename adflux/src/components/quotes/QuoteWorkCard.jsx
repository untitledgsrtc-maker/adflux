// Owner only, on a Won Other Media quote: who does the work (popup right after Won) and how far it is.
// Tasks are normal My Work tasks; the steps are in utils/planWork.js, made by the database function work_give_plan.
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Face, pretty } from '../work/Face'
import { toastError, toastSuccess } from '../v2/Toast'
import { istTodayISO } from '../../utils/istDate'
import { fmtDateShort } from '../../utils/workUtils'
import { GROUPS, givenRows, planSteps } from '../../utils/planWork'
import '../../styles/plan-work.css'

const ST = { assigned: 'Not started', in_process: 'Working', finished: 'Done', postponed: 'Postponed', repeats: 'Repeats', paused: 'Paused', stopped: 'Stopped', ended: 'Ended' }

const Who = ({ id, label, people, v, on, busy }) => <div className="fg"><label htmlFor={id}>{label}</label>
  <select id={id} value={v} disabled={busy} onChange={e => on(e.target.value)}>{!people.some(u => u.id === v) && <option value={v}>{v ? 'Person who left' : 'Choose person'}</option>}{people.map(u => <option key={u.id} value={u.id}>{pretty(u.name)}</option>)}</select></div>

function GiveWork({ quote, lines, people, onClose, onGiven }) {
  // owner's choice, 31 Dec 2026: Safika first, vendor follow-up Dixita; both can be changed. own = a row with its own person, the top box leaves it alone
  const first = people.find(u => /^safika/i.test(u.name))?.id || '', dixita = people.find(u => /^dixita/i.test(u.name))?.id
  const [all, setAll] = useState(first), [steps, setSteps] = useState(() => planSteps(lines, quote.campaign_start_date, quote.campaign_end_date, istTodayISO()).map(s => s.k === 'plan_follow' && dixita ? { ...s, to: dixita, own: true } : { ...s, to: first }))
  const [open, setOpen] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState(''), latch = useRef(false)
  const put = (k, x) => setSteps(a => a.map(s => s.k === k ? { ...s, ...x } : s)), groups = [...new Set(steps.map(s => s.g))], nameOf = id => pretty(people.find(u => u.id === id)?.name) || 'Choose person'
  useEffect(() => { const f = e => { if (e.key === 'Escape' && !latch.current) onClose() }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [onClose])
  const give = async () => {
    if (latch.current) return
    if (steps.some(s => !s.to)) { setErr('Choose a person for every work.'); return }
    if (steps.some(s => 'due' in s && !(s.due >= istTodayISO()))) { setErr('Due date must be today or later.'); return }
    latch.current = true; setBusy(true); setErr('')
    const { error } = await supabase.rpc('work_give_plan', { p_quote: quote.id, p_items: steps.map(({ k, to, due }) => ({ k, to, due: due || null })) })
    latch.current = false; setBusy(false)
    if (error) { setErr(error.message || 'Could not give the work. Try again.'); return }
    toastSuccess(`Work given to ${[...new Set(steps.map(s => nameOf(s.to).split(' ')[0]))].join(', ')}`); onGiven()
  }
  return <div className="mo"><div className="md pw-md" role="dialog" aria-modal="true" aria-label="Who will do this work?">
    <div className="md-h"><div><div className="md-t">Who will do this work?</div><div className="pw-tx"><span>{quote.client_company || quote.client_name} · {fmtDateShort(quote.campaign_start_date)} to {fmtDateShort(quote.campaign_end_date)}</span></div></div>
      <button type="button" className="md-x" aria-label="Close" disabled={busy} onClick={onClose}><X size={16} strokeWidth={1.6} /></button></div>
    <div className="md-b">
      <Who id="pw-all" label="Give the work to" people={people} v={all} busy={busy} on={v => { setSteps(a => a.map(s => s.own ? s : { ...s, to: v })); setAll(v) }} />
      {groups.map(g => <div key={g}>{groups.length > 1 && <div className="pw-g">{GROUPS[g]}</div>}{steps.filter(s => s.g === g).map(s => <div key={s.k}>
        <button type="button" className="pw-row" aria-expanded={open === s.k} disabled={busy} onClick={() => setOpen(open === s.k ? '' : s.k)}><Face id={s.to} name={nameOf(s.to)} size={34} />
          <span className="pw-tx"><b>{s.t}</b><span>{nameOf(s.to)} · {s.every || fmtDateShort(s.due)}</span></span><span className="pw-tag">Change</span></button>
        {open === s.k && <div className="pw-ed"><Who id="pw-one" label="Person" people={people} v={s.to} busy={busy} on={v => put(s.k, { to: v, own: true })} />
          {'due' in s && <div className="fg"><label htmlFor="pw-due">Due date</label><input id="pw-due" type="date" min={istTodayISO()} value={s.due} disabled={busy} onChange={e => put(s.k, { due: e.target.value })} /></div>}</div>}
      </div>)}</div>)}
      {err && <p className="pw-er" role="alert">{err}</p>}
    </div>
    <div className="md-f"><button type="button" className="btn btn-ghost" disabled={busy} onClick={onClose}>Later</button>
      <button type="button" className="btn btn-y" disabled={busy} onClick={give}>{busy && <Loader2 size={14} strokeWidth={1.6} className="spin" />}Give work</button></div>
  </div></div>
}

export default function QuoteWorkCard({ quote, lines, justWon, onAsked }) {
  const [d, setD] = useState(null), [bad, setBad] = useState(false), [ask, setAsk] = useState(false), [open, setOpen] = useState(''), [busy, setBusy] = useState(false)
  const id = quote.id
  const load = useCallback(async () => {
    setBad(false)
    const [t, r, u] = await Promise.all([
      // work_tasks.source_quote_id and source_kind are not readable by the app role, so find the quote by its number in the title; template_id null = no daily copies of a repeating task
      supabase.from('work_tasks').select('id, title, work_task_parts(id, assignee_id, due_date, status)').eq('is_auto', true).is('template_id', null).ilike('title', `%(${quote.quote_number})`),
      supabase.from('work_templates').select('id, title, assignee_id, govt_kind, is_active, paused_at, end_date, weekday, weekdays, due_time').eq('govt_quote_id', id).order('govt_kind'),
      supabase.from('users').select('id, name').eq('is_active', true).neq('role', 'agency').order('name')])
    if (t.error || r.error || u.error) { setBad(true); return }
    setD({ rows: givenRows(t.data, r.data, istTodayISO()), people: u.data })
  }, [id, quote.quote_number])
  useEffect(() => { load() }, [load])
  const given = d?.rows.some(r => r.plan)
  useEffect(() => { if (justWon && d) { if (!given) setAsk(true); onAsked() } /* eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the list is ready */ }, [justWon, !d])

  const move = async (r, to) => {
    setBusy(true)
    for (const x of r.tpl || [null]) {
      const { error } = x ? await supabase.rpc('work_update_template', { p_id: x.id, p_weekdays: x.weekdays || (x.weekday ? [x.weekday] : null), p_due_time: x.due_time, p_assignee: to, p_end: x.end_date })
        : await supabase.rpc('work_reassign_part', { p_part: r.id, p_to: to })
      if (error) { toastError(error, 'Could not change the person. Try again.'); setBusy(false); load(); return }
    }
    toastSuccess(`Moved to ${pretty(d.people.find(u => u.id === to)?.name)}`); setBusy(false); setOpen(''); load()
  }

  if (bad) return <div className="card pw-hd"><b>Work did not load</b><button type="button" className="btn btn-sec btn-sm" onClick={load}>Try again</button></div>
  if (!d) return <div className="card"><Loader2 size={18} strokeWidth={1.6} className="spin" aria-label="Loading the work" /></div>
  const nameOf = x => pretty(d.people.find(u => u.id === x)?.name) || 'Person who left', one = d.rows.filter(r => !r.tpl)
  return <div className="card">
    {given ? <div className="pw-hd"><b>Work</b><span className="pw-tag">{one.filter(r => r.st === 'finished').length} of {one.length} done</span></div>
      : <div className="pw-hd pw-no"><b>Work not given</b><button type="button" className="btn btn-y" onClick={() => setAsk(true)}>Give work</button></div>}
    <div style={{ marginTop: 10 }}>{d.rows.map(r => { const fixed = ['finished', 'stopped', 'ended'].includes(r.st); return <div key={r.id}>
      <button type="button" className="pw-row" aria-expanded={open === r.id} disabled={fixed} onClick={() => setOpen(open === r.id ? '' : r.id)}><Face id={r.who} name={nameOf(r.who)} size={34} />
        <span className="pw-tx"><b>{r.t}</b><span className={r.late ? 'late' : ''}>{nameOf(r.who)}{r.tpl ? r.till ? ` · till ${fmtDateShort(r.till)}` : '' : r.due ? ` · ${r.late ? 'late, was due' : 'due'} ${fmtDateShort(r.due)}` : ''}</span></span><span className={'pw-tag ' + r.st}>{ST[r.st] || r.st}</span></button>
      {open === r.id && !fixed && <div className="pw-ed"><Who id="pw-move" label="Give to" people={d.people} v={r.who} busy={busy} on={v => move(r, v)} /></div>}</div> })}</div>
    {ask && <GiveWork quote={quote} lines={lines} people={d.people} onClose={() => setAsk(false)} onGiven={() => { setAsk(false); load() }} />}
  </div>
}
