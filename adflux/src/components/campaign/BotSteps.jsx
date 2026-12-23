// The chatbot as a list of steps (admin Campaigns page, design admin_minimal.html). Same flow data and same save as the
// block drawing on /campaigns/chatbot: this only draws it, utils/botSteps.js keeps the links right.
import { useState } from 'react'
import { ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react'
import { confirmDialog } from '../v2/ConfirmDialog'
import { toastError } from '../v2/Toast'
import { addStep, isEnd, listSteps, moveStep, moveTo, nextId, removeButton, removeStep, setNext } from '../../utils/botSteps'

const NAME = { message: 'Message', buttons: 'Buttons', keyword: 'Keyword', action: 'Action', handoff: 'Handoff' }
const DO = { create_lead: 'Create a lead', handoff: 'Hand off to a person' }
const text = ({ type, data: d = {} }) => (
  type === 'buttons' ? `${d.text || 'No text yet'} · ${(d.buttons || []).length} button${(d.buttons || []).length === 1 ? '' : 's'}`
    : type === 'keyword' ? `${(d.keywords || []).join(', ') || 'No words yet'}`
      : type === 'action' ? DO[d.kind] || d.text || 'Send media'
        : type === 'handoff' ? d.text || 'Stops the bot, a telecaller takes over'
          : d.text || (d.media_url ? `${d.media_type || 'File'} only` : 'No text yet'))
const Ic = { strokeWidth: 1.6, size: 16 }

export default function BotSteps({ flow, setFlow, selId, setSelId, makeNode, renderEditor, flows, flowId, onPick, onNew, onRename, onDelete, on, onToggle, toggling, saved, onPublish, publishing }) {
  const [drag, setDrag] = useState(null), [naming, setNaming] = useState(null)   // naming = { kind: 'new' | 'rename', v }
  const steps = listSteps(flow), at = steps.findIndex(s => s.node.id === selId), cur = steps[at]?.node
  const start = flow.nodes.find(n => n.type === 'start'), me = flows.find(f => f.id === flowId)
  const goTo = (id, h, self) => (
    <label className="bot-go"><span>Then go to</span>
      <select value={nextId(flow.edges, id, h) || ''} onChange={e => setFlow({ ...flow, edges: setNext(flow.edges, id, h, e.target.value || null) })}>
        <option value="">{h ? 'Nothing, send the reply below' : 'Nothing, stop here'}</option>
        {steps.map((s, i) => s.node.id !== self && <option key={s.node.id} value={s.node.id}>{i + 1}. {NAME[s.node.type]}: {text(s.node).slice(0, 40)}</option>)}
      </select></label>
  )
  const add = (type) => { const n = makeNode(type); setFlow(addStep(flow, n)); setSelId(n.id) }
  const move = (id, d) => { const f = moveStep(flow, id, d); if (f) setFlow(f) }
  const drop = (to) => {
    if (drag == null || steps[to]?.node.id === drag) return
    const f = moveTo(flow, drag, to)
    if (f === flow) toastError(null, 'That step cannot go there. Buttons and Handoff end their path.')
    else setFlow(f)
  }
  const del = async () => {
    if (!(await confirmDialog({ title: 'Delete this step?', message: 'The step before it will lead to the step after it.', confirmLabel: 'Delete', danger: true }))) return
    setFlow(removeStep(flow, cur.id)); setSelId(steps[at ? at - 1 : 1]?.node.id || null)
  }
  const saveName = () => { const v = naming.v.trim(); if (!v) return; naming.kind === 'new' ? onNew(v) : onRename(v); setNaming(null) }
  const publish = async () => {
    if (await confirmDialog({ title: `Publish ${me?.name || 'this chatbot'}?`, message: 'Customers who write on WhatsApp get these steps from now on.', confirmLabel: 'Publish' })) onPublish()
  }
  return (
    <section className="bot">
      <div className="bot-row" role="group" aria-label="Chatbot">
        {flows.map(f => <button key={f.id || 'x'} type="button" className={'bot-chip' + (f.id === flowId ? ' on' : '')} aria-pressed={f.id === flowId} onClick={() => onPick(f.id)}>{f.name}{f.is_published ? ' · LIVE' : ''}</button>)}
        <button type="button" className="bot-btn" onClick={() => setNaming({ kind: 'new', v: '' })}><Plus {...Ic} />New</button>
        <button type="button" className="bot-btn" onClick={() => setNaming({ kind: 'rename', v: me?.name || '' })}>Rename</button>
        <button type="button" className="bot-btn" onClick={onDelete}><X {...Ic} />Delete</button>
      </div>
      {naming && <form className="bot-row" onSubmit={e => { e.preventDefault(); saveName() }}>
        <input className="bot-in" autoFocus maxLength={60} aria-label="Chatbot name" placeholder="e.g. Festival offer" value={naming.v} onChange={e => setNaming({ ...naming, v: e.target.value })} />
        <button type="submit" className="bot-btn" disabled={!naming.v.trim()}>{naming.kind === 'new' ? 'Make' : 'Save'}</button>
        <button type="button" className="bot-btn" onClick={() => setNaming(null)}>Cancel</button>
      </form>}
      <div className="bot-row">
        <button type="button" role="switch" aria-checked={on} className={'bot-chip' + (on ? ' on' : '')} disabled={toggling} onClick={onToggle}>Bot {on ? 'ON' : 'OFF'}</button>
        <span className="bot-m" role="status">{saved === 'fail' ? 'Not saved. Change something to try again.' : saved === 'wait' ? 'Saving…' : 'All changes saved'}</span>
        <span className="bot-sp" />
        {me?.is_published && <span className="bot-tag green">Live on WhatsApp</span>}
        <button type="button" className="bot-btn y" disabled={publishing || !steps.length} onClick={publish}>{me?.is_published ? 'Publish changes' : 'Publish'}</button>
      </div>
      <div className="bot-2">
        <div className="bot-box">
          <h3>Steps<span>runs top to bottom · drag to move</span></h3>
          <div className={'bot-blk' + (start && selId === start.id ? ' on' : '')}><button type="button" className="bot-bb" onClick={() => start && setSelId(start.id)}><span className="bot-tag violet">Start</span><span>Someone writes to the number</span></button></div>
          {steps.map(({ node: n, note }, i) => (
            <div key={n.id} className={'bot-blk' + (n.id === selId ? ' on' : '')} draggable onDragStart={e => { e.dataTransfer.setData('text/plain', n.id); setDrag(n.id) }} onDragEnd={() => setDrag(null)} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); drop(i) }}>
              <button type="button" className="bot-bb" aria-pressed={n.id === selId} onClick={() => setSelId(n.id)}>
                <span className={'bot-tag ' + n.type}>{NAME[n.type] || n.type}</span>
                <span>{text(n)}{note && <small>{note}</small>}</span>
              </button>
              <button type="button" className="bot-ib" aria-label={`Move step ${i + 1} up`} disabled={!moveStep(flow, n.id, -1)} onClick={() => move(n.id, -1)}><ChevronUp {...Ic} /></button>
              <button type="button" className="bot-ib" aria-label={`Move step ${i + 1} down`} disabled={!moveStep(flow, n.id, 1)} onClick={() => move(n.id, 1)}><ChevronDown {...Ic} /></button>
            </div>
          ))}
          <div className="bot-l">Add a step</div>
          <div className="bot-row">{Object.entries(NAME).map(([k, l]) => <button key={k} type="button" className="bot-chip" onClick={() => add(k)}><Plus {...Ic} />{l}</button>)}</div>
        </div>
        <div className="bot-box">
          {cur ? <>
            <h3>Edit step {at + 1}<span>{NAME[cur.type]}</span></h3>
            {renderEditor(cur, cur.type === 'buttons' ? { goTo: i => goTo(cur.id, 'btn_' + i, cur.id), remove: i => setFlow(removeButton(flow, cur.id, i)) } : {})}
            {!isEnd(cur) && goTo(cur.id, null, cur.id)}
            <button type="button" className="bot-btn r" onClick={del}><Trash2 {...Ic} />Delete this step</button>
          </> : start && selId === start.id ? <>
            <h3>Start</h3><p className="bot-m">A customer&rsquo;s first message, or a QR scan, starts here.</p>{goTo(start.id, null)}
          </> : <><h3>Edit a step</h3><p className="bot-m">{steps.length ? 'Tap a step to change it.' : 'No steps yet. Add a step first.'}</p></>}
        </div>
      </div>
    </section>
  )
}
