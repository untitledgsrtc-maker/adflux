// "You are not in yet" phone reminder, one copy for the owner's Today, Team and Dashboard pages.
import { useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { pushToast, toastError, toastSuccess } from '../components/v2/Toast'

export default function useRemind(after) {
  const [busy, setBusy] = useState(false), latch = useRef(false)
  const remind = async (ids) => {
    if (latch.current) return
    latch.current = true; setBusy(true)
    const { data, error } = await supabase.rpc('work_send_reminder', { p_users: ids, p_kind: 'morning' })
    latch.current = false; setBusy(false)
    if (error) return toastError(error, 'Reminder was not sent. Tap again to retry.')
    if (data > 0) toastSuccess(`Reminder sent to ${data} ${data === 1 ? 'person' : 'people'}`); else pushToast('Nobody was reminded. They may already be in, or on leave.', 'info')
    after()
  }
  return [remind, busy]
}
