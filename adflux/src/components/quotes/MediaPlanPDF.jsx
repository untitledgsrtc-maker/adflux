// Media plan pages for Other Media quotes (Phase 930, design _design_reference/media_plan_design.html).
// Rendered by QuotePDFHtml.renderToPdfBlob when quote.media_type === 'OTHER_MEDIA' (same letterhead,
// html2canvas capture as the LED quote). HORIZONTAL A4 (owner, 19 Dec): 1123x794. The company letterhead
// image is a portrait page, so these pages draw their own header from the companies row instead.
// LED quotes never reach this file.
// Page 1..n: summary + media table (photo, media, qty, rate, period, reach a day, amount), totals on the last.
// Then one "Media details" page when any media has details filled in Master (owner: always, if any).
import { supabase } from '../../lib/supabase'
import { formatCurrency, formatDate } from '../../utils/formatters'
import { rupeesToWords } from '../../utils/numberToWords'
import { UNIT_TEXT } from '../../utils/mediaPrice'

const YELLOW = '#FFE600'
const INK = '#0f172a'
const MUTED = '#64748b'
const BORDER = '#e2e8f0'
const SOFT = '#f8f9fc'
export const PLAN_W = 1123
export const PLAN_H = 794
const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')

// media_types rows for the lines that came from the price list.
export async function fetchMediaInfo(lines) {
  const ids = [...new Set((lines || []).map(l => l.media_type_id).filter(Boolean))]
  if (!ids.length) return {}
  const { data } = await supabase.from('media_types')
    .select('id, name, group_name, unit_word, photo_url, materials, process_text, report_text, reach_text, reach_per_unit').in('id', ids)
  return Object.fromEntries((data || []).map(m => [m.id, m]))
}

const periodOf = l => l.price_type === 'campaign' ? `${l.duration_months || 1} month${Number(l.duration_months) === 1 ? '' : 's'}`
  : l.price_type === 'per_day' ? `${l.duration_days || 1} day${Number(l.duration_days) === 1 ? '' : 's'}`
  : l.price_type === 'per_second' ? 'As scheduled' : 'One time'
const reachOf = (l, info) => { const m = info[l.media_type_id]; return m?.reach_per_unit ? Math.round(Number(m.reach_per_unit) * (Number(l.qty) || 0)) : 0 }

// Rows per page by height (measured at 1123x794): a row is 67 px, a group heading 19 px; the first page
// has 525 px for rows, later pages 645; the totals block needs about 165 px on the last page.
const ROW = 67, GROUP = 19, AREA_FIRST = 525, AREA = 645, TOTALS = 165
export function paginateMediaPlan(lines, groupOf = () => '') {
  const n = lines.length, pages = []
  const used = (a, b) => { let u = 0, g = null; for (let k = a; k < b; k++) { const x = groupOf(lines[k]); u += ROW + (x !== g ? GROUP : 0); g = x } return u }
  let i = 0
  for (;;) {
    const area = pages.length ? AREA : AREA_FIRST
    let j = i
    while (j < n && used(i, j + 1) <= area) j++
    if (j >= n && used(i, n) + TOTALS <= area) { pages.push({ lines: lines.slice(i, n), isFirst: !pages.length, isLast: true }); break }
    if (j >= n) j = Math.max(i + 1, Math.min(n - 1, j))   // all rows fit but not the totals: move the last row on
    if (j === i) j = i + 1
    pages.push({ lines: lines.slice(i, j), isFirst: !pages.length, isLast: false })
    i = j
    if (i >= n) { pages.push({ lines: [], isFirst: false, isLast: true }); break }
  }
  return pages
}

