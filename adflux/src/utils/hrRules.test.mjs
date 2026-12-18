// Run: node --test src/utils/hrRules.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dupKey, istGreeting } from './hrRules.js'

test('dupKey_strips_country_code_and_spaces', () => {
  assert.equal(dupKey('+91 98250 41123'), '9825041123')
  assert.equal(dupKey('098250-41123'), '9825041123')
  assert.equal(dupKey(null), '')
})
test('istGreeting_uses_ist_not_utc', () => {
  assert.equal(istGreeting(new Date('2026-12-13T03:00:00Z')), 'Good morning')    // 8:30 AM IST
  assert.equal(istGreeting(new Date('2026-12-13T08:00:00Z')), 'Good afternoon')  // 1:30 PM IST
  assert.equal(istGreeting(new Date('2026-12-13T13:00:00Z')), 'Good evening')    // 6:30 PM IST
  assert.equal(istGreeting(new Date('2026-12-13T19:00:00Z')), 'Good morning')    // 12:30 AM IST next day
})

import { candidateStep, callLine, daysAgoText, sameName } from './hrRules.js'
const T = '2026-12-14'
const cand = (o = {}) => ({ id: 'c1', stage: 'applied', created_at: '2026-12-05T06:00:00Z', converted_user_id: null, ...o })

test('candidateStep_new_candidate_is_call_and_mine', () => {
  assert.deepEqual(candidateStep(cand(), null, [], null, T),
    { stage: 'call', status: 'Not called yet', tone: 'blue', button: { key: 'call', label: 'Call' }, mine: true })
})
test('candidateStep_called_once_is_call_again', () => {
  const s = candidateStep(cand(), null, [{ outcome: 'no_answer' }], null, T)
  assert.equal(s.stage, 'again'); assert.equal(s.button.label, 'Call'); assert.equal(s.mine, true)
})
test('candidateStep_callback_months_away_is_later_not_mine', () => {
  const s = candidateStep(cand({ next_at: '2027-03-15T05:30:00Z' }), null, [{ outcome: 'callback' }], null, T)
  assert.equal(s.stage, 'later'); assert.equal(s.mine, false); assert.equal(s.button.label, 'Call')
  assert.equal(candidateStep(cand({ next_at: '2026-12-16T05:30:00Z' }), null, [{ outcome: 'callback' }], null, T).stage, 'again')
})
test('candidateStep_accepted_past_joining_day_is_late_red', () => {
  const late = candidateStep(cand({ stage: 'hired' }), { status: 'accepted', joining_date: '2026-12-07' }, [], null, T)
  assert.equal(late.tone, 'rose')
  assert.equal(late.status, 'Late · joining day was 7 Dec · no login yet')
  assert.equal(candidateStep(cand({ stage: 'hired' }), { status: 'accepted', joining_date: T }, [], null, T).status, 'Joins today · make the login')
  assert.equal(candidateStep(cand({ stage: 'hired' }), { status: 'accepted', joining_date: '2026-12-20' }, [], null, T).tone, 'green')
})

