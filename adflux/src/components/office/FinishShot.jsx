// Phase 895.27: a screenshot of a finished job (owner 15 Dec 2026). Paste with Ctrl+V or choose a file; optional.
// Saved in the private work-done bucket; the server lets the finisher, the giver, a head and admin open it.
import { useEffect, useRef, useState } from 'react'
import { ImagePlus, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'

const MAX = 1600   // long edge in px; keeps a full-screen grab readable and small

// Re-encode as JPEG (smaller than a PNG print screen, and drops anything hidden in the file).
export async function toJpeg(file) {
  const img = await createImageBitmap(file)
  const k = Math.min(1, MAX / Math.max(img.width, img.height))
  const c = document.createElement('canvas')
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Could not read the picture'))), 'image/jpeg', 0.85))
}

// Upload only; returns the path (Phase 952: a proof task passes it to work_finish_part). Throws on failure.
export async function uploadFinishShot(uid, partId, file) {
  const path = `${uid}/${partId}-${Date.now()}.jpg`
  const { error } = await supabase.storage.from('work-done').upload(path, await toJpeg(file), { contentType: 'image/jpeg' })
  if (error) throw error
  return path
}

// Upload, then attach it to her finished part. Throws on failure.
export async function saveFinishShot(uid, partId, file) {
  const path = await uploadFinishShot(uid, partId, file)
  const { error } = await supabase.rpc('work_set_finish_image', { p_part: partId, p_path: path })
  if (error) { supabase.storage.from('work-done').remove([path]).catch(() => {}); throw error }
}

// Paste / choose box with a preview. Ctrl+V works anywhere while the box is on screen.
export function ShotPick({ file, setFile, disabled, needed, label }) {
  const input = useRef(null)
  const [url, setUrl] = useState('')
  const [err, setErr] = useState('')
  useEffect(() => {
    if (!file) { setUrl(''); return undefined }
    const u = URL.createObjectURL(file); setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  const take = (f) => {
    if (!f) return
    if (!/^image\/(png|jpeg|webp)$/.test(f.type)) return setErr('Only a picture (PNG, JPG or WebP).')
    setErr(''); setFile(f)
  }
  useEffect(() => {
    if (disabled) return undefined
    const onPaste = (e) => { const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/')); if (it) { e.preventDefault(); take(it.getAsFile()) } }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  })
  return (
    <div style={{ marginTop: 12 }}>
      {url
        ? <div style={{ position: 'relative' }}>
            <img src={url} alt="Screenshot to attach" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--line)', background: 'var(--card)' }} />
            <button type="button" className="ib" aria-label="Remove screenshot" disabled={disabled} onClick={() => setFile(null)}
              style={{ position: 'absolute', top: 6, right: 6, width: 44, height: 44, background: 'var(--bg)', borderRadius: 999 }}><X size={18} strokeWidth={1.6} /></button>
          </div>
        : <button type="button" className="btn o" style={{ width: '100%' }} disabled={disabled} onClick={() => input.current?.click()}>
            <ImagePlus size={18} strokeWidth={1.6} aria-hidden="true" />{label || `Screenshot${needed ? ' (needed)' : ' (optional)'}: press Ctrl+V or choose`}</button>}
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { take(e.target.files?.[0]); e.target.value = '' }} />
      {err && <div className="err" role="alert">{err}</div>}
    </div>
  )
}

// Small picture; tap shows it full size on top of the page (works inside the Windows app too).
export function ShotView({ path, style }) {
  const [url, setUrl] = useState('')
  const [big, setBig] = useState(false)
  useEffect(() => {
    let on = true
    supabase.storage.from('work-done').createSignedUrl(path, 3600).then(({ data }) => { if (on) setUrl(data?.signedUrl || '') }, () => {})
    return () => { on = false }
  }, [path])
  if (!url) return null
  return (
    <>
      <button type="button" title="Open full size" onClick={() => setBig(true)} style={{ display: 'block', width: '100%', marginTop: 8, padding: 0, background: 'none', border: 0, cursor: 'zoom-in', ...style }}>
        <img src={url} alt="Screenshot of the finished job" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 10, border: '1px solid var(--line, var(--border))' }} />
      </button>
      {big && <div role="dialog" aria-label="Screenshot" onClick={() => setBig(false)} onKeyDown={(e) => { if (e.key === 'Escape') setBig(false) }} tabIndex={-1}
        style={{ position: 'fixed', inset: 0, zIndex: 9000, background: 'rgba(0,0,0,.85)', display: 'grid', placeItems: 'center', padding: 20, cursor: 'zoom-out' }}>
        <img src={url} alt="Screenshot of the finished job, full size" style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }} />
      </div>}
    </>
  )
}
