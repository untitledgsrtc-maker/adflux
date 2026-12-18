// New sales pages (design sales_minimal.html, SALES_NEW_PAGES_PLAN.md): trial reps only.
// Switch-all day = make isSalesNew() test team_role === 'sales' instead of this list.
const SALES_NEW_IDS = new Set([
  '98c7c578-1426-4ab6-916d-e79a89bef9bd',   // Devang (owner, 12 Dec 2026)
  '551dc7ce-0ce1-428b-8953-5e170f6b2c5a',   // Gandhinagar (owner, 18 Dec 2026; for the sales videos, stays on)
])

export const isSalesNew = (profile) => !!profile?.id && SALES_NEW_IDS.has(profile.id)
