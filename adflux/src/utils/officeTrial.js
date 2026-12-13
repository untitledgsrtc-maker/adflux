// New office Work pages (design office_simple.html, plan _design_reference/OFFICE_NEW_PAGES_PLAN.md): trial people only.
// Switch-all day = make isOfficeNew() test role === 'staff' instead of this list.
const OFFICE_NEW_IDS = new Set([
  '541a127a-09f1-45b8-ad5c-e0bfb4fdc0af',   // Safika (owner, 13 Dec 2026)
])

export const isOfficeNew = (profile) => !!profile?.id && OFFICE_NEW_IDS.has(profile.id)
