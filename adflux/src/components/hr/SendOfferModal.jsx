// src/components/hr/SendOfferModal.jsx
//
// Admin-only modal. Collects the minimum set of fields to issue an
// offer invite, creates the hr_offers row, and then hands the admin
// an action panel with:
//   - Copy Link        (raw + shortened)
//   - Share via WhatsApp (wa.me click-to-chat, pre-filled message)
//
// Phase 1 constraint: no email delivery. Admin shares the link
// themselves. `shortenUrl` lives in src/utils/whatsapp.js and is
// already wired to the Vercel /api/shorten endpoint so the link
// previews clean in WhatsApp.

import { useState, useEffect, useMemo } from 'react'
import { X, Copy, Check, MessageSquare } from 'lucide-react'
import { useOffers, buildOfferUrl } from '../../hooks/useOffers'
import { offerWhatsAppText, designationTargetKind } from '../../utils/hrOffer'
import { supabase } from '../../lib/supabase'
import { shortenUrl, openWhatsApp } from '../../utils/whatsapp'
import { phoneLast10 } from '../../utils/phone'
import { formatCurrency } from '../../utils/formatters'
import { confirmDialog } from '../v2/ConfirmDialog'
import { useAuthStore } from '../../store/authStore'

function Field({ label, required, error, hint, children }) {
  return (
    <div className="fg">
      <label>
        {label}
        {required && <span style={{ color: 'var(--red)' }}> *</span>}
      </label>
      {children}
      {error && (
        <p style={{ fontSize: '.75rem', color: 'var(--red)', marginTop: 3 }}>{error}</p>
      )}
      {hint && !error && (
        <p style={{ fontSize: '.75rem', color: 'var(--gray)', marginTop: 3 }}>{hint}</p>
      )}
    </div>
  )
}

