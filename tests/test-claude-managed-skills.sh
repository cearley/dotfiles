#!/usr/bin/env bash
# Tests how the Claude audit library and check-claude-overrides decide what is managed:
# a wrong answer suggests uninstalling something this repo deploys.
#
# Runs the rendered scripts in a scratch HOME with stub `chezmoi` and `claude` commands.
#
# Usage: tests/test-claude-managed-skills.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_local/lib/audit-claude-code.sh.tmpl" >"$scratch/lib.sh"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_local/bin/executable_check-claude-overrides.tmpl" >"$scratch/rendered.sh"

export HOME="$scratch/home" CLAUDE_CONFIG_DIR="$scratch/home/.claude"
mkdir -p "$scratch/bin" "$CLAUDE_CONFIG_DIR/skills"/{native-skill,external-skill,declared-skill,stray-skill}

cat >"$scratch/bin/chezmoi" <<'EOF'
#!/bin/sh
[ -z "$CHEZMOI_FAILS" ] || { echo .claude/skills/native-skill; exit 1; }
printf '%s\n' .claude .claude/skills .claude/skills/native-skill .claude/skills/native-skill/SKILL.md \
    .claude/skills/external-skill/hooks/hooks.json .local/share/other/skills/not-a-skill
EOF
cat >"$scratch/bin/claude" <<'EOF'
#!/bin/sh
echo '[{"id":"declared@market"},{"id":"stray@market"},{"id":"cc-plugin@builtin"},{"id":"external-skill@skills-dir"}]'
EOF
chmod +x "$scratch/bin/"*
export PATH="$scratch/bin:$PATH" CHEZMOI_FAILS=""

cat >"$scratch/packages.yaml" <<'EOF'
packages: {darwin: {ai: {agents: {claude_code: {
  skills: ['owner/repo --skill declared-skill'], plugins: ['declared@market']}}}}}
EOF

pass=0
fail=0
check() { # <name> <expected> <actual>
    if [[ "$2" == "$3" ]]; then
        pass=$((pass + 1))
        echo "PASS  $1"
    else
        fail=$((fail + 1))
        printf 'FAIL  %s\n  expected: %s\n  actual:   %s\n' "$1" "$2" "$3"
    fi
}

# --- audit library ---
# No pipefail here: the library must notice a failing chezmoi without its caller's help.
lib() { # <function>; prints its orphan items on one line, then its exit status
    bash -c 'source "$1"; PACKAGES_YAML="$2"; out=$("$3" 2>/dev/null); rc=$?
        echo "$(jq -r .item <<<"$out" | xargs) rc=$rc"' _ "$scratch/lib.sh" "$scratch/packages.yaml" "$1"
}
check "only the undeclared, unmanaged skill is an orphan" "stray-skill rc=0" "$(lib claude_orphan_skills_jsonl)"
check "builtin and skills-dir plugins aren't plugin orphans" "stray@market rc=0" "$(lib claude_orphan_plugins_jsonl)"
check "no skill orphans are listed when chezmoi fails" " rc=1" "$(CHEZMOI_FAILS=1 lib claude_orphan_skills_jsonl)"

# --- check-claude-overrides ---
sed -e "s|^PACKAGES_YAML=.*|PACKAGES_YAML=\"$scratch/packages.yaml\"|" \
    -e 's|^PROFILE_NAMES=.*|PROFILE_NAMES=(default)|' \
    -e "s|^PROFILE_DIRS=.*|PROFILE_DIRS=(\"$CLAUDE_CONFIG_DIR\")|" \
    -e "s|^PROFILE_BASELINES=.*|PROFILE_BASELINES=(\"$scratch/baseline.json\")|" \
    "$scratch/rendered.sh" >"$scratch/overrides.sh"
echo '{}' >"$scratch/baseline.json"
cat >"$CLAUDE_CONFIG_DIR/settings.json" <<'EOF'
{"skillOverrides": {"native-skill": "off", "external-skill": "off", "stray-skill": "off"},
 "enabledPlugins": {"external-skill@skills-dir": false, "declared@market": false, "stray@market": false}}
EOF
drift() { bash "$scratch/overrides.sh" 2>/dev/null | awk -F'\t' 'NF>1 {print $3}' | sort | xargs; }
state="$CLAUDE_CONFIG_DIR/.check-claude-overrides-last-drift"

check "overrides of managed items are drift; others aren't" \
    "declared@market external-skill external-skill@skills-dir native-skill" "$(drift)"
check "plugins are still checked when chezmoi fails" "declared@market" "$(CHEZMOI_FAILS=1 drift)"

check "session start is silent and succeeds when chezmoi fails" "rc=0" \
    "$(CHEZMOI_FAILS=1 bash "$scratch/overrides.sh" --session-start 2>&1 && echo "rc=$?")"
check "session start records nothing when chezmoi fails" "no" "$([[ -e "$state" ]] && echo yes || echo no)"
check "session start reports drift once" "1" "$(for _ in 1 2; do bash "$scratch/overrides.sh" --session-start; done | wc -l | xargs)"

echo
echo "Results: $pass passed, $fail failed"
[[ $fail -eq 0 ]]
