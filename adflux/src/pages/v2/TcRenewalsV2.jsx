// src/pages/v2/TcRenewalsV2.jsx
//
// Telecaller redesign step 2 - "Renewals" (design: telecaller_minimal.html renew()).
// New address /tc/renewals, beside the current /renewal-tools (unchanged).
// Same rule as RenewalToolsV2: won quotes of this person ending in the next 60 days.

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Loader2, Phone } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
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

  useEffect(() => {
    if (!profile?.id) return
    let off = false
    supabase.from('quotes')
      .select('id, quote_number, client_name, client_phone, campaign_end_date, total_amount')
      .eq('status', 'won').eq('created_by', profile.id)
      .gte('campaign_end_date', today).lte('campaign_end_date', istTodayPlusDays(60))
      .order('campaign_end_date', { ascending: true })
      .then(({ data, error }) => { if (off) return; if (error) setErr(error.message); else { setErr(''); setRows(data || []) } })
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
                  <div className="tx"><b>{q.client_name || 'Client'}</b><span>{q.quote_number} · {left === 0 ? 'ends today' : `${left} day${left === 1 ? '' : 's'} left`}</span></div>
                  <div className="rt"><b className="num">₹{inr(q.total_amount)}</b>Ends {endLabel(q.campaign_end_date)}</div>
                  {phone && <a className="callmini" href={`tel:+${phone.length === 10 ? '91' + phone : phone}`} aria-label={`Call ${q.client_name || 'client'}`}><Phone size={18} strokeWidth={1.6} /></a>}
                </div>
                <div style={{ padding: '0 14px' }}>
                  <button type="button" className="sec renew-btn" onClick={() => navigate(`/quotes/renew/${q.id}`)} aria-label={`Make renewal quote for ${q.client_name || 'client'}`}>Make renewal quote</button>
                </div>
              </div>
            )
          })}</div>}
    </div>
  )
}
