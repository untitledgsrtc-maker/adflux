// src/utils/tcTries.js
//
// Telecaller step 5 (owner 10 Dec 2026): 5 "Not answered" calls on 5 different days -> the
// lead rests for a month. Pure helpers, no imports, so node --test can run them.

export const MAX_TRIES = 5
export const REST_DAYS = 30
export const REST_MARK = 'rested 1 month'
// The rest follow-up's note starts with this; the Today list hides a lead while it is open and future.
export const REST_NOTE_PREFIX = 'Rested after'

// rows: this lead's call activities with an outcome, NEWEST first ({ outcome, notes, day }),
// day = IST 'YYYY-MM-DD'. Counts no-answer days since the lead last answered or last rested.
// Returns which try the call being saved now is.
export function currentTry(rows, today) {
  const days = new Set()
  for (const r of rows || []) {
    if (r.outcome !== 'no_answer') break                   // she spoke to them: count starts again
    if (String(r.notes || '').includes(REST_MARK)) break  // the last rest closed the old count
    days.add(r.day)
  }
  return days.has(today) ? days.size : days.size + 1
}
