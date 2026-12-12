// src/components/tc/TcBar.jsx
//
// Telecaller redesign frame (design: telecaller_minimal.html bar()). Top bar of every /tc page:
// her photo (opens Me) on the 4 bottom-bar pages, a Back button on the others, the page title,
// the date (or a small kicker on Today), and the bell. V2AppShell hides its own top bar on /tc.

import { useNavigate } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { useAuthStore } from '../../store/authStore'
import UserAvatar from '../common/UserAvatar'
import NotificationPanel from '../v2/NotificationPanel'
import { isSalesNew } from '../../utils/salesTrial'

const todayLabel = () => new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' })

export default function TcBar({ title, sub, eye, back, backToHistory }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  // Phase 853: sales trial reps also get the photo (opens Me) + bell here; the shell hides its bar.
  const tc = profile?.team_role === 'telecaller' || isSalesNew(profile)
  return (
    <div className="bar">
      {back
        ? <button type="button" className="icbtn" onClick={() => (backToHistory && window.history.state?.idx > 0 ? navigate(-1) : navigate(back[0]))} aria-label={back[1]}><ChevronLeft size={18} strokeWidth={1.6} /></button>
        : tc && <button type="button" className="me" onClick={() => navigate('/tc/me')} aria-label="Open Me: all other pages">
            <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={profile?.id} size={44} className="av" />
          </button>}
      <div className="who">
        {eye
          ? <><span className="eye">{eye}</span><b>{title}</b></>
          : <><b>{title}</b><span>{sub ?? todayLabel()}</span></>}
      </div>
      {tc && <NotificationPanel />}
    </div>
  )
}
