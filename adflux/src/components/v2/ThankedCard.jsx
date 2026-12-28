// Phase 800.2 - "You were thanked" card on the staff home page.
// Self-contained: one read on mount, nothing on hot save paths. Shows thank-yous
// from the last 7 days that named this person or their team, plus their counts.
// Each card can be closed; closed ids are kept on this phone (localStorage).
import { Face } from '../work/Face'
import { useEffect, useState } from 'react'
import { Heart, Users, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useAuthStore } from '../../store/authStore'
import { istTodayISO, istCurrentMonthYM } from '../../utils/istDate'

const teamKey = (r) => (r === 'sales_manager' ? 'sales' : r)
const KEY = 'thanked_seen_v1'
// ALL-CAPS names (GULSHAN YADAV) read as Gulshan Yadav on the card
const nice = (n) => (n && n === n.toUpperCase() ? n.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()) : n)
const readSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')) } catch { return new Set() } }
const daysAgoISO = (n) => { const d = new Date(istTodayISO() + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10) }

export default function ThankedCard() {
  const profile = useAuthStore(s => s.profile)
  const [data, setData] = useState(null)
  const [seen, setSeen] = useState(readSeen)

  useEffect(() => {
    if (!profile?.id) return
    let alive = true
    const team = teamKey(profile.team_role)
    const or = team ? `user_id.eq.${profile.id},team_role.eq.${team}` : `user_id.eq.${profile.id}`
    ;(async () => {
      const { data: rec, error } = await supabase.from('thank_you_recipients')
        .select('team_role, thank_yous!inner(id, meeting_date, reason, from_user_id, thank_you_recipients(user_id, team_role))')
        .or(or).limit(1000)
      if (error || !alive || !rec?.length) return
      const recent = rec.filter(r => r.thank_yous.meeting_date >= daysAgoISO(7))
      const ids = [...new Set(recent.flatMap(r => [r.thank_yous.from_user_id, ...r.thank_yous.thank_you_recipients.map(x => x.user_id)]).filter(Boolean))]
      let names = {}
      if (ids.length) {
        const { data: us } = await supabase.from('users').select('id, name').in('id', ids)
        names = Object.fromEntries((us || []).map(u => [u.id, nice(u.name)]))
      }
      if (!alive) return
      const ym = istCurrentMonthYM()
      const mine = rec.filter(r => !r.team_role)
      setData({
        names,
        cards: recent.sort((a, b) => b.thank_yous.meeting_date.localeCompare(a.thank_yous.meeting_date)),
        month: mine.filter(r => r.thank_yous.meeting_date.startsWith(ym)).length,
        all: mine.length,
        teamMonth: rec.filter(r => r.team_role && r.thank_yous.meeting_date.startsWith(ym)).length,
      })
    })()
    return () => { alive = false }
  }, [profile?.id, profile?.team_role])

  // Phase 959.3: the photo popup closed this thank-you, so stop showing it here too
  useEffect(() => {
    const on = () => setSeen(readSeen())
    window.addEventListener('thanked-seen', on)
    return () => window.removeEventListener('thanked-seen', on)
  }, [])

  if (!data) return null
  const show = data.cards.filter(c => !seen.has(c.thank_yous.id)).slice(0, 1)   // one at a time, so the home page moves at most one card
  if (!show.length) return null

  const close = (id) => {
    const n = new Set(seen); n.add(id); setSeen(n)
    try { localStorage.setItem(KEY, JSON.stringify([...n].slice(-200))) } catch { /* private mode */ }
  }

  return (
    <div className="tk-wrap">
      <style>{CSS}</style>
      {show.map(c => {
        const t = c.thank_yous, isTeam = !!c.team_role
        const from = data.names[t.from_user_id] || 'a teammate'
        const others = t.thank_you_recipients.filter(x => x.user_id && x.user_id !== profile.id).map(x => data.names[x.user_id]).filter(Boolean)
        return (
          <section key={t.id} className="tk-card" style={{ background: HERO }}>
            <button type="button" className="tk-x" aria-label="Close" onClick={() => close(t.id)}><X size={16} strokeWidth={1.6} /></button>
            <div className="tk-k">{isTeam ? <Users size={14} strokeWidth={1.6} /> : <Heart size={14} strokeWidth={1.6} />}<span>{isTeam ? 'Your team was thanked' : 'You were thanked'}</span></div>
            <div className="tk-q">"{t.reason}"</div>
            <div className="tk-f"><Face id={t.from_user_id} name={from} size={20} />from {from}{others.length ? ` · with ${others.join(', ')}` : ''}</div>
            <div className="tk-n">
              <div><b>{data.month}</b><span>this month</span></div>
              <div><b>{data.all}</b><span>all time</span></div>
              <div><b>{data.teamMonth}</b><span>team, this month</span></div>
            </div>
          </section>
        )
      })}
    </div>
  )
}

// HR department hero (brand guideline section 14).
const HERO = 'radial-gradient(120% 80% at 90% 0%, rgba(255,255,255,.18), transparent 55%), linear-gradient(135deg, #881337 0%, #be123c 45%, #e11d48 100%)'
const CSS = `
.tk-wrap{display:grid;gap:10px;margin-bottom:14px}
.tk-card{position:relative;border-radius:14px;padding:16px 16px 14px;color:#fff}
.tk-x{position:absolute;top:6px;right:6px;width:44px;height:44px;display:grid;place-items:center;border:0;border-radius:999px;background:transparent;color:inherit;cursor:pointer}
.tk-x:hover{background:rgba(0,0,0,.18)}
.tk-x:focus-visible{outline:2px solid #fff;outline-offset:2px}
.tk-k{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;background:rgba(0,0,0,.22);font-size:14px;font-weight:600;line-height:1.5}
.tk-q{margin-top:8px;font-family:var(--v2-display,inherit);font-size:18px;font-weight:600;line-height:1.35;padding-right:30px}
.tk-f{margin-top:6px;font-size:13px;opacity:.9}
.tk-n{display:flex;gap:18px;margin-top:12px;padding-top:10px;border-top:1px solid rgba(255,255,255,.2)}
.tk-n div{display:grid}
.tk-n b{font-family:var(--v2-display,inherit);font-size:20px;font-variant-numeric:tabular-nums}
.tk-n span{font-size:12px;opacity:.85}
`
