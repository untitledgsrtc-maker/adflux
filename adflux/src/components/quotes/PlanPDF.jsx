// Media plan PDF, new design (_design_reference/media_plan_click.html, final 28 Dec 2026). Used for quotes whose lines
// carry `plan` (made on /a/media-plan): the same pages on the screen, in Download and in WhatsApp.
// Older Other Media quotes keep MediaPlanPDF.jsx. The money comes from the saved quote, never worked out again here.
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { formatCurrency, formatDate } from '../../utils/formatters'
import { rupeesToWords } from '../../utils/numberToWords'
import { med, planOf, pkg, cits, cityText, reach, reachText, amount, qtyText, rateText, subText, extraText, optText, steps, span, monthAt, packPages, inr } from '../../utils/mediaPlan'
import '../../styles/plan-pdf.css'

const INNER = 794 - 34 - 44   // room for blocks on one page
const num = n => Math.round(n).toLocaleString('en-IN')
const short = n => n >= 1e7 ? `${+(n / 1e7).toFixed(2)} crore` : n >= 1e5 ? `${+(n / 1e5).toFixed(2)} lakh` : num(n)
const Pic = ({ m, i = 0 }) => m.im[i] ? <img src={`/media/${m.im[i]}.jpg`} alt="" /> : <span className="ph" />

function blocks(quote, rows, company) {
  const p = planOf(quote, rows), L = p.lines, N = Math.min(12, Math.max(p.mo, ...L.map(l => Number(l.mo) || 1)))
  const digital = l => ['pkg', 'ads'].includes(med(l.m).t), grid = { '--m': `${Math.max(70, N * 24)}px` }
  const sub = Number(quote.subtotal) || 0, gst = Number(quote.gst_amount) || 0, total = Number(quote.total_amount) || 0, re = L.reduce((s, l) => s + reach(l), 0)
  const half = gst % 2 ? `₹${(gst / 2).toLocaleString('en-IN', { minimumFractionDigits: 2 })}` : formatCurrency(gst / 2)   // odd GST: paise shown, so the two halves add up
  const top = title => (
    <div className="top"><div><h3>{title}</h3><div className="mut">{company.name}<br />{[company.address_line, company.city, company.state, company.pincode].filter(Boolean).join(', ')}<br />{[`GSTIN ${company.gstin}`, company.phone, company.email].filter(Boolean).join(' · ')}</div></div>
      <div className="r"><b>{quote.quote_number || 'Draft'}</b><br /><span className="mut">{formatDate(quote.proposal_date || quote.created_at || new Date().toISOString())}<br />Prepared for {[p.cl || '-', p.place].filter(Boolean).join(', ')}</span></div></div>)
  const out = [
    { el: top('MEDIA PLAN') },
    { el: <div className="sm">{[['Campaign', span(p.st, p.mo, true)], ['Media', new Set(L.map(l => l.m)).size], ['Cities', new Set(L.filter(l => !digital(l)).flatMap(l => cits(l).map(z => z.c))).size || '-'],
      ['Reach a day (approx)', re ? short(re) : '-'], [p.gst ? 'Total with GST' : 'Total', formatCurrency(total)]].map(([a, b]) => <div key={a}><span>{a}</span><b>{b}</b></div>)}</div> },
    { head: true, el: <div className="pr h" style={grid}><span>Photo</span><span>Media</span><span>Place</span><span className="q">Quantity</span><span className="q">Rate</span>
      <span className="mh">{Array.from({ length: N }, (_, i) => <span key={i}>{monthAt(p.st, i).m}</span>)}</span><span className="q">Reach a day</span><span className="q">Amount</span></div> },
  ]
  for (const g of new Set(L.map(l => med(l.m).g))) L.filter(l => med(l.m).g === g).forEach((l, i) => {
    const m = med(l.m), r = reach(l), on = ['month', 'pkg', 'ads'].includes(m.t) ? Number(l.mo) : 1, ex = extraText(l)
    out.push({ row: true, el: <>{!i && <div className="gp">{g}</div>}<div className="pr" style={grid}><Pic m={m} />
      <div><b>{l.m}</b><small>{digital(l) ? subText(l) : optText(m, l.o) || m.s}</small>{ex && <small>{ex}</small>}</div>
      <span>{digital(l) ? 'Online' : cityText(l)}</span><span className="q">{qtyText(l)}</span><span className="q">{rateText(l)}</span>
      <div className="ms">{Array.from({ length: N }, (_, k) => <i key={k} className={k < on ? 'on' : ''} />)}</div>
      <span className="q">{r ? num(r) : m.rcT || '-'}</span><b className="q">{inr(amount(l))}</b></div></> })
  })
  const bank = [company.bank_name, company.bank_acc_name, company.bank_acc_number && `A/C ${company.bank_acc_number}`, company.bank_ifsc && `IFSC ${company.bank_ifsc}`, company.upi_id && `UPI ${company.upi_id}`].filter(Boolean)
  out.push({ el: <div className="end"><div>
    <p><b>In words:</b> {rupeesToWords(Math.round(total))}</p>
    <p className="mut">Reach is approximate and people can see more than one media.</p>
    <p className="mut"><b>Terms:</b> 50% advance to start booking, design and production; 50% before the campaign ends.</p>
    {p.gst && bank.length > 0 && <p className="mut"><b>Bank:</b> {bank.join(' · ')}</p>}</div>
  <div className="tt"><div><span>Subtotal</span><b>{formatCurrency(sub)}</b></div>
    {p.gst && <><div><span>CGST 9%</span><b>{half}</b></div><div><span>SGST 9%</span><b>{half}</b></div></>}
    <div className="z"><span>Total</span><span>{formatCurrency(total)}</span></div></div></div> })

  out.push({ fresh: true, el: top('MEDIA DETAILS') })
  for (const n of new Set(L.map(l => l.m))) {
    const m = med(n), same = L.filter(l => l.m === n), l = same[0], pk = m.t === 'pkg'
    const reachAll = same.length > 1 && !m.rcT ? (m.rc || m.led ? 'As in the plan, for each city' : '') : reachText(l)
    out.push({ el: <div className="mdt"><div className="pics"><Pic m={m} />{m.im[1] && <Pic m={m} i={1} />}</div><div><h4>{n}</h4>
      {[['What you get', pk ? same.map(z => (same.length > 1 ? `${pkg(z).k}: ` : '') + pkg(z).l.filter(w => w[1]).map(w => w[0]).join(', ')).join('. ') + '.' : m.s], ['Profiles', pk ? [...new Set(same.flatMap(z => z.pf))].join(', ') : ''],
        ['Steps', steps(l).join(' · ')], ['Report', m.rep], ['Reach', reachAll], ['Why it works', m.b?.length ? m.b.join('. ') + '.' : ''], ['Note', m.w]]
        .filter(z => z[1]).map(z => <p key={z[0]}><b>{z[0]}</b><span>{z[1]}</span></p>)}</div></div> })
  }
  return out
}

