// src/components/v2/Toast.jsx
//
// Phase 34a — global v2 toast/banner system.
//
// Why this file exists:
//   Until Sprint A there was no project-wide way to surface an error
//   without using browser alert() or a per-page inline banner. That
//   meant ~17 empty catch blocks and ~25 Supabase writes that
//   ignored the `error` field — the rep saw a working UI while the
//   database said no. This module fixes that by giving every code
//   path one import to call when an operation succeeds or fails.
//
// Usage (anywhere — page, modal, hook, store):
//   import { pushToast } from '../components/v2/Toast'
//   pushToast('Lead saved.', 'success')
//   pushToast('Could not save lead — try again.', 'danger')
//   pushToast('Imported 450 / 500 leads (50 failed).', 'warning')
//   pushToast('Profile updated.', 'info')           // default
//
// Mounted once via <ToastViewport /> inside V2AppShell. Toasts queue
// in the bottom-right corner and auto-dismiss after 3s (6s warning, 8s for
// danger). The user can dismiss any toast manually via the close
// button. Pass { ttl: 0 } to keep a toast on screen until dismissed.
//
// Styling sits inline so the component works whether or not the
// `.v2` token scope is on the ancestor — v2 tokens are used with
// hex fallbacks so renderings inside V1 / wizard pages still look
// right.

import { create } from 'zustand'
import { X, CheckCircle2, AlertCircle, AlertTriangle, Info, Trophy } from 'lucide-react'

// Phase 880: on the new pages (/tc, /s, /present) saved/info toasts drop from the top; errors and warnings stay bottom right.
const isNewPage = () => typeof window !== 'undefined' && /^\/(tc|s|present)(\/|$)/.test(window.location.pathname)

let nextId = 0

const useToastStore = create((set, get) => ({
  toasts: [],
  push: (message, type = 'info', opts = {}) => {
    const id = ++nextId
    const ttl = opts.ttl ?? (type === 'danger' ? 8000 : type === 'warning' ? 6000 : 3000)   // design: saved/sent toasts ~3 s; warnings carry instructions, errors stay longer
    const top = (type === 'success' || type === 'info') && isNewPage()
    set((s) => ({ toasts: [...s.toasts, { id, message, type, top }] }))
    if (ttl > 0) {
      setTimeout(() => get().dismiss(id), ttl)
    }
    return id
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter(t => t.id !== id) })),
  clear:   () => set({ toasts: [] }),
  // Phase 880: one big moment at a time. kind 'pop' (centre card), 'sheet' (slides up, next step), 'won' (celebration).
  big: null,
  celebrate: (opts) => {
    const id = ++nextId
    const ttl = opts.ttl ?? (opts.kind === 'sheet' ? 6000 : opts.kind === 'won' ? 2800 : 2300)
    set({ big: { id, ...opts } })
    if (ttl > 0) setTimeout(() => { if (get().big?.id === id) set({ big: null }) }, ttl)
    return id
  },
  closeBig: () => set({ big: null }),
}))

// Big moments (presentation done, payment added, quote sent, deal won). Shown wherever the app frame is mounted.
export function celebrate(opts) {
  return useToastStore.getState().celebrate(opts)
}

// Imperative API — call from anywhere, no React context needed.
export function pushToast(message, type = 'info', opts) {
  return useToastStore.getState().push(message, type, opts)
}

export function dismissToast(id) {
  return useToastStore.getState().dismiss(id)
}

export function clearToasts() {
  return useToastStore.getState().clear()
}

// Convenience helpers for the two most common cases.
export function toastError(error, fallback = 'Something went wrong.') {
  const msg = (error && (error.message || error.error_description || error.details)) || fallback
  return pushToast(msg, 'danger')
}

export function toastSuccess(message) {
  return pushToast(message, 'success')
}

const ICON = {
  success: CheckCircle2,
  danger:  AlertCircle,
  warning: AlertTriangle,
  info:    Info,
}

// Tints chosen to match v2.css tokens (--v2-green, --v2-rose, etc.)
// with hex fallbacks so the toast renders correctly outside .v2.
const TINT = {
  success: { bd: '#22c55e', bg: 'rgba(34, 197, 94, 0.14)'  },
  danger:  { bd: '#f43f5e', bg: 'rgba(244, 63, 94, 0.14)'  },
  warning: { bd: '#f59e0b', bg: 'rgba(245, 158, 11, 0.14)' },
  info:    { bd: '#60a5fa', bg: 'rgba(96, 165, 250, 0.14)' },
}

/**
 * @param {object} props
 * @param {number} [props.bottomGap=16] — extra px above the bottom edge
 *   (default 16; pass 64+safe-area when a fixed bottom nav sits behind
 *   the toast). Replaces the Phase 34Z !important CSS override.
 */
