#!/bin/bash
# Vercel "Ignored Build Step": exit 0 = skip the build, exit 1 = build.
# Builds if the last deployed commit is missing from the clone (it was failing with "bad object").
prev="${VERCEL_GIT_PREVIOUS_SHA:-HEAD^}"
git cat-file -e "${prev}^{commit}" 2>/dev/null || exit 1
git diff --quiet "$prev" HEAD -- . ':(exclude)windows-agent' ':(exclude)docs' ':(exclude)_design_reference' ':(exclude)db' ':(exclude)android' ':(exclude).github' ':(exclude)*.md' ':(exclude)*.sql' || exit 1
exit 0
