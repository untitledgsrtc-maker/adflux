// src/pages/o/OfficeMeV2.jsx - new office "Me" page (design office_simple.html me()), Safika trial (utils/officeTrial.js).
// Read-only: work score (same office_scores call the pay uses), clock-in this week + month calendar (first approved timer
// of the day, hand-added time not counted for clock-in, in by 10:15 = same rule as office_scores), photo, links.
// Leave uses OfficeLeaveSheet (same saves as RequestLeaveModal on My Offer).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { AlertTriangle, Plus, GraduationCap } from 'lucide-react'
import '../../styles/office-new.css'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../hooks/useAuth'
import { istTodayISO, istDayOf as dayOf } from '../../utils/istDate'
import { isoDow } from '../../utils/workRepeat'
import { addDaysISO, dayStartISO } from '../../utils/workUtils'
import { fmtDay, lowDay, fmtDue12 as clock, istMin as minOf } from '../../components/office/officeDates'
import UserAvatar from '../../components/common/UserAvatar'
import NotificationPanel from '../../components/v2/NotificationPanel'
import { compressTo512 } from '../../components/profile/ProfilePicUploader'
import { useAuthStore } from '../../store/authStore'
import { savePdfBlob } from '../../utils/savePdf'
import OfficeLeaveSheet from '../../components/office/OfficeLeaveSheet'
import { loadOfficeScores } from '../../components/work/OnTimeScoreCard'
import { toastSuccess, toastError } from '../../components/v2/Toast'
import OfficeUrgentAlert from '../../components/office/OfficeUrgentAlert'

const ON_TIME = 10 * 60 + 15   // office_scores: in by 10:15 IST
const WD = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

