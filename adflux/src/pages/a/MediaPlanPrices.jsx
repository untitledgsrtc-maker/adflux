// Media prices for the media plan (design prices()): list and lowest price, canter charges, social media packages.
// Saves when you leave a box, like the rest of Set-up. New plans use the new price; saved plans keep theirs.
import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useMediaCat } from '../../hooks/useMediaCat'
import { MEDIA, PROFILES, inr, med, optText, plu, works } from '../../utils/mediaPlan'
import { pushToast, toastError, toastSuccess } from '../../components/v2/Toast'
import { Failed, Loading, Page } from './adminUi'
import { F, Hd, Num, Sel } from './planUi'

// Read after the price list loads (it adds media made in Set-up).
const list = () => MEDIA.filter(m => !m.led && m.t !== 'ads' && m.n !== 'Influencer')
const VAN = [['fab', 'Fabrication with prints, one time a van'], ['fuel', 'Fuel above 70 km, a km'], ['food', 'Food and stay, a day']]
const warn = t => pushToast(t, 'warning')
// Zero rows back = the database refused without an error (not the owner's login).
const write = async (table, id, x) => {
  const { data, error } = await supabase.from(table).update(x).eq('id', id).select('id')
  if (error || !data?.length) { toastError(error, 'The price did not save. Try again.'); return false }
  toastSuccess('Price saved'); return true
}

function Slab({ s, label }) {
  const [v, setV] = useState({ r: s.r, lo: s.lo }), [was, setWas] = useState(v)
  const save = async () => {
    const r = Number(v.r), lo = Number(v.lo) === was.lo && was.lo === Math.round(was.r * 0.9) ? Math.round(r * 0.9) : Number(v.lo)   // untouched lowest stays 10% below the list
    if (r === was.r && lo === was.lo) return
    if (!(r > 0) || !(lo > 0) || lo > r) { warn('Lowest must be above zero and not more than the list price'); setV(was); return }
    const n = { r, lo }
    if (await write('media_rates', s.id, { rate: r, min_rate: lo })) { setV(n); setWas(n) } else setV(was)
  }
  // Saved when the row is left, so list and lowest can be typed together.
  return <tr onBlur={e => !e.currentTarget.contains(e.relatedTarget) && save()}><td>{s.f}+</td>{[['r', 'list'], ['lo', 'lowest']].map(([k, t]) => <td key={k}><input type="number" min="0" inputMode="decimal" aria-label={`${label}, from ${s.f}, ${t}`} value={v[k]} onChange={e => setV({ ...v, [k]: e.target.value })} /></td>)}</tr>
}

const text = (q, y) => q.l.filter(z => !!z[1] === y).map(z => z[0]).join('\n')
function Pack({ q, i, save }) {
  const [v, setV] = useState({ k: q.k, r: q.r, fee: q.fee, pf: q.pf, inc: text(q, true), no: text(q, false) }), up = k => x => setV(o => ({ ...o, [k]: x }))
  const blur = () => {
    const pf = Math.round(Number(v.pf)), n = { k: v.k.trim(), r: Number(v.r), fee: Number(v.fee), pf }
    if (!n.k || !(n.r > 0) || !(n.fee >= 0 && n.fee <= 100) || !(pf >= 1 && pf <= PROFILES.length) || !works(v.inc).length) return warn(`Type a name, a price, a fee from 0 to 100, profiles from 1 to ${PROFILES.length} and at least one work`)
    const inc = works(v.inc).map(t => /^Any \d+ profiles?$/.test(t) ? `Any ${plu(pf, 'profile')}` : t)
    const nq = { ...n, l: [...inc.map(t => [t, 1]), ...works(v.no).map(t => [t, 0])] }
    const same = nq.k === q.k && nq.r === q.r && nq.fee === q.fee && pf === q.pf && text(nq, true) === text(q, true) && text(nq, false) === text(q, false)
    if (!same) { setV(o => ({ ...o, inc: inc.join('\n') })); save(nq) }
  }
  const w = (k, t, rows) => <F id={`p${i}${k}`} t={t}><textarea className="in" id={`p${i}${k}`} rows={rows} value={v[k]} onChange={e => up(k)(e.target.value)} /></F>
  return <div className="card" onBlur={e => !e.currentTarget.contains(e.relatedTarget) && blur()}><h2>Package {i + 1}</h2>
    <div className="g2"><F id={`p${i}k`} t="Name"><input className="in" id={`p${i}k`} value={v.k} onChange={e => up('k')(e.target.value)} /></F><Num id={`p${i}r`} t="Price a month (₹)" v={v.r} on={up('r')} /><Num id={`p${i}fee`} t="Fee (% of ad money)" v={v.fee} on={up('fee')} /><Num id={`p${i}pf`} t="How many profiles" v={v.pf} on={up('pf')} /></div>
    <div className="nt">Lowest price {inr(Math.round((Number(v.r) || 0) * 0.9))}, 10% below.</div>
    {w('inc', 'Included, one work on each line', 7)}{w('no', 'Not included, shown in grey', 2)}</div>
}

