// Phase 969: the photo a website article is waiting for. Opened from the job's link; the photo puts the article on untitledad.in at once.
// Who may do it is decided by the database (supabase_phase969_website_photo_task.sql).
import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ExternalLink, Globe } from 'lucide-react'
import '../styles/office-new.css'
import { supabase } from '../lib/supabase'
import { ShotPick, toJpeg } from '../components/office/FinishShot'
import { SITE } from '../utils/websiteArticles'
import { must, useSave } from './h/CandidateSheets'

export default function WebsitePhotoV2() {
  const { id } = useParams()
  const [job, setJob] = useState(), [failed, setFailed] = useState(false) // job: undefined = loading, null = not theirs
  const [file, setFile] = useState(null), [alt, setAlt] = useState('')
  const { busy, err, run } = useSave()
  const load = useCallback(async () => {
    setFailed(false)
    try { const r = await supabase.rpc('website_photo_job', { p_article: Number(id) }); must(r); setJob(r.data) } catch (e) { console.error('[website photo]', e); setFailed(true) }
  }, [id])
  useEffect(() => { load() }, [load])
  const send = () => run(async () => {
    if (!file) throw 'Choose a photo first.' // eslint-disable-line no-throw-literal
    if (alt.trim().length < 5) throw 'Write what the photo shows.' // eslint-disable-line no-throw-literal
    const name = `a${id}-${Date.now()}.jpg`
    must(await supabase.storage.from('website-photos').upload(name, await toJpeg(file), { contentType: 'image/jpeg' }))
    must(await supabase.rpc('website_give_photo', { p_article: Number(id), p_photo: name, p_alt: alt.trim() }))
    setJob({ ...job, live: true })
  })
  return (
    <div className="ofn"><div className="mn enter" style={{ maxWidth: 640 }}>
      <header className="hd"><div><h1>Blog photo</h1><div className="d">untitledad.in</div></div></header>
      {failed && <div className="ban" role="alert"><span>Could not load. Check the internet.</span><span style={{ flex: 1 }} /><button type="button" className="btn o" onClick={load}>Try again</button></div>}
      {job === undefined && !failed && <div className="skel" style={{ height: 220 }} aria-busy="true" />}
      {job === null && <p>This photo job is not yours, or the article was removed.</p>}
      {job && <>
        <h2 style={{ fontSize: 20, lineHeight: 1.3 }}>{job.title}</h2>
        <p style={{ color: 'var(--muted)', marginTop: 6 }}>{job.summary}</p>
        {job.live
          ? <><p role="status" style={{ margin: '20px 0' }}>This blog is on the website. A new one shows in about 5 minutes.</p>
              <a className="btn y" href={`${SITE}/blog/${job.slug}`} target="_blank" rel="noreferrer"><ExternalLink size={18} strokeWidth={1.6} aria-hidden="true" />See the blog</a></>
          : <>
              <div className="lbl">Photo needed</div><p>{job.ask || 'A clear photo that matches this blog.'}</p>
              <ShotPick file={file} setFile={setFile} disabled={busy} label="Choose a photo" />
              <label className="lbl" htmlFor="wp-alt">What does the photo show?</label>
              <input id="wp-alt" className="fld" style={{ width: '100%' }} maxLength={140} value={alt} disabled={busy} placeholder="Auto with a yellow ad near Alkapuri" onChange={(e) => setAlt(e.target.value)} />
              <p className="note" style={{ margin: '10px 0' }}>Use only our own photos. A wide photo looks best. The blog goes on the website as soon as you tap the button.</p>
              {err && <div className="err" role="alert">{err}</div>}
              <button type="button" className="btn y" style={{ width: '100%' }} disabled={busy} onClick={send}><Globe size={18} strokeWidth={1.6} aria-hidden="true" />{busy ? 'Sending…' : 'Put the blog on the website'}</button>
            </>}
      </>}
      <p style={{ marginTop: 24 }}><Link className="btn o" to="/"><ArrowLeft size={18} strokeWidth={1.6} aria-hidden="true" />My work</Link></p>
    </div></div>
  )
}
