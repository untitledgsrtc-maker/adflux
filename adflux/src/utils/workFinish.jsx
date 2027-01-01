// Phase 767 - finishing a work task that needs proof. The server (work_finish_part) refuses with
// "PROOF_NEEDED: ..." when the task comes from a proof template and no note was given; this wrapper then
// asks for one line and finishes the task with it. Every other call passes straight through.
import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Check, ImagePlus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { uploadFinishShot, ShotPick } from '../components/office/FinishShot'
import OfficeSheet from '../components/office/OfficeSheet'

// Phase 977: on the new office pages these backup boxes use the office sheet, not the old work popup.
const onOffice = () => !!document.querySelector('.ofn')

function OfficeProofBox({ hint, onDone }) {
  const [v, setV] = useState('')
  const ok = v.trim().length >= 5
  return (
    <OfficeSheet title="What did you do?" onClose={() => onDone(null)} foot={<>
      <button type="button" className="btn o" onClick={() => onDone(null)}>Cancel</button>
      <button type="button" className="btn y" disabled={!ok} onClick={() => onDone(v.trim())}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Finish</button></>}>
      {hint && <p style={{ color: 'var(--muted)' }}>{hint}</p>}
      <input className="fld" autoFocus maxLength={300} value={v} onChange={(e) => setV(e.target.value)} aria-label="What you did"
        placeholder="One line. It goes in your day report." style={{ marginTop: 12 }} onKeyDown={(e) => { if (e.key === 'Enter' && ok) onDone(v.trim()) }} />
    </OfficeSheet>
  )
}

function OfficeShotBox({ onDone }) {
  const [f, setF] = useState(null)
  return (
    <OfficeSheet title="Add a screenshot" onClose={() => onDone(null)} foot={<>
      <button type="button" className="btn o" onClick={() => onDone(null)}>Cancel</button>
      <button type="button" className="btn y" disabled={!f} onClick={() => onDone(f)}><Check size={18} strokeWidth={1.6} aria-hidden="true" />Finish</button></>}>
      <p style={{ color: 'var(--muted)' }}>The person who gave this task asked for a screenshot.</p>
      <ShotPick file={f} setFile={setF} needed />
    </OfficeSheet>
  )
}

// Mounts a box on top of the page; resolves with what it returns (null when closed).
function mountBox(Old, New, props) {
  return new Promise((resolve) => {
    const office = onOffice()
    const host = document.createElement('div')
    host.className = office ? 'ofn' : 'wk'
    if (office) host.style.background = 'transparent'
    document.body.appendChild(host)
    const root = createRoot(host)
    const Box = office ? New : Old
    root.render(<Box {...props} onDone={(v) => { root.unmount(); host.remove(); resolve(v) }} />)
  })
}

function ProofBox({ hint, onDone }) {
  const [v, setV] = useState('')
  const ok = v.trim().length >= 5
  return (
    <div className="wk-modal-back" onClick={() => onDone(null)}>
      <div className="wk-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="What did you do">
        <div className="wk-title" style={{ fontSize: 22 }}>What did you do?</div>
        <div className="wk-sm" style={{ margin: '6px 0 14px' }}>One line is enough. It goes into your evening report.</div>
        {hint && <div className="wk-sm" style={{ marginBottom: 10 }}>{hint}</div>}
        <textarea className="wk-input" rows={3} autoFocus maxLength={300} value={v} onChange={(e) => setV(e.target.value)}
          aria-label="What you did" placeholder="e.g. Not in: 2 people - both called, 1 on leave" />
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14, flexWrap: 'wrap' }}>
          <button className="wk-btn g" onClick={() => onDone(null)}>Cancel</button>
          <button className="wk-btn y" disabled={!ok} onClick={() => onDone(v.trim())}><Check size={16} aria-hidden="true" /> Finish</button>
        </div>
      </div>
    </div>
  )
}

// Opens the box on top of the page and resolves with the typed line, or null when closed.
export function askProof(hint) { return mountBox(ProofBox, OfficeProofBox, { hint }) }

// Phase 952: the giver asked for proof. Choose or paste a screenshot; resolves with the file, or null when closed.
function ShotBox({ onDone }) {
  const [f, setF] = useState(null)
  const take = (x) => { if (x && /^image\/(png|jpeg|webp)$/.test(x.type)) setF(x) }
  return (
    <div className="wk-modal-back" onClick={() => onDone(null)} onPaste={(e) => take([...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'))?.getAsFile())}>
      <div className="wk-modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Add a screenshot">
        <div className="wk-title" style={{ fontSize: 22 }}>Add a screenshot</div>
        <div className="wk-sm" style={{ margin: '6px 0 14px' }}>The person who gave this task asked for proof. Press Ctrl+V or choose a picture.</div>
        <label className="wk-btn g" style={{ width: '100%', justifyContent: 'center' }}>
          <ImagePlus size={16} aria-hidden="true" /> {f ? f.name || 'Picture added' : 'Choose a picture'}
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => take(e.target.files?.[0])} />
        </label>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 14, flexWrap: 'wrap' }}>
          <button className="wk-btn g" onClick={() => onDone(null)}>Cancel</button>
          <button className="wk-btn y" disabled={!f} onClick={() => onDone(f)}><Check size={16} aria-hidden="true" /> Finish</button>
        </div>
      </div>
    </div>
  )
}

function askShot() { return mountBox(ShotBox, OfficeShotBox, {}) }

// Drop-in for supabase.rpc on work_finish_part / work_move_part.
export async function workRpc(name, args) {
  const res = await supabase.rpc(name, args)
  const msg = res.error?.message || ''
  const finishing = name === 'work_finish_part' || (name === 'work_move_part' && args?.p_to === 'finished')
  if (finishing && msg.includes('SHOT_NEEDED')) {
    const file = await askShot()
    if (!file) return { data: null, error: { message: 'Not finished. Add a screenshot to finish this task.' } }
    const { data: s } = await supabase.auth.getSession()
    let path
    try { path = await uploadFinishShot(s?.session?.user?.id, args.p_part, file) } catch (e) { return { data: null, error: e } }
    return workRpc('work_finish_part', { p_part: args.p_part, p_note: args.p_note ?? null, p_image: path })   // may still ask for a note
  }
  const early = msg.includes('EARLY_REASON_NEEDED')   // Phase 910: dated check finished before its day needs a reason
  if (!finishing || (!early && !msg.includes('PROOF_NEEDED'))) return res
  const { data: n } = await supabase.from('work_task_parts').select('task:work_tasks(note)').eq('id', args.p_part).maybeSingle()
  const line = await askProof(early ? msg.replace(/^.*EARLY_REASON_NEEDED:\s*/, '') : n?.task?.note || '')
  if (!line) return { data: null, error: { message: 'Not finished. Write one line of what you did to finish this task.' } }
  return workRpc('work_finish_part', { p_part: args.p_part, p_note: line, p_image: args.p_image ?? null })   // may still ask for a screenshot (Phase 956)
}
