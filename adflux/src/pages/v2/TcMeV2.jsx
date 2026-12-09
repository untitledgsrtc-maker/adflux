// src/pages/v2/TcMeV2.jsx
//
// Telecaller redesign step 2 - "Me" menu (design: telecaller_minimal.html profile()).
// New address /tc/me. Links only; nothing is written. The design's "Night look"
// switch is left out on purpose: the app is night-only (V2AppShell, section 491).

import { useNavigate } from 'react-router-dom'
import { MessageCircle, Repeat, Briefcase, TrendingUp, Phone, CalendarDays, ChevronRight, LogOut } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import TcBar from '../../components/tc/TcBar'
import '../../styles/tc-new.css'

const ITEMS = [
  [MessageCircle, 'WhatsApp', '/tc/whatsapp'],
  [Repeat, 'Renewals', '/tc/renewals'],
  [Briefcase, 'My Work', '/my-work'],
  [TrendingUp, 'My Pay', '/tc/pay'],
  [Phone, 'My Calls', '/tc/calls'],
  [CalendarDays, 'My Leave', '/tc/leave'],
]

export default function TcMeV2() {
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  return (
    <div className="tcn pg">
      <TcBar title="Me" sub={`${profile?.name ? profile.name + ' · ' : ''}Telecaller`} back={['/tc/today', 'Back to Today']} />
      <div className="list menu">
        {ITEMS.map(([Icon, label, to]) => (
          <button key={to} type="button" className="row" onClick={() => navigate(to)}>
            <span className="mic"><Icon size={16} strokeWidth={1.6} /></span>
            <b>{label}</b>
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
