// Building blocks of the new admin pages (design helpers hd / hero / tiles / tabs / tbl / box / kv / gh). Look: hr-new.css + admin-new.css.
import { useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bot, Plus, RotateCw } from 'lucide-react'
import HrFrame from '../../components/hr/HrFrame'
import GlobalSearchBar from '../../components/v2/GlobalSearchBar'
import { istTodayISO } from '../../utils/istDate'
import { rs } from '../../utils/adminApprovals'
import '../../styles/admin-new.css'

export { rs }
export const waitText = (ts) => {
  const h = Math.max(0, Math.floor((Date.now() - Date.parse(ts)) / 3600000)), d = Math.floor(h / 24)
  return !d ? (h ? `${h} hour${h === 1 ? '' : 's'}` : 'under an hour') : `${d} day${d === 1 ? '' : 's'}`
}

// "today" instead of "23 Dec – 23 Dec, 2026"
export const periodText = (p) => {
  const t = istTodayISO(), next = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10)
  if (p.endIso !== next(p.startIso)) return p.label
  return p.startIso === t ? 'today' : p.endIso === t ? 'yesterday' : new Date(p.startIso + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

// Computer only (design a_top); a phone has the same three on Me. Ask AI is the shell's own popup, opened by its Ctrl K key.
function TopTools() {
  const nav = useNavigate()
  return <div className="a-tools">
    <GlobalSearchBar />
    <button type="button" className="btn o" title="Ctrl K" onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true }))}><Bot size={16} strokeWidth={1.6} />Ask AI</button>
    <button type="button" className="btn y" onClick={() => nav('/quotes/new')}><Plus size={16} strokeWidth={1.6} />New quote</button>
  </div>
}
export function Page({ title, sub, action, children }) {
  return <HrFrame title={title} sub={sub} eye="Admin" meTo="/a/more" action={<TopTools />}><div className="adm">{action && <div className="acts-top">{action}</div>}{children}</div></HrFrame>
}
// A working tool from the old app shown under a new page. Outside .hrn so its own look stays as it is.
export const Old = ({ children }) => <div className="adm-old">{children}</div>
export const Loading = () => <div role="status" aria-label="Loading"><div className="skel" style={{ height: 150, marginBottom: 20 }} /><div className="skel" style={{ height: 300 }} /></div>
export const Failed = ({ retry }) => <div className="ban bad" role="alert"><span>Could not load. Check the internet and try again.</span><button type="button" className="btn o sm" onClick={retry}><RotateCw size={16} strokeWidth={1.6} />Try again</button></div>

export function Hero({ eb, face, title, text, n, unit, bad, children }) {
  return (
    <section className={'hero ' + (bad ? 'loss' : 'mgmt') + (title ? '' : ' solo')}>
      <span className="eb"><span className="ld" />{eb}</span>
      {title
        ? <div className="hr1"><div className="tx"><b className="ht">{face}{title}</b><span className="hc">{text}</span></div><span className="hn num">{n}{unit && <small> {unit}</small>}</span></div>
        : <><b className="hn num">{n}{unit && <small> {unit}</small>}</b><span className="hc">{text}</span></>}
      {children && <div className="acts">{children}</div>}
    </section>
  )
}
// each: [label, value, colour, Icon, small text, percent, onClick]
export const Tiles = ({ items }) => (
  <div className="st2 st4">
    {items.map(([l, v, col, Icon, s, pc, go], i) => {
      const Tag = go ? 'button' : 'div'
      return <Tag key={l} type={go ? 'button' : undefined} className="sti" onClick={go} style={{ '--i': i, '--tc': `var(--${col})`, '--tt': `var(--${col}-t)` }}>
        <span className="it"><Icon /></span>
        <div><small>{l}</small><b className="num">{v}</b>{s && <small className="s">{s}</small>}{pc != null && <div className="pg"><i style={{ width: Math.min(100, Math.max(0, pc)) + '%' }} /></div>}</div>
      </Tag>
    })}
  </div>
)
export function Tabs({ items, value, onPick }) {
  const bar = useRef(null)
  // On a phone the row scrolls sideways: bring the open tab into view without moving the page.
  useEffect(() => {
    const b = bar.current?.querySelector('.on')
    if (b) for (const el of [bar.current, bar.current.parentElement]) el.scrollLeft += b.getBoundingClientRect().left - el.getBoundingClientRect().left - 40
  }, [value, items.map(x => x[2]).join()]) // counts arrive later and widen the row
  return <div className="tbar"><div className="tabs" ref={bar}>{items.map(([v, l, n]) => <button key={v} type="button" className={value === v ? 'on' : ''} aria-pressed={value === v} onClick={() => onPick(v)}>{l}{n ? <span className="num">{n}</span> : null}</button>)}</div></div>
}
export const ChipRow = ({ items, value, onPick, label }) => (
  <div className="fc" role="group" aria-label={label}>{items.map(x => { const [v, l, n] = Array.isArray(x) ? x : [x, x]; return <button key={v} type="button" className={'chip' + (value === v ? ' on' : '')} aria-pressed={value === v} onClick={() => onPick(v)}>{l}{n != null && <span className="num">{n}</span>}</button> })}</div>
)
export const Gh = ({ title, n, note, children }) => <div className="gh"><h2>{title}</h2>{n != null && n !== '' && <span className="c num">{n}</span>}<span className="sp" />{note && <span className="gd" style={{ fontSize: 12, color: 'var(--muted)' }}>{note}</span>}{children}</div>
export const Box = ({ title, side, children }) => <div className="box"><h3>{title}{side != null && side !== '' && <span>{side}</span>}</h3>{children}</div>
export const Ring = ({ pct, label }) => <span className="ld-ring" style={{ '--p': pct }} role="img" aria-label={`${label} ${pct} percent`}><b className="num">{pct}%</b></span>
export const Kv = ({ rows }) => rows.map(([l, v], i) => <div key={i} className="kv"><span>{l}</span><b className="num">{v}</b></div>)
export const Bar = ({ label, value, pct, colour = 'var(--green)' }) => <div className="pt"><div>{label}<b className="num">{value}</b></div><i><em style={{ width: Math.min(100, Math.max(0, pct || 0)) + '%', background: colour }} /></i></div>
// head: '>Amount' = right aligned. rows: { key, cells, onClick, tot }
export function Table({ head, rows, empty = 'Nothing here yet.' }) {
  if (!rows.length) return <div className="lst"><p className="emp">{empty}</p></div>
  const right = head.map(h => h[0] === '>')
  return (
    <div className="lst tw"><table>
      <thead><tr>{head.map((h, i) => <th key={i} className={right[i] ? 'r' : ''}>{h.replace('>', '')}</th>)}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.key} className={r.tot ? 'tot' : ''} {...(r.onClick ? { role: 'button', tabIndex: 0, onClick: r.onClick, onKeyDown: e => { if (e.key === 'Enter' && e.target === e.currentTarget) r.onClick() } } : {})}>{r.cells.map((c, j) => <td key={j} className={right[j] ? 'r num' : ''}>{c}</td>)}</tr>)}</tbody>
    </table></div>
  )
}
