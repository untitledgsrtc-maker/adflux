// Phase 725 / 728 — play a call recording (admin, co_owner, sales head).
// The audio sits in the private `call-recordings` bucket; the path is in
// call_logs.recording_url. The file is fetched only when Play is tapped, so nothing
// is downloaded for rows nobody listens to.
import { useEffect, useState } from 'react'
import { Play, Loader2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { toastError } from '../v2/Toast'

export default function RecordingPlayer({ path }) {
  const [url, setUrl] = useState(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => () => { if (url) URL.revokeObjectURL(url) }, [url])   // free the audio when the row goes away
  if (!path) return null

  async function load() {
    if (busy) return
    setBusy(true)
    // The site's security policy lets audio play only from the app itself or from memory
    // (media-src 'self' blob:), so the file is downloaded first and played from memory.
    // A direct storage link showed an empty 0:00 player (found on the first real recording).
    const { data, error } = await supabase.storage.from('call-recordings').download(path)
    setBusy(false)
    if (error || !data) { toastError(error, 'Could not open the recording.'); return }
    setUrl(URL.createObjectURL(data))
  }

  if (url) {
    return <audio src={url} controls autoPlay style={{ height: 32, maxWidth: 240, verticalAlign: 'middle' }} />
  }
  return (
    <button
      type="button"
      onClick={load}
      disabled={busy}
      className="rec-play"
      aria-label="Play call recording"
      title="Play call recording"
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 6, minHeight: 32, padding: '0 10px',
        marginLeft: 8, borderRadius: 999, border: '1px solid var(--border-strong)',
        background: 'var(--surface-2)', color: 'var(--text)', fontSize: 12, cursor: busy ? 'default' : 'pointer',
      }}
    >
      {busy ? <Loader2 size={14} strokeWidth={1.6} style={{ animation: 'spin 1s linear infinite' }} /> : <Play size={14} strokeWidth={1.6} />}
      Play
    </button>
  )
}
