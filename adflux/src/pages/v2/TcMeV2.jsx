// src/pages/v2/TcMeV2.jsx
//
// Telecaller redesign step 2 - "Me" menu (design: telecaller_minimal.html profile()).
// New address /tc/me. Links only; nothing is written. The design's "Night look"
// switch is left out on purpose: the app is night-only (V2AppShell, section 491).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, Repeat, Briefcase, TrendingUp, Phone, ChevronRight, LogOut, Contact2, FileText } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const ITEMS = [
  [MessageCircle, 'WhatsApp', '/tc/whatsapp'],
  [Repeat, 'Renewals', '/tc/renewals'],
  [Briefcase, 'My Work', '/my-work'],
  [TrendingUp, 'My Pay & Leave', '/tc/pay'],
  [Phone, 'My Calls', '/tc/calls'],
]
// Sales keep Clients + My Offer (they were on the old sales menu; telecallers dropped them, Phase 809).
const SALES_EXTRA = [[Contact2, 'Clients', '/clients'], [FileText, 'My Offer', '/my-offer']]

export default function TcMeV2() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  // Design: counts beside WhatsApp (chats waiting for her reply) and Renewals (campaigns ending in 60 days),
  // same rules as those two pages. Counts only; a failed read just shows no number.
  const [counts, setCounts] = useState({})
  useEffect(() => {
    if (!profile?.id) return
    let off = false
    const today = istTodayISO()
    Promise.all([
      supabase.from('whatsapp_conversations').select('id', { count: 'exact', head: true })
        .eq('assigned_to', profile.id).eq('last_message_direction', 'in'),
      supabase.from('quotes').select('id', { count: 'exact', head: true })
        .eq('status', 'won').eq('created_by', profile.id)
        .gte('campaign_end_date', today).lte('campaign_end_date', istTodayPlusDays(60)),
    ]).then(([wa, rn]) => { if (!off) setCounts({ '/tc/whatsapp': wa.count || 0, '/tc/renewals': rn.count || 0 }) }).catch(() => {})
    return () => { off = true }
  }, [profile?.id])
  return (
    <div className="tcn pg">
      <TcBar title="Me" sub={`${profile?.name ? profile.name + ' · ' : ''}${profile?.team_role === 'telecaller' ? 'Telecaller' : 'Sales'}`} back={profile?.team_role === 'telecaller' ? ['/tc/today', 'Back to Today'] : ['/s/today', 'Back to Today']} />
      <div className="list menu">
        {(profile?.team_role === 'telecaller' ? ITEMS : ITEMS.concat(SALES_EXTRA)).map(([Icon, label, to]) => (
          <button key={to} type="button" className="row" onClick={() => navigate(to)}>
            <span className="mic"><Icon size={16} strokeWidth={1.6} /></span>
            <b>{label}</b>
            {counts[to] > 0 && <span className="cnt num">{counts[to]}</span>}
            <ChevronRight size={16} strokeWidth={1.6} className="chev" />
          </button>
        ))}
      </div>
      <div style={{ height: 12 }} />
      <button type="button" className="signout" onClick={async () => { await signOut(); navigate('/login') }}>
        <LogOut size={16} strokeWidth={1.6} />Sign out
      </button>
    </div>
  )
}
