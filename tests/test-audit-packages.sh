#!/usr/bin/env bash
# Tests that audit-packages doesn't suggest uninstalling declared packages, and that it finds
# undeclared MCP servers. Runs the rendered script in a scratch HOME with stub package managers.
#
# Usage: tests/test-audit-packages.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

mkdir -p "$scratch/bin" "$scratch/home/.local/lib" "$scratch/home/.claude" "$scratch/other"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_local/lib/audit-claude-code.sh.tmpl" |
    sed -e "s|^PACKAGES_YAML=.*|PACKAGES_YAML=\"$scratch/packages.yaml\"|" \
        -e 's|^CLAUDE_PROFILE_DIRS=.*|CLAUDE_PROFILE_DIRS=("$HOME/.claude")|' \
        >"$scratch/home/.local/lib/audit-claude-code.sh"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_local/bin/executable_audit-packages.tmpl" >"$scratch/audit.sh"

cat >"$scratch/packages.yaml" <<'EOF'
packages:
  darwin:
    ai:
      uv:
      - "'ranged>=1,<2'"
      - "--python 3.13 'with-extra[mcp]'"
      - '-p 3.13 flagged@latest --prerelease=allow'
      - 'pinned==1.0'
      - 'Mixed_Case'
      - 'git+https://github.com/owner/from-git@v1'
      - 'git+https://github.com/owner/dot-git.git'
      bun:
      - '--ignore-scripts --min-release-age=0 @scope/flagged'
      - '@scope/bare'
      - '@scope/tagged@latest'
      - 'versioned@4'
      - 'plain'
      agents: {claude_code: {mcp_servers: [{name: declared-mcp}]}}
EOF

stub() { # <name>; script body on stdin
    { echo '#!/bin/sh'; cat; } >"$scratch/bin/$1"
    chmod +x "$scratch/bin/$1"
}
stub chezmoi <<<'case "$1" in data) echo "{\"tags\":[\"ai\"]}" ;; managed) echo .claude/skills/x ;; esac'
stub brew <<<'exit 0'
stub cargo <<<'exit 0'
stub claude <<<'echo "[]"'
stub uv <<<'printf "%s v1.0\n- binary\n" ranged with-extra flagged pinned mixed-case from-git dot-git stray-uv'
stub bun <<<'printf "├── %s@1.0.0\n" @scope/flagged @scope/bare @scope/tagged versioned plain @scope/stray-bun'

# The default profile's servers live in ~/.claude.json, any other's inside its own directory.
echo '{"mcpServers": {"declared-mcp": {}, "both": {}},
       "projects": {"/p": {"mcpServers": {"project-only": {}}}}}' >"$scratch/home/.claude.json"
echo '{"mcpServers": {"both": {}, "other-only": {}}}' >"$scratch/other/.claude.json"
echo '{}' >"$scratch/home/.claude/settings.json"

audit() {
    HOME="$scratch/home" CLAUDE_CONFIG_DIR="$scratch/other" PATH="$scratch/bin:$PATH" LANG=en_US.UTF-8 \
        bash "$scratch/audit.sh" >"$scratch/out" 2>"$scratch/err"
}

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
hint() { grep -F "$1" "$scratch/err" | sed -E 's/^.*To remove: //; s/^ +//' || true; }

# The cargo stub lists nothing, as on a new Mac.
audit && rc=0 || rc=$?
check "the audit finishes when a manager has nothing installed" "0" "$rc"
check "only the undeclared uv tool is listed" "uv tool uninstall stray-uv" "$(hint 'uv tool uninstall')"
check "only the undeclared bun package is listed" "bun remove -g @scope/stray-bun" "$(hint 'bun remove')"
check "undeclared MCP servers are listed once each, without project ones" "both other-only" \
    "$(grep -xE 'declared-mcp|both|other-only|project-only' "$scratch/out" | xargs)"
check "MCP removal hints name each profile" "env -u CLAUDE_CONFIG_DIR claude mcp remove -s user both
env CLAUDE_CONFIG_DIR=$scratch/other claude mcp remove -s user both
env CLAUDE_CONFIG_DIR=$scratch/other claude mcp remove -s user other-only" "$(hint 'claude mcp remove' | sort)"

stub uv <<<'exit 0'
audit && rc=0 || rc=$?
check "the audit finishes when uv has no tools" "0" "$rc"

echo
echo "Results: $pass passed, $fail failed"
[[ $fail -eq 0 ]]
