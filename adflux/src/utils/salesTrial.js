// New sales pages (design sales_minimal.html, SALES_NEW_PAGES_PLAN.md): trial reps only.
// Switch-all day = make isSalesNew() test team_role === 'sales' instead of this list.
const SALES_NEW_IDS = new Set([
  '98c7c578-1426-4ab6-916d-e79a89bef9bd',   // Devang (owner, 12 Dec 2026)
])

export const isSalesNew = (profile) => !!profile?.id && SALES_NEW_IDS.has(profile.id)
