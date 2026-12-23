// Refresh for the owner's heavy pages: on coming back to the tab (at most once a minute), every 5 minutes, and
// 4 seconds after a payment or quote changes. Not useAutoRefresh: that re-runs on every call any person logs.
import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

export default function useQuietRefresh(load) {
  const fn = useRef(load)
  useEffect(() => { fn.current = load }, [load])
  useEffect(() => {
    let last = Date.now(), timer = null
    const run = () => { if (document.visibilityState === 'visible') { last = Date.now(); fn.current() } }
    const back = () => { if (Date.now() - last > 60000) run() }
    const soon = () => { clearTimeout(timer); timer = setTimeout(run, 4000) }
    document.addEventListener('visibilitychange', back)
    const poll = setInterval(run, 300000)
    const ch = supabase.channel('admin-new-' + Math.random().toString(36).slice(2, 9))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payments' }, soon)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'quotes' }, soon)
      .subscribe()
    return () => { document.removeEventListener('visibilitychange', back); clearInterval(poll); clearTimeout(timer); supabase.removeChannel(ch) }
  }, [])
}
