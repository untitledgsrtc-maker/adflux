// Phase 880.3: follow-ups with no lead (payment collection, Phase 814) are left out of the Today queue,
// which is built from leads. Phase 880.4: renewal rows (30 days before a campaign ends) use the same list. Owner: every follow-up due that day must show on Today, so list them here.
import { useNavigate } from 'react-router-dom'

const dueText = (d, today) => d < today
  ? `Was due ${new Date(d + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
  : 'Due today'

export default function NoLeadFollowUps({ rows, today }) {
  const navigate = useNavigate()
  if (!rows?.length) return null
  return rows.map(f => {
    const pay = /^Payment collection/i.test(f.note || '')
    const renew = /^Renewal:/i.test(f.note || '')
    return (
      <div key={f.id} className="alertrow amber">
        <div className="tx">
          <b>{pay ? 'Payment to collect' : renew ? 'Renewal due' : 'Follow-up'}</b>
          <span>{(f.note || '').replace(/^(Payment collection|Renewal):\s*/i, '') || 'No note'} · {dueText(f.follow_up_date, today)}</span>
        </div>
        {f.quote_id && <button type="button" onClick={() => navigate(`/tc/quote/${f.quote_id}`)}>Open quote</button>}
      </div>
    )
  })
}
