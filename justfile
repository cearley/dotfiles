# Manual check entry points for shell linting (openspec: shell-template-lint).
# Tool settings live in .shellcheckrc and .editorconfig, not here.

# Isolated suites run by `just test` (D9). Each was audited: it uses a mktemp
# scratch dir, runs a repo script directly (not mock-rendered), and sets HOME to
# the scratch dir.
test_suites := "tests/test-basic-memory-write-guard.sh"
python_test_suites := "tests/test_memory_workflow.py tests/test_memory_workflow_hook_messages.py"
ts_plugin := "home/dot_local/share/claude-plugins/plugins/chezmoi-tooling-guard"

# Excluded from `test` (not confirmed isolated):
#   tests/test-claude-settings-ledger.sh      executes mock-rendered scripts (run-template
#                                             output) and does not sandbox HOME/PATH
#   other tests/test_*.py                     Python tests; runner not yet confirmed
#                                             isolated, so they stay out of `check`

# List available recipes
default:
    @just --list

# Lint shell files (all, or pass specific files)
lint-sh *files:
    tests/lint-shell {{ if files == "" { "--all" } else { files } }}

# Install the chezmoi-tooling-guard TS plugin's devDependencies (bun), if not already present
install-ts:
    cd {{ ts_plugin }} && { [ -d node_modules ] || bun install --frozen-lockfile --silent; }

# Typecheck the chezmoi-tooling-guard TS plugin
typecheck-ts: install-ts
    cd {{ ts_plugin }} && bunx tsc --noEmit --project hooks/tsconfig.typecheck.json

# ESLint the chezmoi-tooling-guard TS plugin
eslint-ts: install-ts
    cd {{ ts_plugin }} && bunx eslint --config eslint.config.mjs hooks

# Check the chezmoi-tooling-guard TS plugin's formatting (no writes)
format-check-ts: install-ts
    cd {{ ts_plugin }} && bunx biome format hooks

# Rewrite the chezmoi-tooling-guard TS plugin's hooks/ with biome (formatting only, never test logic)
fmt-ts: install-ts
    cd {{ ts_plugin }} && bunx biome format --write hooks

# Run the chezmoi-tooling-guard TS plugin's own test suite
test-ts: install-ts
    cd {{ ts_plugin }} && claude plugin test .

# Typecheck, lint, format-check and test the chezmoi-tooling-guard TS plugin (the single quality gate `lint` wires in)
lint-ts: typecheck-ts eslint-ts format-check-ts test-ts

# Run all linters (runs both; fails if either fails)
lint:
    @rc=0; just lint-sh || rc=1; just lint-ts || rc=1; exit $rc

# Rewrite plain home/**/*.sh with shfmt (never *.tmpl)
fmt:
    find home -name '*.sh' -not -path 'home/.chezmoitemplates/*' -print0 | xargs -0 shfmt -w

# Run the isolated tests/test-*.sh suites
test:
    @set -e
    @for t in {{ test_suites }}; do echo "== $t"; bash $t; done
    @for t in {{ python_test_suites }}; do echo "== $t"; python3 $t; done

# lint + test (runs both; fails if either fails)
check:
    @rc=0; just lint || rc=1; just test || rc=1; exit $rc

# Set core.hooksPath to .githooks
hooks:
    git config core.hooksPath .githooks
