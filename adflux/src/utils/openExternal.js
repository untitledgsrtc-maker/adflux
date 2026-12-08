// src/utils/openExternal.js
//
// Phase 93.19 (26 May 2026) — Capacitor-aware launchers for external
// URL schemes (tel:, whatsapp:, mailto:).
//
// Phase 95.4 (27 May 2026) — SWITCHED FROM @capacitor/app to
// @capacitor/app-launcher. Codex audit caught it: @capacitor/app
// in Capacitor 8 has NO openUrl() method. That API lives on
// @capacitor/app-launcher (separate plugin). Phases 93.19 → 95.3
// silently no-op'd because App.openUrl is undefined; try/catch
// swallowed the TypeError and the fallback window.location.href=tel:
// then failed inside the Capacitor WebView. Net result: Call +
// WhatsApp buttons did nothing on APK even after manifest <queries>
// shipped.
//
// Reference:
//   • @capacitor/app v8 docs — exitApp / getInfo / getLaunchUrl /
//     getState / minimizeApp / lifecycle listeners. No openUrl.
//   • @capacitor/app-launcher v8 docs — openUrl({ url }) →
//     Promise<{ completed: boolean }>. completed=false when no
//     handler (manifest queries gap or no app installed).
//
// Static import keeps the user-gesture context sync per the
// Phase 93.19.1 reasoning. AppLauncher.openUrl returns a Promise
// (fire-and-forget — we don't await) but the underlying native
// intent dispatch happens before the Promise resolves, on the
// same call frame as the click.

import { AppLauncher } from '@capacitor/app-launcher'

function isNative() {
  try {
    return !!window?.Capacitor?.isNativePlatform?.()
  } catch {
    return false
  }
}

/**
 * Launch the native dialer for a phone number.
 * Accepts any format; strips non-digits + ensures + prefix.
 *
 * @param {string} phone
 */
// Phase 95.5 / 95.6 — India dial-code normaliser. Bare 10-digit
// numbers get `+91` prepended; already-E.164 strings dial as-is.
// Exported so main.jsx's <a href="tel:"> interceptor can re-normalise
// any raw `tel:` href produced by JSX without dialPhone (e.g.
// TodayTasksPanel.jsx, LeadsV2.jsx). Returns empty string when phone
// is falsy.
export function buildTelUrl(phone) {
  if (!phone) return ''
  // Strip the `tel:` prefix if a caller passes a full URL.
  const stripped = String(phone).replace(/^tel:/i, '')
  const cleaned = stripped.replace(/[^\d+]/g, '')
  if (!cleaned) return ''
  if (cleaned.startsWith('+')) return `tel:${cleaned}`
  if (cleaned.length === 10) return `tel:+91${cleaned}`
  if (cleaned.length === 12 && cleaned.startsWith('91')) return `tel:+${cleaned}`
  return `tel:+${cleaned}`
}

export function dialPhone(phone) {
  const url = buildTelUrl(phone)
  if (!url) return
  if (isNative()) {
    try {
      // Fire-and-forget. App.openUrl returns a Promise (we ignore it
      // — the OS intent dispatches immediately on the user gesture).
      // Phase 800.3 - completed:false means Android found no calling app
      // (tablet without SIM, or the Phone app disabled). Say so instead of
      // doing nothing, and try the WebView's own tel: handling once.
      Promise.resolve(AppLauncher.openUrl({ url })).then(r => {
        if (r && r.completed === false) {
          import('../components/v2/Toast').then(m => m.pushToast('This phone did not open the calling app. Check that a Phone app is installed and set as default.', 'danger'))
          try { window.location.href = url } catch { /* ignore */ }
        }
      }).catch(e => console.warn('[openExternal] dialPhone openUrl rejected:', e?.message || e))
      return
    } catch (e) {
      console.warn('[openExternal] dialPhone Capacitor AppLauncher.openUrl failed:', e?.message || e)
    }
  }
  // Web — Chrome / Safari intercepts tel: scheme + routes to dialer.
  window.location.href = url
}

/**
 * Launch an external URL (whatsapp://, mailto:, or any custom
 * scheme). On Capacitor native: native intent. On web: window.open
 * in a new tab so the current page state is preserved.
 *
 * @param {string} url
 */
export function openExternalUrl(url) {
  if (!url) return
  if (isNative()) {
    try {
      AppLauncher.openUrl({ url })
      return
    } catch (e) {
      console.warn('[openExternal] openExternalUrl Capacitor AppLauncher.openUrl failed:', e?.message || e)
    }
  }
  // Web — open in new context so current page state is preserved.
  // noopener+noreferrer mirrors the security posture of the original
  // call sites this helper replaces.
  window.open(url, '_blank', 'noopener,noreferrer')
}

/**
 * Open a pre-filled email compose window.
 *
 * Phase 155 (16 Jun 2026) — split native vs web:
 *   • Native (phone APK): mailto: → opens the device's OWN email app
 *     (Gmail app, Outlook, etc.), which is already signed in. The old
 *     code sent EVERYONE to Gmail WEB compose (https://mail.google.com)
 *     via openExternalUrl — on a phone that opens in the browser and
 *     only works if the rep is logged into Gmail IN that browser, which
 *     most reps are not → the Email button looked broken on the APK.
 *   • Web (desktop): keep Gmail web compose — mailto: silently no-ops on
 *     machines with no configured mail handler (Phase 11j reasoning).
 *
 * Requires the manifest <queries> to declare ACTION_VIEW + mailto for
 * the native intent to resolve (added Phase 155 — needs APK rebuild).
 *
 * @param {{to?: string, subject?: string, body?: string}} param0
 */
export function openEmail({ to, subject, body } = {}) {
  const t  = (to || '').trim()
  const su = subject || ''
  const bd = body || ''
  if (isNative()) {
    // Email address stays raw (it's a clean DB value); encode the
    // subject + body so newlines / Gujarati / the PDF link survive.
    const mailto = `mailto:${t}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(bd)}`
    try {
      AppLauncher.openUrl({ url: mailto })
      return
    } catch (e) {
      console.warn('[openExternal] openEmail mailto failed:', e?.message || e)
    }
  }
  const gmail =
    `https://mail.google.com/mail/?view=cm&fs=1` +
    `&to=${encodeURIComponent(t)}` +
    `&su=${encodeURIComponent(su)}` +
    `&body=${encodeURIComponent(bd)}`
  window.open(gmail, '_blank', 'noopener,noreferrer')
}
