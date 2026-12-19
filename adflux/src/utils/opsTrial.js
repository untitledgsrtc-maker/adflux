// New Operations technician pages (design _design_reference/ops_simple.html, plan OPS_NEW_PAGES_PLAN.md).
// Batch 1 (19 Dec 2026): Ankit (GOHIL ANKITKUMAR) only. Everyone else keeps the old /ops-home look.
const OPS_NEW_IDS = new Set(['d40f1d1e-94d4-46a6-9182-23875a5e7998'])

export const isOpsNew = (profile) => !!profile?.id && OPS_NEW_IDS.has(profile.id)