// Money-safety: refuse before drawing. A missing company line must never print as a blank header.
export function checkPlan(quote, company) {
  if (!company?.name || !company?.gstin) throw new Error('Company details missing (name or GSTIN) in Master > Companies. The media plan cannot be made.')
  if (company.segment && quote.segment && company.segment !== quote.segment) throw new Error(`Company row is ${company.segment} but the quote is ${quote.segment}.`)
  if (!(Number(quote.total_amount) > 0)) throw new Error('This plan has no amount yet. Add media first.')
}

// One element per A4 page. Heights are measured off screen, so a long line moves to the next page instead of being cut.
export async function planPages(quote, rows, company) {
  checkPlan(quote, company)
  const b = blocks(quote, rows, company), host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-100000px;top:0'
  document.body.appendChild(host)
  const root = createRoot(host)
  try {
    await Promise.all(['400 12px "DM Sans"', '700 12px "DM Sans"', '700 14px "Space Grotesk"'].map(f => document.fonts.load(f))).catch(() => {})
    flushSync(() => root.render(<div className="plan-pg measure">{b.map((x, i) => <div className="bk" key={i}>{x.el}</div>)}</div>))
    const hs = [...host.firstChild.children].map(e => e.getBoundingClientRect().height)
    const pages = packPages(b.map((x, i) => ({ ...x, h: hs[i] })), INNER)
    return pages.map((ix, n) => (
      <div className="plan-pg" key={n}>{ix.map(i => <div className="bk" key={i}>{b[i].el}</div>)}
        <div className="ft"><span>{quote.quote_number || 'Draft'}</span><span>Page {n + 1} of {pages.length}</span></div></div>))
  } finally { root.unmount(); host.remove() }
}
