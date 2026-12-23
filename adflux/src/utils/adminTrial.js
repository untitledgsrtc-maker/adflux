// New admin pages (design _design_reference/admin_minimal.html, plan reports/Admin pages redesign audit.md).
// Owner 23 Dec 2026 "do step 1 only": menu + Today first, owner only until he says switch.
// Switch day = make isAdminNew() test role === 'admin'. Co-owner stays on the old pages (govt-scoped, section 42).
const ADMIN_NEW_IDS = new Set(['f912a6fa-a4be-495d-89ad-54f0bb5b3961']) // Brijesh

export const isAdminNew = (profile) => profile?.role === 'admin' && ADMIN_NEW_IDS.has(profile?.id)
