// Pure rules for the new HR pages (design hr_simple.html). Pages stay thin; tests in hrRules.test.mjs.
// "Today" in IST: use istTodayISO() from ./istDate.js.

// Same person whatever way the mobile was typed: last 10 digits.
export const dupKey = (phone) => String(phone ?? '').replace(/\D/g, '').slice(-10)

// Top bar greeting on Hiring (design: "Good afternoon, Riya").
export function istGreeting(now = new Date()) {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false }).format(now)) % 24
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}
