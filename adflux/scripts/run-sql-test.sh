#!/usr/bin/env bash
# Runs db/tests/*.test.sql files against the linked Supabase project.
# Each file must end with a SELECT whose text contains "tests passed".
# Usage: bash scripts/run-sql-test.sh db/tests/a.test.sql [more...]
set -u
fail=0
for f in "$@"; do
  out=$(npx supabase db query --linked --yes -f "$f" 2>&1)
  if echo "$out" | grep -q 'tests passed' && ! echo "$out" | grep -q '"_tag":"Error"'; then
    echo "PASS $f"
  else
    echo "FAIL $f"; echo "$out" | grep -oE 'ERROR[^"]{0,300}' | head -3; fail=1
  fi
done
exit $fail