export function ToastViewport({ bottomGap = 16 } = {}) {
  const toasts = useToastStore((s) => s.toasts)
  const dismiss = useToastStore((s) => s.dismiss)
  const big = useToastStore((s) => s.big)
  // While a big moment covers the screen, every toast goes to the top so none sits on its buttons.
  const topT = toasts.filter(t => t.top || big)
  const botT = toasts.filter(t => !t.top && !big)

  if (!toasts.length && !big) return null

  return (
    <>
    <style>{TOAST_CSS}</style>
    {big && <BigMoment big={big} />}
    {topT.length > 0 && (
      <div role="status" aria-live="polite" className="tst-top">
        {topT.map(t => {
          const Icon = ICON[t.type] || ICON.info
          return (
            <div key={t.id} className="tst-banner" onClick={() => dismiss(t.id)}>
              <Icon size={22} strokeWidth={1.6} style={{ flexShrink: 0, color: TOP_ICON[t.type] || TOP_ICON.info }} />
              <span style={{ flex: 1, wordBreak: 'break-word' }}>{t.message}</span>
            </div>
          )
        })}
      </div>
    )}
    {botT.length > 0 && <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        right: 16,
        bottom: `calc(${bottomGap}px + env(safe-area-inset-bottom, 0px))`,
        zIndex: 9999,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        maxWidth: 'min(420px, calc(100vw - 32px))',
        pointerEvents: 'none',
      }}
    >
      {botT.map((t) => {
        const Icon = ICON[t.type] || ICON.info
        const tint = TINT[t.type] || TINT.info
        return (
          <div
            key={t.id}
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              padding: '10px 12px',
              background: 'var(--v2-bg-1, #111a2e)',
              borderLeft: `3px solid ${tint.bd}`,
              borderTop: `1px solid ${tint.bd}33`,
              borderRight: `1px solid ${tint.bd}33`,
              borderBottom: `1px solid ${tint.bd}33`,
              backgroundImage: `linear-gradient(0deg, ${tint.bg}, ${tint.bg})`,
              borderRadius: 'var(--v2-r, 14px)',
              boxShadow: 'var(--v2-shadow-pop, 0 10px 30px rgba(0,0,0,.45))',
              color: 'var(--v2-ink-0, #f5f7fb)',
              fontFamily: 'var(--v2-sans, "DM Sans", system-ui, sans-serif)',
              fontSize: 13,
              lineHeight: 1.4,
              pointerEvents: 'auto',
            }}
          >
            <Icon size={16} strokeWidth={1.6} color={tint.bd} style={{ flexShrink: 0, marginTop: 1 }} />
            <div style={{ flex: 1, wordBreak: 'break-word' }}>{t.message}</div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Dismiss notification"
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--v2-ink-1, #a9b3c7)',
                padding: 2,
                display: 'flex',
                alignItems: 'center',
                flexShrink: 0,
              }}
            >
              <X size={14} strokeWidth={1.6} />
            </button>
          </div>
        )
      })}
    </div>}
    </>
  )
}

const TOP_ICON = { success: 'var(--v2-green, #10B981)', info: 'var(--v2-blue, #3B82F6)', warning: 'var(--v2-amber, #F59E0B)', danger: 'var(--v2-rose, #EF4444)' }

const CONFETTI = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2, d = 90 + (i % 3) * 35
  return { x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d), c: ['var(--v2-yellow, #FFE600)', 'var(--v2-green, #10B981)', 'var(--v2-blue, #3B82F6)', 'var(--v2-amber, #F59E0B)', 'var(--v2-ink-0, #f1f5f9)'][i % 5] }
})

function BigMoment({ big }) {
  const close = useToastStore((s) => s.closeBig)
  if (big.kind === 'won') return (
    <div className="tst-won" role="alert" onClick={close}>
      <div className="tst-burst" aria-hidden="true">{CONFETTI.map((p, i) => <i key={i} style={{ '--x': p.x + 'px', '--y': p.y + 'px', background: p.c }} />)}</div>
      <Trophy size={56} strokeWidth={1.6} style={{ color: 'var(--v2-yellow, #FFE600)' }} />
      <div className="tst-won-t">{big.title || 'Deal won'}</div>
      {big.detail && <div className="tst-sub">{big.detail}</div>}
    </div>
  )
  if (big.kind === 'sheet') return (
    <div className="tst-dim tst-dim-b" onClick={close}>
      <div className="tst-sheet" role="alert" onClick={e => e.stopPropagation()}>
        <span className="tst-ring"><CheckCircle2 size={22} strokeWidth={1.6} /></span>
        <div className="tst-t">{big.title}</div>
        {big.detail && <div className="tst-sub">{big.detail}</div>}
        {big.action && <button type="button" className="tst-cta" onClick={() => { close(); big.action.onClick() }}>{big.action.label}</button>}
        <button type="button" className="tst-done" onClick={close}>Done</button>
      </div>
    </div>
  )
  return (
    <div className="tst-dim" onClick={close}>
      <div className="tst-pop" role="alert">
        <span className="tst-ring"><svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true"><path className="tst-ck" d="M10 21 l7 7 l14 -15" /></svg></span>
        <div className="tst-t">{big.title}</div>
        {big.detail && <div className="tst-sub">{big.detail}</div>}
        <div className="tst-bar" />
      </div>
    </div>
  )
}

