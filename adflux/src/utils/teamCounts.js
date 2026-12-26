// Who counts in the Team tabs' numbers (Phase 963.75). No imports, so node can test it.
const WORKS_IN_OFFICE = ['staff', 'hr', 'accounts', 'office_admin']
// The evening day report is an office team job; sales, telecallers and Ops do not send it.
export const sendsDayReport = (role) => WORKS_IN_OFFICE.includes(role)

const isSunday = (day) => new Date(day + 'T00:00:00Z').getUTCDay() === 0
// Same off days as the database's is_off_day(): Sundays and active holidays.
export const isOffDay = (day, holidays) => isSunday(day) || holidays.has(day)
// Why a person's day score must not count: 'Off day', 'On leave' (approved, full day) or null.
export const offLabel = (day, userId, { holidays, leave }) =>
  isOffDay(day, holidays) ? 'Off day' : leave.has(userId + '|' + day) ? 'On leave' : null

const teamKey = (r) => (r === 'sales_manager' ? 'sales' : r)
// A thank-you to a team counts for everyone who was already in that team on the meeting day.
export const notThankedSince = (users, thanks, since) => {
  const recent = thanks.filter((t) => t.meeting_date >= since)
  return users.filter((u) => !recent.some((t) => t.to.some((r) => r.user_id
    ? r.user_id === u.id
    : teamKey(r.team_role) === teamKey(u.team_role) && String(u.created_at).slice(0, 10) <= t.meeting_date)))
}
