#!/usr/bin/env bash
# All server checks for the field tracking rebuild (Plan 1). Exit 0 = all green.
set -u
cd "$(dirname "$0")/.."
node --test supabase/functions/ingest-gps/batch.test.ts >/dev/null 2>&1 && echo "PASS batch.test.ts" || { echo "FAIL batch.test.ts"; exit 1; }
node --test supabase/functions/process-recording/insight.test.ts >/dev/null 2>&1 && echo "PASS insight.test.ts" || { echo "FAIL insight.test.ts"; exit 1; }
node --test supabase/functions/process-recording/adts.test.ts >/dev/null 2>&1 && echo "PASS adts.test.ts" || { echo "FAIL adts.test.ts"; exit 1; }
node --test supabase/functions/ingest-calls/reply.test.ts >/dev/null 2>&1 && echo "PASS reply.test.ts" || { echo "FAIL reply.test.ts"; exit 1; }
bash scripts/run-sql-test.sh db/tests/*.test.sql
