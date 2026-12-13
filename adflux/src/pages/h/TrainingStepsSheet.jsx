// Training steps by role (design hr_simple.html trainSet). Reads the same tables as HROnboardTemplatesV2;
// add / change use that page's exact writes (addStep insert, patchStep update). Material upload, test questions,
// order and delete stay on the old page ("Material and test questions").
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, List, RotateCw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import HrSheet from '../../components/hr/HrSheet'
import { toastSuccess } from '../../components/v2/Toast'
import { useSave, must } from './CandidateSheets'

const WHO = [['hire', 'New person'], ['hr', 'HR'], ['manager', 'Manager']]
const whoText = (k) => WHO.find(w => w[0] === k)?.[1] || 'HR'
const MAT = { pdf: 'PDF', video: 'Video', link: 'Link' }
const roleName = (r) => { const s = String(r || '').replace(/_/g, ' '); return s.charAt(0).toUpperCase() + s.slice(1) }

export default function TrainingStepsSheet({ onClose }) {
  const navigate = useNavigate()
  const [tpls, setTpls] = useState(null)
  const [sel, setSel] = useState(null)
  const [steps, setSteps] = useState(null)
  const [err, setErr] = useState(null)
  const [edit, setEdit] = useState(null) // { id?, title, owner, has_test }
  const s = useSave()

  async function loadTpls() {
    setErr(null)
    const { data, error } = await supabase.from('onboarding_templates').select('id, role, kind, is_active').order('role').limit(500)
    if (error) return setErr(error)
    const list = data.filter(t => (t.kind || 'joining') === 'joining')
    setTpls(list)
    setSel(x => x || list.find(t => t.is_active)?.id || list[0]?.id || null)
  }
  async function loadSteps(id) {
    setSteps(null)
    if (!id) return setSteps([])
    const { data, error } = await supabase.from('onboarding_steps').select('*').eq('template_id', id).order('step_order').limit(500)
    if (error) return setErr(error)
    setSteps(data)
  }
  useEffect(() => { loadTpls() }, [])
  useEffect(() => { loadSteps(sel) }, [sel])

  const save = () => s.run(async () => {
    const title = edit.title.trim()
    if (!title) throw 'Write the step title.'
    if (edit.id) { // same update as HROnboardTemplatesV2.patchStep
      const patch = { title, owner: edit.owner, has_test: edit.has_test }
      must(await supabase.from('onboarding_steps').update(patch).eq('id', edit.id))
      setSteps(xs => xs.map(x => x.id === edit.id ? { ...x, ...patch } : x))
      toastSuccess('Step saved')
    } else { // same insert as HROnboardTemplatesV2.addStep, with the title and who typed here
      const order = (steps[steps.length - 1]?.step_order ?? -1) + 1
      const { data, error } = await supabase.from('onboarding_steps').insert({ template_id: sel, step_order: order, title, owner: edit.owner }).select('*').single()
      if (error) throw error
      setSteps(xs => [...xs, data])
      toastSuccess('Step added')
    }
    setEdit(null)
  })

  const t = tpls?.find(x => x.id === sel)
  const live = steps?.filter(x => x.is_active !== false) || []
  return (
    <HrSheet open onClose={() => !s.busy && (edit ? setEdit(null) : onClose())} title={edit ? (edit.id ? 'Change step' : 'Add a step') : 'Training steps by role'}
      footer={edit
        ? <><button type="button" className="btn o" disabled={s.busy} onClick={() => setEdit(null)}>Back</button>
          <button type="button" className="btn y" style={{ flex: 1 }} disabled={s.busy} onClick={save}>{s.busy ? 'Saving…' : 'Save'}</button></>
        : <><button type="button" className="btn o" onClick={onClose}>Close</button>
          <button type="button" className="btn y" style={{ flex: 1 }} disabled={!sel || !steps} onClick={() => setEdit({ title: '', owner: 'hire', has_test: false })}><Plus size={16} strokeWidth={1.6} />Add a step</button></>}>
      {err ? <><p className="err" role="alert">Could not load the steps. {err.message}</p><button type="button" className="btn o" onClick={() => { loadTpls(); loadSteps(sel) }}><RotateCw size={16} strokeWidth={1.6} />Retry</button></>
        : !tpls ? <><div className="skel" style={{ height: 44, marginBottom: 12 }} /><div className="skel" style={{ height: 200 }} /></>
        : edit ? <>
          <label className="lbl" htmlFor="ts-title" style={{ display: 'block' }}>Step</label>
          <input id="ts-title" className="fld" value={edit.title} onChange={e => { setEdit({ ...edit, title: e.target.value }); s.setErr('') }} placeholder="Example: Learn how to log a call" />
          <div className="lbl">Who does it</div>
          <div className="chips" role="group" aria-label="Who does it">
            {WHO.map(([k, l]) => <button key={k} type="button" className={'chip' + (edit.owner === k ? ' on' : '')} aria-pressed={edit.owner === k} onClick={() => setEdit({ ...edit, owner: k })}>{l}</button>)}
          </div>
          {edit.id && <>
            <div className="lbl">Test</div>
            <div className="chips" role="group" aria-label="Test">
              {[[false, 'No test'], [true, 'Has a test']].map(([v, l]) => <button key={l} type="button" className={'chip' + (edit.has_test === v ? ' on' : '')} aria-pressed={edit.has_test === v} onClick={() => setEdit({ ...edit, has_test: v })}>{l}</button>)}
            </div>
          </>}
          <p className="note">{edit.id ? 'Material (PDF, video, link) and the test questions are added on the full page.' : 'Save first. Then add material and test questions on the full page.'}</p>
          <button type="button" className="btn o" onClick={() => navigate('/hr/onboarding/templates')}><List size={16} strokeWidth={1.6} />Material and test questions</button>
          <p className="err" role="alert">{s.err}</p>
        </> : !tpls.length ? <>
          <p className="emp">No role has training steps yet.</p>
          <button type="button" className="btn o" onClick={() => navigate('/hr/onboarding/templates')}><List size={16} strokeWidth={1.6} />Make steps for a role</button>
        </> : <>
          <div className="chips" role="group" aria-label="Role">
            {tpls.map(x => <button key={x.id} type="button" className={'chip' + (sel === x.id ? ' on' : '')} aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>{roleName(x.role)}{x.is_active ? '' : ' (off)'}</button>)}
          </div>
          {!steps ? <div className="skel" style={{ height: 200, marginTop: 12 }} /> : <>
            <div className="lbl">{roleName(t?.role)} · {live.length} {live.length === 1 ? 'step' : 'steps'}</div>
            {live.map((x, i) => (
              <button key={x.id} type="button" className="rr tall" onClick={() => setEdit({ id: x.id, title: x.title, owner: x.owner, has_test: !!x.has_test })}>
                <span style={{ flex: 1, fontSize: 14 }}>{i + 1}. {x.title}<br />
                  <small style={{ color: 'var(--muted)' }}>{whoText(x.owner)}{x.material_type && MAT[x.material_type] ? ' · ' + MAT[x.material_type] : ''}{x.has_test ? ' · test, pass at 70%' : ''}</small></span>
                <span style={{ color: 'var(--muted)', fontSize: 12 }}>Change</span>
              </button>
            ))}
            {!live.length && <p className="emp">No steps for this role yet. Tap Add a step.</p>}
          </>}
          <p className="note">A new person gets the steps of their role the moment the login is made. A change here also applies to people who are in training now.</p>
          <button type="button" className="btn o" onClick={() => navigate('/hr/onboarding/templates')}><List size={16} strokeWidth={1.6} />Open the full page</button>
        </>}
    </HrSheet>
  )
}
