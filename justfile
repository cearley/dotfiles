# Manual check entry points for shell linting (openspec: shell-template-lint).
# Tool settings live in .shellcheckrc and .editorconfig, not here.

# Isolated suites run by `just test` (D9). Each was audited: it works in a scratch dir, and
# either runs a repo script directly or runs a rendered one with stub commands and scratch paths.
test_suites := "tests/test-audit-packages.sh tests/test-basic-memory-write-guard.sh tests/test-claude-managed-skills.sh tests/test-setup-scripts.sh tests/test-skillspector-utils.sh"
bashunit_suites := "tests/setup_memory_workflow_*_test.sh"
python_test_suites := "tests/test_memory_workflow.py tests/test_memory_workflow_hook_messages.py tests/test_mas_installation.py"
pytest_suites := "tests/test_skillspector_utils.py"
ts_plugin := "home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard"
ts_plugins := "home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard"

# Excluded from `test` (not confirmed isolated):
#   tests/test-claude-settings-ledger.sh      executes mock-rendered scripts (run-template
#                                             output) and does not sandbox HOME/PATH
#   tests/test-bm1-contract.py                opt-in: needs an installed Basic Memory

# List available recipes
default:
    @just --list

# Lint shell files (all, or pass specific files)
lint-sh *files:
    tests/lint-shell {{ if files == "" { "--all" } else { files } }}

# Lint Python files (all, or pass specific files) -- ruff, pyright, pylint, complexipy via uvx
lint-py *files:
    tests/lint-python {{ if files == "" { "--all" } else { files } }}

# Apply ruff's safe fixes and formatting to plain home/**/*.py (never *.py.tmpl -- same reason
# `fmt` never runs shfmt on a .sh.tmpl: it would corrupt the Go template syntax). A *.py.tmpl
# needs its *source* hand-edited; use `just lint-py <file>` against it to see findings.
fix-py *files:
    #!/usr/bin/env bash
    set -euo pipefail
    files=({{ files }})
    [ ${#files[@]} -eq 0 ] && files=($(find home -name '*.py' -type f))
    [ ${#files[@]} -eq 0 ] && exit 0
    uvx ruff@0.17.6 check --config pyproject.toml --fix "${files[@]}" || true
    uvx ruff@0.17.6 format --config pyproject.toml "${files[@]}"

# Install a TS plugin's devDependencies (bun), if not already present. Defaults to
# chezmoi-tooling-guard; pass another plugin's path to override.
install-ts plugin=ts_plugin:
    cd {{ plugin }} && { [ -d node_modules ] || bun install --frozen-lockfile --silent; }

# Typecheck a TS plugin (its hooks/tsconfig.typecheck.json also reaches its tests/, if any)
typecheck-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx tsc --noEmit --project hooks/tsconfig.typecheck.json

# Check a TS plugin's hooks/ formatting (no writes)
format-check-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx biome format hooks

# Rewrite a TS plugin's hooks/ with biome (formatting only, never test logic)
fmt-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx biome format --write hooks

# Biome-lint a TS plugin's hooks/ (complexity, line budgets, recommended rules)
biome-lint-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx biome lint hooks

# Check a TS plugin for unused exports/files/deps (needs its own knip.json)
knip-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx knip

# Check a TS plugin's hooks/ for copy-pasted code (needs its own .jscpd.json)
jscpd-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && bunx jscpd

# Run a TS plugin's own test suite
test-ts plugin=ts_plugin: (install-ts plugin)
    cd {{ plugin }} && claude plugin test .

# Typecheck, lint, format-check, dead-code/duplication-check and test one TS plugin (defaults to chezmoi-tooling-guard)
lint-ts plugin=ts_plugin: (typecheck-ts plugin) (biome-lint-ts plugin) (format-check-ts plugin) (knip-ts plugin) (jscpd-ts plugin) (test-ts plugin)

# Same as lint-ts but skips typecheck-ts: for CI, which has no ambient claude-code
# .d.ts (see each plugin's types/ .gitignore comment for why -- it's written only
# by loading the plugin in an interactive Claude Code session, which CI can't do)
lint-ts-ci plugin=ts_plugin: (biome-lint-ts plugin) (format-check-ts plugin) (knip-ts plugin) (jscpd-ts plugin) (test-ts plugin)

# lint-ts for every TS plugin (what `just lint` runs)
lint-ts-all:
    @rc=0; for p in {{ ts_plugins }}; do just lint-ts "$p" || rc=1; done; exit $rc

# Run all linters (runs all three; fails if any fails)
lint:
    @rc=0; just lint-sh || rc=1; just lint-py || rc=1; just lint-ts-all || rc=1; exit $rc

# Rewrite plain home/**/*.sh with shfmt (never *.tmpl); same version as tests/lint-shell (shfmt-py 4.3.0 ships shfmt 3.15.0)
fmt:
    find home -name '*.sh' -not -path 'home/.chezmoitemplates/*' -print0 | xargs -0 uvx --from shfmt-py==4.3.0 shfmt -w

# Run every isolated suite; fails if any fails. --no-project keeps uv from creating .venv/uv.lock.
test:
    @rc=0; \
    for t in {{ test_suites }}; do echo "== $t"; bash $t || rc=1; done; \
    for t in {{ bashunit_suites }}; do echo "== $t"; bashunit $t || rc=1; done; \
    for t in {{ python_test_suites }}; do echo "== $t"; python3 $t || rc=1; done; \
    for t in {{ pytest_suites }}; do echo "== $t"; uv run --no-project --with pytest python -m pytest -q $t || rc=1; done; \
    exit $rc

# lint + test (runs both; fails if either fails)
check:
    @rc=0; just lint || rc=1; just test || rc=1; exit $rc

# Set core.hooksPath to .githooks
hooks:
    git config core.hooksPath .githooks
