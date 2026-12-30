// src/pages/v2/OpsTechApp.jsx — the field technician's app, built to the owner's Claude Design
// ("Adflux Operations v2"): header + Today / Faults / Me tabs + a full fault page.
// Real data only: ops_depots (assigned to me) / ops_screens / ops_tickets / ops_depot_contacts /
// ops_issue_types / work_sessions / call_logs / ops_my_uptime_pay.
// Renders as a fixed full-screen layer (z-index 100) INSIDE V2AppShell so the shell's background
// GPS + push enrolment stay mounted. All CSS is scoped under .ox (ops2.css).
// Not built on purpose: offline queue, planned visit order by distance, spare parts, GPS arrival
// ("I reached" is saved as a note on the tickets).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import useAutoRefresh from '../../hooks/useAutoRefresh'
import { istTodayISO } from '../../utils/istDate'
import { isOnHours } from '../../utils/opsHours'
import { estVariable } from '../../utils/opsPay'
import { fixedStats, monthFixedQuery } from '../../utils/opsFixed'
import { dialPhone } from '../../utils/openExternal'
import { openWhatsApp } from '../../utils/whatsapp'
import { normalizeIndianPhone } from '../../utils/phone'
import { captureGps } from '../../utils/captureGps'
import DepotContactsModal from '../../components/ops/DepotContactsModal'
import OpsEveningCard from '../../components/ops/OpsEveningCard'
import CoachActions from '../../components/coach/CoachActions'
import { useAuthStore } from '../../store/authStore'
import '../../components/ops2/ops2.css'
import { isOpsNew } from '../../utils/opsTrial'
import { SlipsSheet, LeaveSheet, CallsSheet, WorkSheet } from '../../components/ops2/MeSheets'
import UserAvatar from '../../components/common/UserAvatar'
import { confirmDialog } from '../../components/v2/ConfirmDialog'
import { Ic, Bi, Btn, Pill, Tile, Ring, Hero, StatTile, Card, Seg, Sel, Bar, ScrTile, Sheet, Toast, useToast, Photo, Swipe, LangToggle, G } from '../../components/ops2/ui'