test('candidateStep_shortlisted_and_interview', () => {
  assert.equal(candidateStep(cand({ stage: 'shortlisted' }), null, [], null, T).button.label, 'Fix interview')
  assert.equal(candidateStep(cand({ stage: 'interview' }), null, [], null, T).button.label, 'Interview result')
})
test('candidateStep_offer_states', () => {
  const s = st => candidateStep(cand({ stage: 'hired' }), { status: st, approval_note: null }, [], null, T)
  assert.deepEqual(s('approved').button, { key: 'send', label: 'Send link' }); assert.equal(s('approved').mine, true)
  assert.equal(s('pending_approval').mine, false); assert.equal(s('pending_approval').status, 'Offer is with the owner')
  assert.equal(s('sent').status, 'Offer link sent · waiting for the candidate'); assert.equal(s('sent').mine, false)
  assert.deepEqual(s('accepted').button, { key: 'login', label: 'Make login' })
  assert.equal(s('declined').stage, 'dropped'); assert.equal(s('declined').button, null)
  assert.equal(candidateStep(cand(), { status: 'draft', approval_note: 'Salary too high' }, [], null, T).status, 'Owner sent the offer back')
})
test('candidateStep_selected_without_offer_fills_offer', () => {
  assert.deepEqual(candidateStep(cand({ stage: 'hired' }), null, [], null, T).button, { key: 'offer', label: 'Fill offer' })
})
test('candidateStep_rejected_is_dropped', () => {
  assert.equal(candidateStep(cand({ stage: 'rejected' }), null, [], null, T).stage, 'dropped')
})
test('candidateStep_converted_is_joining_with_counts', () => {
  const run = { joined_on: '2026-12-08', training: [1, 3], jobs: [7, 13] }
  const s = candidateStep(cand({ stage: 'hired', converted_user_id: 'u1' }), { status: 'converted_to_user' }, [], run, T)
  assert.equal(s.stage, 'joining'); assert.equal(s.mine, false)
  assert.equal(s.status, 'Joined 8 Dec · training 1 of 3 · joining jobs 7 of 13')
  assert.deepEqual(s.button, { key: 'joining', label: 'Joining list' })
})
test('callLine_and_days', () => {
  assert.equal(callLine([], '2026-12-05T06:00:00Z', T), 'No call yet · added 9 days ago')
  assert.equal(callLine([{ call_at: '2026-12-11T06:35:00Z', duration_seconds: 360, outcome: 'connected' }], null, T),
    '1 call · last Fri 11 Dec, 12:05 PM · 6 min')
  assert.equal(callLine([{ call_at: '2026-12-11T06:35:00Z', duration_seconds: 0, outcome: 'no_answer' }, { call_at: '2026-12-10T06:35:00Z', duration_seconds: 0, outcome: 'no_answer' }], null, T),
    '2 calls · last Fri 11 Dec, 12:05 PM · not picked up')
  assert.equal(daysAgoText('2026-12-14T03:00:00Z', T), 'today')
  assert.equal(daysAgoText('2026-12-13T03:00:00Z', T), '1 day')
})

import { parseCandidates, findDuplicate, whenText } from './hrRules.js'

test('parseCandidates: name, number, role per line', () => {
  const r = parseCandidates('Nisha Solanki 98250 11111 Telecaller\nKomal 9825022222')
  assert.equal(r.length, 2)
  assert.deepEqual(r[0], { name: 'Nisha Solanki', phone: '9825011111', role: 'Telecaller', error: null })
  assert.deepEqual(r[1], { name: 'Komal', phone: '9825022222', role: null, error: null })
})
test('parseCandidates: commas and +91 work, blank lines skipped', () => {
  const r = parseCandidates('\nAsha Patel, +91 98250 33333, Sales\n\n')
  assert.deepEqual(r, [{ name: 'Asha Patel', phone: '9825033333', role: 'Sales', error: null }])
})
test('parseCandidates: no number', () => {
  assert.equal(parseCandidates('Meera Sales')[0].error, 'No mobile number')
})
test('parseCandidates: same number twice', () => {
  const r = parseCandidates('A 9825044444\nB 98250 44444')
  assert.equal(r[0].error, null)
  assert.equal(r[1].error, 'Same number twice')
})
test('parseCandidates: no name', () => {
  assert.equal(parseCandidates('9825055555')[0].error, 'No name')
})
test('findDuplicate: team member first', () => {
  assert.deepEqual(findDuplicate('+91 98250 41123', { users: [{ id: 'u', name: 'Riya', phone: '9825041123' }], candidates: [], offers: [] }), { kind: 'user', id: 'u', name: 'Riya' })
})
test('findDuplicate: candidate and offer, none', () => {
  const data = { users: [], candidates: [{ id: 'c', name: 'Komal', phone: '098250 22222' }], offers: [{ id: 'o', candidate_name: 'Vipul', mobile: '9825066666' }] }
  assert.deepEqual(findDuplicate('9825022222', data), { kind: 'candidate', id: 'c', name: 'Komal' })
  assert.deepEqual(findDuplicate('9825066666', data), { kind: 'offer', id: 'o', name: 'Vipul' })
  assert.equal(findDuplicate('9825077777', data), null)
  assert.equal(findDuplicate('123', data), null)
})
test('whenText: today / tomorrow / date, IST', () => {
  assert.equal(whenText('2026-12-14T05:30:00Z', '2026-12-14'), 'Today 11:00 AM')
  assert.equal(whenText('2026-12-15T08:30:00Z', '2026-12-14'), 'Tomorrow 2:00 PM')
  assert.equal(whenText('2026-12-18T04:30:00Z', '2026-12-14'), 'Fri 18 Dec, 10:00 AM')
})
test('candidateStep: interview and call-again show the time', () => {
  const T = '2026-12-14'
  const c = { id: 'c1', stage: 'interview', created_at: '2026-12-05T06:00:00Z', next_at: '2026-12-14T05:30:00Z' }
  assert.equal(candidateStep(c, null, [], null, T).status, 'Interview · Today 11:00 AM')
  const a = { ...c, stage: 'applied' }
  assert.equal(candidateStep(a, null, [{ call_at: '2026-12-13T06:00:00Z', outcome: 'callback' }], null, T).status, 'Call again · Today 11:00 AM')
})

