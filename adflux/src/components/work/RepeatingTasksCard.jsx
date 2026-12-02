// Phase 766 - Team work: every repeating task, with Pause / Resume / Edit / Stop.
import { useMemo, useState } from 'react'
import { Repeat, Pause, Play, Pencil, Square, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError, toastSuccess } from '../v2/Toast'
import { confirmDialog } from '../v2/ConfirmDialog'
import UserAvatar from '../common/UserAvatar'
import DateField from './DateField'
import { WEEKDAYS, daysOf, scheduleText, timeText, nextRun } from '../../utils/workRepeat'

const isAuto = (t) => !!(t.govt_kind || t.govt_quote_id || t.source_quote_id)
const fmtDay = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
const SHOW = 25

export default function RepeatingTasksCard({ templates, users, today, nameOf, photoOf, projName, viewOnly, onChanged }) {
  const [view, setView] = useState('hand')
  const [all, setAll] = useState(false)
  const [busy, setBusy] = useState('')
  const [edit, setEdit] = useState(null)   // { id, kind, days, time, assignee, end }

  const groups = useMemo(() => ({
    hand: templates.filter((t) => !isAuto(t) && !t.paused_at),
    auto: templates.filter((t) => isAuto(t) && !t.paused_at),
    paused: templates.filter((t) => t.paused_at),
  }), [templates])
  const list = groups[view]
  const shown = all ? list : list.slice(0, SHOW)

  async function act(t, action) {
    if (action === 'stop') {
      const ok = await confirmDialog({
        title: `Stop "${t.title}" for good?`,
        message: `No more copies will be made for ${nameOf(t.assignee_id)}. Tasks already given stay. To stop only for a while, use Pause instead.`,
        confirmLabel: 'Stop for good', cancelLabel: 'Keep it', danger: true,
      })
      if (!ok) return
    }
    setBusy(t.id)
    const { error } = await supabase.rpc('work_template_action', { p_id: t.id, p_action: action })
    setBusy('')
    if (error) return toastError(error, 'Could not change it.')
    toastSuccess(action === 'pause' ? 'Paused. No new copies until you resume.' : action === 'resume' ? 'Running again.' : 'Stopped.')
    onChanged()
  }

  async function saveEdit() {
    if (edit.kind === 'weekly' && !edit.days.length) return toastError('', 'Pick at least one day.')
    setBusy(edit.id)
    const { error } = await supabase.rpc('work_update_template', {
      p_id: edit.id, p_weekdays: edit.kind === 'weekly' ? edit.days : null,
      p_due_time: edit.time || null, p_assignee: edit.assignee || null, p_end: edit.end || null,
    })
    setBusy('')
    if (error) return toastError(error, 'Could not save.')
    toastSuccess('Saved. Changes apply from the next copy.')
    setEdit(null); onChanged()
  }

  const startEdit = (t) => setEdit({ id: t.id, kind: t.repeat_kind, days: daysOf(t), time: t.due_time ? String(t.due_time).slice(0, 5) : '', assignee: t.assignee_id, end: t.end_date || '' })
  const toggleDay = (n) => setEdit((e) => ({ ...e, days: e.days.includes(n) ? e.days.filter((x) => x !== n) : [...e.days, n].sort((a, b) => a - b) }))
  const people = users.filter((u) => u.is_active)

  return (
    <div className="wk-card flush">
      <div className="wk-ch" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div><h3><span className="wk-tile"><Repeat size={16} aria-hidden="true" /></span>Repeating tasks</h3><div className="wk-csub">Made at 7 AM on their days. Sundays and holidays skipped.</div></div>
        <div className="wk-seg" role="tablist" aria-label="Which repeating tasks">
          {[['hand', 'Set by hand'], ['auto', 'Auto'], ['paused', 'Paused']].map(([k, l]) => (
            <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => { setView(k); setAll(false); setEdit(null) }}>{l} {groups[k].length}</button>
          ))}
        </div>
      </div>
      {list.length === 0 ? (
        <div className="wk-empty"><b>{view === 'paused' ? 'Nothing paused' : 'No repeating tasks here'}</b>{view === 'hand' ? 'Make one from New task and pick Daily, Weekly or Monthly.' : ''}</div>
      ) : (
        <div className="wk-list">
          {shown.map((t) => {
            const nxt = nextRun(t, today)
            const editing = edit?.id === t.id
            return (
              <div key={t.id} style={{ padding: '14px 20px', display: 'grid', gap: 10 }}>
                <div className="wk-row" style={{ padding: 0, gap: 12, flexWrap: 'wrap' }}>
                  <UserAvatar className="wk-av" name={nameOf(t.assignee_id)} url={photoOf(t.assignee_id)} />
                  <div style={{ flex: '1 1 220px', minWidth: 0 }}>
                    <div style={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{t.title}</div>
                    <div className="wk-sm">
                      {nameOf(t.assignee_id).split(' ')[0]} · {scheduleText(t)}{t.due_time ? ` at ${timeText(String(t.due_time).slice(0, 5))}` : ''}
                      {projName(t.project_id) ? ` · ${projName(t.project_id)}` : ''}
                    </div>
                    <div className="wk-sm">
                      {t.paused_at ? 'Paused - no new copies' : nxt ? `Next: ${nxt === today ? 'today' : fmtDay(nxt)}` : 'No more copies'}
                      {t.end_date ? ` · ends ${fmtDay(t.end_date)}` : ''}{t.max_runs ? ` · ${t.max_runs} times in all` : ''}
                    </div>
                  </div>
                  {isAuto(t) && <span className="wk-pill y">Auto</span>}
                  {t.paused_at && <span className="wk-pill warn">Paused</span>}
                  {!viewOnly && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {busy === t.id ? <Loader2 size={16} className="spin" aria-label="Saving" /> : <>
                        {t.paused_at
                          ? <button className="wk-btn y sm" onClick={() => act(t, 'resume')}><Play size={14} aria-hidden="true" /> Resume</button>
                          : <button className="wk-btn o sm" onClick={() => act(t, 'pause')}><Pause size={14} aria-hidden="true" /> Pause</button>}
                        <button className="wk-btn o sm" onClick={() => editing ? setEdit(null) : startEdit(t)} aria-expanded={editing}><Pencil size={14} aria-hidden="true" /> Edit</button>
                        <button className="wk-btn g sm" onClick={() => act(t, 'stop')}><Square size={14} aria-hidden="true" /> Stop</button>
                      </>}
                    </div>
                  )}
                </div>
                {editing && (
                  <div className="wk-card" style={{ padding: 14, display: 'grid', gap: 12 }}>
                    {edit.kind === 'weekly' && (
                      <div className="wk-field" style={{ margin: 0 }}><label>Days</label>
                        <div className="wk-chips" style={{ marginTop: 0 }}>
                          {WEEKDAYS.filter(([n]) => n !== 7).map(([n, l]) => (
                            <button key={n} type="button" className="wk-chip" aria-pressed={edit.days.includes(n)} onClick={() => toggleDay(n)}
                              style={edit.days.includes(n) ? { borderColor: 'var(--accent)', color: 'var(--accent)', background: 'var(--accent-soft)', fontWeight: 600 } : undefined}>{l}</button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))' }}>
                      <div className="wk-field" style={{ margin: 0 }}><label htmlFor={`rt-time-${t.id}`}>Due time</label>
                        <input id={`rt-time-${t.id}`} className="wk-input" type="time" value={edit.time} onChange={(e) => setEdit({ ...edit, time: e.target.value })} />
                      </div>
                      <div className="wk-field" style={{ margin: 0 }}><label htmlFor={`rt-who-${t.id}`}>Person</label>
                        <select id={`rt-who-${t.id}`} className="wk-input" value={edit.assignee} onChange={(e) => setEdit({ ...edit, assignee: e.target.value })}>
                          {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                      </div>
                      <div className="wk-field" style={{ margin: 0 }}><label>Stops on (empty = never)</label>
                        <DateField className="wk-input" value={edit.end} min={today} onChange={(e) => setEdit({ ...edit, end: e.target.value })} aria-label="Stop date" />
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      {edit.end && <button className="wk-btn g sm" onClick={() => setEdit({ ...edit, end: '' })}>Clear stop date</button>}
                      <button className="wk-btn g sm" onClick={() => setEdit(null)}>Cancel</button>
                      <button className="wk-btn y sm" onClick={saveEdit}>Save</button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
          {list.length > SHOW && (
            <div style={{ padding: '12px 20px' }}><button className="wk-btn g sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${list.length}`}</button></div>
          )}
        </div>
      )}
    </div>
  )
}