const NIL = '00000000-0000-0000-0000-000000000000'
const ago = (iso) => (iso ? Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)) : 0)
const age = m => m >= 1440 ? `${Math.floor(m / 1440)}d ${Math.floor(m % 1440 / 60)}h` : m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`
const inr = n => 'Rs ' + Math.round(n).toLocaleString('en-IN')
const hhmm = iso => (iso ? new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '')
// 12-hour time for the new pages (brand guideline: 4:30 PM).
const hm12 = iso => (iso ? new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }) : '')
const dd = iso => (iso ? new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }) : '')
// Last word of the CMS screen name ("ANKLESHWAR P2" -> "P2", "DWARKA 10" -> "10").
const scrTag = name => String(name || '').trim().split(/\s+/).pop()
// extra spaces in a screen name ("MORBI  9") put it first; squash them before sorting
const sortName = n => String(n || '').trim().replace(/\s+/g, ' ')
const numSort = (a, b) => sortName(a.name).localeCompare(sortName(b.name), undefined, { numeric: true })

const SRC = {
  auto: ['સ્ક્રીન બંધ', 'Screen offline', 'monoff'], cam: ['કેમેરા બંધ', 'Camera off', 'camoff'],
  timer: ['રાત્રે ચાલુ', 'On after 9 PM', 'moon'], photo: ['લાઇવ ફોટો', 'Live photo', 'camera'], manual: ['જાતે નોંધ્યું', 'Logged by tech', 'pencil'],
}
const STAT = { open: ['ખુલ્લું', 'Open', 'da', 'circle'], work: ['કામ ચાલુ', 'In process', 'in', 'loader'], cant: ['ઠીક ન થયું', "Can't fix", 'wa', 'flag'], fixed: ['ઠીક થયું', 'Fixed', 'ok', 'checkc'] }
const ICON_FOR = [[/power|electric|વીજ|પાવર/i, 'zap'], [/bill|બિલ/i, 'rupee'], [/soft|સોફ્ટ/i, 'mon'], [/wir|વાયર/i, 'plug'], [/internet|ethernet|net/i, 'wifi'], [/timer|ટાઈમર/i, 'clock'], [/bird|nest|pigeon|પક્ષી/i, 'feather'], [/switch|સ્વિચ/i, 'toggle'], [/display|damage|blank|તૂટ/i, 'monoff'], [/camera|કેમેરા/i, 'camera'], [/clean|dust|સફાઈ/i, 'drop']]
// A camera ticket = camera-off alert, or a fault picked as "Camera faulty". It lives in its own tab.
const isCamTicket = t => t.source === 'auto_camera' || t.type === 'camera_fault' || /camera/i.test(t.cause || '')
const iconOf = (en) => (ICON_FOR.find(([re]) => re.test(en || '')) || [0, 'alert'])[1]
// Which kind of person to call for which problem (same rule as the old station screen).
const CALL_RULES = [[/clean|bird|pigeon|nest|dust/i, /clean|safai|સફાઈ/i], [/bill|internet|ethernet|software|network/i, /depot|ડેપો|office/i], [/./, /electric|ઇલેક્ટ્રિશિયન/i]]
// Office numbers that apply to every station (not saved per depot): hardware / screen service and accounts.
const CENTRAL = [
  [/damage|display|blank|camera|\btv\b/i, { id: 'central-hw', name: 'Hardware / screen service', role_en: 'Hardware / screen service', role_gu: 'હાર્ડવેર / સ્ક્રીન સર્વિસ', phone: '6353774918' }],
  [/bill/i, { id: 'central-acc', name: 'Accounts', role_en: 'Accounts', role_gu: 'એકાઉન્ટ્સ', phone: '8980880889' }],
]
const centralFor = issueEn => CENTRAL.filter(([re]) => re.test(issueEn || '')).map(([, c]) => c)
const contactsFor = (issueEn, contacts) => [...centralFor(issueEn), ...depotContactsFor(issueEn, contacts)]
function depotContactsFor(issueEn, contacts) {
  if (!contacts.length) return []
  for (const [issueRe, roleRe] of CALL_RULES) {
    if (!issueRe.test(issueEn || '')) continue
    const hit = contacts.filter(c => roleRe.test(`${c.role_en || ''} ${c.role_gu || ''}`))
    if (hit.length) return hit
  }
  return contacts.slice(0, 1)
}

export default function OpsTechApp() {
  const { profile } = useAuth()
  const uid = profile?.id
  const nav = useNavigate()
  const [toast, show] = useToast()
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState('')
  const [d, setD] = useState({ depots: [], screens: [], tickets: [], contacts: [], issues: [], checkedIn: true, checkInAt: null, pay: null, calls: 0, month: null })
  const [tab, setTab] = useState('today')
  const [openId, setOpenId] = useState(null)
  const [bell, setBell] = useState(false)
  const [ft, setFt] = useState('open')
  const [kind, setKind] = useState('all')   // new look: All / Screen off / Live photo chips
  const [cityQ, setCityQ] = useState('')   // Phase 600 - city search on the Faults / Camera lists
  const [vp, setVp] = useState('off')
  const [sheet, setSheet] = useState(null)
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine)
  const onHours = isOnHours()
  const nw = isOpsNew(profile)   // new look (ops_simple.html); old look for everyone else

  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    window.addEventListener('online', on); window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])

  const load = useCallback(async () => {
    if (!uid) return
    try {
      const today = istTodayISO()
      const dayStart = `${today}T00:00:00+05:30`
      const monthStart = `${today.slice(0, 8)}01T00:00:00+05:30`
      const dRes = await supabase.from('ops_depots').select('id, name, lat, lng').eq('assigned_to', uid).eq('is_active', true).order('name')
      if (dRes.error) throw dRes.error
      const depots = dRes.data || []
      const ids = depots.length ? depots.map(x => x.id) : [NIL]
      const [sRes, tRes, cRes, iRes, wRes, payRes, callRes, mRes] = await Promise.all([
        supabase.from('ops_screens').select('id, name, status, camera_active, last_response_at, depot_id').in('depot_id', ids).eq('is_active', true),
        supabase.from('ops_tickets').select('id, depot_id, screen_id, type, source, status, cause, notes, created_at, updated_at, resolved_at, cant_fix_reason, cant_fix_at, issue_type_id, photo_path, fix_photo_path, requested_by').eq('assigned_to', uid).in('status', ['open', 'in_progress', 'resolved'])
          // Phase 945: a started job never drops off his list, however old; the same for an open photo job (947) and one fixed today
          .or(`created_at.gte.${new Date(Date.now() - 30 * 86400000).toISOString()},status.eq.in_progress,and(type.eq.photo_request,status.eq.open),resolved_at.gte.${new Date(dayStart).toISOString()}`).order('created_at'),
        supabase.from('ops_depot_contacts').select('id, depot_id, role_en, role_gu, name, phone, display_order').in('depot_id', ids).order('display_order'),
        supabase.from('ops_issue_types').select('id, issue_en, issue_gu, solution_en, solution_gu, display_order').eq('is_active', true).order('display_order'),
        supabase.from('work_sessions').select('id, check_in_at').eq('user_id', uid).eq('work_date', today).maybeSingle(),
        supabase.rpc('ops_my_uptime_pay'),
        supabase.from('call_logs').select('id', { count: 'exact', head: true }).eq('user_id', uid).gte('call_at', monthStart),
        monthFixedQuery(supabase, uid),
      ])
      const bad = [sRes, tRes, cRes, iRes].find(r => r.error)
      if (bad) throw bad.error
      setD({
        depots, screens: sRes.data || [], tickets: tRes.data || [], contacts: cRes.data || [], issues: iRes.data || [],
        checkedIn: !!wRes.data?.check_in_at, checkInAt: wRes.data?.check_in_at || null,
        pay: payRes.error ? null : (Array.isArray(payRes.data) ? payRes.data[0] : payRes.data) || null,
        calls: callRes.count || 0,
        month: mRes.error ? null : fixedStats(mRes.data),
      })
      setErr('')
    } catch (e) { setErr(e?.message || 'load failed') } finally { setLoading(false) }
  }, [uid])
  useEffect(() => { load() }, [load])
  useAutoRefresh(load, { userId: uid, enabled: !!uid, pollSeconds: 60 })

  // ───────── derived: stations, faults ─────────
  const stations = useMemo(() => d.depots.map(dep => {
    const scr = d.screens.filter(s => s.depot_id === dep.id).sort(numSort).map((s, i) => ({ ...s, n: i + 1, lbl: scrTag(s.name) || String(i + 1) }))
    return { ...dep, scr, n: scr.length }
  }), [d.depots, d.screens])
  const stById = useMemo(() => Object.fromEntries(stations.map(s => [s.id, s])), [stations])

  const faults = useMemo(() => {
    const out = []
    const inProc = d.tickets.filter(t => t.status === 'in_progress' && t.type !== 'photo_request')
    const procScreens = new Set(inProc.map(t => t.screen_id).filter(Boolean))
    const dayStart = Date.parse(`${istTodayISO()}T00:00:00+05:30`)
    for (const st of stations) {
      for (const isCam of [false, true]) {
        const mine = inProc.filter(t => t.depot_id === st.id && isCamTicket(t) === isCam)
        if (!mine.length) continue
        const scrIdx = st.scr.filter(s => mine.some(t => t.screen_id === s.id)).map(s => s.n)
        const cant = mine.some(t => t.cant_fix_reason)
        out.push({ id: `${st.id}:${isCam ? 'camwork' : 'work'}`, st: st.id, scr: scrIdx, scrIds: mine.map(t => t.screen_id), src: isCam ? 'cam' : 'auto', status: cant ? 'cant' : 'work', age: ago(mine[0].created_at), tickets: mine, cant: mine.find(t => t.cant_fix_reason)?.cant_fix_reason })
      }
      if (onHours) {
        const off = st.scr.filter(s => s.status === 'offline' && !procScreens.has(s.id))
        if (off.length) {
          const oldest = off.map(s => ago(s.last_response_at)).sort((a, b) => b - a)[0]
          out.push({ id: `${st.id}:open`, st: st.id, scr: off.map(s => s.n), scrIds: off.map(s => s.id), src: 'auto', status: 'open', age: oldest || 0, tickets: [] })
        }
        const cam = st.scr.filter(s => s.status === 'online' && s.camera_active === false && !procScreens.has(s.id))
        if (cam.length) out.push({ id: `${st.id}:cam`, st: st.id, scr: cam.map(s => s.n), scrIds: cam.map(s => s.id), src: 'cam', status: 'open', age: 0, tickets: [] })
      } else {
        const on = st.scr.filter(s => s.status === 'online' && !procScreens.has(s.id))
        if (on.length) out.push({ id: `${st.id}:timer`, st: st.id, scr: on.map(s => s.n), scrIds: on.map(s => s.id), src: 'timer', status: 'open', age: 0, tickets: [] })
      }
    }
    for (const t of d.tickets.filter(t => t.type === 'photo_request' && t.status !== 'resolved')) {
      const st = stById[t.depot_id]; if (!st) continue
      const sc = st.scr.find(s => s.id === t.screen_id)
      out.push({ id: `p:${t.id}`, st: st.id, scr: sc ? [sc.n] : [], scrIds: sc ? [sc.id] : [], src: 'photo', status: 'open', age: ago(t.created_at), asked: Date.parse(t.updated_at || t.created_at), tickets: [t], note: t.notes || 'Live photo for a client campaign' })
    }
    // fixed today (my tickets resolved today)
    const doneT = d.tickets.filter(t => t.status === 'resolved' && t.resolved_at && Date.parse(t.resolved_at) >= dayStart && t.type !== 'photo_request')
    const byDep = {}
    doneT.forEach(t => { const k = `${t.depot_id}|${isCamTicket(t) ? 'cam' : 'auto'}`; (byDep[k] = byDep[k] || []).push(t) })
    for (const [k, ts] of Object.entries(byDep)) {
      const [did, kind] = k.split('|'); const st = stById[did]; if (!st) continue
      out.push({ id: `${did}:${kind === 'cam' ? 'camfixed' : 'fixed'}`, st: did, scr: st.scr.filter(s => ts.some(t => t.screen_id === s.id)).map(s => s.n), scrIds: ts.map(t => t.screen_id), src: kind, status: 'fixed', age: ago(ts[0].resolved_at), tickets: ts, by: 'You' })
    }
    return out
  }, [stations, stById, d.tickets, onHours])

  const openFault = openId && faults.find(f => f.id === openId)
  useEffect(() => { if (openId && !openFault && !loading) setOpenId(null) }, [openId, openFault, loading])
  // Phase 970: a nudge opens that station's screen-off fault
  const [sp, setSp] = useSearchParams(), nudged = sp.get('station')
  useEffect(() => { if (nudged) load() }, [nudged, load])   // the app may have been open with older data
  useEffect(() => {
    const f = nudged && !loading && faults.find(x => x.st === nudged && x.src === 'auto' && x.status !== 'fixed')
    if (f) { setOpenId(f.id); setSp({}, { replace: true }) }
  }, [nudged, loading, faults, setSp])

  const offN = stations.reduce((a, s) => a + s.scr.filter(x => x.status === 'offline').length, 0)
  const totalScr = stations.reduce((a, s) => a + s.n, 0)
  const fixedN = faults.filter(f => f.status === 'fixed' && f.src !== 'cam').length   // Phase 945: the same cards the Faults tab lists under Fixed
  const workN = faults.filter(f => f.status === 'work' || f.status === 'cant').length
  const avgFixM = d.month?.avgMin || 0

  const doCheckIn = async () => {
    try {
      const today = istTodayISO()
      const gps = await captureGps().catch(() => null)
      const { data: ex } = await supabase.from('work_sessions').select('id').eq('user_id', uid).eq('work_date', today).maybeSingle()
      const payload = { check_in_at: new Date().toISOString(), check_in_gps_lat: gps?.lat || null, check_in_gps_lng: gps?.lng || null }
      const { error } = ex
        ? await supabase.from('work_sessions').update(payload).eq('user_id', uid).eq('work_date', today)
        : await supabase.from('work_sessions').insert([{ user_id: uid, work_date: today, ...payload }])
      if (error) throw error
      show({ t: 'હાજરી પૂરી · Checked in' }); load()
    } catch (e) { show({ t: e?.message || 'Check-in failed', icon: 'alert' }) }
  }

  // new look: open counts on the bottom menu (red dots in the design)
  // new look: every tab opens at the top (it kept the last tab's scroll, cutting off the first card)
  const bodyRef = useRef(null)
  useEffect(() => { if (nw && bodyRef.current) bodyRef.current.scrollTop = 0 }, [tab, nw])
  const navN = useMemo(() => { const o = faults.filter(f => f.status !== 'fixed'); return { faults: o.filter(f => f.src !== 'cam').length, cams: o.filter(f => f.src === 'cam').length } }, [faults])
  const alerts = useMemo(() => {
    const live = faults.filter(f => f.status !== 'fixed')
    if (!nw) return live.sort((a, b) => (b.src === 'photo') - (a.src === 'photo') || b.age - a.age)
    // new look: one card per station per kind (screens / camera), every photo job on its own (two clients can want the same station); keep the open one, else most screens, else oldest (owner 19 Dec 2026)
    const kind = f => f.src === 'cam' ? 'cam' : f.src === 'photo' ? 'photo' : 'scr'
    const best = new Map()
    for (const f of live.slice().sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.scr.length - a.scr.length || b.age - a.age)) {
      const k = kind(f) === 'photo' ? f.id : f.st + '|' + kind(f); if (!best.has(k)) best.set(k, f)
    }
    return [...best.values()].sort((a, b) => (b.src === 'photo') - (a.src === 'photo') || b.age - a.age)
  }, [faults, nw])
  const oldHeader = (
    <div className="row" style={{ justifyContent: 'space-between', padding: '8px 16px', minHeight: 56 }}>
      <span className="row" style={{ gap: 10 }}><Btn kind="gh" icon="menu" title="Menu" onClick={() => window.dispatchEvent(new Event('open-shell-drawer'))} /><span className="logo">A</span><Bi g="ઓપરેશન" e={profile?.name || ''} /></span>
      <span className="row" style={{ gap: 6 }}><span className="ltsm"><LangToggle /></span>{!online && <Pill tone="wa" icon="wifioff">નેટ નથી</Pill>}<span style={{ position: 'relative' }}><Btn kind="gh" icon="bell" title="Alerts" onClick={() => setBell(true)} />{alerts.length > 0 && <span className="num" style={{ position: 'absolute', top: 4, right: -4, minWidth: 18, height: 18, borderRadius: 999, background: 'var(--r, #ef4444)', color: '#fff', fontSize: 12, display: 'grid', placeItems: 'center', padding: '0 4px', pointerEvents: 'none' }}>{alerts.length > 9 ? '9+' : alerts.length}</span>}</span></span>
    </div>)

  const header = nw ? <NewHeader profile={profile} online={online} alerts={alerts.length} onMe={() => window.dispatchEvent(new Event('open-shell-drawer'))} onBell={() => setBell(true)} /> : oldHeader

  let body
  if (loading) body = <div className="mu" style={{ textAlign: 'center', padding: 40 }}><Bi g="લોડ થાય છે…" e="Loading" center /></div>
  else if (err) body = <div className="errrow"><Ic n="alert" /><span style={{ flex: 1 }}>{err}</span><Btn sm onClick={load}>Retry</Btn></div>
  else if (!stations.length) body = <div className="card" style={{ padding: 18, display: 'flex', gap: 12 }}><Tile n="pin" s={40} /><Bi g="તમને હજી કોઈ સ્ટેશન સોંપાયું નથી. હેડને સોંપવા કહો." e="No station is assigned to you yet. Ask the head to assign stations." /></div>
  else if (tab === 'today' && nw) {
    body = <NewToday faults={faults} stById={stById} d={d} onHours={onHours} offN={offN} totalScr={totalScr} fixedN={fixedN} avgFixM={avgFixM} doCheckIn={doCheckIn}
      open={setOpenId} go={(t, f, k) => { setFt(f); if (k) { setKind(k); setCityQ('') } setTab(t) }} log={() => setSheet({ k: 'log' })} />
  } else if (tab === 'today') {
    const live = faults.filter(f => f.status !== 'fixed')
    const plan = live.filter(f => f.src !== 'photo').sort((a, b) => (b.status === 'open') - (a.status === 'open') || b.scr.length - a.scr.length || b.age - a.age)
    const jobs = live.filter(f => f.src === 'photo')
    const uptime = d.pay?.has_data === false ? null : d.pay?.uptime_pct
    body = <div style={{ display: 'grid', gap: 10 }}>
      {!onHours
        ? <Hero icon="moon" eyebrow="આજનો ચાલુ સમય · Uptime" value={uptime != null ? `${Number(uptime).toFixed(1)}%` : '—'} sub="7 AM – 9 PM · રાત્રે સ્ક્રીન આરામ કરે છે" />
        : <Hero icon="monoff" eyebrow="બંધ સ્ક્રીન · Screens off" value={offN} unit={`/ ${totalScr}`} sub={<><span className="num">{new Set(plan.map(f => f.st)).size}</span> <G t="સ્ટેશન · stations to visit" /></>} />}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,minmax(0,1fr))', gap: 8 }}>
        <StatTile icon="loader" tone="in" value={workN} label={<Bi g="કામ ચાલુ" e="In process" />} onClick={() => { setFt('work'); setTab('faults') }} />
        <StatTile icon="checkc" tone="ok" value={fixedN} label={<Bi g="આજે ઠીક" e="Fixed today" />} onClick={() => { setFt('fixed'); setTab('faults') }} />
        <StatTile icon="clock" tone="wa" value={avgFixM ? age(avgFixM) : '—'} label={<Bi g="સરેરાશ સમય" e="Avg fix time" />} />
      </div>
      {onHours && (d.checkedIn
        ? <div className="okrow"><Ic n="checkc" /><Bi g="ફરજ પર" e={<>On duty since <span className="mono">{hhmm(d.checkInAt)}</span></>} /></div>
        : <section className="card" style={{ padding: 14, display: 'grid', gap: 10, borderColor: 'var(--y)' }}>
          <div className="row" style={{ justifyContent: 'space-between' }}><Bi g="હાજરી પૂરી નથી" e="Not checked in" /></div>
          <Swipe g="હાજરી માટે સ્વાઇપ કરો" e="Swipe to check in" onDone={doCheckIn} />
          <div className="mu sm"><G t="11:30 પછી અડધો દિવસ · After 11:30 it is a half day" /></div></section>)}
      {!onHours && <div className="card" style={{ padding: 16, display: 'flex', gap: 12, alignItems: 'flex-start' }}><Tile n="moon" s={40} /><Bi g="રાત્રે 9 થી સવારે 7 સ્ક્રીન આરામ કરે છે. રાત્રે કંઈ ગણાતું નથી." e="Screens rest 9 PM to 7 AM. Off at night is normal. Only a screen still on after 9 PM is a timer fault." /></div>}
      <div className="row" style={{ justifyContent: 'space-between', marginTop: 4 }}><span className="lbl"><G t="આજની મુલાકાત · Visit plan" /></span></div>
      {(() => {
        const offPlan = plan.filter(f => f.src !== 'cam'), camPlan = plan.filter(f => f.src === 'cam'), vpe = (vp === 'off' && offPlan.length === 0 && camPlan.length > 0) ? 'cam' : vp, shown = vpe === 'cam' ? camPlan : offPlan
        return <>
          <Seg full value={vpe} onChange={setVp} opts={[['off', <Bi g="સ્ક્રીન બંધ" e={<><span className="num">{offPlan.length}</span> Screen offline</>} />], ['cam', <Bi g="કૅમેરા બંધ" e={<><span className="num">{camPlan.length}</span> Camera off</>} />]]} />
          {shown.length === 0 && <div className="okrow"><Ic n="checkc" /><Bi g={vpe === 'cam' ? 'બધા કૅમેરા ચાલુ છે' : 'બધા સ્ક્રીન ચાલુ છે'} e={vpe === 'cam' ? 'All cameras are working' : 'All screens are working'} /></div>}
          {shown.map((f, i) => <VisitCard nw={nw} key={f.id} f={f} i={i} st={stById[f.st]} onOpen={() => setOpenId(f.id)} />)}
        </>
      })()}
      {jobs.length > 0 && <span className="lbl" style={{ marginTop: 4 }}><G t="બીજું કામ · Other jobs" /></span>}
      {jobs.map(f => <VisitCard nw={nw} key={f.id} f={f} st={stById[f.st]} onOpen={() => setOpenId(f.id)} />)}
      <OpsEveningCard lang={(typeof localStorage !== 'undefined' && localStorage.getItem('ops2_lang')) || 'en'} />
      {/* Phase 576 — evening coach: 3 named actions for the next working day (after 7 PM) */}
      <CoachEvening />
    </div>
  } else if (tab === 'faults' || tab === 'cams') {
    const qq = cityQ.trim().toLowerCase()
    const pool = faults.filter(f => (f.src === 'cam') === (tab === 'cams'))
      .filter(f => !qq || String(stById[f.st]?.name || '').toLowerCase().includes(qq))   // station name carries the city
      .filter(f => !nw || tab === 'cams' || kind === 'all' || (kind === 'photo') === (f.src === 'photo'))
    const list = pool.filter(f => ft === 'open' ? ['open', 'cant'].includes(f.status) : ft === 'work' ? f.status === 'work' : f.status === 'fixed')
    const cnt = k => pool.filter(f => k === 'open' ? ['open', 'cant'].includes(f.status) : k === 'work' ? f.status === 'work' : f.status === 'fixed').length
    body = <div style={{ display: 'grid', gap: 14 }}>
      <input className="inp" type="search" inputMode="search" placeholder="શહેર શોધો · Search city" aria-label="Search city" value={cityQ} onChange={e => setCityQ(e.target.value)} />
      {nw && tab === 'faults' && <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>{[['all', 'grid', 'બધા', 'All'], ['scr', 'monoff', 'સ્ક્રીન', 'Screen off'], ['photo', 'camera', 'ફોટો', 'Live photo']].map(([k, i, g, e]) => <button key={k} className={'chip' + (kind === k ? ' on' : '')} aria-pressed={kind === k} onClick={() => setKind(k)}><Ic n={i} s={16} /><G t={`${g} · ${e}`} /> <span className="num">{faults.filter(f => f.src !== 'cam' && f.status !== 'fixed' && (!qq || String(stById[f.st]?.name || '').toLowerCase().includes(qq)) && (k === 'all' || (k === 'photo') === (f.src === 'photo'))).length}</span></button>)}</div>}
      <Seg full value={ft} onChange={setFt} opts={['open', 'work', 'fixed'].map(k => [k, <Bi g={STAT[k][0]} e={<><span className="num">{cnt(k)}</span> {STAT[k][1]}</>} />])} />
      {list.length === 0 && <div className="card" style={{ padding: 18 }}>{qq ? <Bi g="આ શહેરમાં કંઈ નથી" e={`Nothing for "${cityQ.trim()}"`} /> : <Bi g="અહીં કંઈ નથી" e="Nothing here" />}</div>}
      {list.map(f => <VisitCard nw={nw} key={f.id} f={f} st={stById[f.st]} onOpen={() => setOpenId(f.id)} />)}
      <Btn lg full icon="plus" onClick={() => setSheet({ k: 'log' })}><G t="ચાલુ સ્ક્રીનમાં સમસ્યા · Problem on a working screen" /></Btn>
    </div>
  } else {
    const me = <TechMe nw={nw} stations={stations} d={d} avgFixM={avgFixM} monthFixed={d.month ? d.month.n : '—'} nav={nav} uid={uid} show={show} />
    body = me
  }

  return (
    <div className="ox"><div className={'tech' + (nw ? ' nw' : '')}>
      {header}
      {!online && <div className="offb"><Ic n="wifioff" /><Bi g="નેટવર્ક નથી. સેવ થશે નહીં." e="No signal. Changes cannot be saved until signal returns." /></div>}
      <div ref={bodyRef} style={{ flex: 1, overflowY: 'auto', padding: 12 }}>{body}</div>
      <nav className="bnav">{[['today', 'home', 'આજે', 'Today'], ['faults', 'list', 'ફોલ્ટ', 'Faults'], ['cams', 'camera', 'કેમેરા', 'Camera'], ['me', 'user', 'મારું', 'Me']].map(([k, i, g, e]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setOpenId(null) }} aria-current={tab === k}><Ic n={i} s={22} />{nw && navN[k] > 0 && <span className="bdg num" aria-label={`${navN[k]} open`}>{navN[k] > 9 ? '9+' : navN[k]}</span>}<Bi g={g} e={e} center /></button>)}</nav>
      {openFault && <FaultPage key={openFault.id} nw={nw} f={openFault} st={stById[openFault.st]} d={d} uid={uid} onHours={onHours} back={() => setOpenId(null)} reload={load} show={show} setTabFixed={() => { setOpenId(null); setFt('fixed'); setTab(openFault.src === 'cam' ? 'cams' : 'faults') }} />}
      {sheet && sheet.k === 'log' && <LogSheet stations={stations} issues={d.issues} contacts={d.contacts} uid={uid} onClose={() => setSheet(null)} onDone={() => { setSheet(null); show({ t: 'નોંધાયું · Fault logged' }); load() }} show={show} />}
      {bell && <Sheet title={<Bi g="એલર્ટ" e="Alerts" />} onClose={() => setBell(false)}>
        <div style={{ display: 'grid', gap: 10 }}>
          {alerts.length === 0 && <div className="okrow"><Ic n="checkc" /><Bi g="કોઈ નવો એલર્ટ નથી" e="Nothing needs you right now" /></div>}
          {alerts.slice(0, 20).map(f => <VisitCard nw={nw} key={f.id} f={f} i={null} st={stById[f.st]} onOpen={() => { setBell(false); setOpenId(f.id) }} />)}
        </div>
      </Sheet>}
      <Toast m={toast} />
    </div></div>
  )
}

function VisitCard({ nw, f, i, st, onOpen }) {
  if (!st) return null
  const job = f.src === 'photo'
  // in-process or can't-fix ticket: count only screens still offline (the rest came back)
  const onJob = f.status === 'work' || f.status === 'cant'
  const nBad = onJob ? f.scrIds.filter(id => st.scr.find(x => x.id === id)?.status !== 'online').length : f.scr.length
  const tone = f.status === 'cant' ? 'wa' : job ? 'in' : nw && f.src === 'cam' ? 'wa' : nBad >= 3 ? 'da' : 'wa'
  // new look: mark the real screen positions and print their numbers (two cards for one station were looking like a repeat)
  const badScr = st.scr.filter(x => f.scrIds?.includes(x.id) && (!onJob || x.status !== 'online'))
  const badN = new Set(badScr.map(x => x.n)); const badLbl = badScr.map(x => x.lbl)
  return <button className={'card vcard v-' + tone} onClick={onOpen}>
    {i != null ? <span className="vnum num">{i + 1}</span> : <Tile n={SRC[f.src][2]} tone={tone} s={40} />}
    <div style={{ flex: 1, minWidth: 0, display: 'grid', gap: 6 }}>
      <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}><span style={{ display: 'grid', gap: 2, minWidth: 0 }}><span className="h" style={{ fontSize: 15, fontWeight: 600 }}>{st.name}</span><span className="mu sm"><Bi g={SRC[f.src][0]} e={SRC[f.src][1]} /></span></span>{!job && nBad > 0 && <Pill tone={tone} icon={f.src === 'cam' ? 'camoff' : 'monoff'}><span className="num">{nBad}</span>/<span className="num">{st.n}</span></Pill>}</div>
      {!job && st.n > 0 && <div className="vboxes" aria-hidden="true">{Array.from({ length: st.n }, (_, k) => <i key={k} className={(nw ? badN.has(k + 1) : k < nBad) ? (f.src === 'cam' ? 'cam' : 'off') : ''} />)}</div>}
      {nw && !job && badLbl.length > 0 && <span className="sm" style={{ fontWeight: 600 }}><G t={`સ્ક્રીન ${badLbl.join(', ')} · Screen ${badLbl.join(', ')}`} /></span>}
      {job && <div style={{ fontSize: 14 }}><Bi g={SRC.photo[0]} e={SRC.photo[1]} /> <span className="mu">· {f.note}</span></div>}
      <div className="row mu" style={{ gap: 10, flexWrap: 'wrap', fontSize: 13 }}>{f.age > 0 && <span className="row" style={{ gap: 4 }}><Ic n="clock" s={14} /><span className="num">{age(f.age)}</span></span>}<Pill tone={STAT[f.status][2]} icon={STAT[f.status][3]}><Bi g={STAT[f.status][0]} e={STAT[f.status][1]} /></Pill></div>
    </div></button>
}

function Stepper({ f, called }) {
  const i = { open: called ? 1 : 0, work: 2, cant: 2, fixed: 3 }[f.status]
  const L = [['ખુલ્લું', 'Open'], ['કૉલ', 'Called'], ['કામ', 'Working'], ['ઠીક', 'Fixed']]
  return <div className="stepper">{L.map(([g, e], k) => <div key={k} className={'stp' + (k < i ? ' done' : k === i ? (f.status === 'cant' ? ' cant' : ' cur') : '')}><span className="sc">{k < i ? <Ic n="check" s={14} /> : k === i && f.status === 'cant' ? <Ic n="flag" s={14} /> : k + 1}</span><Bi g={g} e={e} /></div>)}</div>
}

function ReasonGrid({ issues, value, onPick, short }) {
  const [all, setAll] = useState(false)
  const SHOW = 6
  const cut = short && !all && issues.length > SHOW + 1
  // keep a picked reason visible even when it sits past the first 6
  const list = cut ? [...issues.slice(0, SHOW), ...issues.slice(SHOW).filter(it => it.id === value)] : issues
  const grid = <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>{list.map(it => <button key={it.id} className={'rbtn' + (value === it.id ? ' on' : '')} aria-pressed={value === it.id} onClick={() => onPick(it.id)}><Tile n={iconOf(it.issue_en)} tone={value === it.id ? 'y' : 'n'} s={36} /><Bi g={it.issue_gu || it.issue_en} e={it.issue_en} /></button>)}</div>
  if (!short) return grid
  return <div style={{ display: 'grid', gap: 8 }}>{grid}
    {cut && <Btn full icon="cd" onClick={() => setAll(true)}><G t={`બધી ખરાબી બતાવો (${issues.length}) · Show all problems (${issues.length})`} /></Btn>}</div>
}

function CallBtn({ c, onCall, best }) {
  return <button className="callb" onClick={() => onCall(c)}><span className="calli"><Ic n="phone" s={22} /></span><span style={{ flex: 1, textAlign: 'left', minWidth: 0 }}><span style={{ display: 'block', fontWeight: 600 }}>{c.name || c.role_en || c.role_gu}</span>{c.name && (c.role_en || c.role_gu) && <span style={{ display: 'block', fontSize: 15, opacity: .85 }}>{c.role_gu && c.role_en && c.role_gu !== c.role_en ? <Bi g={c.role_gu} e={c.role_en} /> : (c.role_en || c.role_gu)}</span>}{best && <span style={{ display: 'block', fontSize: 13, opacity: .85 }}><G t="આ માટે યોગ્ય · best for this problem" /></span>}</span><span className="mono" style={{ fontSize: 14, opacity: .85 }}>{c.phone}</span></button>
}

async function uploadPhoto(depotId, prefix, file) {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase()
  const key = `${depotId}/${prefix}-${Date.now()}.${ext}`
  const up = await supabase.storage.from('ops-photos').upload(key, file, { upsert: false })
  if (up.error) throw up.error
  return key
}

function FaultPage({ nw, f, st, d, uid, onHours, back, reload, show, setTabFixed }) {
  const tm = nw ? hm12 : hhmm   // shown times only; saved notes keep hhmm
  const [sel, setSel] = useState(() => f.scrIds.filter(Boolean))
  const [reason, setReason] = useState(() => f.tickets[0]?.issue_type_id || (f.src === 'cam' ? (d.issues.find(x => /camera/i.test(x.issue_en))?.id || '') : ''))
  const [called, setCalled] = useState(null)
  const [call, setCall] = useState(null)
  const [before, setBefore] = useState(null)
  const [photo, setPhoto] = useState(null)
  const [sheet, setSheet] = useState(null)
  const [addNum, setAddNum] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  // Phase 614 - photo job can be closed by sending the photo on WhatsApp to the rep who asked
  const [asker, setAsker] = useState(null)
  const askerId = f.src === 'photo' ? f.tickets[0]?.requested_by : null
  useEffect(() => {
    if (!askerId) return
    supabase.from('users').select('name, whatsapp_number').eq('id', askerId).maybeSingle().then(({ data }) => setAsker(data || null))
  }, [askerId])
  if (!st) return null
  const issue = d.issues.find(x => x.id === reason)
  const contacts = d.contacts.filter(c => c.depot_id === st.id)
  const callList = reason ? contactsFor(issue?.issue_en, contacts) : []
  // Phase 600 - suggested numbers for the picked fault first, then every other station number
  const callAll = reason ? [...callList, ...contacts.filter(c => !callList.some(x => x.id === c.id))] : contacts
  const isJob = f.src === 'photo'
  const guard = async (fn) => { if (lock.current || busy) return; lock.current = true; setBusy(true); try { await fn() } catch (e) { show({ t: e?.message || 'Failed', icon: 'alert' }) } finally { lock.current = false; setBusy(false) } }

  const doCall = (c) => {
    const p = normalizeIndianPhone(c.phone).value || c.phone
    if (p) dialPhone(p)
    setCall(c)
  }
  const endCall = async () => {
    const c = call; setCall(null); setCalled(c.name || c.role_en)
    try { await supabase.from('call_logs').insert([{ user_id: uid, client_phone: String(c.phone || '').replace(/[^0-9]/g, '').slice(-10) || null, outcome: 'no_answer', notes: 'Station screen call', ops_ticket_id: f.tickets[0]?.id || null }]); show({ t: 'કૉલ નોંધાયો · Call logged' }) } catch { /* the dial already happened */ }
  }
  const startWork = (withCall) => guard(async () => {
    if (!sel.length || !reason) return
    const { data: dup } = await supabase.from('ops_tickets').select('screen_id').eq('source', 'manual').eq('status', 'in_progress').in('screen_id', sel)
    const taken = new Set((dup || []).map(r => r.screen_id))
    const ids = sel.filter(x => !taken.has(x))
    if (!ids.length) { show({ t: 'આ સ્ક્રીન પહેલેથી ચાલુ છે · Already in process', icon: 'alert' }); return }
    let photo_path = null
    if (before) photo_path = await uploadPhoto(st.id, 'before', before)
    const rows = ids.map(sid => ({ type: 'fault', source: 'manual', status: 'in_progress', depot_id: st.id, screen_id: sid, created_by: uid, assigned_to: uid, issue_type_id: issue.id, cause: issue.issue_en, notes: withCall && called ? `Called ${called}` : null, photo_path }))
    const { error } = await supabase.from('ops_tickets').insert(rows)
    if (error) throw error
    show({ t: 'કામ શરૂ · Work started' }); await reload()
  })
  const reached = () => guard(async () => {
    const hm = hhmm(new Date().toISOString())
    for (const t of f.tickets) await supabase.from('ops_tickets').update({ notes: [t.notes, `Reached station ${hm}`].filter(Boolean).join('\n') }).eq('id', t.id)
    show({ t: 'પહોંચ્યા · Arrival saved' }); await reload()
  })
  const fix = (file) => guard(async () => {
    for (const t of f.tickets) {
      const { error } = await supabase.rpc('ops_ticket_resolve', { p_ticket: t.id })
      if (error) { show({ t: 'સ્ક્રીન હજી બંધ છે · Screens are still offline', icon: 'alert' }); await reload(); return }
      if (file) { try { const key = await uploadPhoto(st.id, 'fix', file); await supabase.from('ops_tickets').update({ fix_photo_path: key }).eq('id', t.id) } catch { /* ticket is closed; photo is extra */ } }
    }
    setSheet(null); show({ t: 'ઠીક થયું · Fixed' }); await reload(); setTabFixed()
  })
  const cant = (why, note) => guard(async () => {
    for (const t of f.tickets) { const { error } = await supabase.rpc('ops_ticket_cant_fix', { p_ticket: t.id, p_reason: [why, note].filter(Boolean).join(': ') }); if (error) throw error }
    setSheet(null); show({ t: 'ઓફિસને મોકલ્યું · Sent to the office' }); await reload()
  })
  const sendOnWhatsApp = () => guard(async () => {
    const t = f.tickets[0]
    openWhatsApp(asker?.whatsapp_number || '', `Live photo · ${st.name}\n${String(t.notes || '').replace(/^\s*·\s*/, '')}`)
    const { error } = await supabase.from('ops_tickets').update({ status: 'resolved', resolved_at: new Date().toISOString(), notes: [t.notes, 'Photo sent on WhatsApp'].filter(Boolean).join('\n') }).eq('id', t.id)
    if (error) throw error
    show({ t: 'WhatsApp પર મોકલ્યું · Sent on WhatsApp' }); await reload(); setTabFixed()
  })
  const sendPhoto = () => guard(async () => {
    // the photo is optional (owner 26 Dec 2026); ask once, a finished job cannot be opened again
    if (!photo && !await confirmDialog({ title: 'ફોટો વગર પૂરું કરવું છે? · Finish without photo?', message: `${st.name} · ${f.note.split('\n')[0]}`, confirmLabel: 'પૂરું કરો · Finish', cancelLabel: 'પાછા · Back' })) return
    const t = f.tickets[0]
    const done = photo ? { photo_path: await uploadPhoto(st.id, 'photo', photo) } : { notes: [t.notes, 'Finished without photo'].filter(Boolean).join('\n') }
    const { error } = await supabase.from('ops_tickets').update({ ...done, status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', t.id)
    if (error) throw error
    show({ t: photo ? 'ફોટો મોકલ્યો · Photo sent' : 'કામ પૂરું · Job finished' }); await reload(); setTabFixed()
  })

  const story = []
  if (f.tickets[0]) story.push([dd(f.tickets[0].created_at) + ' ' + tm(f.tickets[0].created_at), 'loader', 'કામ શરૂ', 'Started work'])
  const seenNote = new Set()
  f.tickets.forEach(t => String(t.notes || '').split('\n').filter(Boolean).forEach(n => { if (seenNote.has(n)) return; seenNote.add(n); story.push([tm(t.created_at), /^Called/i.test(n) ? 'phone' : /^Reached/i.test(n) ? 'navi' : 'pencil', n, n]) }))
  if (f.tickets.some(t => t.cant_fix_reason)) story.push([dd(f.tickets.find(t => t.cant_fix_reason).cant_fix_at) + ' ' + tm(f.tickets.find(t => t.cant_fix_reason).cant_fix_at), 'flag', 'ઠીક ન થયું', "Can't fix: " + f.cant])
  if (f.status === 'fixed') story.push([tm(f.tickets[0]?.resolved_at), 'checkc', 'ઠીક થયું', 'Fixed'])

  const screensPick = <section style={{ display: 'grid', gap: 10 }}><span className="lbl"><G t="કઈ સ્ક્રીન? · Which screens" /></span>
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>{st.scr.map(s => { const faulty = f.scrIds.includes(s.id); return <ScrTile key={s.id} n={s.lbl} st={!onHours && f.src === 'timer' ? (faulty ? 'tm' : 'rest') : faulty && nw && f.src === 'cam' && s.status === 'online' ? 'cam' : faulty && !(f.status === 'work' && s.status === 'online') ? 'off' : s.status === 'online' ? 'on' : 'off'} sel={faulty && sel.includes(s.id)} onClick={faulty && f.status === 'open' ? () => setSel(sel.includes(s.id) ? sel.filter(x => x !== s.id) : [...sel, s.id]) : null} /> })}</div>
    <div className="row mu sm" style={{ gap: 14 }}><span className="row" style={{ gap: 6 }}><i className="lg t-da"></i><G t="બંધ · Off" /></span><span className="row" style={{ gap: 6 }}><i className="lg t-ok"></i><G t="ચાલુ · On" /></span>{nw && f.src === 'cam' && <span className="row" style={{ gap: 6 }}><i className="lg t-wa"></i><G t="કૅમેરા બંધ · Camera off" /></span>}</div></section>

  return <div className="push">
    <div className="row" style={{ padding: '8px 12px', gap: 8, borderBottom: '1px solid var(--bd)' }}><Btn kind="gh" icon="cl" title="Back" onClick={back} /><div style={{ flex: 1, minWidth: 0 }}>{nw ? <div style={{ display: 'grid', lineHeight: 1.25 }}><b className="h" style={{ fontSize: 18, fontWeight: 600 }}>{st.name}</b><span className="mu sm">{st.n} <G t={`સ્ક્રીન · screens · ${SRC[f.src][1]}`} /></span></div> : <Bi g={st.name} e={`${st.n} screens`} big />}</div></div>
    <div style={{ flex: 1, overflowY: 'auto', padding: 16, display: 'grid', gap: 18, alignContent: 'start' }}>
      {isJob ? <>
        <Card><div style={{ display: 'grid', gap: 12 }}><span className="row mu sm" style={{ gap: 6 }}><Ic n="camera" s={15} />Live photo</span><div style={{ fontSize: 19, fontWeight: 600 }}>{f.note}</div>{nw && f.tickets[0] && <div className="mu sm"><G t="માંગ્યું · Asked by" /> {asker?.name || '—'} · {dd(f.tickets[0].created_at)}, {hm12(f.tickets[0].created_at)}</div>}{f.scr.length > 0 && <div className="mu"><G t="સ્ક્રીન · Screen " /><span className="num">{f.scr.map(n => st.scr.find(x => x.n === n)?.lbl || n).join(', ')}</span></div>}</div></Card>
        <Photo label={<Bi g="જાહેરાત ચાલુ હોય ત્યારે ફોટો લો (વૈકલ્પિક)" e="Take it while the ad is on screen (optional)" />} file={photo} onFile={setPhoto} />
        <Btn kind="pri" lg full icon={photo ? 'send' : 'check'} disabled={busy} onClick={sendPhoto}><G t={photo ? 'ફોટો મોકલો · Send photo' : 'ફોટો વગર પૂરું કરો · Finish without photo'} /></Btn>
        {f.status === 'open' && <>
          <div className="mu" style={{ textAlign: 'center' }}><G t="અથવા · or" /></div>
          <Btn lg full icon="send" disabled={busy} onClick={sendOnWhatsApp}><G t={`WhatsApp પર ફોટો મોકલો · Send photo on WhatsApp${asker?.name ? ` · ${asker.name}` : ''}`} /></Btn>
          <div className="mu sm" style={{ textAlign: 'center' }}><G t="WhatsApp ખૂલશે, ફોટો જોડો અને મોકલો. કામ પૂરું ગણાશે. · WhatsApp opens: attach the photo and send. The task is marked done." /></div></>}
        <section style={{ display: 'grid', gap: 10 }}><span className="row" style={{ justifyContent: 'space-between' }}><span className="lbl"><G t="સ્ટેશનના નંબર · Station numbers" /></span><Btn sm icon="plus" onClick={() => setAddNum(true)}><G t="નવો નંબર · Add number" /></Btn></span>{contacts.length ? contacts.map(c => <CallBtn key={c.id} c={c} onCall={doCall} />) : <div className="warnrow"><Ic n="alert" /><Bi g="આ સ્ટેશનનો કોઈ નંબર નથી" e="No number saved for this station. Add one." /></div>}</section>
        {addNum && <DepotContactsModal depot={{ id: st.id, name: st.name }} lang={(typeof localStorage !== 'undefined' && localStorage.getItem('ops2_lang')) || 'en'} meId={uid} onClose={() => setAddNum(false)} onChanged={() => reload()} />}</> : <>
        <Stepper f={f} called={called} />
        {screensPick}
        {f.status === 'open' && <section style={{ display: 'grid', gap: 10 }}><span className="lbl"><G t="શું ખરાબી છે? · What is wrong" /></span><ReasonGrid issues={d.issues} value={reason} onPick={setReason} short={nw} /></section>}
        {issue && f.status === 'open' && issue.solution_en && <div className="okrow"><Ic n="check" /><Bi g={issue.solution_gu || issue.solution_en} e={issue.solution_en} /></div>}
        {f.status === 'open' && <section style={{ display: 'grid', gap: 10 }}><span className="row" style={{ justifyContent: 'space-between' }}><span className="lbl"><G t={nw ? 'કોને કૉલ કરવો · Who to call' : '3 · કોને કૉલ કરવો · Who to call'} /></span><Btn sm icon="plus" onClick={() => setAddNum(true)}><G t="નવો નંબર · Add number" /></Btn></span>{callAll.length ? callAll.map(c => <CallBtn key={c.id} c={c} onCall={doCall} best={nw && callList.some(x => x.id === c.id)} />) : <div className="warnrow"><Ic n="alert" /><Bi g="આ સ્ટેશનનો કોઈ નંબર નથી" e="No number saved for this station. Add one." /></div>}</section>}
        {addNum && <DepotContactsModal depot={{ id: st.id, name: st.name }} lang={(typeof localStorage !== 'undefined' && localStorage.getItem('ops2_lang')) || 'en'} meId={uid} onClose={() => setAddNum(false)} onChanged={() => reload()} />}
        {f.status === 'open' && <div style={{ display: 'grid', gap: 10 }}>
          <Photo label={<Bi g="પહેલાંનો ફોટો (વૈકલ્પિક)" e="Before photo (optional)" />} file={before} onFile={setBefore} />
          {nw
            ? <Btn kind="pri" lg full icon="loader" disabled={!reason || !sel.length || busy} onClick={() => startWork(!!called)}>{called ? <G t="કૉલ થયો, કામ શરૂ · Called, start work" /> : <G t="કામ શરૂ · Start work" />}</Btn>
            : <Btn kind="pri" lg full icon="arrow" disabled={!reason || !sel.length || busy} onClick={() => startWork(true)}><G t="કૉલ થયો, કામ શરૂ · Called, start work" /></Btn>}
          {!reason ? <div className="mu" style={{ textAlign: 'center' }}><G t="પહેલાં કારણ પસંદ કરો · Pick what is wrong first" /></div> : !called && !nw && <button className="lnk" style={{ justifySelf: 'center' }} onClick={() => startWork(false)}><G t="કૉલ વગર શરૂ કરો · Start without calling" /></button>}</div>}
        {(f.status === 'work' || f.status === 'cant') && <div style={{ display: 'grid', gap: 10 }}>
          {nw && f.tickets[0] && <div className="inforow"><Ic n="alert" /><span><b>{f.tickets[0].cause || SRC[f.src][1]}</b><br /><span className="mu sm"><G t="શરૂ · Started" /> {dd(f.tickets[0].created_at)}, {hm12(f.tickets[0].created_at)}</span></span></div>}
          {f.tickets.some(t => /Reached station/i.test(t.notes || '')) ? <div className="okrow"><Ic n="navi" /><Bi g="સ્ટેશને પહોંચ્યા" e="Reached station" /></div> : <Btn lg full icon="navi" disabled={busy} onClick={reached}><G t="હું સ્ટેશને પહોંચ્યો · I reached" /></Btn>}
          {nw ? (bk => <div className={bk === f.scrIds.length ? 'okrow' : 'warnrow'}><Ic n={bk === f.scrIds.length ? 'checkc' : 'clock'} /><span><b className="num">{bk} / {f.scrIds.length}</b> <G t="પાછા ચાલુ. · back on." /> <span className="sm"><G t="30 મિનિટ ચાલુ રહે તો આપમેળે ઠીક. · If it stays on for 30 minutes it is marked fixed by itself." /></span></span></div>)(f.scrIds.filter(id => st.scr.find(s => s.id === id)?.status === 'online').length)
            : <div className="mu sm" style={{ textAlign: 'center' }}>{f.scrIds.filter(id => st.scr.find(s => s.id === id)?.status === 'online').length} / {f.scrIds.length} પાછા ચાલુ · back online. 30 મિનિટ ચાલુ રહે તો આપમેળે ઠીક.</div>}
          {f.status === 'work' && <Btn kind={nw ? 'ok' : 'pri'} lg full icon={nw ? 'checkc' : 'camera'} onClick={() => setSheet('fix')}><G t="ઠીક થયું · Fixed" /></Btn>}
          {/* Phase 600 - every number for this station (was one 'Call again' to the first number only) */}
          <section style={{ display: 'grid', gap: 10 }}><span className="row" style={{ justifyContent: 'space-between' }}><span className="lbl"><G t="સ્ટેશનના નંબર · Station numbers" /></span><Btn sm icon="plus" onClick={() => setAddNum(true)}><G t="નવો નંબર · Add number" /></Btn></span>{contacts.length ? contacts.map(c => <CallBtn key={c.id} c={c} onCall={doCall} />) : <div className="warnrow"><Ic n="alert" /><Bi g="આ સ્ટેશનનો કોઈ નંબર નથી" e="No number saved for this station. Add one." /></div>}</section>
          {f.status === 'work' && <Btn kind="wa" lg full icon="flag" onClick={() => setSheet('cant')}><G t="ઠીક ન થાય – ઓફિસને કહો · Can’t fix" /></Btn>}</div>}
        {f.status === 'cant' && <div className="warnrow"><Ic n="flag" s={22} /><Bi g="ઓફિસને મોકલ્યું" e={f.cant || 'Sent to the office'} /></div>}
        {f.status === 'fixed' && <div className="okrow big"><Ic n="checkc" s={24} /><Bi g="ઠીક થયું" e="Fixed" />{nw && f.tickets[0]?.resolved_at && <b className="num" style={{ marginLeft: 'auto' }}>{hm12(f.tickets[0].resolved_at)}</b>}</div>}
        {story.length > 0 && <section style={{ display: 'grid', gap: 10 }}><span className="lbl">{nw ? <G t="શું થયું · What happened" /> : <G t="ફોલ્ટની વિગત · Fault story" />}</span><ol className="story">{story.map(([t, i, g, e], k) => <li key={k}><span className="sdot"><Ic n={i} s={14} /></span><div style={{ minWidth: 0 }}><Bi g={g} e={e} /><div className="mono mu sm">{t}</div></div></li>)}</ol></section>}</>}
    </div>
    {sheet === 'fix' && <FixSheet onClose={() => setSheet(null)} onSave={fix} busy={busy} />}
    {sheet === 'cant' && <CantSheet onClose={() => setSheet(null)} onSave={cant} busy={busy} />}
    {call && <div className="callov" role="dialog"><span className="calli" style={{ width: 88, height: 88 }}><Ic n="phone" s={36} /></span><Bi g="કૉલ થાય છે" e="Calling" center /><div className="h" style={{ fontSize: 28, fontWeight: 600 }}>{call.name || call.role_en}</div><div className="mono mu" style={{ fontSize: 18 }}>+91 {call.phone}</div><div style={{ flex: 1 }}></div><Btn kind="da" lg full icon="x" onClick={endCall}><G t="કૉલ બંધ કરો · End call" /></Btn></div>}
  </div>
}

function FixSheet({ onClose, onSave, busy }) {
  const [p, setP] = useState(null)
  return <Sheet title={<Bi g="ઠીક થયું" e="Fixed" />} onClose={onClose} footer={<Btn kind="pri" lg full icon="check" disabled={busy} onClick={() => onSave(p)}><G t="સાચવો · Save" /></Btn>}>
    <Photo label={<Bi g="પછીનો ફોટો (વૈકલ્પિક)" e="After photo (optional)" />} file={p} onFile={setP} /><div className="mu"><G t="હેડ અને માલિક આ ફોટો જોઈ શકે છે · Head and owner can see this photo." /></div></Sheet>
}
function CantSheet({ onClose, onSave, busy }) {
  const [w, setW] = useState(null); const [note, setNote] = useState('')
  const O = [['ઇલેક્ટ્રિશિયન જોઈએ', 'Needs electrician'], ['પાર્ટ જોઈએ', 'Needs a part'], ['ડેપો મંજૂરી નથી આપતું', 'Depot not allowing'], ['બીજું', 'Other']]
  return <Sheet title={<Bi g="ઠીક ન થાય" e="Can’t fix" />} onClose={onClose} footer={<Btn kind="pri" lg full icon="send" disabled={w == null || busy || (w === 3 && note.trim().length < 3)} onClick={() => onSave(O[w][1], note.trim())}><G t="ઓફિસને મોકલો · Send to office" /></Btn>}>
    <div style={{ display: 'grid', gap: 8 }}>{O.map(([g, e], i) => <button key={i} className={'rrow' + (w === i ? ' on' : '')} onClick={() => setW(i)}><Ic n={w === i ? 'checkc' : 'circle'} s={22} /><Bi g={g} e={e} /></button>)}</div>
    <textarea className="inp" rows={3} style={{ height: 'auto', padding: 12 }} placeholder="નોંધ · Note" value={note} onChange={e => setNote(e.target.value)}></textarea>
    <div className="mu sm">The office is told with this reason.</div></Sheet>
}

function LogSheet({ stations, issues, contacts = [], uid, onClose, onDone, show }) {
  const [stId, setStId] = useState(stations[0]?.id || '')
  const [scr, setScr] = useState([]); const [r, setR] = useState(null); const [file, setFile] = useState(null); const [busy, setBusy] = useState(false)
  const s = stations.find(x => x.id === stId)
  const save = async () => {
    if (busy) return; setBusy(true)
    try {
      const it = issues.find(x => x.id === r)
      const { data: dup } = await supabase.from('ops_tickets').select('screen_id').eq('source', 'manual').eq('status', 'in_progress').in('screen_id', scr)
      const taken = new Set((dup || []).map(x => x.screen_id)); const ids = scr.filter(x => !taken.has(x))
      if (!ids.length) { show({ t: 'આ સ્ક્રીન પહેલેથી ચાલુ છે · Already in process', icon: 'alert' }); return }
      const photo_path = file ? await uploadPhoto(stId, 'log', file) : null
      const { error } = await supabase.from('ops_tickets').insert(ids.map(sid => ({ type: 'fault', source: 'manual', status: 'in_progress', depot_id: stId, screen_id: sid, created_by: uid, assigned_to: uid, issue_type_id: it.id, cause: it.issue_en, photo_path })))
      if (error) throw error
      onDone()
    } catch (e) { show({ t: e?.message || 'Failed', icon: 'alert' }) } finally { setBusy(false) }
  }
  return <Sheet title={<Bi g="ચાલુ સ્ક્રીનમાં સમસ્યા" e="Problem on a working screen" />} onClose={onClose} footer={<Btn kind="pri" lg full icon="check" disabled={!scr.length || !r || busy} onClick={save}><G t="સાચવો · Save" /></Btn>}>
    <Sel label="Station" value={stId} onChange={v => { setStId(v); setScr([]) }} opts={stations.map(x => [x.id, x.name])} />
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: 8 }}>{(s?.scr || []).map(x => <ScrTile key={x.id} n={x.lbl} st={x.status === 'offline' ? 'off' : 'on'} sel={scr.includes(x.id)} onClick={() => setScr(scr.includes(x.id) ? scr.filter(y => y !== x.id) : [...scr, x.id])} />)}</div>
    <ReasonGrid issues={issues} value={r} onPick={setR} /><Photo label={<Bi g="ફોટો" e="Photo" />} file={file} onFile={setFile} />
    {/* Phase 614 - this station's numbers, tap to call */}
    <section style={{ display: 'grid', gap: 10 }}><span className="lbl"><G t="સ્ટેશનના નંબર · Station numbers" /></span>
      {contacts.filter(c => c.depot_id === stId).length ? contacts.filter(c => c.depot_id === stId).map(c => <CallBtn key={c.id} c={c} onCall={x => { const p = normalizeIndianPhone(x.phone).value || x.phone; if (p) dialPhone(p) }} />) : <div className="warnrow"><Ic n="alert" /><Bi g="આ સ્ટેશનનો કોઈ નંબર નથી" e="No number saved for this station." /></div>}</section></Sheet>
}

function TechMe({ nw, stations, d, avgFixM, monthFixed, nav, uid, show }) {
  const [stOpen, setStOpen] = useState(false)
  // Phase 944: leave cut and total from the pay engine, the same figures as My Performance; read once per visit, not on every refresh
  const [sal, setSal] = useState(null)
  useEffect(() => {
    let off = false
    const [y, m] = istTodayISO().split('-').map(Number)
    supabase.rpc('compute_monthly_salary', { p_user_id: uid, p_year: y, p_month: m }).then(({ data, error }) => { if (!off && !error && data) setSal(data) })
    return () => { off = true }
  }, [uid])
  const [sheet, setSheet] = useState(null)   // Phase 941: slips / leave / calls / work open here, not on the old pages
  const pay = d.pay; const has = pay && pay.has_data !== false && pay.uptime_pct != null
  const u = has ? Number(pay.uptime_pct) : null
  const salary = Number(pay?.salary) || 0
  const base = salary * 0.7; const vmax = salary * 0.3; const v = u != null ? estVariable(salary, u) : 0
  const pos = p => (p - 80) / 20 * 100
  const varFrac = u == null ? 0 : Math.max(0, Math.min(1, (u - 85) / 10))
  const leaveCut = Number(sal?.unpaid_deduction) || 0; const extra = (Number(sal?.incentive) || 0) + (Number(sal?.ta_da) || 0)
  const payRows = [['મૂળ પગાર', 'Base pay', sal ? Number(sal.base) || 0 : base], ['વધારાનો પગાર', 'Variable pay', sal ? Number(sal.variable) || 0 : v],
    ...(extra > 0 ? [['ખર્ચ અને બીજું', 'Claims and other', extra]] : []),
    ...(leaveCut > 0 ? [[`રજા કપાત, ${Number(sal.leave_days_unpaid) || 0} દિવસ`, `Leave cut, ${Number(sal.leave_days_unpaid) || 0} days`, -leaveCut]] : [])]
  const payCard = salary > 0 && <Card title={<Bi g="મને શું મળશે" e="What I earn" />} icon="rupee" tone="y">
      <div style={{ display: 'grid', gap: 12 }}>
        <div className="mu sm"><G t="ચાલુ સમય 85% થી 95% વચ્ચે વધારાનો પગાર વધે છે · Variable pay grows from 85% to 95% uptime" /></div>
        <div style={{ paddingTop: 6 }}><Bar v={u != null ? pos(u) : 0} tone="ok" h={14} marks={[pos(85), pos(95)]} /></div>
        <div style={{ position: 'relative', height: 40, fontSize: 14 }}><span className="mu" style={{ position: 'absolute', left: `${pos(85)}%`, transform: 'translateX(-50%)', textAlign: 'center' }}><b className="num" style={{ color: 'var(--tx)' }}>85%</b><br />Rs 0</span><span className="mu" style={{ position: 'absolute', left: `${pos(95)}%`, transform: 'translateX(-50%)', textAlign: 'center' }}><b className="num" style={{ color: 'var(--tx)' }}>95%</b><br />{inr(vmax)}</span></div>
        <div className="list">{payRows.map(([g, e, n]) => <div key={e} className="row" style={{ padding: '10px 0', justifyContent: 'space-between' }}><Bi g={g} e={e} /><span className="num" style={{ fontSize: 18 }}>{inr(n)}</span></div>)}
          <div className="row" style={{ padding: '12px 0 0', justifyContent: 'space-between' }}><Bi g="અંદાજિત કુલ" e="Estimated total" /><span className="num" style={{ fontSize: 26, fontWeight: 600, color: 'var(--y)' }}>{sal ? inr(Number(sal.net_payable) || 0) : '—'}</span></div></div>
      </div></Card>
  const links = [['file', 'પગાર સ્લિપ', 'Salary slips', 'slips'], ['cal', 'રજા માંગો', 'Ask for leave', 'leave'], ['phone', 'મારા કૉલ', 'My calls', 'calls'], ['brief', 'ઓફિસનું કામ', 'Work from office', 'work']]
  const close = () => setSheet(null)
  if (nw) return <div style={{ display: 'grid', gap: 10 }}>
    <div className="row" style={{ justifyContent: 'space-between' }}><span className="mu sm"><G t="ભાષા · Language" /></span><LangToggle /></div>
    <Hero icon="gauge" eyebrow="ચાલુ સમય · My uptime, this month" value={u != null ? u.toFixed(1) + '%' : '—'} sub="7 AM – 9 PM" right={u != null ? <Ring v={u} s={84} txt={<span className="num">{Math.round(varFrac * 100)}%</span>} lab="pay" /> : null} />
    {payCard}
    <Sh g="આ મહિને મેં શું કર્યું" e="What I did this month" />
    <div className="minis">{[[String(monthFixed), 'ઠીક', 'Fixed'], [avgFixM ? age(avgFixM) : '—', 'સરેરાશ', 'Avg fix time'], [String(d.calls), 'કૉલ', 'Calls']].map(([n, g, e]) => <div key={e} className="mini"><b className="num">{n}</b><G t={`${g} · ${e}`} /></div>)}</div>
    <div style={{ display: 'grid', gap: 8 }}>{links.map(([i, g, e, k]) => <More key={e} icon={i} onClick={() => setSheet(k)}><G t={`${g} · ${e}`} /></More>)}
      <More icon="pin" onClick={() => setStOpen(true)}><G t="મારા સ્ટેશન · My stations" /> · <b className="num">{stations.length}</b></More>
      <More icon="menu" onClick={() => window.dispatchEvent(new Event('open-shell-drawer'))}><G t="આખું મેનુ · Full menu" /></More></div>
    {sheet === 'slips' && <SlipsSheet onClose={close} />}
    {sheet === 'leave' && <LeaveSheet uid={uid} onClose={close} show={show} />}
    {sheet === 'calls' && <CallsSheet uid={uid} onClose={close} contacts={[...d.contacts.map(c => ({ ...c, depot: d.depots.find(x => x.id === c.depot_id) })), ...CENTRAL.map(([, c]) => c)]} />}
    {sheet === 'work' && <WorkSheet uid={uid} onClose={close} show={show} onOld={() => nav('/my-work')} />}
    {stOpen && <Sheet title={<G t="મારા સ્ટેશન · My stations" />} onClose={() => setStOpen(false)}><div className="list">{stations.map(st => <div key={st.id} className="row" style={{ justifyContent: 'space-between', padding: '12px 0', minHeight: 48 }}><b>{st.name}</b><span className="mu"><span className="num">{st.n}</span> <G t="સ્ક્રીન · screens" /></span></div>)}</div></Sheet>}
  </div>
  return <div style={{ display: 'grid', gap: 14 }}>
    <Hero icon="gauge" eyebrow="ચાલુ સમય · My uptime, this month" value={u != null ? u.toFixed(1) + '%' : '—'} sub="7 AM – 9 PM" right={u != null ? <Ring v={u} s={84} txt={<span className="num">{Math.round(varFrac * 100)}%</span>} lab="pay" /> : null} />
    <Card title={<Bi g="મેં શું કર્યું" e="What I did" />} icon="check" tone="ok" pad={false}><div className="list">{[['ઠીક કર્યા', 'Faults fixed', String(monthFixed)], ['સરેરાશ સમય', 'Avg fix time', avgFixM ? age(avgFixM) : '—'], ['કૉલ', 'Calls', String(d.calls)]].map(([g, e, n]) => <div key={e} className="row" style={{ padding: '12px 16px', justifyContent: 'space-between', minHeight: 56 }}><Bi g={g} e={e} /><span className="num" style={{ fontSize: 22, fontWeight: 600 }}>{n}</span></div>)}</div></Card>
    {payCard}
    <div className="card list">{[['file', 'પગાર સ્લિપ', 'Salary slips', '/ops-performance'], ['cal', 'રજાની અરજી', 'Leave request', '/my-offer'], ['phone', 'મારા કૉલ', 'My calls', '/calls'], ['brief', 'મારું કામ', 'My work', '/my-work']].map(([i, g, e, to]) => <button key={e} className="rrow" onClick={() => nav(to)}><Tile n={i} s={36} /><span style={{ flex: 1 }}><Bi g={g} e={e} /></span><Ic n="cr" style={{ color: 'var(--mu)' }} /></button>)}</div>
  </div>
}

// Phase 576 — evening coach box for the technician, shown after 7 PM IST.
function CoachEvening() {
  const profile = useAuthStore(s => s.profile)
  const hr = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()), 10)
  if (!profile?.id || hr < 19) return null
  return <CoachActions userId={profile.id} role={profile.role} />
}

// ───────── New look (batch 1, ops_simple.html): top bar + Today. Saves are the same functions as the old page. ─────────
function NewHeader({ profile, online, alerts, onMe, onBell }) {
  const hr = parseInt(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(new Date()), 10)
  const hi = hr < 12 ? 'સુપ્રભાત · Good morning' : hr < 17 ? 'શુભ બપોર · Good afternoon' : 'શુભ સાંજ · Good evening'
  return <div className="tbar">
    <button className="avb" onClick={onMe} aria-label="Menu"><UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={profile?.id} size={44} style={{ background: 'var(--okTint)', color: 'var(--tx)', fontFamily: "'Space Grotesk',sans-serif", fontWeight: 600 }} /></button>
    <div className="who"><span className="eye"><G t="ઓપરેશન · Operations" /></span><b className="h"><G t={hi} /></b></div>
    {!online && <Pill tone="wa" icon="wifioff">નેટ નથી</Pill>}
    <button className="icbtn" onClick={onBell} aria-label="Alerts"><Ic n="bell" />{alerts > 0 && <span className="bdg num">{alerts > 9 ? '9+' : alerts}</span>}</button>
  </div>
}

function HoldStart({ onDone }) {
  const [go, setGo] = useState(false); const t = useRef(); const busy = useRef(false)
  // busy: one check-in at a time (second finger, hold again while GPS is still saving, key repeat)
  const fire = async () => { if (busy.current) return; busy.current = true; try { await onDone() } finally { busy.current = false } }
  const stop = () => { clearTimeout(t.current); setGo(false) }
  const start = () => { if (busy.current) return; clearTimeout(t.current); setGo(true); t.current = setTimeout(() => { setGo(false); fire() }, 1000) }
  useEffect(() => () => clearTimeout(t.current), [])
  return <button className={'btn pri hold' + (go ? ' go' : '')} onPointerDown={start} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
    onKeyDown={e => !e.repeat && (e.key === 'Enter' || e.key === ' ') && fire()} onContextMenu={e => e.preventDefault()}><i /><Ic n="navi" /><G t="દબાવો · Hold" /></button>
}

const Sh = ({ g, e, n }) => <div className="sh"><G t={`${g} · ${e}`} />{n != null && <span className="n num">{n}</span>}</div>
const More = ({ icon, tone, children, onClick }) => <button className="more" onClick={onClick}><Tile n={icon} tone={tone} s={36} /><span className="sp">{children}</span><Ic n="cr" /></button>

function NewToday({ faults, stById, d, onHours, offN, totalScr, fixedN, avgFixM, doCheckIn, open, go, log }) {
  const live = faults.filter(f => f.status !== 'fixed')
  const work = live.filter(f => (f.status === 'work' || f.status === 'cant') && f.src !== 'photo')
  const todo = live.filter(f => f.status === 'open' && f.src !== 'photo' && f.src !== 'cam').sort((a, b) => b.scr.length - a.scr.length || b.age - a.age)
  const camN = live.filter(f => f.src === 'cam' && f.status === 'open').length
  const jobs = live.filter(f => f.src === 'photo').sort((a, b) => b.asked - a.asked)   // asked again = back on top
  const uptime = d.pay?.has_data === false ? null : (d.pay?.uptime_pct != null ? Number(d.pay.uptime_pct) : null)
  const ring = uptime != null ? <Ring v={uptime} s={84} txt={<span className="num">{Math.round(uptime)}%</span>} lab="month" /> : null
  return <div style={{ display: 'grid', gap: 10 }}>
    {onHours
      ? <Hero eyebrow="હમણાં બંધ સ્ક્રીન · Screens off now" value={offN} unit={`/ ${totalScr}`} sub={<>{(n => <><span className="num">{n}</span> <G t={n === 1 ? 'સ્ટેશન જવાનું છે · station to visit' : 'સ્ટેશન જવાનું છે · stations to visit'} /></>)(Object.values(stById).filter(st => st.scr.some(x => x.status === 'offline')).length)}</>} right={ring} />
      : <Hero eyebrow="આ મહિનાનો ચાલુ સમય · Uptime this month" value={uptime != null ? `${uptime.toFixed(1)}%` : '—'} sub="રાત્રે 9 થી સવારે 7 સ્ક્રીન આરામ કરે છે · Screens rest 9 PM to 7 AM. Only a screen still on after 9 PM is a fault." right={ring} />}
    {onHours && (d.checkedIn
      ? <div className="okrow"><Ic n="checkc" /><span><G t="ફરજ પર · On duty since" /> <b className="num">{hm12(d.checkInAt)}</b></span></div>
      : <div className="duty"><div style={{ flex: 1, minWidth: 0 }}><b><G t="દિવસ શરૂ કરો · Start my day" /></b><div className="mu sm"><G t="દબાવી રાખો. 11:30 AM પછી અડધો દિવસ. · Press and hold. Location is saved. After 11:30 AM it counts as a half day." /></div></div><HoldStart onDone={doCheckIn} /></div>)}
    <div className="minis">
      <button className="mini" onClick={() => go('faults', 'work')}><b className="num">{work.length}</b><span><G t="કામ ચાલુ · Working on" /></span></button>
      <button className="mini" onClick={() => go('faults', 'fixed')}><b className="num">{fixedN}</b><span><G t="આજે ઠીક · Fixed today" /></span></button>
      <div className="mini"><b className="num">{avgFixM ? age(avgFixM) : '—'}</b><span><G t="સરેરાશ સમય · Avg fix time" /></span></div>
    </div>
    {/* 963.70: photo jobs sat at the bottom and were missed; the newest 3 come first now */}
    {jobs.length > 0 && <><Sh g="ફોટો કામ" e="Photo jobs" n={jobs.length} />{jobs.slice(0, 3).map(f => <VisitCard nw key={f.id} f={f} st={stById[f.st]} onOpen={() => open(f.id)} />)}
      {jobs.length > 3 && <More icon="camera" tone="in" onClick={() => go('faults', 'open', 'photo')}><G t="બધા ફોટો કામ જુઓ · See all photo jobs" /> · <b className="num">{jobs.length}</b></More>}</>}
    {work.length > 0 && <><Sh g="કામ ચાલુ" e="Working on" n={work.length} />{work.map(f => <VisitCard nw key={f.id} f={f} st={stById[f.st]} onOpen={() => open(f.id)} />)}</>}
    {onHours ? <Sh g="હવે અહીં જાઓ" e="Go here next" n={todo.length} /> : <Sh g="રાત્રે ચાલુ" e="Still on after 9 PM" n={todo.length} />}
    {todo.length ? todo.map((f, i) => <VisitCard nw key={f.id} f={f} i={i} st={stById[f.st]} onOpen={() => open(f.id)} />)
      : <div className="okrow"><Ic n="checkc" />{onHours ? (offN > 0 ? <G t="બંધ સ્ક્રીન પર કામ ચાલુ છે · You are already working on every off screen." /> : <G t="બધા સ્ક્રીન ચાલુ છે · All your screens are working." />) : <G t="બધા ટાઈમર બરાબર · Every timer worked. Nothing to do tonight." />}</div>}
    {camN > 0 && <More icon="camoff" tone="wa" onClick={() => go('cams', 'open')}><G t="કેમેરા બંધ · Camera off" /> · <b className="num">{camN}</b> <G t={camN > 1 ? 'સ્ટેશન · stations' : 'સ્ટેશન · station'} /></More>}
    {fixedN > 0 && <More icon="checkc" tone="ok" onClick={() => go('faults', 'fixed')}><G t="આજે ઠીક · Fixed today" /> · <b className="num">{fixedN}</b></More>}
    <More icon="plus" tone="y" onClick={log}><G t="ચાલુ સ્ક્રીનમાં સમસ્યા · Problem on a working screen" /></More>
    <OpsEveningCard lang={(typeof localStorage !== 'undefined' && localStorage.getItem('ops2_lang')) || 'en'} />
    <CoachEvening />
  </div>
}
