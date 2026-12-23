// Link to a People tab that keeps the owner on the new admin page when they are already there.
export function peopleLink(tab, q = {}) {
  const p = new URLSearchParams(q).toString()
  return window.location.pathname.startsWith('/a/') ? `/a/people/${tab}${p && '?' + p}` : `/people?tab=${tab}${p && '&' + p}`
}
