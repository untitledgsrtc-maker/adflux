// "Me" of the owner's new pages (design admin_minimal.html me_page()): opens from the photo on every page and from More on a phone.
// Page list is phone only, the computer has it in the side menu. Search and Ask AI are the same tools as the old top bar.
import { Suspense, lazy, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, LogOut } from 'lucide-react'
import GlobalSearchBar from '../../components/v2/GlobalSearchBar'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'
import { Gh, Page } from './adminUi'
const CopilotModal = lazy(() => import('../../components/copilot/CopilotModal'))

const NEW = [['/a/team', 'Team', 'who is working, scores, evening reports'], ['/a/sales', 'Sales', 'leads, quotes, clients, follow-ups'], ['/a/money', 'Money', 'profit, bank work, to collect'],
  ['/a/campaigns', 'Campaigns', 'WhatsApp and QR boards'], ['/a/operations', 'Operations', 'screens and technicians'], ['/a/website', 'Website', 'enquiries and articles'], ['/a/setup', 'Set-up', 'companies, rates, letters, holidays']]
const TOOLS = [['/quotes/new', 'New quote', 'opens the quote form'], ['/a/media-plan/prices', 'Media prices', 'rates used in Other Media quotes'], ['/messages', 'My messages', 'sent to you'], ['/push-debug', 'Alerts on this device', 'turn on or test'],
  ['/my-performance', 'My performance', 'your own quotes and money'], ['/lead-dashboard', 'Lead report', 'leads by source, person and stage'], ['/settings', 'My settings', 'alerts and app version'], ['/my-offer', 'My profile', 'photo and offer'], ['/dashboard?old=1', 'Old dashboard', 'opens the old menu with every old page']]
export default function AdminMoreV2() {
  const nav = useNavigate(), signOut = useAuthStore(s => s.signOut), name = useAuthStore(s => s.profile?.name)
  const [ai, setAi] = useState(false)
  const row = (l, s, go) => <button type="button" className="row" key={l} onClick={go}><span className="tx"><b>{l}</b><span>{s}</span></span><ChevronRight size={16} strokeWidth={1.6} /></button>
  const out = async () => {
    if (!(await confirmDialog({ title: 'Sign out?', message: 'You will need your password to come back.', confirmLabel: 'Sign out' }))) return
    await signOut(); nav('/login')
  }
  return (
    <Page title="Me" sub={`${name || ''} · Admin, sees everything`}>
      <div className="me-search"><GlobalSearchBar /></div>
      <div className="phone-only"><Gh title="Other pages" n={NEW.length} /><div className="lst">{NEW.map(([to, l, s]) => row(l, s, () => nav(to)))}</div></div>
      <Gh title="Tools" />
      <div className="lst">{row('Ask AI', 'English or Gujarati · Ctrl K', () => setAi(true))}{TOOLS.map(([to, l, s]) => row(l, s, () => nav(to)))}</div>
      <button type="button" className="btn o w" style={{ marginTop: 20 }} onClick={out}><LogOut size={16} strokeWidth={1.6} />Sign out</button>
      {ai && <Suspense fallback={null}><CopilotModal open onClose={() => setAi(false)} /></Suspense>}
    </Page>
  )
}
