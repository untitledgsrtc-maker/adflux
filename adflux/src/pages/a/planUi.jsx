// Small parts shared by the media plan pages (design media_plan_click.html).
import { ArrowLeft, Image } from 'lucide-react'
import '../../styles/media-plan.css'
import { picSrc } from '../../utils/mediaPlan'

export const I = { size: 18, strokeWidth: 1.6, 'aria-hidden': true }
export const Hd = ({ back, label, tag, children }) => (
  <div className="mp-hd"><button type="button" className="ib" onClick={back} aria-label={label || 'Back'}><ArrowLeft {...I} /></button>{tag}<span className="sp" />{children}</div>)
export const Pic = ({ m, c, i = 0 }) => m.im[i] ? <img className={c} src={picSrc(m.im[i])} alt="" loading="lazy" /> : <span className={c}><Image {...I} /></span>
export const F = ({ id, t, children }) => <div className="f"><label className="lb" htmlFor={id}>{t}</label>{children}</div>
export const Num = ({ id, t, v, on, ...x }) => <F id={id} t={t}><input className="in" type="number" min="0" inputMode="decimal" id={id} value={v ?? ''} onChange={e => on(e.target.value)} {...x} /></F>
export const Sel = ({ id, t, v, on, list }) => <F id={id} t={t}><select className="in" id={id} value={v} onChange={e => on(e.target.value)}>{list.map(o => { const [a, b] = Array.isArray(o) ? o : [o, o]; return <option key={a} value={a}>{b}</option> })}</select></F>
export const Chips = ({ t, list, v, on }) => <>{t && <span className="lb">{t}</span>}<div className="chips" role="group" aria-label={t}>
  {list.map(([a, b]) => { const y = Array.isArray(v) ? v.includes(a) : v === a; return <button type="button" key={a} className={'chip' + (y ? ' on' : '')} aria-pressed={y} onClick={() => on(a)}>{b}</button> })}</div></>
export const MONTHS = [1, 2, 3, 4, 6, 9, 12]
