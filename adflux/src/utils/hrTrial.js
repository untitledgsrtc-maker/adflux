// New HR pages (design hr_simple.html, plan docs/superpowers/plans/2026-12-13-hr-module.md).
// While they are built, only admin / co_owner open /h/* (by link). Riya (0401b11f-e409-420d-a442-e482df994778)
// is added to HR_NEW_IDS on her check day; switch day = make isHrNew() test role === 'hr'.
const HR_NEW_IDS = new Set(['0401b11f-e409-420d-a442-e482df994778']) // Riya, check day 13 Dec 2026 (Phase 888.1)

export const isHrNew = (profile) => !!profile?.id && HR_NEW_IDS.has(profile.id)
export const canOpenHrNew = (profile) => isHrNew(profile) || ['admin', 'co_owner'].includes(profile?.role)
