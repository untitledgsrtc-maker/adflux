// One approval row + its confirm / reject popup, shared by Today and Approvals (design arow, a_ok, rej, a_rejP). Saves live in utils/adminApprovals.
import { Face } from '../../components/work/Face'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Check, X } from 'lucide-react'
import UserAvatar from '../../components/common/UserAvatar'
import HrSheet from '../../components/hr/HrSheet'
import ProofLink from '../../components/payments/ProofLink'
import { toastSuccess, pushToast } from '../../components/v2/Toast'
import { useAuthStore } from '../../store/authStore'
import { openExternalUrl } from '../../utils/openExternal'
import { decide, keepsReason, rs } from '../../utils/adminApprovals'
import { useSave } from '../h/CandidateSheets'
import { waitText } from './adminUi'

const what = (x) => x.amt != null ? rs(x.amt) : x.eff || x.kind

export function ApprovalRow({ x, i, ask }) {
  const go = useNavigate()
  return (
    <div className="row td" style={{ '--i': i }}>
      <UserAvatar className="av2" name={x.by || x.who} userId={x.uid} />
      <div className="tx">
        <b>{x.who} · {what(x)}</b>
        <span className="s2">{x.line} · waiting {waitText(x.since)}</span>
        {x.to && <button type="button" className="lnk" onClick={() => go(x.to)}>Open {x.toLabel || 'quote'}</button>}
        {x.lines?.length > 0 && <div className="lines">{x.lines.map((l, n) => <div key={n} className={l.low ? 'low' : ''}>{l.t}{l.low && <> <span className="tag t-amber">Below ₹600</span></>}</div>)}</div>}
        {x.maps?.length > 0 && <div className="maps">{x.maps.map(([l, u]) => <button key={l} type="button" className="lnk" onClick={() => openExternalUrl(u)}>{l}</button>)}</div>}
        {x.w && <span className="wn">{x.w}</span>}
        {x.kind === 'Payment' && x.row.proof_path && <ProofLink payment={x.row} style={{ marginTop: 6 }} />}
      </div>
      <span className={'tag ' + x.c}>{x.kind}</span>
      {x.no && <button type="button" className="btn o sm" onClick={() => ask(x, false)}>{x.no}</button>}
      {x.open
        ? <button type="button" className="btn o sm" style={{ minWidth: 104 }} onClick={() => go(x.open)}>{x.openLabel}</button>
        : <button type="button" className="btn o sm" style={{ minWidth: 104 }} onClick={() => ask(x, true)}><Check />{x.yes}</button>}
    </div>
  )
}

const CONFIRM = {
  'App locked': (x) => [`Unlock ${x.who}?`, 'They can use the app again straight away.'],
  Payment: (x) => ['Approve payment?', `${x.who} · ${rs(x.amt)}. It counts as collected money from now.${x.row.is_final_payment ? ' This is the final payment, so the quote is marked Won and the incentive is counted.' : ''}`],
  'Quote price': (x) => ['Approve this price?', `${x.who} · from ${rs(x.price)} a screen. ${x.by} can then send the quote.`],
}
const past = (x, yes) => (yes ? { Approve: 'Approved', Excused: 'Excused', Unlock: 'Unlocked' }[x.yes] : x.no === 'Reject' ? 'Rejected' : x.no) + ' · ' + x.who

// ask: null | { x, yes } | { many: [items] }. Call onDone after any save so the list reloads.
export function ApprovalSheet({ ask, onClose, onDone }) {
  if (!ask) return null
  return <Sheet key={ask.many ? 'many' : ask.x.key + ask.yes} ask={ask} onClose={onClose} onDone={onDone} />
}
function Sheet({ ask: { x, yes, many }, onClose, onDone }) {
  const me = useAuthStore(s => s.profile)
  const [why, setWhy] = useState(''), [price, setPrice] = useState('')
  const { busy, err, run } = useSave()
  const isPrice = x?.kind === 'Quote price' && !yes, reason = x && !yes && keepsReason(x)
  const [title, text] = many ? [`Approve ${many.length}?`, 'These have no warning. Each person sees it is approved.']
    : yes ? (CONFIRM[x.kind]?.(x) || [`${x.yes} · ${x.who}?`, `${x.kind} · ${x.line}`])
      : [`${isPrice ? 'Reject this price' : x.no} · ${x.who}`, isPrice ? `from ${rs(x.price)} a screen` : `${x.kind} · ${x.line}`]
  const save = () => run(async () => {
    if (many) {
      let n = 0
      for (const m of many) { try { const warn = await decide(m, true, null, me); if (warn) pushToast(warn, 'warning'); n++ } catch (e) { onDone(); throw new Error(`${n} of ${many.length} approved, then ${m.who} failed: ${e.message}`) } }
      toastSuccess(`Approved ${n}`)
    } else {
      if (isPrice && !(Number(price) > 0)) throw 'Type the price you can accept.' // eslint-disable-line no-throw-literal
      if (reason && !isPrice && !why.trim()) throw 'Write a reason.' // eslint-disable-line no-throw-literal
      const warn = await decide(x, yes, isPrice ? `Can accept ${rs(price)} a screen${why.trim() ? ` · ${why.trim()}` : ''}` : why.trim(), me)
      warn ? pushToast(warn, 'warning') : toastSuccess(past(x, yes))
    }
    onDone(); onClose()
  })
  return (
    <HrSheet open onClose={busy ? () => {} : onClose} title={title} footer={<>
      <button type="button" className="btn o" disabled={busy} onClick={onClose}>Cancel</button>
      <button type="button" className={'btn ' + (many || yes ? 'y' : 'r')} disabled={busy} onClick={save}>{many || yes ? <Check size={16} strokeWidth={1.6} /> : <X size={16} strokeWidth={1.6} />}{busy ? 'Saving…' : many ? `Approve ${many.length}` : yes ? x.yes : x.no}</button>
    </>}>
      <p className="note" style={{ marginTop: 0 }}>{!many && <Face id={x.uid} name={x.by || x.who} size={36} />}{text}</p>
      {isPrice && <><div className="lbl">The price you can accept, a screen</div><input className="fld num" inputMode="numeric" aria-label="Price you can accept" placeholder="600" value={price} onChange={e => setPrice(e.target.value.replace(/[^\d]/g, ''))} /></>}
      {reason && <><div className="lbl">{isPrice ? `Note for ${x.by} (optional)` : `Why? ${x.by || x.who} sees this`}</div><input className="fld" aria-label="Reason" placeholder={isPrice ? 'For example: give 3 months at 600' : 'Write the reason in one line'} value={why} onChange={e => setWhy(e.target.value)} /></>}
      {x && !yes && !reason && <p className="note">The app has no place to keep a reason for this kind, so tell {x.who.split(' ')[0]} yourself.</p>}
      {err && <p className="err" role="alert">{err}</p>}
    </HrSheet>
  )
}
