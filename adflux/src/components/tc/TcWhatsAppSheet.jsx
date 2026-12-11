// Telecaller look of the WhatsApp box after a call (design: _design_reference/tc_whatsapp_sheet.html).
// Display only: every send, check and opt-out rule stays in WhatsAppPromptModal, which renders this
// when variant="tc". Sales pages keep the old box.
import { useEffect, useRef, useState } from 'react'
import { X, MessageCircle, MessageSquare, Building2, Loader2, ChevronLeft, Pencil } from 'lucide-react'

import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'

const initials = s => String(s || '?').trim().split(/\s+/).slice(0, 2).map(w => w[0]).join('').toUpperCase()

export default function TcWhatsAppSheet({
  lead, body, setBody, loading, error, optedOut, sending, sendError, canSendFromCompany,
  onSendMine, onSendCompany, onSendSms, onClose,
}) {
  const [editing, setEditing] = useState(false)
  const [chance, setChance] = useState(null)   // buying chance ring, as on the outcome box (design waBox)
  useEffect(() => {
    if (!lead?.id) return
    let live = true
    fetchLeadChances([{ id: lead.id, stage: lead.stage }]).then(m => { if (live) setChance(m[lead.id] || null) }).catch(() => {})
    return () => { live = false }
  }, [lead?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [closing, setClosing] = useState(false)
  const sheetRef = useRef(null)
  const sendingRef = useRef(sending); sendingRef.current = sending
  const closeRef = useRef(null)
  const closingRef = useRef(false)
  closeRef.current = () => { if (sendingRef.current || closingRef.current) return; closingRef.current = true; setClosing(true); setTimeout(() => onClose?.(), 160) }

  useEffect(() => {
    const prevFocus = document.activeElement
    sheetRef.current?.focus()
    const onKey = e => { if (e.key === 'Escape') closeRef.current() }
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; prevFocus?.focus?.() }
  }, [])

  const name = lead?.name || lead?.company || 'Lead'
  const mineOff = loading || optedOut || sending || !body || !!error
  const mine = (
    <button type="button" className={`opt o-wa${canSendFromCompany ? '' : ' wa-pri'}`} disabled={mineOff} onClick={onSendMine}>
      <span className="oi"><MessageCircle size={22} strokeWidth={1.6} /></span>
      <span className="ot"><b>My WhatsApp</b><span>Opens WhatsApp on your phone with this message</span></span>
    </button>
  )

  return (
    <div className={`tc-veil${closing ? ' tc-closing' : ''}`}>
      <div ref={sheetRef} tabIndex={-1} className="tcn outsheet tc-sheet" role="dialog" aria-modal="true" aria-label="Send on WhatsApp?">
        <div className="sheet-top">
          <span className="grab" aria-hidden="true" />
          <button type="button" className="sheet-x" aria-label="Close" disabled={sending} onClick={() => closeRef.current()}><X size={18} strokeWidth={1.6} /></button>
        </div>

        {editing ? <>
          <button type="button" className="back" onClick={() => setEditing(false)}><ChevronLeft size={16} strokeWidth={1.6} />Back</button>
          <h4>Your message</h4>
          <textarea className="wa-edit" rows={9} value={body} onChange={e => setBody(e.target.value)} aria-label="Your message" />
          <button type="button" className="cta" disabled={mineOff} onClick={onSendMine}>
            <MessageCircle size={20} strokeWidth={1.6} />Send on my WhatsApp
          </button>
        </> : <>
          <div className="who">
            {chance ? <span className="bc-ring sm" style={{ '--p': chance.score, '--c': BAND_COLOR[chance.band] }} aria-label={`Buying chance ${chance.score}, ${chance.band}`}><b className="num">{chance.score}</b></span>
              : <div className="ini t-int" style={{ width: 48, height: 48, fontSize: 16 }}>{initials(name)}</div>}
            <div><b>{name}</b><span>Call saved</span></div>
          </div>
          <h4>Send on WhatsApp?</h4>

          {optedOut ? (
            <p className="wa-note wa-warn">This lead asked not to get WhatsApp messages. Sending is blocked.</p>
          ) : <>
            {canSendFromCompany && (
              <button type="button" className="opt o-q wa-pri" disabled={loading || sending} onClick={onSendCompany}>
                <span className="oi">{sending ? <Loader2 size={22} strokeWidth={1.6} className="spin" /> : <Building2 size={22} strokeWidth={1.6} />}</span>
                <span className="ot"><b>{sending ? 'Sending…' : 'Company WhatsApp'}</b><span>Approved message and brochure. The reply comes to your inbox.</span></span>
              </button>
            )}
            {mine}
            {loading ? (
              <p className="wa-note"><Loader2 size={14} strokeWidth={1.6} className="spin" /> Loading message…</p>
            ) : error ? (
              <p className="wa-note wa-err">{error}</p>
            ) : (
              <div className="wa-msg">
                <span>{(t => t.length > 140 ? t.slice(0, 140) + '…' : t)(body.replace(/\s+/g, ' ').trim())}</span>
                <button type="button" className="linkbtn" onClick={() => setEditing(true)}><Pencil size={14} strokeWidth={1.6} />Edit</button>
              </div>
            )}
          </>}

          {sendError && <p className="wa-note wa-err" role="alert">{String(sendError).replace(/\.\s*$/, '')}. You can still send it from My WhatsApp.</p>}

          <div className="wa-links">
            {!optedOut && <button type="button" className="linkbtn" disabled={mineOff} onClick={onSendSms}><MessageSquare size={16} strokeWidth={1.6} />Send SMS instead</button>}
            <button type="button" className="linkbtn" disabled={sending} onClick={() => closeRef.current()}>{optedOut ? 'Close' : 'Skip'}</button>
          </div>
        </>}
      </div>
    </div>
  )
}
