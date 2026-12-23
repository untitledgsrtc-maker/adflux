// Phone only: the rest of the 10-item menu, plus the way back to the old pages (the phone's bottom bar holds five).
import { useNavigate } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { Gh, Page } from './adminUi'

const NEW = [['/a/team', 'Team', 'who is working, scores, evening reports'], ['/a/sales', 'Sales', 'leads, quotes, clients, follow-ups'], ['/a/money', 'Money', 'profit, bank work, to collect'],
  ['/a/campaigns', 'Campaigns', 'WhatsApp and QR boards'], ['/a/operations', 'Operations', 'screens and technicians'], ['/a/setup', 'Set-up', 'companies, rates, letters, holidays']]
const OLD = [['/dashboard', 'Old dashboard', 'opens the old menu with every old page'], ['/my-offer', 'My profile', 'photo and offer']]
export default function AdminMoreV2() {
  const nav = useNavigate()
  const list = (rows) => <div className="lst">{rows.map(([to, l, s]) => <button type="button" className="row" key={to} onClick={() => nav(to)}><span className="tx"><b>{l}</b><span>{s}</span></span><ChevronRight size={16} strokeWidth={1.6} /></button>)}</div>
  return <Page title="More" sub="Every other page"><Gh title="Pages" n={NEW.length} />{list(NEW)}<Gh title="Other" />{list(OLD)}</Page>
}