import { cleanMobile } from './hrRules.js'
test('parseCandidates: digits after the number stay out', () => {
  assert.deepEqual(parseCandidates('Ravi 9876543210 5 yrs exp')[0], { name: 'Ravi', phone: '9876543210', role: '5 yrs exp', error: null })
})
test('cleanMobile', () => {
  assert.equal(cleanMobile('+91 98250 11111'), '9825011111')
  assert.equal(cleanMobile('098250 11111'), '9825011111')
  assert.equal(cleanMobile('91 987654321'), '')
  assert.equal(cleanMobile('1234567890'), '')
})

import { leaveDates } from './hrRules.js'
test('leaveDates_skips_sunday', () => {
  assert.deepEqual(leaveDates('2026-12-12', '2026-12-14', { holidays: [], existing: [] }),
    { ok: ['2026-12-12', '2026-12-14'], skipped: [{ date: '2026-12-13', why: 'Sunday' }] })
})
test('leaveDates_skips_holiday_and_existing', () => {
  const r = leaveDates('2026-12-15', '2026-12-17', { holidays: ['2026-12-16'], existing: ['2026-12-17'] })
  assert.deepEqual(r.ok, ['2026-12-15'])
  assert.deepEqual(r.skipped, [{ date: '2026-12-16', why: 'Holiday' }, { date: '2026-12-17', why: 'Already on leave' }])
})
test('leaveDates_month_end_and_single_day', () => {
  assert.deepEqual(leaveDates('2026-11-30', '2026-12-01').ok, ['2026-11-30', '2026-12-01'])
  assert.deepEqual(leaveDates('2026-12-15', '').ok, ['2026-12-15'])
  assert.deepEqual(leaveDates('2026-12-15', '2026-12-10').ok, ['2026-12-15'])
})

import { peopleReminders, canEditPerson } from './hrRules.js'
test('peopleReminders_probation_and_nothing_due', () => {
  const r = peopleReminders({ joined_on: '2026-06-20', probation_until: '2026-12-19', photo: true, missing: [] }, { today: '2026-12-13' })
  assert.deepEqual(r.find(x => x.key === 'probation'), { key: 'probation', text: 'Probation ends in 6 days', tone: 'amber' })
  assert.deepEqual(peopleReminders({ photo: true, missing: [] }, { today: '2026-12-13' }), [])
  assert.equal(peopleReminders({ probation_until: '2026-12-19', probation_decision: 'confirmed', photo: true, missing: [] }, { today: '2026-12-13' }).length, 0)
})
test('peopleReminders_papers_owner_birthday_photo', () => {
  const r = peopleReminders({ missing: ['PAN'], ownerNote: 'Late 3 times', dob: '1998-12-14', photo: false }, { today: '2026-12-13' })
  assert.deepEqual(r.map(x => x.key), ['papers', 'owner', 'birthday', 'photo'])
  assert.equal(r[0].text, 'Papers missing: PAN')
  assert.equal(r[2].text, 'Birthday tomorrow')
})
test('canEditPerson_rules', () => {
  const none = { travel: false, salesHead: false, payRole: false }
  assert.deepEqual(canEditPerson({ role: 'hr', id: 'r' }, { role: 'admin' }), none)
  assert.deepEqual(canEditPerson({ role: 'hr', id: 'r' }, { id: 'r', role: 'hr' }), none)
  assert.deepEqual(canEditPerson({ role: 'hr' }, { role: 'sales' }), { travel: true, salesHead: true, payRole: true })
  assert.equal(canEditPerson({ role: 'hr' }, { role: 'telecaller' }).salesHead, false)
})

