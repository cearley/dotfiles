# One Failure Rule for Install Scripts: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A failed install or build is recorded, listed at the end and retried, and never stops `chezmoi apply`.

**Architecture:** Two helpers in `home/scripts/shared-utils.sh`. `retry_on_failure` sets an exit trap that turns a failure into a recorded one; `try` runs one item of a list and remembers it if it fails. Each script calls them and carries the existing `failure-stamp` comment, which is what makes chezmoi run it again.

**Tech Stack:** Bash 3.2, chezmoi templates, `tests/test-setup-scripts.sh`, GitHub Actions.

**Spec:** `docs/superpowers/specs/2027-01-01-install-failure-rule-design.md`

## Global Constraints

- Scripts run under `/bin/bash` 3.2. With `set -u`, expanding an empty array is an error there.
- Never run a rendered script outside the test harness: scratch `HOME`, stub commands. Never run `chezmoi apply`, `update` or `init`, and never run chezmoi with a shortened `PATH`.
- Refer to scripts by name, never by number. Comments say only why, in one line.
- Every changed file passes `checks/lint-shell <file>` and is removed from `checks/lint-shell-exclude.txt`. Never run shfmt on a template.
- **One commit for everything**, so the user can review it as a whole. Don't commit after a task: leave the changes in the working tree and go on. Task 4 makes the only commit, by amending the unpushed commit that holds this plan and its design. Later review fixes are amended into it too.
- Use the `verify` skill right before that commit. It is signed, stays on `main` and is never pushed. No names, emails or client names in it.
- Leave the scripts the spec lists under "Not changed" alone.

## Review Focus

- Ctrl-C during an install: the apply stops and nothing is recorded (Task 1).
- The first item in a list fails: later items are still installed (Tasks 1 and 3).
- Homebrew's Bash is missing when `install-sdks` runs: recorded, not a stopped apply (Task 2).
- A script's stamp name differs from its `retry_on_failure` name: it would never be retried (Task 2).
- A marketplace or plugin that is already there: not recorded as a failure on every apply (Task 3).

---

### Task 1: The helpers

**Files:** Modify `home/scripts/shared-utils.sh`, `home/.chezmoitemplates/failure-stamp` (its doc comment), `home/.chezmoitemplates/CLAUDE.md:9`. Test: `tests/test-setup-scripts.sh`.

**Interfaces (produces):**
- `retry_on_failure <name>`: sets `trap '_finish_script $?' EXIT`.
- `_finish_script <exit code>`: 130 and 143 pass through unrecorded. Any other failure, or any item remembered by `try`, calls `record_script_failure <name> [<items>]` and exits 0.
- `try <command...>`: runs it; on failure prints a warning with the command, remembers the command, returns 0.
- `record_script_failure <name> [<detail>]`: as today, and with a detail the `.pending` file holds `<time> (<detail>)`. `.last-failure` holds only the time. `report-script-failures` needs no change.

- [ ] **Step 1: Write failing tests.** Run small scripts that source the helpers with `/bin/bash` and a scratch `HOME`. Names and assertions:
  - `retry: a failed command is recorded and exits 0` (also for a failed pipe, `exit 1`, and a failure inside a function)
  - `retry: success records nothing`
  - `retry: Ctrl-C stops and records nothing` (`kill -INT $$`, exit 130) and the same for TERM (143)
  - `try: later items still run after a failure`
  - `try: the failed item is named in .pending`, and `.last-failure` contains no item
- [ ] **Step 2:** `bash tests/test-setup-scripts.sh`: the new tests fail with "command not found".
- [ ] **Step 3: Implement.** Keep the remembered items in a string, not an array. Say in the helper's comment that Bash 3.2 hides an unset variable from the trap and that ShellCheck covers it.
- [ ] **Step 4:** the suite passes; `checks/lint-shell home/scripts/shared-utils.sh` passes.

### Task 2: Scripts that do one thing

**Files:** Modify the nine scripts below in `home/.chezmoiscripts/`, `checks/lint-shell-exclude.txt`. Test: `tests/test-setup-scripts.sh`.

| Script | Name |
|---|---|
| `install-rosetta` | `rosetta` |
| `install-rust` | `rust` |
| `install-sdkman` | `sdkman` |
| `install-uv` | `uv` |
| `install-nvm` | `nvm` |
| `install-claude-code` | `claude-code` |
| `install-codex-cli` | `codex` |
| `build-hcom-from-source` | `hcom-build` |
| `build-freshbooks-mcp-server` | `freshbooks-mcp-server` |

- [ ] **Step 1: Write failing tests.**
  - `every install script records its failures`: for every script in this task and Task 3, the source has `retry_on_failure "<name>"` and a `failure-stamp` with the same name. Collect missing ones and print them. Start with this task's nine; Task 3 adds its own.
  - `uv: a failed update lets the apply continue and is retried`: a stub `uv` exits 1; exit code 0, and `uv.last-failure` exists.
  - `nvm: a failed version lookup is recorded`: a stub `curl` exits 1.
  - `nvm: the version comes from the releases/latest redirect`: a stub `curl` prints `https://github.com/nvm-sh/nvm/releases/tag/v9.9.9` for the lookup; the install URL contains `v9.9.9`.
