// Admin Website: enquiries and articles of untitledad.in, in the same Supabase project.
// Who may do what is decided by the database: website_is_admin() (supabase_phase968_website_admin.sql).
import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Check, ExternalLink, Pencil, Phone, Plus, RotateCcw } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { toastSuccess } from '../../components/v2/Toast'
import { must, useSave } from '../h/CandidateSheets'
import { LIMITS, PHOTOS, SERVICES, SITE, blocks, inline, readArticle, slugOf } from '../../utils/websiteArticles'
import { Failed, Hero, Loading, Page, Tabs } from './adminUi'

const NEW = { title: '', summary: '', body: '', author: 'Untitled Advertising', photo: '', service: '', published_at: null }
const SHOWN = 200 // shortcut: newest 200 enquiries (open ones first), add a "Show older" button when there are more
const day = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })

// Unsaved words stay on this device, so a closed tab or another menu item does not lose them.
const KEEP = 'website_article_unsaved'
const kept = () => { try { return JSON.parse(localStorage.getItem(KEEP)) } catch { return null } }
const keep = (a) => { try { a ? localStorage.setItem(KEEP, JSON.stringify(a)) : localStorage.removeItem(KEEP) } catch { /* storage blocked: the text is only on the page */ } }

async function loadAll() {
  const [q, a] = await Promise.all([
    supabase.from('website_enquiries').select('id, created_at, name, phone, service, city, message, page, done').order('done').order('created_at', { ascending: false }).limit(SHOWN),
    supabase.from('website_articles').select('*').order('updated_at', { ascending: false }),
  ])
  must(q); must(a)
  return { enquiries: q.data, articles: a.data }
}

export default function AdminWebsiteV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = t === 'articles' ? 'articles' : 'enquiries'
  const [d, setD] = useState(null), [error, setError] = useState(false)
  const [open, setOpen] = useState(kept) // the article being written
  const load = useCallback(async () => { try { setD(await loadAll()); setError(false) } catch (e) { console.error('[admin website]', e); setError(true) } }, [])
  useEffect(() => { load() }, [load])
  const waiting = d?.enquiries.filter(q => !q.done).length || 0, live = d?.articles.filter(a => a.published_at).length || 0
  if (!d) return <Page title="Website" sub="Enquiries and articles of untitledad.in">{error ? <Failed retry={load} /> : <Loading />}</Page>
  if (tab === 'articles' && open) return <Editor first={open} onClose={() => { keep(null); setOpen(null); load() }} />
  return (
    <Page title="Website" sub="Enquiries and articles of untitledad.in">
      {error && <Failed retry={load} />}
      <Hero eb="Website enquiries" title={waiting ? `${waiting} waiting for a call` : 'Every enquiry is done'} text={`${live} ${live === 1 ? 'article is' : 'articles are'} on the website.`} n={waiting} unit="new" />
      <Tabs value={tab} onPick={v => nav('/a/website/' + v)} items={[['enquiries', 'Enquiries', waiting || null], ['articles', 'Articles', d.articles.length || null]]} />
      {tab === 'enquiries' ? <Enquiries list={d.enquiries} onDone={load} /> : <>
        <div className="acts-top"><button type="button" className="btn y" onClick={() => setOpen(NEW)}><Plus size={16} strokeWidth={1.6} />Write an article</button></div>
        <div className="lst web">{!d.articles.length && <p className="emp">No articles yet.</p>}{d.articles.map((a, i) => (
          <div className="row" key={a.id} style={{ '--i': Math.min(i, 8) }}>
            <div className="tx"><b>{a.title}</b><span>Changed {day(a.updated_at)}</span></div>
            <State live={a.published_at} photo={a.photo} />
            <button type="button" className="btn o sm" aria-label={`Open ${a.title}`} onClick={() => setOpen(a)}><Pencil size={16} strokeWidth={1.6} />Open</button>
          </div>))}</div>
      </>}
    </Page>
  )
}

const State = ({ live, photo }) => <span className={'tag ' + (live ? 't-green' : 't-amber')}>{live ? 'On the website' : photo ? 'Draft' : 'Needs a photo'}</span>

