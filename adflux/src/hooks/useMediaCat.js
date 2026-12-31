// Price list of the media plan pages: the plan media, their rates and the LED cities.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { applySpecs, buildCat } from '../utils/mediaPlan'

export function useMediaCat() {
  const [st, setSt] = useState({ cat: null, error: null })
  const reload = useCallback(async () => {
    setSt({ cat: null, error: null })
    const [t, r, c] = await Promise.all([
      supabase.from('media_types').select('id, name, plan').not('plan', 'is', null).order('display_order'),
      supabase.from('media_rates').select('id, media_type_id, option_label, qty_from, rate, min_rate').eq('is_active', true),
      supabase.from('cities').select('name, offer_rate, screens, impressions_day, impressions_month').eq('is_active', true).order('name'),
    ])
    const error = t.error || r.error || c.error
    if (!error) applySpecs(t.data)   // Phase 975: media details from Set-up before the price list is built
    setSt(error ? { cat: null, error } : { cat: buildCat({ types: t.data, rates: r.data, cities: c.data }), error: null })
  }, [])
  useEffect(() => { reload() }, [reload])
  return { ...st, reload }
}

// For screens that print a saved plan without the price list (the plan PDF): media details from Set-up.
let specsOnce = null
export function loadPlanMedia() {
  specsOnce ||= supabase.from('media_types').select('name, plan').not('plan', 'is', null)
    .then(({ data, error }) => { if (error) { specsOnce = null; throw error } applySpecs(data) })
  return specsOnce
}
