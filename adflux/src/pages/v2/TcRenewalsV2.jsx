// src/pages/v2/TcRenewalsV2.jsx
//
// Telecaller redesign step 2 - "Renewals" (design: telecaller_minimal.html renew()).
// New address /tc/renewals, beside the current /renewal-tools (unchanged).
// Same rule as RenewalToolsV2: won quotes of this person ending in the next 60 days.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Phone, Clock, FileText } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import useTcCallChain from '../../hooks/useTcCallChain'
import { dialPhone } from '../../utils/openExternal'
import { fetchLeadChances, BAND_COLOR } from '../../utils/leadChances'
import '../../styles/tc-new.css'

const inr = n => Math.round(Number(n) || 0).toLocaleString('en-IN')
const endLabel = d => new Date(`${d}T00:00:00+05:30`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })
const daysLeft = (d, today) => Math.round((new Date(`${d}T00:00:00Z`) - new Date(`${today}T00:00:00Z`)) / 86400000)

export default function TcRenewalsV2() {
  const profile = useAuthStore(s => s.profile)
  const navigate = useNavigate()
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [tick, setTick] = useState(0)
  const today = istTodayISO()
  const [leads, setLeads] = useState({})
  const [chance, setChance] = useState({})   // buying chance per lead_id (same ring as Leads)
  const { quickLogCall, callModals } = useTcCallChain({ onSaved: () => setTick(t => t + 1) })

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    supabase.from('quotes')
      .select('id, quote_number, client_name, client_phone, campaign_end_date, total_amount, lead_id, segment')
      .eq('status', 'won').eq('created_by', profile.id)
      .gte('campaign_end_date', today).lte('campaign_end_date', istTodayPlusDays(60))
      .order('campaign_end_date', { ascending: true })
      .then(async ({ data, error }) => {
        if (off) return
        if (error) { setErr(error.message); return }
        setErr(''); setRows(data || [])
        const ids = [...new Set((data || []).map(q => q.lead_id).filter(Boolean))]
        if (!ids.length) return
        const { data: ls } = await supabase.from('leads')
          .select('id, name, phone, email, notes, company, city, segment, stage, source, heat, last_contact_at, do_not_call, wa_opt_out, qualified_at').in('id', ids)
        if (off) return
        setLeads(Object.fromEntries((ls || []).map(l => [l.id, l])))
        const got = await fetchLeadChances((ls || []).map(l => ({ id: l.id, stage: l.stage })))
        if (!off) setChance(got)
      })
    return () => { off = true }
  }, [profile?.id, today, tick])

  return (
    <div className="tcn pg">
      <TcBar title="Renewals" back={['/tc/me', 'Back to Me']} />
      <p className="lead-in">Your campaigns ending in the next 60 days. Call, then make the renewal quote.</p>
      {err ? <div className="err" role="alert">Could not load renewals: {err}<button type="button" onClick={() => setTick(t => t + 1)}>Try again</button></div>
        : rows === null ? <div className="done"><Loader2 size={18} strokeWidth={1.6} className="spin" /><span>Loading…</span></div>
        : rows.length === 0 ? <div className="list"><div className="row"><div className="tx"><span>No campaigns ending in the next 60 days.</span></div></div></div>
        : <div className="list">{rows.map(q => {
            const left = daysLeft(q.campaign_end_date, today)
            const phone = String(q.client_phone || '').replace(/\D/g, '')
            return (
              <div key={q.id}>
                <div className="row">
                  {(() => { const c = chance[q.lead_id]; return (
                    <span className="bc-ring xs" style={{ '--p': c?.score || 0, '--c': c ? BAND_COLOR[c.band] : 'var(--v2-line)' }}
                      aria-label={c ? `Buying chance ${c.score}, ${c.band}` : 'Buying chance not shown'}><b className="num">{c ? c.score : ''}</b></span>
                  ) })()}
                  <div className="tx"><b>{q.client_name || 'Client'}</b><span>{q.quote_number}</span>
                    <span className="tags"><span className={`tag sm ${left <= 7 ? 't-ni' : 't-cb'}`}><Clock size={14} strokeWidth={1.6} />{left === 0 ? 'Ends today' : `${left} day${left === 1 ? '' : 's'} left`}</span></span>
                    <button type="button" className="rq" onClick={() => q.segment === 'GOVERNMENT' ? navigate(`/quotes/renew/${q.id}`) : navigate('/tc/quote/new', { state: { renewalOf: q.id } })} aria-label={`Make renewal quote for ${q.client_name || 'client'}`}><FileText size={14} strokeWidth={1.6} />Renewal quote</button></div>
                  <div className="rt"><b className="num">₹{inr(q.total_amount)}</b>Ends {endLabel(q.campaign_end_date)}</div>
                  {(leads[q.lead_id]?.phone || phone) && <button type="button" className="callmini" onClick={() => (leads[q.lead_id] ? quickLogCall(leads[q.lead_id]) : dialPhone(phone))} aria-label={`Call ${q.client_name || 'client'}`}><Phone size={18} strokeWidth={1.6} /></button>}
                </div>
              </div>
            )
          })}</div>}
      {callModals}
    </div>
  )
}