export default function OfficeMeV2() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const uid = profile?.id
  const today = istTodayISO()
  const ym = today.slice(0, 7)
  const monday = addDaysISO(today, 1 - isoDow(today))
  const from = `${ym}-01` < monday ? `${ym}-01` : monday
  const [data, setData] = useState(null)
  // Phase 903.13: open training -> a box linking to /my-onboarding (the phone had no way in)
  const [training, setTraining] = useState(0)
  useEffect(() => {
    if (!uid) return
    let off = false
    supabase.from('onboarding_runs').select('id', { count: 'exact', head: true }).eq('user_id', uid).eq('status', 'active')
      .then(({ count }) => { if (!off) setTraining(count || 0) })
    return () => { off = true }
  }, [uid])
  const [err, setErr] = useState('')
  const [leave, setLeave] = useState(false)
  const setProfile = useAuthStore((s) => s.setProfile)
  const fileRef = useRef(null)
  const [photoBusy, setPhotoBusy] = useState(false)
  const [slipBusy, setSlipBusy] = useState(false)
  const [slipReady, setSlipReady] = useState(null)   // built slip waiting for a fresh tap (iPhone share needs one)

  // Same upload steps as ProfilePicUploader (keep identical): 512 px JPEG -> user-avatars/<id>/<ts>.jpg -> users row.
  const pickPhoto = async (e) => {
    const original = e.target.files?.[0]
    if (!original || !uid) return
    if (original.size > 15 * 1024 * 1024) { toastError('', 'Image too large (max 15 MB).'); return }
    setPhotoBusy(true)
    try {
      const { file, compressed } = await compressTo512(original)
      if (!compressed && file.size > 5 * 1024 * 1024) throw new Error('Could not compress (HEIC or unsupported). Convert to JPEG and retry.')
      const path = `${uid}/${Date.now()}.jpg`
      const { error: upErr } = await supabase.storage.from('user-avatars').upload(path, file, { contentType: 'image/jpeg', upsert: false, cacheControl: '300' })
      if (upErr) throw upErr
      const newUrl = supabase.storage.from('user-avatars').getPublicUrl(path)?.data?.publicUrl
      if (!newUrl) throw new Error('Upload OK but no public URL')
      const { error: updErr } = await supabase.from('users').update({ profile_image_url: newUrl }).eq('id', uid)
      if (updErr) throw updErr
      setProfile({ ...profile, profile_image_url: newUrl })
      toastSuccess('Photo changed.')
    } catch (e2) { toastError(e2, e2?.message || 'Could not change the photo.') } finally { setPhotoBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  // Same slip as SalarySlipsCard (compute_monthly_salary -> SalarySlipPDF -> savePdfBlob), for the last paid month.
  const openSlip = async () => {
    if (slipBusy || !data?.slip) return
    if (slipReady) { const r = slipReady; setSlipReady(null); await savePdfBlob(r.blob, r.fileName, { title: r.title, allowNeedsTap: false }); return }
    setSlipBusy(true)
    try {
      const [y, m] = data.slip.month.split('-').map(Number)
      const { data: sal, error } = await supabase.rpc('compute_monthly_salary', { p_user_id: uid, p_year: y, p_month: m })
      if (error) throw error
      const label = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
      const { buildSalarySlipBlob } = await import('../../components/incentives/SalarySlipPDF')
      const { blob, fileName } = await buildSalarySlipBlob({ rep: { name: profile.name, designation: profile.designation || profile.role }, monthLabel: label, salary: sal, payout: { amount_paid: data.slip.amount, paid_date: data.slip.on } })
      const title = `Salary slip ${label}`
      const r = await savePdfBlob(blob, fileName, { title })
      if (r?.method === 'needs-tap') setSlipReady({ blob, fileName, title })
    } catch (e) { toastError(e, 'Could not open the slip.') } finally { setSlipBusy(false) }
  }

  const load = useCallback(async () => {
    if (!uid) return
    setErr('')
    const [en, lv, ho, sp, jp, sc] = await Promise.all([
      supabase.from('work_time_entries').select('started_at,source').eq('user_id', uid).eq('status', 'approved')
        .gte('started_at', dayStartISO(from)).order('started_at').limit(1500),
      supabase.from('leaves').select('leave_date,status,is_half_day').eq('user_id', uid).eq('status', 'approved').gte('leave_date', from).limit(100),
      supabase.from('holidays').select('holiday_date').eq('is_active', true).gte('holiday_date', from).lte('holiday_date', today),
      supabase.from('salary_payouts').select('month_year,amount_paid,paid_date').eq('user_id', uid).order('month_year', { ascending: false }).order('paid_date', { ascending: false }).limit(20),   // own rows (Phase 37 RLS)
      supabase.from('staff_incentive_profiles').select('join_date').eq('user_id', uid).maybeSingle(),
      loadOfficeScores(`${ym}-01`, today),
    ])
    const e = [en, lv, ho].find((r) => r.error)
    if (e) { setErr(e.error.message || 'Could not load.'); return }
    // Last paid month: all part-payments of the newest month added up, paid date = the latest one.
    const pm = sp.data?.[0]?.month_year
    const paid = pm ? sp.data.filter((r) => r.month_year === pm) : []
    const slip = pm ? { month: pm, amount: paid.reduce((a, r) => a + Number(r.amount_paid || 0), 0), on: paid[0].paid_date } : null
    setData({ entries: en.data || [], leaves: new Map((lv.data || []).map((l) => [l.leave_date, l])), hols: new Set((ho.data || []).map((h) => h.holiday_date)), slip, slipFailed: !!sp.error, joined: jp.data?.join_date || null, scoreFailed: sc === null, score: (sc || []).find((r) => r.user_id === uid) || null })
  }, [uid, from, ym, today])
  useEffect(() => { load() }, [load])

  // per day: first timer start that is not hand-added (hand-added time counts for hours, not clock-in), or 'added'
  const days = useMemo(() => {
    const m = {}
    ;(data?.entries || []).forEach((e) => {
      const d = dayOf(e.started_at)
      if (e.source === 'added_later') { if (!m[d]) m[d] = { added: true }; return }
      if (m[d]?.in == null) m[d] = { in: minOf(e.started_at) }
    })
    return m
  }, [data])
  const cell = (d) => {
    const isSun = new Date(`${d}T00:00:00Z`).getUTCDay() === 0
    if (d > today) return isSun ? ['t-grey', 'Off', ''] : ['', '', '']
    if (data?.joined && d < data.joined) return ['', '', '-']   // pay skips days before joining
    const x = days[d]
    const lv = data?.leaves.get(d)
    if (lv?.is_half_day) return ['t-amber', 'Half day', x?.in != null ? clock(x.in) : '-']   // pay does not count clock-in on half days
    if (x?.in != null) return x.in <= ON_TIME ? ['t-green', 'In', clock(x.in)] : ['t-red', 'Late', clock(x.in)]
    if (lv) return ['t-amber', 'Leave', '-']
    if (data?.hols.has(d)) return ['t-grey', 'Holiday', '-']
    if (isSun) return ['t-grey', 'Off', '-']
    if (x?.added) return ['t-amber', 'Added', '-']
    return d === today ? ['t-grey', 'Not yet', '-'] : ['t-red', 'Absent', '-']
  }
  const dim = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), 0)).getUTCDate()
  const lead = (new Date(`${ym}-01T00:00:00Z`).getUTCDay() + 6) % 7
  const monthName = new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long' })
  const score = data?.score?.score != null ? Math.round(data.score.score) : null

  if (!uid) return null
  return (
    <div className="ofn">
      <OfficeUrgentAlert />
      <div className="mn enter">
      <div className="bar">
        <span className="av2" aria-hidden="true"><UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={uid} size={44} /></span>
        <div className="who"><span className="eye">{profile?.designation || 'Office team'}</span><b>Me</b></div>
        <NotificationPanel />
      </div>
      <header className="hd">
        <div><h1>Me</h1><div className="d">{profile?.name}{profile?.designation ? ` · ${profile.designation}` : ''}</div></div>
      </header>
      {err && <div className="ban" role="alert"><AlertTriangle size={18} strokeWidth={1.6} aria-hidden="true" /><span>{err}</span><span style={{ flex: 1 }} /><button type="button" className="btn o" onClick={load}>Try again</button></div>}
      {data === null && !err && <div className="skel" style={{ height: 220 }} aria-busy="true" />}

      {data && <>
        <section className="hero solo">
          <span className="eb">Work score · {monthName}</span>
          <b className="hn num">{score ?? '-'} <small>of 100</small></b>
          <span className="hc">{score == null ? (data.scoreFailed ? 'Could not load the score. Open this page again to retry.' : 'Shows after your first working day this month') : '85 or more = full variable pay · same number your pay uses'}</span>
        </section>

        <div className="md" style={{ position: 'static', display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(280px,1fr))' }}>
          {training > 0 && <div className="box" style={{ gridColumn: '1/-1' }}>
            <h3>My training<span>steps for your new job</span></h3>
            <button type="button" className="btn y" style={{ width: '100%' }} onClick={() => navigate('/my-onboarding')}><GraduationCap size={18} strokeWidth={1.6} aria-hidden="true" />Open my training</button>
          </div>}
          <div className="box" style={{ gridColumn: '1/-1' }}>
            <h3>Clock-in this week<span>on time by 10:15 AM</span></h3>
            <div className="ci">{WD.slice(0, 6).map((l, k) => { const d = addDaysISO(monday, k); const [c, t, at] = cell(d); return <div key={d}>{l}<b className="num">{d > today ? '' : at}</b>{t && <span className={`tag ${c}`}>{t === 'In' ? 'On time' : t === 'Added' ? 'Added only' : t}</span>}</div> })}</div>
            <p className="note">The first timer you start in the day is your clock-in. Time you add later counts for hours, not for clock-in. Same rule as your pay.</p>
          </div>

          <div className="box" style={{ gridColumn: '1/-1' }}>
            <h3>{monthName}<span>clock-in each day</span></h3>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,minmax(0,1fr))', gap: 6, fontSize: 12, color: 'var(--muted)', textAlign: 'center' }}>
              {WD.map((d) => <span key={d}>{d}</span>)}
              {Array.from({ length: lead }, (_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: dim }, (_, i) => {
                const d = `${ym}-${String(i + 1).padStart(2, '0')}`; const [c, t] = cell(d)
                return <span key={d} className={c ? `tag ${c}` : ''} title={t} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: 44, borderRadius: 10, gap: 2, padding: 0, minWidth: 0, ...(c ? {} : { border: '1px solid var(--line)' }) }}>
                  <b className="num" style={{ fontSize: 14 }}>{i + 1}</b>{t && <small style={{ fontSize: 12 }}>{t}</small>}
                </span>
              })}
            </div>
            <p className="note">In = on time by 10:15 AM. Added = only time added later. Days after today stay empty.</p>
          </div>

          <div className="box">
            <h3>Profile photo</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <UserAvatar name={profile?.name} url={profile?.profile_image_url} userId={uid} size={56} />
              <button type="button" className="btn o" style={{ flex: 1 }} disabled={photoBusy} onClick={() => { toastSuccess('Pick a photo. Your face, clear, no group photos.'); fileRef.current?.click() }}>{photoBusy ? 'Uploading...' : 'Change photo'}</button>
              <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
            </div>
            <p className="note">Shows on your team&apos;s screens and on reports.</p>
          </div>

          <div className="box">
            <h3>Salary slip</h3>
            {data.slip
              ? <><b className="num" style={{ fontFamily: 'var(--display)', fontSize: 26 }}>₹{data.slip.amount.toLocaleString('en-IN')}</b>
                <p className="note">{new Date(`${data.slip.month}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })} · paid {lowDay(fmtDay(data.slip.on, today))}</p></>
              : <p className="note">{data.slipFailed ? 'Could not load your salary. Open this page again to retry.' : 'No salary paid in the app yet.'}</p>}
            {data.slip
              ? <button type="button" className={`btn ${slipReady ? 'y' : 'o'}`} style={{ width: '100%', marginTop: 12 }} disabled={slipBusy} onClick={openSlip}>{slipBusy ? 'Making the slip...' : slipReady ? 'Tap to open the slip' : 'Open slip'}</button>
              : null}
          </div>

          <div className="box">
            <h3>Leave</h3>
            <button type="button" className="btn y" style={{ width: '100%' }} onClick={() => setLeave(true)}><Plus size={18} strokeWidth={1.6} aria-hidden="true" />Ask for leave</button>
            <p className="note">HR approves your leave. You get a message when it is done.</p>
          </div>

          {data.score && <div className="box">
            <h3>What makes your score</h3>
            {[['Work from others done on time', data.score.task_pts, 20], ['Hours (of 8 a day)', data.score.hours_pts, 50], ['In by 10:15 AM', data.score.punct_pts, 30]].map(([l, v, m], k) => (
              <div key={l} className="pt" style={k ? { marginTop: 10 } : undefined}><div>{l}<b className="num">{Math.round(Number(v) || 0)} / {m}</b></div><i><em style={{ width: `${Math.min(100, (Number(v) || 0) / m * 100)}%` }} /></i></div>))}
            <p className="note">85 or more = full variable pay. This is the same number your pay uses.</p>
          </div>}

        </div>
      </>}

      </div>

      {leave && <OfficeLeaveSheet userId={uid} onClose={() => setLeave(false)} onSaved={() => { setLeave(false); toastSuccess('Leave request sent to HR.'); load() }} />}
    </div>
  )
}
