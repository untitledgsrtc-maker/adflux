// src/components/govt/GsrtcLedWizard/Step5Review.jsx
//
// Wizard Step 5 — review the rendered Gujarati GSRTC LED letter.

import { Face } from '../../work/Face'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { GovtProposalRenderer } from '../GovtProposalRenderer'
import { FitToWidth } from '../FitToWidth'
import { useGsrtcStations, useSigners } from '../../../hooks/useGovtMasters'

export function Step5ReviewGsrtc({ data }) {
  const [template, setTemplate] = useState(null)
  // Phase 11d (rev9) — fetch GOVERNMENT companies row so the wizard
  // preview matches the saved/printed PDF (Untitled Advertising
  // letterhead, GSTIN, bank, etc.).
  const [company,  setCompany]  = useState(null)
  const { stations } = useGsrtcStations()
  const { signers } = useSigners()

  useEffect(() => {
    let cancel = false
    Promise.all([
      supabase.from('proposal_templates')
        .select('*')
        .eq('segment',    'GOVERNMENT')
        .eq('media_type', 'GSRTC_LED')
        .eq('language',   data.proposal_language || 'gu')
        .eq('is_active',  true)
        .is('effective_to', null)
        .maybeSingle(),
      supabase.from('companies')
        .select('*')
        .eq('segment', 'GOVERNMENT')
        .eq('is_active', true)
        .maybeSingle(),
    ]).then(([{ data: t }, { data: c }]) => {
      if (cancel) return
      setTemplate(t)
      setCompany(c)
    })
    return () => { cancel = true }
  }, [data.proposal_language])

  const signer = useMemo(
    () => signers.find(s => s.id === data.signer_user_id) || null,
    [signers, data.signer_user_id],
  )

  const selectedStations = useMemo(
    () => stations.filter(s => (data.selected_station_ids || []).includes(s.id)),
    [stations, data.selected_station_ids],
  )

  const overrides = data.station_overrides || {}
  const lineItems = selectedStations.map(s => {
    const ov = overrides[s.id] || {}
    const daily    = ov.daily_spots_override ?? 100
    const days     = ov.days_override ?? 30
    const duration = ov.spot_duration_sec_override ?? 10
    const screens  = (ov.screens_override ?? null) || Number(s.screens_count) || 0
    // Phase 195 — honor the per-proposal rate override (Step 3); fall back to master.
    const rate     = (ov.rate_override ?? null) || Number(s.davp_per_slot_rate || 0)
    const monthly  = screens * daily * days * rate
    return {
      id: s.id,
      description: s.station_name_en,
      description_gu: s.station_name_gu,
      category: s.category,
      screens,
      daily_spots: daily,
      days,
      spot_duration_sec: duration,
      monthly_spots: screens * daily * days,   // shown in rate sheet
      unit_rate: rate,
      monthly_total: monthly,
    }
  })

  const recipientBlock = [
    data.client_name,
    data.client_company,
    data.client_address,
  ].filter(Boolean).join('\n')

  const rendered = {
    recipient_block:        recipientBlock,
    proposal_date:          data.proposal_date,
    gsrtc_campaign_months:  data.gsrtc_campaign_months || 1,
    line_items:             lineItems,
  }

  return (
    <div>
      <h2 className="govt-step__title">Review &amp; Save</h2>
      <p className="govt-step__sub">
        Final preview of the GSRTC LED proposal letter.
      </p>

      <FitToWidth>
        <GovtProposalRenderer
          template={template}
          data={rendered}
          signer={signer}
          mediaType="GSRTC_LED"
          company={company}
        />
      </FitToWidth>

      <div className="govt-summary">
        <div className="govt-summary__row">
          <span>Stations selected</span>
          <strong>{selectedStations.length} of {stations.length}</strong>
        </div>
        <div className="govt-summary__row">
          <span>Campaign duration</span>
          <strong>{data.gsrtc_campaign_months || 1} month(s)</strong>
        </div>
        <div className="govt-summary__row">
          <span>Signed by</span>
          <strong><Face id={signer?.user_id || signer?.id} name={signer?.name} size={20} />{signer ? `${signer.name} (${signer.signature_title})` : '—'}</strong>
        </div>
      </div>
    </div>
  )
}