// Phase 681 - editOffer: an offer the owner sent back (status 'draft'). The same form opens
// filled in; saving updates that offer and sends it to the owner again.
export function SendOfferModal({ onClose, onCreated, prefill, editOffer = null }) {
  const { createOffer, updateOffer, markSent } = useOffers()

  // Phase 329 — candidate phone, passed by the Recruit card (HRCandidatesV2) so the
  // WhatsApp share opens THAT candidate's chat. 91 + last 10 digits; fewer than 10
  // digits (or no prefill — HR → Offers page) → '' → openWhatsApp opens the contact
  // picker exactly as before.
  const candidateLast10 = phoneLast10(prefill?.candidate_phone)
  const waPhone = candidateLast10.length === 10 ? `91${candidateLast10}` : ''

  // Structured incentive defaults mirror the existing Team profile
  // defaults so a "just send it" admin gets sensible values without
  // touching them.
  const [form, setForm] = useState({
    designation_id:              '',
    candidate_name:              prefill?.candidate_name || '',
    candidate_email:             prefill?.candidate_email || '',
    position:                    'Sales Person',
    territory:                   '',
    joining_date:                '',
    fixed_salary_monthly:        '',
    incentive_sales_multiplier:  '5',
    incentive_new_client_rate:   '0.05',
    incentive_renewal_rate:      '0.02',
    incentive_flat_bonus:        '10000',
    place:                       'Vadodara',
    // Phase 618 - login details, set once here, approved by the owner, used by Create login
    manager_id:                  '',
    segment_access:              'PRIVATE',
    allow_ta: false, allow_da: false, allow_hotel: false, allow_other: true,
    min_calls: '', min_quotes: '', min_followups: '', min_meetings: '',
    ...(editOffer ? (() => {
      const o = editOffer
      const v = (x, d = '') => (x === null || x === undefined ? d : String(x))
      return {
        candidate_name: v(o.candidate_name), candidate_email: v(o.candidate_email),
        position: v(o.position, 'Sales Person'), territory: v(o.territory),
        joining_date: v(o.joining_date), fixed_salary_monthly: v(o.fixed_salary_monthly),
        incentive_sales_multiplier: v(o.incentive_sales_multiplier, '5'),
        incentive_new_client_rate: v(o.incentive_new_client_rate, '0.05'),
        incentive_renewal_rate: v(o.incentive_renewal_rate, '0.02'),
        incentive_flat_bonus: v(o.incentive_flat_bonus, '10000'),
        place: v(o.place, 'Vadodara'), manager_id: v(o.manager_id),
        segment_access: v(o.segment_access, 'PRIVATE'),
        allow_ta: !!o.allow_ta, allow_da: !!o.allow_da, allow_hotel: !!o.allow_hotel, allow_other: o.allow_other !== false,
        min_calls: Number(o.min_calls) ? String(o.min_calls) : '', min_quotes: Number(o.min_quotes) ? String(o.min_quotes) : '',
        min_followups: Number(o.min_followups) ? String(o.min_followups) : '', min_meetings: Number(o.min_meetings) ? String(o.min_meetings) : '',
      }
    })() : {}),
  })
  const [errors, setErrors]       = useState({})
  const [saving, setSaving]       = useState(false)
  const [serverError, setServerError] = useState('')

  // Once created, the modal flips to the "share" panel
  const [offer, setOffer]         = useState(null)
  const [fullUrl, setFullUrl]     = useState('')
  const [shortUrlValue, setShort] = useState('')
  const [shortenLoading, setShortenLoading] = useState(false)
  const [copiedKey, setCopiedKey] = useState(null)

  // Phase 109.1 — active designations so HR can send an offer for ANY
  // role, not only sales. Mirrors the HRNewUserV2 designation picker.
  const [designations, setDesignations] = useState([])
  useEffect(() => {
    let alive = true
    supabase.from('designations')
      .select('id, name, auth_role, team_role, has_incentive, default_allow_ta, default_allow_da, default_allow_hotel, default_allow_other, default_min_calls, default_min_quotes, default_min_followups')
      .eq('is_active', true)
      .order('display_order')
      // Phase 677 - HR cannot create owner / partner / admin logins, so those roles are not offered to her
      .then(({ data }) => { if (alive && data) setDesignations(useAuthStore.getState().profile?.role === 'hr' ? data.filter(d => !['admin', 'co_owner'].includes(d.auth_role)) : data) })
    // Phase 618 - managers for the new hire (same list HRNewUserV2 uses)
    supabase.from('users').select('id, name, team_role').in('team_role', ['sales_manager', 'admin']).eq('is_active', true).order('name')
      .then(({ data }) => { if (alive && data) setManagers(data) })
    return () => { alive = false }
  }, [])
  const [managers, setManagers] = useState([])
  // Phase 681 - an edited offer re-selects its designation by name (the offer keeps the name, not the id)
  useEffect(() => {
    if (!editOffer || !designations.length) return
    const name = editOffer.designation_name || editOffer.position
    const d = designations.find(x => x.name === name)
    if (d) setForm(f => (f.designation_id ? f : { ...f, designation_id: d.id }))
  }, [editOffer, designations])

  const picked = useMemo(
    () => designations.find(d => d.id === form.designation_id) || null,
    [designations, form.designation_id],
  )
  // Until a role is picked, keep the sales-shaped layout (incentive
  // shown) so the modal never looks half-empty on first open.
  const hasIncentive = picked ? !!picked.has_incentive : true
  const targetKind = designationTargetKind(picked)   // Phase 676

  function set(field, value) {
    setForm(f => ({ ...f, [field]: value }))
    setErrors(e => ({ ...e, [field]: '' }))
  }

  // On designation pick → snap the position label from the master row.
  // Phase 328 — salary is NOT snapped (no salary rate card): HR types the
  // figure for every offer; validate() below rejects a blank / zero salary.
  function pickDesignation(id) {
    const d = designations.find(x => x.id === id)
    setForm(f => ({
      ...f,
      designation_id: id,
      position: d ? d.name : f.position,
      // Phase 618 - the role's defaults; HR can change them before sending for approval
      ...(d ? {
        allow_ta: !!d.default_allow_ta, allow_da: !!d.default_allow_da,
        allow_hotel: !!d.default_allow_hotel, allow_other: d.default_allow_other !== false,
        // Phase 676 - targets follow the role: telecaller calls, sales meetings, heads / other roles none
        ...(() => {
          const k = designationTargetKind(d)
          const scored = k === 'telecaller' || k === 'sales'
          return {
            min_calls: k === 'telecaller' ? (d.default_min_calls || 50) : '',
            min_meetings: k === 'sales' ? 5 : '',
            min_quotes: scored ? (d.default_min_quotes || '') : '',
            min_followups: scored ? (d.default_min_followups || '') : '',
          }
        })(),
      } : {}),
    }))
    setErrors(e => ({ ...e, designation_id: '', position: '' }))
  }

  function validate() {
    const errs = {}
    if (!form.designation_id)         errs.designation_id  = 'Pick a designation'
    if (!form.candidate_name.trim())  errs.candidate_name  = 'Name is required'
    if (!form.candidate_email.trim()) errs.candidate_email = 'Email is required'
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.candidate_email))
      errs.candidate_email = 'Invalid email'
    // Phase 307 (owner 5 Oct): salary AND incentive must both be set on every
    // offer - no default. 0 is a real choice ONLY for an incentive role
    // (commission-only), and HR must confirm it in handleCreate.
    const salRaw = String(form.fixed_salary_monthly ?? '').trim()
    if (salRaw === '' || Number.isNaN(Number(salRaw)) || Number(salRaw) < 0)
      errs.fixed_salary_monthly = 'Enter a monthly salary'
    else if (Number(salRaw) === 0 && !hasIncentive)
      errs.fixed_salary_monthly = 'A fixed-salary role cannot be 0'
    if (!form.joining_date) errs.joining_date = 'Pick a joining date'
    // Incentive fields only apply to roles that earn incentive.
    if (hasIncentive) {
      if (!form.incentive_sales_multiplier || Number(form.incentive_sales_multiplier) <= 0)
        errs.incentive_sales_multiplier = 'Required'
      if (form.incentive_new_client_rate === '' || Number(form.incentive_new_client_rate) < 0)
        errs.incentive_new_client_rate = 'Required'
      if (form.incentive_renewal_rate === '' || Number(form.incentive_renewal_rate) < 0)
        errs.incentive_renewal_rate = 'Required'
    }
    return errs
  }

  async function handleCreate() {
    const errs = validate()
    if (Object.keys(errs).length) { setErrors(errs); return }

    if (Number(form.fixed_salary_monthly) === 0) {
      const ok = await confirmDialog({
        title: 'Commission-only offer?',
        message: 'Salary is 0, so this person gets NO fixed pay and earns only incentive. '
          + 'With salary 0 the incentive pays from the FIRST rupee of sales and the flat bonus '
          + '(' + (Number(form.incentive_flat_bonus || 0)).toLocaleString('en-IN')
          + ') is paid on any sale. Send the offer like this?',
        confirmLabel: 'Yes, commission-only',
        cancelLabel: 'Back',
      })
      if (!ok) return
    }

    setSaving(true)
    setServerError('')
    // Phase 669 - an offer sent from the Hiring page (no candidate picked) is linked to the
    // Recruit card with the same email, so the card shows the offer and Convert marks it hired.
    let candidateId = editOffer ? (editOffer.candidate_id || null) : (prefill?.candidate_id || null)
    if (!candidateId && !editOffer) {
      const { data: c } = await supabase.from('hr_candidates').select('id')
        .ilike('email', form.candidate_email.trim().replace(/[%_\\]/g, '\\$&')).is('converted_user_id', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle()
      candidateId = c?.id || null
    }
    const payload = {
      candidate_name:              form.candidate_name.trim(),
      candidate_email:             form.candidate_email.trim().toLowerCase(),
      position:                    form.position.trim() || picked?.name || 'Sales Person',
      territory:                   form.territory.trim() || null,
      joining_date:                form.joining_date,
      fixed_salary_monthly:        Number(form.fixed_salary_monthly),
      // Flat-salary roles carry zero incentive so the record never
      // implies a commission the role doesn't earn.
      incentive_sales_multiplier:  hasIncentive ? Number(form.incentive_sales_multiplier) : 0,
      incentive_new_client_rate:   hasIncentive ? Number(form.incentive_new_client_rate) : 0,
      incentive_renewal_rate:      hasIncentive ? Number(form.incentive_renewal_rate) : 0,
      incentive_flat_bonus:        hasIncentive ? Number(form.incentive_flat_bonus || 0) : 0,
      // Legacy free-text is no longer collected — left null so the
      // PDF generator falls through to the structured block.
      incentive_text:              null,
      place:                       form.place.trim() || 'Vadodara',
      // Designation "role signal" snapshot — persisted so the PDF +
      // convert-to-user flow can branch by role without re-reading the
      // designations master (which may change after the offer is sent).
      designation_auth_role:       picked?.auth_role ?? null,
      designation_team_role:       picked?.team_role ?? null,
      designation_has_incentive:   picked?.has_incentive ?? null,
      designation_name:            picked?.name ?? null,
      manager_id:                  form.manager_id || null,
      segment_access:              form.segment_access,
      allow_ta: !!form.allow_ta, allow_da: !!form.allow_da, allow_hotel: !!form.allow_hotel, allow_other: !!form.allow_other,
      min_calls: Number(form.min_calls) || 0, min_quotes: Number(form.min_quotes) || 0, min_followups: Number(form.min_followups) || 0,
      min_meetings: Number(form.min_meetings) || 0,
      candidate_id:                candidateId,
    }
    const { data, error } = editOffer
      ? await updateOffer(editOffer.id, { ...payload, status: 'pending_approval' })
      : await createOffer(payload)
    setSaving(false)

    if (error) {
      setServerError(error.message || (editOffer ? 'Failed to save the offer' : 'Failed to create offer'))
      return
    }

    setOffer(data)
    onCreated?.(data)
    // Phase 618 - HR's offer waits for the owner; no link until it is approved.
    if (data.status !== 'approved') return
    const url = buildOfferUrl(data.invite_token)
    setFullUrl(url)

    // Fire-and-forget shortener — don't block the admin from
    // copying/sharing. If it resolves, the short URL appears; if it
    // fails, the admin still has the long URL.
    setShortenLoading(true)
    shortenUrl(url)
      .then(s => { if (s && s !== url) setShort(s) })
      .finally(() => setShortenLoading(false))

    // Flip the offer to 'sent' immediately — the admin has the link
    // now and can share it any moment. Leaving it at 'draft' would
    // mis-classify outstanding invites in the list view.
    markSent(data.id)
  }

  async function copyToClipboard(text, key) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 1600)
    } catch {
      // Clipboard API blocked (rare) — fall back to a prompt the user
      // can copy from manually.
      window.prompt('Copy this link:', text)
    }
  }

  function shareOnWhatsApp() {
    const link = shortUrlValue || fullUrl
    const msg  = offerWhatsAppText(offer, link)
    // This modal does not collect a phone. When the caller passed the
    // candidate's phone (waPhone = 91 + last 10 digits) WhatsApp opens that
    // chat; otherwise '' → the app opens the "choose contact" picker.
    openWhatsApp(waPhone, msg)
  }

  // ── WAITING FOR OWNER (Phase 618) ───────────────────
  if (offer && offer.status !== 'approved' && offer.status !== 'sent') {
    return (
      <div className="mo" onClick={e => e.target === e.currentTarget && onClose()}>
        <div className="md">
          <div className="md-h">
            <div className="md-t">Sent to the owner for approval</div>
            <button className="md-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
          </div>
          <div className="md-b">
            <p style={{ fontSize: '.9rem', lineHeight: 1.5 }}>
              The offer for <strong>{offer.candidate_name}</strong> ({offer.position}) is waiting for the owner to approve the salary.
              You get a notification when it is approved; then open it in Offers to share the link.
            </p>
          </div>
          <div className="md-f">
            <button className="btn btn-y" onClick={onClose}>Done</button>
          </div>
        </div>
      </div>
    )
  }

  // ── SHARE PANEL ─────────────────────────────────────
  if (offer) {
    return (
      <div className="mo" onClick={e => e.target === e.currentTarget && onClose()}>
        <div className="md">
          <div className="md-h">
            <div className="md-t">Offer created — share with candidate</div>
            <button className="md-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
          </div>

          <div className="md-b">
            <p style={{ fontSize: '.85rem', color: 'var(--gray)', marginBottom: 14 }}>
              An invite link has been generated for <strong>{offer.candidate_name}</strong>.
              Share it with them via WhatsApp. They'll open it, fill in
              personal details, accept the terms, and their signed
              offer letter PDF will be generated automatically.
              {waPhone && (
                <> WhatsApp will open the chat with <strong>+{waPhone.slice(0, 2)} {waPhone.slice(2)}</strong>.</>
              )}
            </p>

            <Field label="Short link (preferred for WhatsApp)">
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  readOnly
                  value={shortenLoading ? 'Shortening…' : (shortUrlValue || '— (using long link)')}
                  onClick={e => e.target.select()}
                  style={{ flex: 1 }}
                />
                <button
                  className="btn btn-ghost"
                  type="button"
                  disabled={!shortUrlValue}
                  onClick={() => copyToClipboard(shortUrlValue, 'short')}
                >
                  {copiedKey === 'short' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            </Field>

            <Field label="Full link">
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  readOnly
                  value={fullUrl}
                  onClick={e => e.target.select()}
                  style={{ flex: 1 }}
                />
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => copyToClipboard(fullUrl, 'full')}
                >
                  {copiedKey === 'full' ? <><Check size={14} /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
            </Field>
          </div>

          <div className="md-f">
            <button className="btn btn-ghost" onClick={onClose}>Done</button>
            <button className="btn btn-y" onClick={shareOnWhatsApp}>
              <MessageSquare size={15} style={{ marginRight: 6 }} />
              Share via WhatsApp
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── CREATE PANEL ────────────────────────────────────
  return (
    <div className="mo" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="md">
        <div className="md-h">
          <div className="md-t">{editOffer ? 'Edit offer' : 'Send Offer'}</div>
          <button className="md-x" aria-label="Close" onClick={onClose}><X size={18} /></button>
        </div>

        <div className="md-b">
          {editOffer?.approval_note && (
            <div style={{ border: '1px solid var(--brd)', borderRadius: 10, padding: '11px 14px', fontSize: '.85rem', marginBottom: 14 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Owner's note</div>
              {editOffer.approval_note}
            </div>
          )}
          {serverError && (
            <div style={{
              background: 'rgba(229,57,53,.08)',
              border: '1px solid rgba(229,57,53,.25)',
              borderRadius: 8, padding: '11px 14px', fontSize: '.82rem',
              color: '#ef9a9a', marginBottom: 14,
            }}>
              {serverError}
            </div>
          )}

          <Field label="Candidate Name" required error={errors.candidate_name}>
            <input
              placeholder="e.g. Rahul Sharma"
              value={form.candidate_name}
              onChange={e => set('candidate_name', e.target.value)}
            />
          </Field>

          <Field label="Candidate Email" required error={errors.candidate_email}
            hint="Used for records only — the invite link is shared via WhatsApp.">
            <input
              type="email"
              placeholder="rahul@example.com"
              value={form.candidate_email}
              onChange={e => set('candidate_email', e.target.value)}
            />
          </Field>

          <Field label="Designation" required error={errors.designation_id}
            hint="Type the salary below for every offer. Commission shows only for roles that earn it.">
            <select
              value={form.designation_id}
              onChange={e => pickDesignation(e.target.value)}
            >
              <option value="">— Pick a designation —</option>
              {designations.map(d => (
                <option key={d.id} value={d.id}>{d.name}</option>
              ))}
            </select>
          </Field>

          <Field label="Territory" hint="e.g. Vadodara + Anand + Kheda">
            <input
              value={form.territory}
              onChange={e => set('territory', e.target.value)}
            />
          </Field>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Joining Date" required error={errors.joining_date}>
              <input
                type="date"
                value={form.joining_date}
                onChange={e => set('joining_date', e.target.value)}
              />
            </Field>
            <Field label="Fixed Salary / month (₹)" required error={errors.fixed_salary_monthly}>
              <input
                type="number" min="0"
                placeholder="e.g. 30000"
                value={form.fixed_salary_monthly}
                onChange={e => set('fixed_salary_monthly', e.target.value)}
              />
            </Field>
          </div>

          {/* ── Structured incentive block ─────────────────
              Phase 109.1 — shown ONLY for roles that earn incentive
              (designations.has_incentive). Flat-salary roles (HR,
              Accounts, Office Boy, creative/ops) skip it entirely. */}
          {hasIncentive && (
          <div style={{
            padding: 14, borderRadius: 10,
            border: '1px dashed var(--brd)',
            marginBottom: 14,
          }}>
            <div style={{
              fontSize: '.72rem', color: 'var(--gray)',
              textTransform: 'uppercase', letterSpacing: '.08em',
              fontWeight: 700, marginBottom: 10,
            }}>
              Performance Incentive
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="Sales Multiplier" required
                error={errors.incentive_sales_multiplier}
                hint="Target = salary × multiplier">
                <input
                  type="number" step="0.1" min="0"
                  value={form.incentive_sales_multiplier}
                  onChange={e => set('incentive_sales_multiplier', e.target.value)}
                />
              </Field>
              <Field label="Flat Bonus Above Target (₹)">
                <input
                  type="number" min="0"
                  value={form.incentive_flat_bonus}
                  onChange={e => set('incentive_flat_bonus', e.target.value)}
                />
              </Field>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <Field label="New Client Rate" required
                error={errors.incentive_new_client_rate}
                hint="e.g. 0.05 = 5%">
                <input
                  type="number" step="0.01" min="0" max="1"
                  value={form.incentive_new_client_rate}
                  onChange={e => set('incentive_new_client_rate', e.target.value)}
                />
              </Field>
              <Field label="Renewal Rate" required
                error={errors.incentive_renewal_rate}
                hint="e.g. 0.02 = 2%">
                <input
                  type="number" step="0.01" min="0" max="1"
                  value={form.incentive_renewal_rate}
                  onChange={e => set('incentive_renewal_rate', e.target.value)}
                />
              </Field>
            </div>

            {/* Derived preview — shown only once salary is entered
                so the admin can sanity-check the numbers before
                hitting Create. Matches the threshold/target math
                in utils/incentiveCalc.js exactly. */}
            {Number(form.fixed_salary_monthly) > 0
              && Number(form.incentive_sales_multiplier) > 0 && (
              <div style={{
                marginTop: 8, padding: '8px 12px', borderRadius: 6,
                background: 'var(--subtle)', fontSize: '.82rem',
              }}>
                Threshold:{' '}
                <strong>
                  {formatCurrency(Number(form.fixed_salary_monthly) * 2)}
                </strong>
                {'  ·  '}
                Target:{' '}
                <strong>
                  {formatCurrency(
                    Number(form.fixed_salary_monthly)
                    * Number(form.incentive_sales_multiplier)
                  )}
                </strong>
              </div>
            )}
          </div>
          )}

          {/* Phase 618 - login details: set once here, the owner sees them when approving */}
          <div style={{ fontSize: '.72rem', fontWeight: 700, color: 'var(--gray)', textTransform: 'uppercase', letterSpacing: '.1em', margin: '8px 0 10px', paddingBottom: 6, borderBottom: '1px solid var(--brd)' }}>
            Login details (not shown on the letter)
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Field label="Manager">
              <select value={form.manager_id} onChange={e => set('manager_id', e.target.value)}>
                <option value="">No manager</option>
                {managers.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </Field>
            <Field label="Segment">
              <select value={form.segment_access} onChange={e => set('segment_access', e.target.value)}>
                <option value="PRIVATE">Private</option>
                <option value="GOVERNMENT">Government</option>
                <option value="ALL">All</option>
              </select>
            </Field>
          </div>
          {/* Phase 802 - these switches now decide TA/DA pay (off = Rs 0, no claim button) */}
          <div style={{ fontSize: 13, fontWeight: 600, margin: '8px 0 2px' }}>TA/DA allowed</div>
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>Off = no travel pay and no claim button for this person. HR or admin can change it later on the person's page.</div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, margin: '4px 0 12px', fontSize: '.85rem' }}>
            {[['allow_ta', 'TA (travel)'], ['allow_da', 'DA'], ['allow_hotel', 'Hotel'], ['allow_other', 'Other claims']].map(([k, label]) => (
              <label key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input type="checkbox" checked={!!form[k]} onChange={e => set(k, e.target.checked)} /> {label}
              </label>
            ))}
          </div>
          {(targetKind === 'telecaller' || targetKind === 'sales') ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
              {targetKind === 'telecaller'
                ? <Field label="Calls / day (scored)"><input type="number" min="0" value={form.min_calls} onChange={e => set('min_calls', e.target.value)} /></Field>
                : <Field label="Meetings / day (scored)"><input type="number" min="0" value={form.min_meetings} onChange={e => set('min_meetings', e.target.value)} /></Field>}
              <Field label="Quotes / week"><input type="number" min="0" value={form.min_quotes} onChange={e => set('min_quotes', e.target.value)} /></Field>
              <Field label="Follow-ups / day"><input type="number" min="0" value={form.min_followups} onChange={e => set('min_followups', e.target.value)} /></Field>
            </div>
          ) : picked && (
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              {targetKind === 'team' ? 'Team heads are scored on their team\'s average - no personal daily target.' : 'This role is not scored - no daily targets needed.'}
            </div>
          )}

          <Field label="Place (for acceptance)">
            <input
              value={form.place}
              onChange={e => set('place', e.target.value)}
            />
          </Field>
        </div>

        <div className="md-f">
          <button className="btn btn-ghost" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn btn-y" onClick={handleCreate} disabled={saving}>
            {saving ? 'Saving…' : editOffer ? 'Send for approval again' : 'Send for approval'}
          </button>
        </div>
      </div>
    </div>
  )
}
