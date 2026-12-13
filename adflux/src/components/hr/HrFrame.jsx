// Top bar + page wrapper of every new HR page (design hr_simple.html hd()): photo (opens Me), title and
// one line under it (Hiring: "HR console" + greeting), an action slot, the bell. The shell hides its own bar on /h/.
import { useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/authStore'
import UserAvatar from '../common/UserAvatar'
import NotificationPanel from '../v2/NotificationPanel'
import { istGreeting } from '../../utils/hrRules'
import '../../styles/hr-new.css'

export default function HrFrame({ title, sub, home, action, children }) {
  const navigate = useNavigate()
  const profile = useAuthStore(s => s.profile)
  const first = (profile?.name || '').split(' ')[0]
  return (
    <div className="hrn">
      <header className="hd hbar">
        <button type="button" className="hav" onClick={() => navigate('/h/me')} aria-label="Open Me">
          <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={profile?.id} size={44} />
        </button>
        <div className="who2">
          {home
            ? <><span className="eye">HR console</span><b>{istGreeting()}, {first}</b></>
            : <><b>{title}</b>{sub && <span>{sub}</span>}</>}
        </div>
        {action && <div className="hbtns">{action}</div>}
        <NotificationPanel />
      </header>
      {children}
    </div>
  )
}
