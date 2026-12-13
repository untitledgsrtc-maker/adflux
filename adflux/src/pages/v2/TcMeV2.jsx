// src/pages/v2/TcMeV2.jsx
//
// Telecaller redesign step 2 - "Me" menu (design: telecaller_minimal.html profile()).
// New address /tc/me. Links only; nothing is written. The design's "Night look"
// switch is left out on purpose: the app is night-only (V2AppShell, section 491).

import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { MessageCircle, Repeat, Briefcase, TrendingUp, Phone, ChevronRight, LogOut, Contact2, FileText, MapPin, Camera } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { supabase } from '../../lib/supabase'
import { istTodayISO, istTodayPlusDays } from '../../utils/istDate'
import TcBar from '../../components/tc/TcBar'
import Sheet from '../../components/tc/TcSheet'
import ProfilePicUploader from '../../components/profile/ProfilePicUploader'
import { isSalesNew } from '../../utils/salesTrial'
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
// Sales trial (design profile()): Today's route after My Calls. No Clients / My Offer (offer opens from My Pay).
const SALES_NEW = ITEMS.concat([[MapPin, "Today's route", '/s/route']])

export default function TcMeV2() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  // Design: counts beside WhatsApp (chats waiting for her reply) and Renewals (campaigns ending in 60 days),
  // same rules as those two pages. Counts only; a failed read just shows no number.
  const [counts, setCounts] = useState({})
  const [askOut, setAskOut] = useState(false)
  const [photo, setPhoto] = useState(false)   // same uploader as My Offer (Phase 87.5)
  const sales = isSalesNew(profile)
  const doSignOut = async () => { await signOut(); navigate('/login') }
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
        <button type="button" className="row" onClick={() => setPhoto(true)}>
          <span className="mic"><Camera size={16} strokeWidth={1.6} /></span>
          <b>Change photo</b>
          <ChevronRight size={16} strokeWidth={1.6} className="chev" />
        </button>
        {(profile?.team_role === 'telecaller' ? ITEMS : sales ? SALES_NEW : ITEMS.concat(SALES_EXTRA)).map(([Icon, label, to]) => (
          <button key={to} type="button" className="row" onClick={() => navigate(to)}>
            <span className="mic"><Icon size={16} strokeWidth={1.6} /></span>
            <b>{label}</b>
            {counts[to] > 0 && <span className="cnt num">{counts[to]}</span>}
            <ChevronRight size={16} strokeWidth={1.6} className="chev" />
          </button>
        ))}
      </div>
      <div style={{ height: 12 }} />
      <button type="button" className="signout" onClick={() => sales ? setAskOut(true) : doSignOut()}>
        <LogOut size={16} strokeWidth={1.6} />Sign out
      </button>
      {photo && (
        <Sheet open onClose={() => setPhoto(false)} title="Your photo">
          <div className="tcn tcl-sheet">
            <ProfilePicUploader />
            <button type="button" className="linkbtn" onClick={() => setPhoto(false)}>Done</button>
          </div>
        </Sheet>
      )}
      {askOut && (
        <Sheet open onClose={() => setAskOut(false)} title="Sign out?">
          <div className="tcn tcl-sheet">
            <p className="lead-in">Your day stays saved.</p>
            <button type="button" className="cta" onClick={doSignOut}>Sign out</button>
            <button type="button" className="linkbtn" onClick={() => setAskOut(false)}>Stay signed in</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}