function wrap() {
  return { width: `${PLAN_W}px`, height: `${PLAN_H}px`, boxSizing: 'border-box', overflow: 'hidden', position: 'relative', background: '#ffffff',
    padding: '0 44px 30px', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif', color: INK, fontSize: 10.5 }
}
// Header band from the companies row (no hardcoded company details). Missing name / GSTIN = hard fail.
function Title({ quote, company, text, page, pages }) {
  if (!company?.name || !company?.gstin) throw new Error('Company details missing (name or GSTIN) in Master > Companies. The media plan cannot be made.')
  const addr = [company.address_line, company.city, company.state, company.pincode].filter(Boolean).join(', ')
  return (
    <div style={{ margin: '0 -44px 14px', padding: '14px 44px', background: YELLOW, display: 'flex', alignItems: 'center', gap: 14 }}>
      <img src="/led/logo-mark.svg" alt="" style={{ width: 44, height: 44, display: 'block' }} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 16, fontWeight: 800 }}>{company.name}</div>
        <div style={{ fontSize: 9.5 }}>{[addr, `GSTIN ${company.gstin}`, company.phone, company.email].filter(Boolean).join(' · ')}</div>
      </div>
      <div style={{ textAlign: 'right' }}>
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: '0.05em' }}>{text}</div>
        <div style={{ fontSize: 10.5 }}><b>{quote?.quote_number || '-'}</b> · {quote?.created_at ? formatDate(quote.created_at) : ''}{pages > 1 ? ` · Page ${page} of ${pages}` : ''}</div>
      </div>
    </div>
  )
}
const cap = { fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase', color: MUTED }

export function MediaPlanPage({ quote, company, lines, allLines, info, isFirst, isLast, pageIndex, totalPages }) {
  const subtotal = Number(quote?.subtotal) || 0
  const gstRate = quote?.gst_rate !== null && quote?.gst_rate !== undefined ? Number(quote.gst_rate) : 0.18
  const gstAmount = Number(quote?.gst_amount) || 0
  const total = Number(quote?.total_amount) || subtotal + gstAmount
  const reach = allLines.reduce((s, l) => s + reachOf(l, info), 0)
  const months = Math.max(0, ...allLines.filter(l => l.price_type === 'campaign').map(l => Number(l.duration_months) || 0))
  const th = { background: INK, color: '#fff', padding: '6px 6px', textAlign: 'left', fontWeight: 600, fontSize: 9, letterSpacing: '0.02em' }
  const td = { padding: '6px 6px', borderBottom: `1px solid ${BORDER}`, fontSize: 10, verticalAlign: 'middle' }
  const num = { textAlign: 'right', fontVariantNumeric: 'tabular-nums' }
  let lastGroup = null
  return (
    <div style={wrap()}>
      <Title quote={quote} company={company} text={isFirst ? 'MEDIA PLAN' : 'MEDIA PLAN (cont.)'} page={pageIndex} pages={totalPages} />
      {isFirst && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 24px', padding: '8px 14px', background: SOFT, border: `1px solid ${BORDER}`, borderRadius: 8, marginBottom: 8 }}>
          <div><div style={cap}>Prepared for</div><div style={{ fontSize: 13, fontWeight: 700 }}>{quote?.client_company || quote?.client_name || '-'}</div>
            <div style={{ color: MUTED }}>{[quote?.client_company && quote?.client_name, quote?.client_phone].filter(Boolean).join(' · ')}</div></div>
          <div><div style={cap}>Prepared by</div><div style={{ fontSize: 13, fontWeight: 700 }}>{quote?.sales_person_name || 'Sales Executive'}</div></div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 10 }}>
          {[['Campaign', months ? `${months} month${months === 1 ? '' : 's'}` : 'One time'], ['Media', `${new Set(allLines.map(l => l.city_name)).size} type${new Set(allLines.map(l => l.city_name)).size === 1 ? '' : 's'}`],
            ['Reach a day (approx)', reach ? inr(reach) : '-'], ['Total incl. GST', formatCurrency(total)]].map(([k, v]) => (
            <div key={k} style={{ background: SOFT, border: `1px solid ${BORDER}`, borderRadius: 8, padding: '8px 10px' }}>
              <div style={cap}>{k}</div><div style={{ fontSize: 14, fontWeight: 700, marginTop: 2 }}>{v}</div></div>))}
        </div>
      </>}
      <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', marginBottom: 10 }}>
        <colgroup><col style={{ width: 104 }} /><col style={{ width: 360 }} /><col style={{ width: 90 }} /><col style={{ width: 110 }} /><col style={{ width: 110 }} /><col style={{ width: 100 }} /><col style={{ width: 130 }} /></colgroup>
        <thead><tr><th style={th}>PHOTO</th><th style={th}>MEDIA</th><th style={{ ...th, ...num }}>QTY</th><th style={{ ...th, ...num }}>RATE</th><th style={th}>PERIOD</th><th style={{ ...th, ...num }}>REACH<br />A DAY</th><th style={{ ...th, ...num }}>AMOUNT</th></tr></thead>
        <tbody>
          {lines.map((l, i) => {
            const m = info[l.media_type_id] || {}
            const grp = m.group_name || 'Other media'
            const head = grp !== lastGroup; lastGroup = grp
            const r = reachOf(l, info)
            return [head && <tr key={`g${i}`}><td colSpan={7} style={{ background: '#fff8b3', fontWeight: 700, fontSize: 9, letterSpacing: '0.06em', textTransform: 'uppercase', padding: '4px 6px' }}>{grp}</td></tr>,
              <tr key={l.id || i}>
                <td style={td}>{m.photo_url ? <img src={m.photo_url} alt="" crossOrigin="anonymous" style={{ width: 94, height: 54, objectFit: 'cover', borderRadius: 4, display: 'block' }} /> : <div style={{ width: 94, height: 54, borderRadius: 4, background: SOFT }} />}</td>
                <td style={td}><div style={{ fontWeight: 700 }}>{l.city_name}</div><div style={{ color: MUTED, fontSize: 9 }}>{l.description || ''}</div></td>
                <td style={{ ...td, ...num }}>{inr(l.qty)}{m.unit_word ? <div style={{ color: MUTED, fontSize: 8.5 }}>{l.price_type === 'per_second' ? 'seconds' : m.unit_word}</div> : null}</td>
                <td style={{ ...td, ...num }}>₹{inr(l.unit_rate)}<div style={{ color: MUTED, fontSize: 8.5 }}>{UNIT_TEXT[l.price_type] || 'each'}</div></td>
                <td style={td}>{l.price_type ? periodOf(l) : '-'}</td>
                <td style={{ ...td, ...num }}>{r ? inr(r) : '-'}</td>
                <td style={{ ...td, ...num, fontWeight: 700 }}>{formatCurrency(l.amount)}</td>
              </tr>]
          })}
        </tbody>
      </table>
      {isLast && <>
        <div style={{ display: 'grid', gridTemplateColumns: '1.3fr 1fr 300px', gap: 20, alignItems: 'start', fontSize: 9.5, color: MUTED, lineHeight: 1.35 }}>
          <div><div style={cap}>Terms</div>50% advance to start booking, design and production; 50% before the campaign ends. Reach figures are approximate. Unconventional media may wear 5-10% over time.
            {quote?.client_notes && <div style={{ marginTop: 4, color: INK }}><b>Note:</b> {quote.client_notes}</div>}</div>
          {gstRate > 0 ? <div><div style={cap}>Bank</div>
            {company?.bank_name && <div><b style={{ color: INK }}>{company.bank_name}</b></div>}
            {company?.bank_acc_name && <div>{company.bank_acc_name}</div>}
            {company?.bank_acc_number && <div>A/C: {company.bank_acc_number}</div>}
            {company?.bank_ifsc && <div>IFSC: {company.bank_ifsc}</div>}
            {company?.upi_id && <div>UPI: {company.upi_id}</div>}</div> : <div />}
          <div style={{ color: INK, fontSize: 10.5 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: `1px solid ${BORDER}` }}><span style={{ color: MUTED }}>Subtotal</span><b>{formatCurrency(subtotal)}</b></div>
            {gstRate > 0 ? <>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: `1px solid ${BORDER}` }}><span style={{ color: MUTED }}>CGST 9%</span><span>{formatCurrency(gstAmount / 2)}</span></div>
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: `1px solid ${BORDER}` }}><span style={{ color: MUTED }}>SGST 9%</span><span>{formatCurrency(gstAmount / 2)}</span></div>
            </> : <div style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: `1px solid ${BORDER}` }}><span style={{ color: MUTED }}>No GST</span><span>-</span></div>}
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', marginTop: 6, background: YELLOW, borderRadius: 6, fontSize: 14, fontWeight: 800 }}><span>Total</span><span>{formatCurrency(total)}</span></div>
          </div>
        </div>
        <div style={{ marginTop: 6, padding: '5px 10px', background: SOFT, border: `1px dashed ${BORDER}`, borderRadius: 6, fontSize: 10 }}><b>Total in Words:</b> {rupeesToWords(Math.round(total))}</div>
      </>}
    </div>
  )
}

// One page of "what each media includes"; null when no media has details filled.
export function hasMediaDetails(info) {
  return Object.values(info).some(m => m.materials || m.process_text || m.report_text || m.reach_text)
}
export function MediaDetailsPage({ quote, company, info }) {
  const list = Object.values(info).filter(m => m.materials || m.process_text || m.report_text || m.reach_text).slice(0, 6)
  const sub = { fontSize: 9, fontWeight: 700, color: INK, marginTop: 6 }
  return (
    <div style={wrap()}>
      <Title quote={quote} company={company} text="MEDIA DETAILS" page={0} pages={0} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
        {list.map(m => (
          <div key={m.id} style={{ border: `1px solid ${BORDER}`, borderRadius: 8, padding: 10, fontSize: 10, color: '#4a5474', lineHeight: 1.4 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: INK, marginBottom: 4 }}>{m.name}</div>
            {m.materials && <div>{m.materials}</div>}
            {m.process_text && <><div style={sub}>Process</div><div>{m.process_text}</div></>}
            {m.report_text && <><div style={sub}>Report you get</div><div>{m.report_text}</div></>}
            {m.reach_text && <><div style={sub}>Reach</div><div>{m.reach_text}</div></>}
          </div>))}
      </div>
    </div>
  )
}
