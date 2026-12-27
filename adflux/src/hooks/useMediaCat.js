// Price list of the media plan pages: the plan media, their rates and the LED cities.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { buildCat } from '../utils/mediaPlan'

export function useMediaCat() {
  const [st, setSt] = useState({ cat: null, error: null })
  const reload = useCallback(async () => {
    setSt({ cat: null, error: null })
    const [t, r, c] = await Promise.all([
      supabase.from('media_types').select('id, name, plan').not('plan', 'is', null),
      supabase.from('media_rates').select('id, media_type_id, option_label, qty_from, rate, min_rate').eq('is_active', true),
      supabase.from('cities').select('name, offer_rate, screens, impressions_day, impressions_month').eq('is_active', true).order('name'),
    ])
    const error = t.error || r.error || c.error
    setSt(error ? { cat: null, error } : { cat: buildCat({ types: t.data, rates: r.data, cities: c.data }), error: null })
  }, [])
  useEffect(() => { reload() }, [reload])
  return { ...st, reload }
}