import { paidLeaveLeft, absentDays, leavingJobs } from './hrRules.js'
test('peopleReminders_joining_late_and_failed_test_first', () => {
  const r = peopleReminders({ lateJobs: ['ID card given', 'Email signature made'], failedTests: [['Company rules', 60]], photo: true }, { today: '2026-12-13' })
  assert.deepEqual(r, [
    { key: 'join', text: '2 joining jobs late: ID card given, Email signature made', tone: 'rose' },
    { key: 'test', text: 'Training test not passed: Company rules · 60%', tone: 'amber' },
  ])
})
test('paidLeaveLeft_live_rule', () => {
  assert.equal(paidLeaveLeft({ joined: '2025-01-10' }, { today: '2027-03-31' }), null) // before 1 Apr 2027: no paid days
  assert.deepEqual(paidLeaveLeft({ joined: '2026-12-01' }, { today: '2027-05-01' }), { left: 0, from: '2027-12-01' })
  const leaves = [{ leave_date: '2027-03-20' }, { leave_date: '2027-04-05' }, { leave_date: '2027-06-01', is_half_day: true }]
  assert.deepEqual(paidLeaveLeft({ joined: '2025-01-10', leaves }, { today: '2027-07-01' }), { left: 4.5 })
  // only days after the 12-month mark count
  assert.deepEqual(paidLeaveLeft({ joined: '2026-05-10', leaves: [{ leave_date: '2027-05-01' }, { leave_date: '2027-05-20' }] }, { today: '2027-06-01' }), { left: 5 })
  assert.deepEqual(paidLeaveLeft({ joined: '2025-01-10', leaves: Array.from({ length: 8 }, (_, i) => ({ leave_date: `2027-04-1${i}` })) }, { today: '2027-05-01' }), { left: 0 })
})
test('absentDays_skips_sunday_holiday_leave_and_present', () => {
  // 7-12 Dec 2026 = Mon..Sat, 13 = Sunday
  assert.equal(absentDays('2026-12-07', '2026-12-13', { present: ['2026-12-07'], holidays: ['2026-12-08'], leave: ['2026-12-09'] }), 3)
  assert.equal(absentDays('2026-12-14', '2026-12-13'), 0)
})
test('leavingJobs_from_facts', () => {
  assert.deepEqual(leavingJobs({ left_on: '2026-11-30', left_reason: 'Took another job', is_active: false }).map(x => x[1]), [true, true])
  assert.deepEqual(leavingJobs({ is_active: false }).map(x => x[1]), [false, true])
})

test('sameName_finds_open_twin_with_other_number', () => {
  const list = [{ id: 'a', name: 'Mittal  Parmar', phone: '9408408863', stage: 'applied' }, { id: 'b', name: 'mittal parmar', phone: '8799516425', stage: 'interview' },
    { id: 'c', name: 'Mittal Parmar', phone: '7000000000', stage: 'rejected' }, { id: 'd', name: 'Riya Shah', phone: '9000000000', stage: 'applied' }]
  assert.deepEqual(sameName('Mittal Parmar', '8799516425', list).map(x => x.id), ['a'])
  assert.deepEqual(sameName('Riya Shah', '9000000000', list), [])
  assert.deepEqual(sameName('  ', '1', list), [])
})

test('candidateStep_interview_on_a_later_day_is_not_your_turn', () => {
  const s = candidateStep(cand({ stage: 'interview', next_at: '2026-12-19T09:30:00Z' }), null, [], null, T)
  assert.equal(s.mine, false)
  assert.equal(s.button.key, 'move')
  assert.equal(candidateStep(cand({ stage: 'interview', next_at: '2026-12-14T09:30:00Z' }), null, [], null, T).mine, true)
})
test('canEditPerson_left_person_has_no_travel_or_sales_head', () => {
  assert.deepEqual(canEditPerson({ role: 'hr' }, { role: 'sales', is_active: false }), { travel: false, salesHead: false, payRole: true })
})

import { eventText } from './hrRules.js'
test('eventText_lines', () => {
  assert.equal(eventText({ kind: 'booked', at_time: '2026-12-19T09:30:00Z' }), 'Interview booked · Sat 19 Dec, 3:00 PM')
  assert.equal(eventText({ kind: 'moved', at_time: '2026-12-21T05:30:00Z' }), 'Interview moved to Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'second_round', at_time: '2026-12-21T05:30:00Z' }), 'Second round · Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'no_show', at_time: '2026-12-21T05:30:00Z' }), 'Did not come · new time Mon 21 Dec, 11:00 AM')
  assert.equal(eventText({ kind: 'no_show' }), 'Did not come')
  assert.equal(eventText({ kind: 'selected' }), 'Selected')
  assert.equal(eventText({ kind: 'step', note: 'To call' }), 'Moved to To call')
  assert.equal(eventText({ kind: 'step', note: 'Interview', at_time: '2026-12-21T05:30:00Z' }), 'Moved to Interview · Mon 21 Dec, 11:00 AM')
})