- [ ] **Step 2:** run the suite; the new tests fail.
- [ ] **Step 3: Implement.** In each script add `# retry trigger - last failure: {{ includeTemplate "failure-stamp" (merge (dict "name" "<name>") .) }}` near the top and `retry_on_failure "<name>"` right after sourcing `shared-utils.sh`. Leave existing `exit 1` lines: the trap handles them. Give `install-rosetta` `set -euo pipefail`. In `install-nvm`, look the version up with `curl -fsSLI -o /dev/null -w '%{url_effective}' https://github.com/nvm-sh/nvm/releases/latest`, keep the part after the last `/`, require it to start with `v`, and make a failed lookup `exit 1`; add `-f` to the installer's `curl`.
- [ ] **Step 4:** the suite passes, and so does `checks/lint-shell` on each file. Remove them from the exclude list.

### Task 3: Scripts that install a list

**Files:** Modify the seven scripts below, `checks/lint-shell-exclude.txt`. Test: `tests/test-setup-scripts.sh`.

| Script | Name | Run through `try` |
|---|---|---|
| `install-sdks` | `sdks` | each `sdk install` |
| `install-tools` | `uv-tools` | each `uv tool install` |
| `install-bun-packages` | `bun-packages` | each `bun add` |
| `install-cargo-packages` | `cargo-packages` | `rustup update`, `cargo install-update -a`, each `cargo install` |
| `install-claude-skills` | `claude-skills` | `npx skills update`, each `npx skills add` (use `env CLAUDE_CONFIG_DIR=...`) |
| `install-claude-plugins` | `claude-plugins` | each `marketplace add` and `install` |
| `install-claude-mcp-servers` | `claude-mcp-servers` | none: keep `any_failed` and its final `exit 1` |

- [ ] **Step 1: Write failing tests.** Add these names to the Task 2 check. Then:
  - `uv tools: one bad tool doesn't stop the others`: two tools, the stub fails the first; both were attempted, exit 0, `.pending` names the first.
  - `plugins: a failed install is recorded`, with a stub `claude`, and a working one records nothing.
  - `MCP: a failed registration is recorded`, and `MCP: an existing server is updated` (stub: `add` says "already exists" once, then works) records nothing.
  - Replace `new Mac: install-sdks fails without SDKMAN` with `... is recorded without SDKMAN`: exit 0 and `sdks.last-failure` exists.
  - `new Mac: install-sdks is recorded without Homebrew's Bash`: render, replace the Bash path with a missing one, run with `/bin/bash`.
- [ ] **Step 2:** run the suite; the new tests fail.
- [ ] **Step 3: Implement.** `install-sdks` starts with `#!/bin/bash`; after `retry_on_failure`, when `BASH_VERSINFO[0]` is below 4 it checks that `/opt/homebrew/bin/bash` is executable (`exit 1` if not) and `exec`s itself with it. In `install-claude-mcp-servers`, lint needs a complexity of 10 or less, so move the per-server work into one function that takes the server's values as arguments. Keep its remove, retry and restore steps exactly.
- [ ] **Step 4: Check repeats.** With `CLAUDE_CONFIG_DIR` set to a scratch folder, run `claude plugins marketplace add` twice for one public marketplace and `claude plugins install` twice for one plugin. Both second runs must exit 0. If one doesn't, stop and report it: the script then needs an "already there" check.
- [ ] **Step 5:** the suite and lint pass. Remove the files from the exclude list.

### Task 4: Remote install workflow, spec and docs

**Files:** Modify `.github/workflows/remote-install.yml`, `openspec/specs/script-execution/spec.md` ("Error Handling", and the "Replacement fails" scenario), `openspec/specs/freshbooks-mcp-server-build/spec.md:25-29`, `.claude/rules/home-scripts.md`, `.claude/skills/new-script/`.

- [ ] **Step 1:** In the workflow's verify step, fail if `$HOME/.local/state/chezmoi-scripts/` holds any `*.last-failure`, and print their names. Use a loop that works when the folder is missing. Run the loop locally against a scratch folder: none, one file, no folder.
- [ ] **Step 2:** Rewrite "Error Handling" so it states the rule, which scripts it covers, and both helpers; other scripts keep exiting non-zero. Fix any other spec line that contradicts it (`grep -rn "non-zero" openspec/specs`). Leave `package-management`'s missing-Homebrew scenario alone.
- [ ] **Step 3:** Add the rule in two or three lines to `home-scripts.md`, and to the `new-script` skill's template or checklist.
- [ ] **Step 4:** `just test`, `just lint-sh`, `just lint-py` pass. `openspec validate script-execution --type spec --strict` is no worse than on `origin/main`.
- [ ] **Step 5: Make the one commit.** Check that `git log origin/main..main` shows only the plan's commit, then stage the changed files by name and run `git commit --amend` with the subject `fix(scripts): record failed installs instead of stopping the apply`. The body says what changed and why, in a few short paragraphs. Afterwards `git log origin/main..main` shows exactly one commit and the working tree is clean.
