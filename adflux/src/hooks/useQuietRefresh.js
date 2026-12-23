// Refresh for the owner's heavy pages: on coming back to the tab (at most once a minute), every 5 minutes, and
// 4 seconds after a payment or quote changes (at most once a minute for a table in `more`, a fixed list). Not useAutoRefresh: that re-runs on every call any person logs.
import { useEffect, useRef } from 'react'
import { supabase } from '../lib/supabase'

export default function useQuietRefresh(load, more = []) {
  const fn = useRef(load)
  useEffect(() => { fn.current = load }, [load])
  useEffect(() => {
    let last = Date.now(), timer = null, slow = null
    const run = () => { if (document.visibilityState === 'visible') { last = Date.now(); fn.current() } }
    const back = () => { if (Date.now() - last > 60000) run() }
    const soon = () => { clearTimeout(timer); timer = setTimeout(run, 4000) }
    const minute = () => { if (!slow) slow = setTimeout(() => { slow = null; run() }, Math.max(4000, 60000 - (Date.now() - last))) }
    document.addEventListener('visibilitychange', back)
    const poll = setInterval(run, 300000)
    const ch = supabase.channel('admin-new-' + Math.random().toString(36).slice(2, 9))
    for (const table of ['payments', 'quotes', ...more]) ch.on('postgres_changes', { event: '*', schema: 'public', table }, more.includes(table) ? minute : soon)
    ch.subscribe()
    return () => { document.removeEventListener('visibilitychange', back); clearInterval(poll); clearTimeout(timer); clearTimeout(slow); supabase.removeChannel(ch) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
}
