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

# The cache key includes the tool's version; a stub means the real tool isn't needed.
mkdir -p "$scratch/stub"
printf '#!/bin/sh\necho "skillspector-stub 0.0.0"\n' >"$scratch/stub/skillspector"
chmod +x "$scratch/stub/skillspector"
PATH="$scratch/stub:$PATH"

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

# Regression test: skillspector_scan_and_summarize's baseline recheck used to fire only for
# CRITICAL severity; widened to include HIGH too, so a correctly-triaged HIGH-severity baseline
# actually gets consulted instead of being written and silently ignored. A fake `skillspector`
# shim stands in for the real binary so this needs no live scan: it records which skill names
# the per-skill `--baseline` recheck call was made for.
fake_bin="$scratch/fakebin"
mkdir -p "$fake_bin"
recheck_log="$scratch/recheck-calls.txt"
: >"$recheck_log"
cat >"$fake_bin/skillspector" <<EOF
#!/usr/bin/env bash
set -euo pipefail
if [ "\${1:-}" = "--version" ]; then
    echo "skillspector-fake 0.0.0"
    exit 0
fi
if [ "\${1:-}" = "scan" ]; then
    shift
    scan_target="\$1"
    shift
    output="" baseline=""
    while [ \$# -gt 0 ]; do
        case "\$1" in
            --output) output="\$2"; shift 2 ;;
            --baseline) baseline="\$2"; shift 2 ;;
            *) shift ;;
        esac
    done
    if [ -n "\${FAKE_SCAN_FAILS:-}" ]; then
        echo "Error: could not write output"
        exit 2
    fi
    if [ -n "\$baseline" ]; then
        basename "\$scan_target" >>"$recheck_log"
        printf '%s' '{"risk_assessment":{"severity":"MEDIUM","recommendation":"CAUTION","score":10},"issues":[{"id":"X1"}]}' >"\$output"
    else
        printf '%s' '{"risk_severity":"CRITICAL","risk_recommendation":"DO_NOT_INSTALL","skills":[
  {"skill":{"name":"crit-skill"},"risk_assessment":{"severity":"CRITICAL","recommendation":"DO_NOT_INSTALL","score":90},"issues":[{"id":"C1"}]},
  {"skill":{"name":"high-skill"},"risk_assessment":{"severity":"HIGH","recommendation":"DO_NOT_INSTALL","score":60},"issues":[{"id":"H1"}]},
  {"skill":{"name":"med-skill"},"risk_assessment":{"severity":"MEDIUM","recommendation":"CAUTION","score":30},"issues":[{"id":"M1"}]},
  {"skill":{"name":"safe-skill"},"risk_assessment":{"severity":"LOW","recommendation":"SAFE","score":5},"issues":[{"id":"S1"}]},
  {"skill":{"name":"partial-skill"},"risk_assessment":{"severity":"LOW","recommendation":"CAUTION","score":0},"issues":[]},
  {"name":"broken-skill","error":"could not parse"},
  {"omitted":true,"omitted_count":25,"reason":"symlink_not_followed"}
]}' >"\$output"
    fi
    exit 0
fi
exit 1
EOF
chmod +x "$fake_bin/skillspector"

gate_report="$scratch/gate-report.json"
gate_baselines="$scratch/gate-baselines"
mkdir -p "$gate_baselines"
for name in crit-skill high-skill med-skill; do
    echo "version: 2" >"$gate_baselines/$name.yaml"
done

gate_output="$scratch/gate-output.txt"
(
    PATH="$fake_bin:$PATH"
    # shellcheck source=/dev/null
    source "$rendered"
    skillspector_scan_and_summarize "gate-test" "$scan_dir" "$gate_report" "$gate_baselines"
) >"$gate_output" 2>&1

# A4: a flagged (CAUTION/DO_NOT_INSTALL) skill's line should point at skillspector-triage;
# a SAFE skill's line should not.
crit_line="$(grep 'crit-skill:' "$gate_output")"
safe_line="$(grep 'safe-skill:' "$gate_output")"
[[ "$crit_line" == *"skillspector-triage"* ]] && ok=1 || ok=0
check "A4: a DO_NOT_INSTALL skill's line points at skillspector-triage" "$ok"
[[ "$safe_line" == *"skillspector-triage"* ]] && ok=0 || ok=1
check "A4: a SAFE skill's line does not" "$ok"

