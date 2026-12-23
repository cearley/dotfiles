#!/usr/bin/env bash
# Regression test for skillspector-utils.sh.tmpl's _skillspector_cache_key.
#
# Every real caller in skillspector_scan_and_summarize invokes it with no baseline_file,
# so this must succeed (and not kill a `set -e` caller) in that common case -- not just
# when a baseline is passed.
#
# Usage: tests/test-skillspector-utils.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

rendered="$scratch/skillspector-utils.sh"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_local/lib/skillspector-utils.sh.tmpl" >"$rendered"

pass=0
fail=0
check() {
    if [[ "$2" == 1 ]]; then
        pass=$((pass + 1))
        echo "PASS  $1"
    else
        fail=$((fail + 1))
        echo "FAIL  $1"
    fi
}

scan_dir="$scratch/skills"
mkdir -p "$scan_dir"
echo "fake skill content" >"$scan_dir/SKILL.md"

# Regression case: no baseline_file, under set -e, in a bare assignment-from-substitution
# -- exactly how skillspector_scan_and_summarize calls it. Used to kill the caller script
# outright (the cache key's hashing group ended in a bare `&&` chain that evaluates false,
# and the empty baseline is so common this broke every real scan).
if key_no_baseline="$(bash -c "
  set -euo pipefail
  source '$rendered'
  _skillspector_cache_key '$scan_dir'
  echo reached-end >&2
" 2>&1 >/dev/null)"; then
    check "no-baseline call does not kill a set -e caller" 1
else
    check "no-baseline call does not kill a set -e caller" 0
fi
[[ "$key_no_baseline" == *"reached-end"* ]] && ok=1 || ok=0
check "no-baseline call reaches the statement after the cache-key assignment" "$ok"

baseline_file="$scratch/baseline.yaml"
echo "version: 2" >"$baseline_file"
key_with_baseline="$(bash -c "
  set -euo pipefail
  source '$rendered'
  _skillspector_cache_key '$scan_dir' '$baseline_file'
")"
[[ -n "$key_with_baseline" ]] && ok=1 || ok=0
check "with-baseline call still succeeds and returns a key" "$ok"

echo ""
echo "Results: $pass passed, $fail failed"
[[ $fail -eq 0 ]]
