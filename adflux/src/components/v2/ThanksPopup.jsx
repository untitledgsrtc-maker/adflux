// Phase 959 - thank-you card with photos (design: _design_reference/thankyou_animation.html).
// Used by WorkAlertGate (each person thanked by name, tap Close) and the HR Monday page ("Thank-you sent").
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import UserAvatar from '../common/UserAvatar'


const HEART = 'M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z'
const HEARTS = Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2, d = 110 + (i % 3) * 25; return { x: Math.cos(a) * d, y: Math.sin(a) * d, r: i * 30, delay: 0.6 + (i % 4) * 0.05 } })

// pics: [{ name, url?, userId? }] (1 or 2 shown); from: same shape
// ms = auto-close time; leave it out to keep the card until Close
export function ThanksBurst({ pics, kicker, title, reason, fromLine, from, onClose, ms, busy }) {
  const btn = useRef(null)
  const close = useRef(onClose); close.current = onClose   // parent re-renders must not restart the timer
  useEffect(() => {
    btn.current?.focus()
    const t = ms ? setTimeout(() => close.current(), ms) : null
    const k = (e) => { if (e.key === 'Escape') close.current() }
    window.addEventListener('keydown', k)
    return () => { clearTimeout(t); window.removeEventListener('keydown', k) }
  }, [ms])
  const two = pics.slice(0, 2)
  return createPortal(
    <div className="tyb" role="dialog" aria-modal="true" aria-label={title} onClick={ms ? onClose : undefined}>
      <style>{CSS}</style>
      <div className="tyb-card" onClick={e => e.stopPropagation()}>
        <div className="tyb-pics">
          <i className="tyb-ring" />
          {two.map((p, i) => (
            <span key={i} className={'tyb-pic' + (i ? ' b' : '')} style={{ left: two.length === 1 ? 77 : (i ? 119 : 35) }}>
              <UserAvatar name={p.name} url={p.url} userId={p.userId} size={96} style={{ background: 'var(--v2-bg-2, #1e293b)', color: '#fff', fontFamily: 'var(--v2-display, inherit)', fontWeight: 700 }} />
            </span>
          ))}
          {HEARTS.map((h, i) => (
            <svg key={i} className="tyb-h" viewBox="0 0 24 24" aria-hidden="true" style={{ '--x': `${h.x}px`, '--y': `${h.y}px`, '--r': `${h.r}deg`, animationDelay: `${h.delay}s` }}><path d={HEART} fill="currentColor" /></svg>
          ))}
        </div>
        <div className="tyb-k">{kicker}</div>
        <div className="tyb-big">{title}</div>
        {reason && <div className="tyb-why">"{reason}"</div>}
        <div className="tyb-from">{from && <UserAvatar name={from.name} url={from.url} userId={from.userId} size={24} style={{ background: 'var(--v2-bg-2, #1e293b)', color: '#fff' }} />}{fromLine}</div>
        <button ref={btn} type="button" className="tyb-ok" disabled={busy} onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body
  )
}

const CSS = `
.tyb{font-family:var(--font-sans,'DM Sans',sans-serif);position:fixed;inset:0;z-index:9000;display:grid;place-items:center;padding:16px;background:radial-gradient(120% 70% at 50% 30%,#be123c,var(--v2-bg-0,#0f172a) 70%);animation:tyb-in .3s ease both}
@media(min-width:861px){.tyb{background:rgba(2,6,23,.72)}.tyb-card{width:420px;padding:34px 30px 26px;border-radius:20px;background:radial-gradient(120% 80% at 90% 0%,rgba(255,255,255,.18),transparent 55%),linear-gradient(135deg,#881337 0%,#be123c 45%,#e11d48 100%);box-shadow:0 30px 80px rgba(0,0,0,.5)}}
@keyframes tyb-in{from{opacity:0}to{opacity:1}}
.tyb-card{position:relative;display:grid;justify-items:center;gap:12px;text-align:center;max-width:100%;color:#fff}
.tyb-pics{position:relative;height:118px;width:250px}
.tyb-pic{position:absolute;top:10px;border-radius:999px;border:3px solid #fff;line-height:0;box-shadow:0 10px 30px rgba(0,0,0,.4);transform:scale(0);animation:tyb-pop .6s cubic-bezier(.34,1.56,.64,1) .25s forwards}
.tyb-pic.b{animation-delay:.4s}
@keyframes tyb-pop{to{transform:scale(1)}}
.tyb-ring{position:absolute;left:50%;top:58px;width:110px;height:110px;margin:-55px 0 0 -55px;border-radius:999px;border:3px solid var(--v2-yellow,#FFE600);opacity:0;animation:tyb-ring 1.1s ease-out .55s forwards}
@keyframes tyb-ring{0%{opacity:.9;transform:scale(.8)}100%{opacity:0;transform:scale(2.4)}}
.tyb-h{position:absolute;left:50%;top:58px;width:22px;height:22px;margin:-11px;color:rgba(255,255,255,.75);opacity:0;animation:tyb-burst 1.4s ease-out forwards}
@keyframes tyb-burst{0%{opacity:0;transform:translate(0,0) scale(.3)}20%{opacity:1}100%{opacity:0;transform:translate(var(--x),var(--y)) scale(1.1) rotate(var(--r))}}
.tyb-k,.tyb-big,.tyb-why,.tyb-from,.tyb-ok{opacity:0;transform:translateY(12px);animation:tyb-up .5s ease forwards}
.tyb-k{font-size:12px;font-weight:600;line-height:1.3;letter-spacing:.08em;text-transform:uppercase;color:rgba(255,255,255,.8);animation-delay:.7s}
.tyb-big{font-size:32px;font-weight:700;line-height:1.15;font-family:var(--font-display,'Space Grotesk',sans-serif);animation-delay:.85s}
.tyb-why{font-size:15px;line-height:1.45;color:var(--v2-yellow,#FFE600);max-width:300px;animation-delay:1.1s}
.tyb-from{display:flex;gap:8px;align-items:center;font-size:13px;color:rgba(255,255,255,.85);animation-delay:1.3s}
.tyb-ok{margin-top:6px;min-height:44px;padding:10px 24px;border:1px solid rgba(255,255,255,.5);border-radius:10px;background:transparent;color:#fff;font-size:14px;font-weight:600;font-family:inherit;cursor:pointer;animation-delay:1.5s}
.tyb-ok:hover{background:rgba(255,255,255,.12)}.tyb-ok:focus-visible{outline:2px solid var(--v2-yellow,#FFE600);outline-offset:2px}
@keyframes tyb-up{to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.tyb,.tyb *{animation-duration:.01s!important;animation-delay:0s!important}.tyb-h,.tyb-ring{display:none}}
`
