// New sales pages (design sales_minimal.html, SALES_NEW_PAGES_PLAN.md).
// Phase 927 (18 Dec 2026): switched on for every sales rep (team_role 'sales'); trial was Devang + Gandhinagar.
// Agency partners and a Sales Head (team_role 'sales_manager') keep their own pages.
export const isSalesNew = (profile) => !!profile?.id && profile.team_role === 'sales' && profile.role === 'sales'