const TOAST_CSS = `
.tst-top{position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);width:min(440px,calc(100vw - 20px));z-index:9999;display:flex;flex-direction:column;gap:8px}
.tst-banner{display:flex;gap:10px;align-items:center;padding:12px 14px;border-radius:14px;background:var(--v2-ink-0,#f1f5f9);color:var(--v2-bg-0,#0f172a);font:600 14px/1.35 var(--v2-sans,"DM Sans",system-ui,sans-serif);box-shadow:var(--v2-shadow-pop,0 10px 30px rgba(0,0,0,.45));cursor:pointer;animation:tstDrop .35s cubic-bezier(.34,1.4,.64,1)}
@keyframes tstDrop{from{transform:translateY(-130%);opacity:0}to{transform:none;opacity:1}}
.tst-dim{position:fixed;inset:0;z-index:9999;background:var(--v2-scrim,rgba(2,6,23,.6));display:flex;align-items:center;justify-content:center;padding:24px;animation:tstFade .2s ease-out}
@keyframes tstFade{from{opacity:0}to{opacity:1}}
.tst-pop{width:min(320px,100%);background:var(--v2-bg-1,#1e293b);border:1px solid var(--v2-line,#334155);border-radius:20px;padding:26px 20px 20px;text-align:center;animation:tstPop .34s cubic-bezier(.34,1.56,.64,1)}
@keyframes tstPop{from{transform:scale(.8);opacity:0}to{transform:none;opacity:1}}
.tst-ring{width:72px;height:72px;margin:0 auto 14px;border-radius:50%;background:var(--v2-green-soft,rgba(34,197,94,.14));color:var(--v2-green,#10B981);display:flex;align-items:center;justify-content:center}
.tst-ck{stroke:var(--v2-green,#10B981);stroke-width:4;fill:none;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:40;stroke-dashoffset:40;animation:tstDraw .4s .18s ease-out forwards}
@keyframes tstDraw{to{stroke-dashoffset:0}}
.tst-t{color:var(--v2-ink-0,#f1f5f9);font:600 20px/1.3 var(--v2-display,"Space Grotesk",system-ui,sans-serif)}
.tst-sub{color:var(--v2-ink-1,#94a3b8);font:400 14px/1.45 var(--v2-sans,"DM Sans",system-ui,sans-serif);margin-top:6px}
.tst-bar{height:3px;margin-top:18px;border-radius:999px;background:var(--v2-yellow,#FFE600);transform-origin:left;animation:tstBar 2.2s linear forwards}
@keyframes tstBar{from{transform:scaleX(1)}to{transform:scaleX(0)}}
.tst-dim.tst-dim-b{align-items:flex-end;padding:0}
.tst-sheet{width:min(560px,100%);background:var(--v2-bg-1,#1e293b);border-radius:20px 20px 0 0;padding:22px 18px calc(16px + env(safe-area-inset-bottom,0px));text-align:center;animation:tstUp .32s cubic-bezier(.2,.8,.2,1)}
@keyframes tstUp{from{transform:translateY(100%)}to{transform:none}}
.tst-cta{width:100%;min-height:52px;margin-top:16px;border:0;border-radius:14px;background:var(--v2-yellow,#FFE600);color:var(--accent-fg,#0f172a);font:600 15px var(--v2-sans,"DM Sans",system-ui,sans-serif);cursor:pointer}
.tst-done{width:100%;min-height:44px;margin-top:6px;border:0;background:transparent;color:var(--v2-ink-1,#94a3b8);font:600 15px var(--v2-sans,"DM Sans",system-ui,sans-serif);cursor:pointer}
.tst-cta:focus-visible,.tst-done:focus-visible{outline:2px solid var(--v2-yellow,#FFE600);outline-offset:2px}
.tst-won{position:fixed;inset:0;z-index:9999;background:var(--v2-bg-0,#0f172a);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;animation:tstFade .25s ease-out;cursor:pointer}
.tst-won-t{color:var(--v2-yellow,#FFE600);font:700 34px/1.2 var(--v2-display,"Space Grotesk",system-ui,sans-serif);margin-top:12px;animation:tstPop .45s cubic-bezier(.34,1.56,.64,1)}
.tst-burst{position:absolute;top:42%;left:50%}
.tst-burst i{position:absolute;width:9px;height:9px;border-radius:2px;opacity:0;animation:tstBurst 1.2s ease-out forwards}
@keyframes tstBurst{0%{opacity:1;transform:translate(0,0) rotate(0)}100%{opacity:0;transform:translate(var(--x),var(--y)) rotate(280deg)}}
@media (prefers-reduced-motion: reduce){.tst-banner,.tst-dim,.tst-pop,.tst-sheet,.tst-won,.tst-won-t,.tst-bar{animation:none!important}.tst-ck{animation:none!important;stroke-dashoffset:0}.tst-burst{display:none}}
`

export { useToastStore }
