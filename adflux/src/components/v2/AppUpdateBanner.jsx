import { useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { ArrowUpCircle, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { needsReinstall } from '../../utils/appUpdateRule'

// ─────────────────────────────────────────────────────────────────────────────
// Phase 180 — in-app APK update banner. NATIVE-ONLY (the web/PWA build updates
// itself via Vercel, so the banner never shows there). On launch it reads the
// latest active `app_version` row, compares the installed Android versionCode,
// and if the row is newer shows a dismissible "Update available" banner.
//
// Tap "Update":
//   • APK >= the build that ships installApk → native UntitledTracking.installApk
//     downloads + opens the Android installer (2-tap: Update here, Install there).
//   • BOOTSTRAP (current APK has no installApk) → falls back to opening apk_url in
//     the browser so the rep downloads + installs the self-updating APK ONCE.
//     After that, every future release is in-app.
//
// Dismissal is per-versionCode (dismissing v96011 won't hide v96012). A row with
// mandatory=true is not dismissible. ZERO effect on the live web app.
// ─────────────────────────────────────────────────────────────────────────────

const DISMISS_KEY = 'app_update_dismissed_code'

export default function AppUpdateBanner() {
  const [info, setInfo] = useState(null)   // { versionName, versionCode, apkUrl, mandatory } when an update exists
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      // Phase 208 — report THIS device's installed app version so the admin
      // team-dashboard shows who's on which APK. Native → real "0.96.14" +
      // versionCode; web/PWA → 'web'. Fire-and-forget, never blocks the banner.
      const native = !!Capacitor?.isNativePlatform?.()
      let installedBuild = 0
      let versionName = 'web'
      if (native) {
        try {
          const { App } = await import('@capacitor/app')
          const i = await App.getInfo()
          installedBuild = Number(i?.build) || 0   // Android: build === versionCode
          versionName = i?.version || '?'
        } catch {
          return   // no @capacitor/app → can't read version → skip report + banner
        }
      }
      supabase
        .rpc('set_my_app_version', { p_version: versionName, p_code: installedBuild })
        .then(({ error }) => { if (error) console.warn('[AppUpdateBanner] version report failed:', error.message) })

      // ── update banner below is NATIVE-ONLY (the browser/PWA self-updates) ──
      if (!native) return
      const { data, error } = await supabase
        .from('app_version')
        .select('version_code, version_name, apk_url, mandatory')
        .eq('is_active', true)
        .order('version_code', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (cancelled || error || !data) return
      if (Number(data.version_code) <= installedBuild) return   // already up to date
      if (!data.mandatory) {
        let dismissed = null
        try { dismissed = localStorage.getItem(DISMISS_KEY) } catch { /* private mode */ }
        if (dismissed === String(data.version_code)) return     // already dismissed THIS version
      }
      setInfo({
        versionName: data.version_name,
        versionCode: data.version_code,
        apkUrl: data.apk_url,
        mandatory: !!data.mandatory,
        reinstall: needsReinstall(installedBuild, data.version_code),   // Phase 729
      })
    })()
    return () => { cancelled = true }
  }, [])

  if (!info) return null

  async function update() {
    if (busy) return
    setBusy(true)
    try {
      // Phase 729: the new-key app cannot install over this one. Open the download in
      // the phone's browser instead (the file must be saved BEFORE this app is uninstalled).
      if (info.reinstall) throw new Error('reinstall needed')
      // Prefer the native installer (present from the self-updating APK onward).
      const { registerPlugin } = await import('@capacitor/core')
      const Tracking = registerPlugin('UntitledTracking')
      if (Tracking && typeof Tracking.installApk === 'function') {
        await Tracking.installApk({ url: info.apkUrl })
        return
      }
      throw new Error('installApk unavailable')
    } catch {
      // Bootstrap / no native installer → branded browser download.
      try {
        const { AppLauncher } = await import('@capacitor/app-launcher')
        await AppLauncher.openUrl({ url: info.apkUrl })
      } catch {
        try { window.open(info.apkUrl, '_blank') } catch { /* ignore */ }
      }
    } finally {
      setBusy(false)
    }
  }

  function dismiss() {
    try { localStorage.setItem(DISMISS_KEY, String(info.versionCode)) } catch { /* ignore */ }
    setInfo(null)
  }

  return (
    <div style={{
      display: 'flex', alignItems: info.reinstall ? 'flex-start' : 'center', gap: 10,
      padding: '10px 14px', marginBottom: 12,
      background: 'var(--v2-yellow, #FFE600)', color: 'var(--v2-ink-0, #0f172a)',
      borderRadius: 'var(--v2-r, 14px)', fontSize: 13, fontWeight: 600,
    }}>
      <ArrowUpCircle size={18} strokeWidth={1.6} />
      {info.reinstall ? (
        <span style={{ flex: 1, fontWeight: 500 }}>
          <b>New app is ready. This one time it needs a fresh install.</b>
          <br />1. Tap Download and wait for it to finish.
          <br />2. Uninstall this app.
          <br />3. Open the downloaded file, tap Install, and log in.
          <br />Do this before you check in.
        </span>
      ) : (
        <span style={{ flex: 1 }}>
          Update available{info.versionName ? ` (${info.versionName})` : ''} — tap to get the latest app
        </span>
      )}
      <button
        onClick={update}
        disabled={busy}
        style={{
          border: 'none', cursor: busy ? 'default' : 'pointer',
          background: 'var(--v2-ink-0, #0f172a)', color: 'var(--v2-yellow, #FFE600)',
          padding: '6px 14px', borderRadius: 'var(--v2-r-sm, 10px)',
          fontSize: 13, fontWeight: 700, opacity: busy ? 0.6 : 1,
        }}
      >
        {busy ? 'Opening…' : (info.reinstall ? 'Download' : 'Update')}
      </button>
      {!info.mandatory && (
        <button
          onClick={dismiss}
          aria-label="Dismiss update"
          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: 'var(--v2-ink-0, #0f172a)', display: 'flex', padding: 2 }}
        >
          <X size={16} strokeWidth={1.6} />
        </button>
      )}
    </div>
  )
}