function Enquiries({ list, onDone }) {
  const { busy, err, run } = useSave()
  const mark = (q) => run(async () => { must(await supabase.from('website_enquiries').update({ done: !q.done }).eq('id', q.id)); await onDone() })
  return <>
    {err && <p className="err" role="alert">{err}</p>}
    <div className="lst web">{!list.length && <p className="emp">No enquiries yet. They come from the form on the website.</p>}{list.map((q, i) => (
      <div className="row" key={q.id} style={{ '--i': Math.min(i, 8) }}>
        <div className="tx"><b>{q.name}</b><span>{[day(q.created_at), q.service, q.city, q.page && `from ${q.page}`].filter(Boolean).join(' · ')}</span>{q.message && <p>{q.message}</p>}</div>
        {q.done && <span className="tag t-green">Done</span>}
        <a className="btn o sm" href={`tel:${q.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} strokeWidth={1.6} />{q.phone}</a>
        <button type="button" className="btn o sm" disabled={busy} onClick={() => mark(q)}>{q.done ? <RotateCcw size={16} strokeWidth={1.6} /> : <Check size={16} strokeWidth={1.6} />}{q.done ? 'Not done' : 'Mark done'}</button>
      </div>))}</div>
  </>
}

function Editor({ first, onClose }) {
  const [a, setA] = useState(first), [changed, setChanged] = useState(() => !!kept())
  const { busy, err, run } = useSave(), live = !!a.published_at
  const set = (k) => (e) => { const n = { ...a, [k]: e.target.value }; setA(n); setChanged(true); keep(n) }
  const back = async () => { if (!changed || await confirmDialog({ title: 'Leave without saving?', message: 'The words you changed will be lost.', confirmLabel: 'Leave' })) onClose() }
  const save = (publish) => run(async () => {
    const { row, error } = readArticle(a, publish)
    if (error) throw error
    const now = new Date().toISOString(), data = { ...row, updated_at: now, published_at: publish ? a.published_at || now : null }
    // The address is made once, from the first title, so a shared link never breaks. updated_at: never write over a change made on another device.
    const q = a.id ? supabase.from('website_articles').update(data).eq('id', a.id).eq('updated_at', a.updated_at) : supabase.from('website_articles').insert({ ...data, slug: slugOf(row.title) })
    const r = await q.select()
    if (r.error?.code === '23505') throw 'Another article already has this title. Change it a little.' // eslint-disable-line no-throw-literal
    must(r)
    if (!r.data.length) throw 'This article was changed on another device. Copy your words, go back and open it again.' // eslint-disable-line no-throw-literal
    setA(r.data[0]); setChanged(false); keep(null)
    toastSuccess(publish ? 'Saved. The website shows it in about 5 minutes.' : live ? 'Taken down. The website hides it in about 5 minutes.' : 'Draft saved. Visitors cannot see it.')
  })
  const text = (k, label, rows) => <><label className="lbl" htmlFor={'wa-' + k}>{label}</label>{rows
    ? <textarea id={'wa-' + k} className="fld ta" rows={rows} maxLength={LIMITS[k]} value={a[k]} onChange={set(k)} />
    : <input id={'wa-' + k} className="fld" maxLength={LIMITS[k]} value={a[k]} onChange={set(k)} />}</>
  const pick = (k, label, none, list) => <div><label className="lbl" htmlFor={'wa-' + k}>{label}</label><select id={'wa-' + k} className="fld" value={a[k]} onChange={set(k)}>
    <option value="">{none}</option>{a[k] && !list.some(([v]) => v === a[k]) && <option value={a[k]}>{/\.jpg$/.test(a[k]) ? 'Photo added by the team' : a[k]}</option>}{list.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
  return (
    <Page title={a.id ? 'Article' : 'New article'} sub="Website" action={<button type="button" className="btn o" disabled={busy} onClick={back}><ArrowLeft size={16} strokeWidth={1.6} />All articles</button>}>
      <div className="web-ed">
        <div className="box">
          <div className="web-top"><State live={live} photo={a.photo} />{changed && <span className="note">Not saved yet</span>}{live && <a className="lnk" href={`${SITE}/blog/${a.slug}`} target="_blank" rel="noreferrer">See it on the website <ExternalLink size={14} strokeWidth={1.6} /></a>}</div>
          {text('title', 'Title')}
          {text('summary', 'Short answer, shown first and in Google', 3)}
          {text('body', 'Article', 16)}
          <p className="note">## Heading, - list, **bold**, [words](/auto) for a link. An empty line starts a new paragraph.</p>
          <div className="web-two">{pick('photo', 'Photo', 'No photo', PHOTOS)}{pick('service', 'About which service', 'None', SERVICES)}</div>
          {text('author', 'Written by')}
          <p className="err" role="alert">{err}</p>
          <div className="web-btns">
            <button type="button" className={'btn ' + (live ? 'y' : 'o')} disabled={busy} onClick={() => save(live)}>{busy ? 'Saving…' : live ? 'Save changes' : 'Save draft'}</button>
            {live ? <button type="button" className="btn r" disabled={busy} onClick={() => save(false)}>Take down</button> : <button type="button" className="btn y" disabled={busy} onClick={() => save(true)}>Publish</button>}
          </div>
        </div>
        <div className="box web-pre"><h3>Preview<span>words only</span></h3><h1>{a.title || 'Title'}</h1><p><b>{a.summary}</b></p><Body text={a.body} /></div>
      </div>
    </Page>
  )
}

const Line = ({ text }) => inline(text).map((p, i) => p.bold ? <b key={i}>{p.bold}</b> : p.href ? <a key={i} href={p.href[0] === '/' ? SITE + p.href : p.href} target="_blank" rel="noreferrer">{p.words}</a> : p.text)
const Body = ({ text }) => blocks(text).map((b, i) => b.type === 'ul' ? <ul key={i}>{b.items.map((t, j) => <li key={j}><Line text={t} /></li>)}</ul> : b.type === 'h2' ? <h2 key={i}><Line text={b.text} /></h2> : <p key={i}><Line text={b.text} /></p>)
