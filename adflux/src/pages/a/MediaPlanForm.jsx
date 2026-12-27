// One line of a media plan: what the client gets, cities, package or budget (design media_plan_click.html form()).
import { useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { CITIES, PROFILES, amount, cityName, cits, feeOf, included, inr, lowText, med, multi, oneTime, optText, pkg, plu, price, problem, qsum, reachText, reprice, steps, vanText } from '../../utils/mediaPlan'
import { pushToast } from '../../components/v2/Toast'
import { Chips, F, Hd, I, MONTHS, Num, Pic, Sel } from './planUi'

const warn = t => pushToast(t, 'warning')
const word = (m) => plu(2, m.u).slice(2)   // "autos", "vans"

function Cities({ l, m, up }) {
  const [open, setOpen] = useState(false), [txt, setTxt] = useState(''), a = cits(l)
  const put = cs => { const n = { ...l, cs, city: cs[0].c }; if (!m.rte) n.q = qsum(n); up(n, !m.rte) }
  const flip = c => { if (!a.some(z => z.c === c)) return put([...a, { c, q: a[0].q }]); if (a.length < 2) return warn('Keep at least one city'); put(a.filter(z => z.c !== c)) }
  const add = () => { const t = cityName(txt); if (!t) return warn('Type the city name'); setTxt(''); if (a.some(z => z.c === t)) return warn(`${t} is already added`); flip(t) }
  return <>
    <table className="sl"><thead><tr><th>City</th><th>{m.rte ? '' : `How many ${word(m)}`}</th></tr></thead><tbody>
      {a.map((z, i) => <tr key={z.c}><td>{z.c}</td><td><span className="cq">{!m.rte && <input type="number" min="0" inputMode="numeric" aria-label={`${z.c}, how many`} value={z.q} onChange={e => put(a.map((y, k) => k === i ? { ...y, q: e.target.value } : y))} />}
        {a.length > 1 && <button type="button" className="xb" aria-label={`Remove ${z.c}`} onClick={() => flip(z.c)}><X {...I} /></button>}</span></td></tr>)}
      {a.length > 1 && !m.rte && <tr><td><b>Total, {a.length} cities</b></td><td><b className="num">{Number(l.q).toLocaleString('en-IN')}</b></td></tr>}
    </tbody></table>
    {!open ? <div className="chips"><button type="button" className="btn o sm" onClick={() => setOpen(true)}><Plus {...I} />Add city</button></div> : <>
      <Chips t="Tap all the cities you need" list={CITIES.map(c => [c, c])} v={a.map(z => z.c)} on={flip} />
      <div className="add-c"><input className="in" value={txt} placeholder="Type any other city or town" aria-label="Type any other city or town" onChange={e => setTxt(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} /><button type="button" className="btn o" onClick={add}>Add</button></div>
      <div className="chips"><button type="button" className="btn o sm" onClick={() => setOpen(false)}><Check {...I} />Done</button></div></>}
  </>
}

const PkBody = ({ q }) => <><span className="tag">{q.k}</span><span className="px num">{inr(q.r)}</span><ul>
  {q.l.map(([t, y], i) => <li key={i} className={y ? '' : 'no'}>{y ? <Check {...I} /> : <X {...I} />}{t}</li>)}<li><Check {...I} />Agency fee {q.fee}% of ad money</li></ul></>

function Package({ l, set }) {
  const hand = Number(l.pk) === 2, k = pkg(l), free = hand || l.cu
  const pick = i => {
    if (i === l.pk && !l.cu) return
    const n = { ...l, cu: false, pk: i, work: l.cu ? '' : l.work || '' }
    set(i === 2 ? { ...n, r: '', fee: 15 } : { ...n, r: l.ps[i].r, pf: l.pf.slice(0, l.ps[i].pf) })
  }
  const edit = i => {
    const q = l.ps[i]
    if (l.cu) return set({ ...l, cu: false, work: '', r: q.r, pf: l.pf.slice(0, q.pf) })
    set({ ...l, pk: i, cu: true, r: q.r, k: q.k, work: included(q), fee: q.fee, pf: l.pf.slice(0, q.pf) })
  }
  const prof = f => {
    if (l.pf.includes(f)) return set({ ...l, pf: l.pf.filter(z => z !== f) })
    if (l.pf.length >= k.pf) return warn(`${k.k} has ${plu(k.pf, 'profile')}. Remove one first.`)
    set({ ...l, pf: [...l.pf, f] })
  }
  const up = key => v => set({ ...l, [key]: v }), ads = Number(l.ads) || 0
  return <div className="card"><h2>Package a month</h2>
    <div className="pk">
      {l.ps.map((q, i) => { const on = i === l.pk, cu = on && l.cu; return l.cu && !on ? null : (
        <div className={'mpc' + (cu ? ' full' : '')} key={i}><button type="button" className={'pb' + (on ? ' on' : '')} aria-pressed={on} onClick={() => !cu && pick(i)}>
          {on ? <PkBody q={cu ? k : q} /> : <><span className="tag">{q.k}</span><span className="px num">{inr(q.r)}</span><span className="mu">{(q.l[1] || q.l[0] || [''])[0]} · {plu(q.pf, 'profile')}</span></>}</button>
          <button type="button" className="pe" aria-label={`${cu ? 'Put back' : 'Edit'} ${q.k}`} onClick={() => edit(i)}>{cu ? <X {...I} /> : <Pencil {...I} />}{cu ? 'Put back' : 'Edit'}</button></div>) })}
      {!l.cu && <button type="button" className={'pb full' + (hand ? ' on' : '')} aria-pressed={hand} onClick={() => pick(2)}><b className="hd1"><Pencil {...I} />Type by hand</b><span className="mu">Your own work, price and fee.</span></button>}
    </div>
    {l.cu && <><div className="nt">Edit for this plan only. The package for other plans stays the same.</div><F id="e-k" t="Package name"><input className="in" id="e-k" value={l.k} onChange={e => up('k')(e.target.value)} /></F></>}
    {free && <><div className="g2"><Num id="e-r" t="Price a month (₹)" v={l.r} on={up('r')} /><Num id="e-fee" t="Fee (% of ad money)" v={l.fee} on={up('fee')} /></div>
      <F id="e-work" t="What we will do, one work on each line"><textarea className="in" id="e-work" rows="5" value={l.work || ''} placeholder={'20 posts\n5 reels\nMonthly report'} onChange={e => up('work')(e.target.value)} /></F></>}
    <Chips t={`${free ? 'Profiles' : `Profiles: pick ${k.pf}`} (${l.pf.length} picked)`} list={PROFILES.map(f => [f, f])} v={l.pf} on={prof} />
    <div className="g2"><Num id="e-ads" t="Ad money a month (₹)" v={l.ads} on={up('ads')} /><Sel id="e-mo" t="Months" v={l.mo} on={v => up('mo')(+v)} list={MONTHS} /></div>
    <Chips t="Who pays the ad money" list={[['client', 'Client pays Meta direct'], ['us', 'We pay, add to plan']]} v={l.pay} on={up('pay')} />
    {ads > 0 && <div className="nt">Agency fee {k.fee}% of {inr(ads)} = {inr(feeOf(l))} a month{l.pay === 'us' ? `, and ${inr(ads)} ad money is in the plan` : ''}.</div>}
  </div>
}

export default function MediaPlanForm({ ed, cat, back, onSave, onRemove }) {
  const [l, set] = useState(ed.l), m = med(l.m), T = m.t
  // A rate typed by hand stays until the size, city or package changes the price again (design rule).
  const [typed, setTyped] = useState(() => { const p = price(ed.l, cat); return ed.i !== null && (!p || Number(ed.l.r) !== p.r) })
  const up = (n, money) => set(money && !typed ? reprice(n, cat) : n)
  const isNew = ed.i === null, total = inr(amount(l)), low = lowText(l, cat), one = oneTime(l)
  const opts = Object.keys(cat.opt[l.m] || {}).filter(Boolean), slabs = cat.opt[l.m]?.[l.o || ''] || [], now = price(l, cat)
  const save = () => { const t = problem(l); if (t) return warn(t); onSave(l) }
  const note = <>{vanText(l) && <div className="nt">{vanText(l)}</div>}{low && (Number(l.r) > 0 || low !== 'No list price') && <div className="nt a">{low === 'No list price' ? 'This price is not in your list.' : `${low}.`}</div>}</>
  const info = [['Reach', [reachText(l)]], ['Report you give', [m.rep]], ['Steps', steps(l)], ['Why it works', m.b || []], ['Note', [m.w]]].map(([t, a]) => [t, a.filter(Boolean)]).filter(z => z[1].length)
  const leds = [...new Set([l.city, ...Object.keys(cat.led)])]
  const led = c => { const z = cat.led[c]; setTyped(false); set(reprice({ ...l, city: c, q: z?.s || l.q, imp: z?.imp || 0 }, cat)) }

  return <>
    <Hd back={back} label={isNew ? 'Back to add media' : 'Back to the plan'} />
    <div className="two"><div>
      {T === 'pkg' ? <><Package l={l} set={set} />{note}</> : T === 'ads'
        ? <div className="card"><h2>Budget and fee</h2><div className="g2"><Num id="e-ads" t="Ad money a month (₹)" v={l.ads} on={v => set({ ...l, ads: v })} /><Num id="e-r" t="Our fee (% of ad money)" v={l.r} on={v => set({ ...l, r: v })} /><Sel id="e-mo" t="Months" v={l.mo} on={v => set({ ...l, mo: +v })} list={MONTHS} /></div>
          <Chips t="Who pays the ad money" list={[['client', 'Client pays Google direct'], ['us', 'We pay, add to plan']]} v={l.pay} on={v => set({ ...l, pay: v })} />{note}</div>
        : <div className="card"><h2>What the client gets</h2>
          {opts.length === 1 ? <div className="kv"><span>{m.van ? 'Vehicle' : 'Size'}</span><b>{optText(m, opts[0])}</b></div>
            : opts.length ? <Chips t="Size" list={opts.map(o => [o, optText(m, o)])} v={l.o} on={o => { setTyped(false); set(reprice({ ...l, o }, cat)) }} />
              : !m.led && !m.o0 && <F id="e-o" t={m.ol || 'Size / detail'}><input className="in" id="e-o" value={l.o} placeholder={m.ol ? 'Type the name' : 'Type size or detail'} onChange={e => set({ ...l, o: e.target.value })} /></F>}
          {multi(m) && <Cities l={l} m={m} up={up} />}
          <div className="g2">
            {!multi(m) && (m.led ? <Sel id="e-city" t="City" v={l.city} on={led} list={leds} /> : <F id="e-city" t="City"><input className="in" id="e-city" value={l.city} onChange={e => set({ ...l, city: e.target.value })} /></F>)}
            {(!multi(m) || m.rte) && <Num id="e-q" t={`How many ${word(m)}`} v={l.q} on={v => up({ ...l, q: v }, true)} />}
            {T === 'month' && <Sel id="e-mo" t="Months" v={l.mo} on={v => set({ ...l, mo: +v })} list={MONTHS} />}
            {T === 'day' && <Num id="e-days" t="Days" v={l.days} on={v => set({ ...l, days: v })} />}
            <Num id="e-r" t={`Rate (₹) ${{ month: 'each a month', day: 'each a day', once: 'each, one time' }[T]}`} v={l.r} on={v => { setTyped(true); set({ ...l, r: v }) }} />
          </div>
          {slabs.length > 1 && <details className="dt0"><summary>See rates for more quantity</summary><table className="sl"><thead><tr><th>Quantity</th><th>List price</th></tr></thead><tbody>
            {slabs.map((s, i) => <tr key={s.f} className={s === now ? 'on' : ''}><td>{s.f}{slabs[i + 1] ? ` to ${slabs[i + 1].f - 1}` : ' and more'}</td><td>{inr(s.r)}</td></tr>)}</tbody></table></details>}
          {m.van && <><Num id="e-km" t={`Extra km a day, above 70 (${inr(l.x.fuel)} a km)`} v={l.km} on={v => set({ ...l, km: v })} /><Chips list={[[true, `Food and stay, ${inr(l.x.food)} a day`]]} v={!!l.food} on={() => set({ ...l, food: !l.food })} /></>}
          {note}</div>}
    </div><div className="side">
      <div className="card">{m.im.length > 0 && <div className={'shots' + (m.im[1] ? ' duo' : '')}>{m.im.map((k, i) => <Pic key={k} m={m} i={i} />)}</div>}
        <div className="kv t dk top0"><span>Line total</span><b className="num">{total}</b></div>
        {one > 0 && <div className="mu">Includes one-time {m.van ? 'fabrication with prints' : 'printing'} {inr(one)}</div>}
        <button type="button" className="btn y w dk" onClick={save}>{isNew ? 'Add to plan' : 'Save'}</button>
        {!isNew && <button type="button" className="btn r w" onClick={onRemove}><Trash2 {...I} />Remove</button>}</div>
      <div className="card"><details className="ab"><summary>About {m.n}</summary>{m.s && <p>{m.s}</p>}{info.map(([t, a]) => <div key={t}><h4>{t}</h4><ul>{a.map(z => <li key={z}>{z}</li>)}</ul></div>)}</details></div>
    </div></div>
    <div className="bar"><span className="am"><small>Line total</small>{total}</span><button type="button" className="btn y" onClick={save}>{isNew ? 'Add to plan' : 'Save'}</button></div>
  </>
}
