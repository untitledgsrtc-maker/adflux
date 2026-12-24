// Admin Campaigns (design admin_minimal.html camp()): WhatsApp chats, campaigns, QR boards and sending in one page.
// The tools are the working campaign pages; this page adds the frame, who is waiting for a reply and the month's numbers.
import { lazy, Suspense, useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { IndianRupee, MapPin, Megaphone, Send, UserRound, Users } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { fetchAllPages } from '../../utils/fetchAllPages'
import useQuietRefresh from '../../hooks/useQuietRefresh'
import { istTodayISO } from '../../utils/istDate'
import { Failed, Hero, Loading, Old, Page, Tabs, Tiles, rs, waitText } from './adminUi'

const TOOLS = {
  whatsapp: lazy(() => import('../v2/CampaignInboxV2')), list: lazy(() => import('../v2/CampaignsV2')), team: lazy(() => import('../v2/CampaignTeamChatsV2')),
  boards: lazy(() => import('../v2/CampaignQrV2')), clients: lazy(() => import('../v2/CampaignClientQrV2')), send: lazy(() => import('../v2/CampaignBroadcastV2')),
  groups: lazy(() => import('../v2/CampaignSegmentsV2')), chatbot: lazy(() => import('../v2/CampaignChatbotV2')), setup: lazy(() => import('../v2/CampaignIntegrationsV2')),
}
const LIVE = ['whatsapp_conversations'], HOUR = 3600000

// A board's lead carries location_id, a campaign's lead carries campaign_id.
const TAGGED = 'campaign_id.not.is.null,location_id.not.is.null'
async function loadTop() {
  const month = istTodayISO().slice(0, 8) + '01', from = month + 'T00:00:00+05:30', day = new Date(Date.now() - 24 * HOUR).toISOString()
  const n = (t) => supabase.from(t).select('id', { count: 'exact', head: true })
  const r = await Promise.all([
    supabase.from('whatsapp_conversations').select('id, customer_name, customer_wa_id, last_message_at').eq('last_message_direction', 'in').gte('last_message_at', day).order('last_message_at').limit(500),
    supabase.from('campaigns').select('id, is_active'),
    supabase.from('users').select('id', { count: 'exact', head: true }).eq('is_active', true).eq('team_role', 'telecaller'),
    n('leads').or(TAGGED).gte('created_at', from),
    n('campaign_locations').is('client_name', null).eq('is_active', true),
    n('campaign_locations').not('client_name', 'is', null),
    n('campaign_segments'),
    fetchAllPages((a, b) => supabase.from('whatsapp_conversations').select('id, last_message_direction').gte('created_at', from).order('id').range(a, b)),
    supabase.from('quotes').select('id, lead_id, total_amount').eq('status', 'won').gte('won_at', from).not('lead_id', 'is', null),
  ])
  for (const x of r) if (x.error) throw x.error
  const [wait, camps, tcs, leads, boards, clients, groups, chats, won] = r, ids = won.data.map(q => q.lead_id)
  const mine = ids.length ? await supabase.from('leads').select('id').in('id', ids).or(TAGGED) : { data: [] }
  if (mine.error) throw mine.error
  const from1 = new Set(mine.data.map(l => l.id)), all = chats.data
  // first_response_at is never filled in, so 'answered in 1 hour' cannot be known: count chats where our side wrote last.
  const answered = all.filter(c => c.last_message_direction === 'out').length
  return { wait: wait.data, camps: camps.data, tcs: tcs.count, leads: leads.count, boards: boards.count, clients: clients.count, groups: groups.count,
    chats: all.length, answered, won: won.data.filter(q => from1.has(q.lead_id)).reduce((s, q) => s + Number(q.total_amount || 0), 0) }
}

export default function AdminCampaignsV2() {
  const nav = useNavigate(), { tab: t } = useParams(), tab = TOOLS[t] ? t : 'whatsapp', Tool = TOOLS[tab]
  const [d, setD] = useState(null), [error, setError] = useState(false)
  const load = useCallback(async () => { try { setD(await loadTop()); setError(false) } catch (e) { console.error('[admin campaigns]', e); setError(true) } }, [])
  useEffect(() => { load() }, [load])
  useQuietRefresh(load, LIVE)
  const go = (v) => nav('/a/campaigns/' + v), w = d?.wait || []
  return <>
    <Page title="Campaigns" sub="Leads from WhatsApp and QR boards">
      {!d ? (error ? <Failed retry={load} /> : <Loading />) : <>
        <Hero eb={w.length ? `Chats waiting for a reply · oldest ${waitText(w[0].last_message_at)}` : 'Chats waiting for a reply'} title={w.length ? `${w.length} ${w.length === 1 ? 'person' : 'people'} wrote on WhatsApp` : 'Every chat of the last 24 hours has a reply'}
          text="A telecaller should reply within 1 hour." n={w.length} unit={w.length === 1 ? 'chat' : 'chats'}>
          {tab !== 'whatsapp' && <button type="button" className="btn y" onClick={() => go('whatsapp')}>Open WhatsApp</button>}
        </Hero>
        <Tiles items={[
          ['Campaigns on', `${d.camps.filter(c => c.is_active).length} of ${d.camps.length}`, 'violet', Megaphone, 'active now', null, () => go('list')],
          ['Telecallers', d.tcs, 'rose', Users, 'can get these leads'],
          ['Leads this month', d.leads.toLocaleString('en-IN'), 'blue', UserRound, 'campaigns and boards'],
          ['Boards live', d.boards, 'violet', MapPin, 'QR boards', null, () => go('boards')],
          ['Reply rate', d.chats ? Math.round(d.answered / d.chats * 100) + '%' : 'None yet', 'amber', Send, 'new chats this month, we wrote last'],
          ['Won from campaigns', rs(d.won), 'green', IndianRupee, 'this month, boards too'],
        ]} />
      </>}
      <Tabs value={tab} onPick={go} items={[['whatsapp', 'WhatsApp', w.length || null], ['list', 'Campaigns', d?.camps.length], ['team', 'Team chats'], ['boards', 'QR boards', d?.boards], ['clients', 'Client QRs', d?.clients], ['send', 'Send to many'], ['groups', 'Groups', d?.groups], ['chatbot', 'Chatbot'], ['setup', 'Set-up']]} />
    </Page>
    <Old><div className={'cm cm-' + tab}><Suspense fallback={null}><Tool {...(tab === 'whatsapp' ? { waitTags: true } : tab === 'chatbot' ? { steps: true } : tab === 'team' ? { stay: true } : {})} /></Suspense></div></Old>
  </>
}