# The report also has records that are not scanned skills. They have no findings list, which
# used to end the apply with a jq error.
grep -q 'not scanned: broken-skill (could not parse)' "$gate_output" && ok=1 || ok=0
check "a skill the scanner failed on is listed as not scanned" "$ok"
grep -q 'not scanned: 25 skill(s) (symlink_not_followed)' "$gate_output" && ok=1 || ok=0
check "skipped skills are listed as not scanned" "$ok"

rechecked="$(sort -u "$recheck_log" | tr '\n' ',')"
[[ "$rechecked" == *"crit-skill"* ]] && ok=1 || ok=0
check "severity gate: CRITICAL still triggers the baseline recheck" "$ok"
[[ "$rechecked" == *"high-skill"* ]] && ok=1 || ok=0
check "severity gate: HIGH now also triggers the baseline recheck" "$ok"
[[ "$rechecked" == *"med-skill"* ]] && ok=0 || ok=1
check "severity gate: MEDIUM still does not trigger the baseline recheck" "$ok"

# scan-claude-skills and report-script-failures: the end-of-apply warning names each flagged skill, with baselines applied
# (crit-skill's baseline lowers it to CAUTION).
for name in scan-claude-skills report-script-failures; do
    "$REPO_ROOT/tests/run-template" --inline \
        "{{ with merge (dict \"tags\" (list \"ai\") \"chezmoi\" (dict \"os\" \"darwin\" \"sourceDir\" \"$REPO_ROOT/home\")) . }}$(cat "$REPO_ROOT"/home/.chezmoiscripts/*-"$name".sh.tmpl){{ end }}" >"$scratch/$name"
done
apply_home="$scratch/home"
mkdir -p "$apply_home/.claude/skills" "$apply_home/.local/lib/skillspector-baselines" \
    "$apply_home/.local/share/claude-plugins/plugins/demo/skills"
cp "$rendered" "$apply_home/.local/lib/skillspector-utils.sh"
echo "version: 2" >"$apply_home/.local/lib/skillspector-baselines/crit-skill.yaml"
run_script() { # <script name>; /bin/bash because the scripts use it, and it is 3.2 on macOS
    HOME="$apply_home" LANG=C PATH="$fake_bin:$PATH" /bin/bash "$scratch/$1" 2>&1
}
run_script scan-claude-skills >/dev/null
expected="[WARNING] Additional warnings from this apply:
[WARNING]   The skill scan flagged 8 skills. To review them, run /skillspector-triage in Claude Code.
        DO_NOT_INSTALL: high-skill, high-skill (plugin)
        CAUTION: crit-skill, med-skill, partial-skill, crit-skill (plugin),
          med-skill (plugin), partial-skill (plugin)
        Reports: ~/.claude/.skillspector-reports/"
summary="$(run_script report-script-failures)"
[[ "$summary" == "$expected" ]] && ok=1 || ok=0
check "summary: names the flagged skills by recommendation" "$ok"
[[ "$ok" == 1 ]] || diff <(echo "$expected") <(echo "$summary") || true
[[ -z "$(run_script report-script-failures)" ]] && ok=1 || ok=0
check "summary: is shown once" "$ok"

# A failed scan must not show, or cache, the previous run's report. Its log says why it failed.
failed_output="$(FAKE_SCAN_FAILS=1 SKILLSPECTOR_FORCE_RESCAN=1 run_script scan-claude-skills)" && ok=1 || ok=0
check "failed scan: does not stop the apply" "$ok"
[[ "$failed_output" == *"Error: could not write output"* && "$failed_output" != *"high-skill:"* ]] && ok=1 || ok=0
check "failed scan: shows the scanner's error instead of the old report" "$ok"
[[ "$(run_script report-script-failures)" == *"Claude Code skills were not scanned"* ]] && ok=1 || ok=0
check "failed scan: is in the end-of-apply warnings" "$ok"
[[ "$(run_script scan-claude-skills)" == *"high-skill:"* ]] && ok=1 || ok=0
check "failed scan: the next run scans again" "$ok"

echo ""
echo "Results: $pass passed, $fail failed"
[[ $fail -eq 0 ]]