export default function MediaPlanPrices() {
  const nav = useNavigate(), { cat, error, reload } = useMediaCat(), [n, setN] = useState(list()[0].n), [x, setX] = useState({}), now = useRef({}), line = useRef(Promise.resolve())
  useEffect(() => { if (cat) { now.current = cat.x; setX(cat.x) } }, [cat])
  const m = med(n), plan = x[n]
  // Boxes keep what was typed when a save fails, so nothing has to be typed again.
  // One save at a time, each from the newest saved plan, so two quick edits cannot undo each other.
  const put = change => { line.current = line.current.then(async () => {
    const np = change(now.current[n])
    if (await write('media_types', cat.id[n], { plan: np })) { now.current = { ...now.current, [n]: np }; setX(now.current) }
  }).catch(e => toastError(e, 'The price did not save. Try again.')) }
  const extra = (k, t) => <F key={n + k} id={`x-${k}`} t={t}><input className="in" type="number" min="0" inputMode="decimal" id={`x-${k}`} defaultValue={plan[k]} onBlur={e => {
    const v = Number(e.target.value)
    if (e.target.value === '' || !(v >= 0)) { e.target.value = plan[k]; return warn('Type a number') }
    if (v !== plan[k]) put(o => ({ ...o, [k]: v }))
  }} /></F>
  return <Page title="Media prices" sub="Only you see the lowest price"><div className="mpl">
    <Hd back={() => nav('/a/more')} label="Back to More" />
    {error ? <Failed retry={reload} /> : !cat || !plan ? <Loading /> : <>
      <Sel id="plm" t="Media" v={n} on={setN} list={list().filter(z => cat.x[z.n]).map(z => z.n)} />
      <div className="nt">{m.t === 'pkg' ? 'New plans use these from now. Plans already made keep the old package and price.' : 'Lowest is 10% below the list price. Auto sticker follows your sheet.'}</div>
      {m.van && <div className="card"><h2>Canter, other charges</h2><div className="g2">{VAN.map(([k, t]) => extra(k, t))}</div></div>}
      {'each' in plan && <div className="card"><h2>{n}, other charges</h2><div className="g2">{extra('each', 'Printing, one time each')}</div></div>}
      {m.t === 'pkg' ? plan.packages.map((q, i) => <Pack key={i} q={q} i={i} save={nq => put(o => ({ ...o, packages: o.packages.map((z, k) => k === i ? nq : z) }))} />)
        : Object.entries(cat.opt[n]).map(([o, a]) => <div className="card" key={n + o}><h2>{[n, optText(m, o)].filter(Boolean).join(' · ')}</h2><table className="sl"><thead><tr><th>From</th><th>List</th><th>Lowest</th></tr></thead><tbody>{a.map(s => <Slab key={s.id} s={s} label={o || n} />)}</tbody></table></div>)}
    </>}
  </div></Page>
}
