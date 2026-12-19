// New Operations technician pages (design _design_reference/ops_simple.html, plan OPS_NEW_PAGES_PLAN.md).
// Batch 1 (19 Dec 2026): Ankit only. Batch 5 switch (19 Dec 2026, owner "build batch 5"): every technician.
// Admin / co-owner / head opening /ops-home keep the old look.
export const isOpsNew = (profile) => profile?.role === 'operation_executive'
