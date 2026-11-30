// Pure reply shaping for ingest-calls (kept apart so it runs under `node --test`).
export type Counts = { inserted: number; patched: number; duplicate: number; skipped: number; failed: number }

// If even one call could not be stored the reply is NOT ok, so the phone keeps its
// cursor where it was and sends the batch again (stored calls come back as duplicates).
export function replyFor(counts: Counts): { status: number; body: Record<string, unknown> } {
  if (counts.failed > 0) return { status: 500, body: { ok: false, error: 'some_calls_failed', ...counts } }
  return { status: 200, body: { ok: true, ...counts } }
}
