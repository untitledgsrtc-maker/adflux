// Office pages write dates like the design (office_simple.html): "Mon" this week, "Tue 22 Dec" later on, "5 Dec" in the past.
export function fmtDay(ymd, today) {
  if (!ymd) return ''
  const d = new Date(`${ymd}T00:00:00Z`)
  const f = (o) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
  if (!today) return f({ weekday: 'short', day: 'numeric', month: 'short' })
  const diff = Math.round((d - new Date(`${today}T00:00:00Z`)) / 864e5)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff === -1) return 'Yesterday'
  if (diff > 1 && diff < 7) return f({ weekday: 'short' })
  return diff > 0 ? f({ weekday: 'short', day: 'numeric', month: 'short' }) : f({ day: 'numeric', month: 'short' })
}

// "5 PM", "5:30 PM" (design drops :00). Takes minutes after midnight.
export const fmtDue12 = (min) => {
  const h = Math.floor(min / 60); const m = min % 60
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`
}

// Mid-sentence: "due today", "back tomorrow"; weekdays keep their capital.
export const lowDay = (s) => s.replace(/^(Today|Tomorrow|Yesterday)\b/, (w) => w.toLowerCase())

// "2:10 PM" in IST, as the design writes clock times.
export const fmtTime12 = (iso) => new Date(iso).toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })
