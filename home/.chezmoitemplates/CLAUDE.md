# Reusable Templates

Available in `home/.chezmoitemplates/`:
- `machine-name` - Cross-platform machine name detection
- `machine-config` - Machine-specific setting lookup (single property)
- `machine-settings` - All machine settings as JSON dict (preferred for multiple lookups)
- `local-marketplace-name` - Returns the registered name of this repo's own local Claude Code plugin marketplace (currently `"chezmoi-personal"`). Single source of truth for that literal string across every `.tmpl` that names it, suffix-matches a plugin id against it, or builds a `## <name>-plugins`-style section header. Renaming here updates template source only — it doesn't re-register the marketplace on already-provisioned machines or retag already-installed plugin ids, both of which carry the name as a literal `@<name>` suffix.
- `time-bucket` - Rolling epoch bucket for periodic `run_onchange_*` re-execution; embed in comment near script top
- `failure-stamp` - Last-failure timestamp for a `run_onchange_*` script (pass `name`); embed in a comment near script top and call `record_script_failure <name>` (shared-utils) on failure, so the script can exit 0 without blocking `chezmoi apply` yet still re-run next time. Success leaves the stamp untouched. `record_script_failure` also writes `<name>.pending`, which `run_after_darwin-99-report-script-failures` lists at the end of the apply and deletes.
- `package-layer-items` - Resolves which `packages.yaml` categories are eligible for a given key (e.g. `bun`, `brews`) given the machine's tags, returning an ordered JSON array of `{category, items}` groups. Single source of category/tag eligibility logic for the package-layer scripts (positions 23-27).
- `detect-project-type` - Full `detect-project-type.sh` script body: detects Node/Bun, Rust, Python (pyproject.toml or requirements.txt), and Go in the current directory, then runs the matching install or test command. Rendered verbatim (no template variables) into `executable_detect-project-type.sh.tmpl` in both the `parallel-worktrees` and `integrate-worktrees` Claude Skills so the two skills stay in sync without duplicating the bash logic inline in their SKILL.md files.
- `sopsDecrypt` - Decrypts a SOPS+age-encrypted secret (e.g. `private_dot_cloudflared/cert.pem.sops`) and returns its plaintext contents. Defaults to opaque binary handling; pass `type` "json" (or "yaml"/"dotenv"/"ini") for a structured file encrypted with SOPS's native partial-value mode. Used for repo-scoped secrets that are the SOPS+age source of truth instead of KeePassXC — see `openspec/specs/sops-age-encryption/`. Requires `sops` installed and an age private key available (sourced from KeePassXC at bootstrap, never committed).
  ```go-template
  {{ includeTemplate "sopsDecrypt" (merge (dict "file" "private_dot_cloudflared/cert.pem.sops") .) }}
  {{ includeTemplate "sopsDecrypt" (merge (dict "file" "private_dot_cloudflared/foo.json.sops" "type" "json") .) }}
  ```
  ```go-template
  {{- $groups := includeTemplate "package-layer-items" (merge (dict "key" "bun") .) | fromJson -}}
  {{- range $groups }}
  {{- range .items }}
  bun add -g {{ . }}
  {{- end }}
  {{- end }}
  ```
- `profile-list` - Resolves this machine's `claude_envs` into a single JSON array of `{name, dir, baseline}` objects, one per configured Claude Code profile (unnamed default first, `dir` as a literal `$HOME`-relative bash variable reference, `baseline` the chezmoi-source `.claude-settings.json` path). Single source of truth for profile name/dir/baseline derivation, replacing what used to be five independent inline range-over-claude_envs derivations in `check-claude-overrides`, `uninstall-claude-plugin-everywhere`, `audit-claude-code.sh`, the darwin-44 CLAUDE.md-symlink migration, and `claude-tooling-write-guard`.
  ```go-template
  {{- $profiles := includeTemplate "profile-list" . | fromJson -}}
  PROFILE_DIRS=({{ range $profiles }}"{{ .dir }}" {{ end }})
  ```
- `managed-skill-names` - Bash function `claude_chezmoi_managed_skill_names`, which prints every Claude Code skill chezmoi deploys, externals included. Single definition of "managed skill" for `audit-claude-code.sh` and `check-claude-overrides`.
- `herdr-core-claude-template` - Body of every `private_dot_config/herdr-core/templates/claude-<profile>.md.tmpl` wrapper (pass `profile`): an `hc run` agent template that starts Claude Code in that profile through a login shell. Renders empty, so no file is created, when `profile-list` has no such profile on this machine. A new profile needs one more one-line wrapper.
- `claude-profile-not-shared-categories` - Plain JSON array of the bare category labels that are NOT shared across Claude Code profiles (`settings.json`, `.claude.json`, `plugins/`, `projects/`, `CLAUDE.md`). Single source of truth consumed by `claude-tooling.md.tmpl`. Formerly also consumed by `executable_claude-profile-mismatch-guard.tmpl` (the same list minus `.claude.json`), retired 2026-11-17 in favor of the `ccenv-profile-guard` mod in the separate `zsh-claude-env` project.
  ```go-template
  {{- $categories := includeTemplate "claude-profile-not-shared-categories" . | fromJson -}}
  ```
- `claude-tooling-rule-paths` - Returns the literal `paths:` frontmatter entries for `claude-tooling.md.tmpl`'s auto-load trigger: one wildcard-free path per profile-and-target combination, anchored on `.chezmoi.homeDir`, plus the chezmoi source-tree lines anchored on `.chezmoi.sourceDir` — never a leading `**/`-style glob, which can also match an unrelated project's own local `.claude`-prefixed directory. Builds its per-profile target list on `claude-profile-not-shared-categories` plus `skills/`/`rules/` (shared via symlink, but each profile's symlinked copy still has its own literal deployed path). See `openspec/changes/tighten-claude-tooling-rule-paths/`.
  ```go-template
  {{- $paths := includeTemplate "claude-tooling-rule-paths" . | fromJson -}}
  paths:
  {{- range $paths }}
    - "{{ . }}"
  {{- end }}
  ```
- `claude-bash-mutation-target-extraction` and `claude-tooling-guard-shared` - Removed 2026-11-17. Their only two consumers, `executable_claude-tooling-write-guard.tmpl` and `executable_claude-profile-mismatch-guard.tmpl`, were both retired in favor of Claude Code mods (`chezmoi-tooling-guard` in this repo's `chezmoi-personal` marketplace, and `ccenv-profile-guard` in the separate `zsh-claude-env` project) that run as TypeScript in-process rather than shelling out to bash.
- `claude-settings-modifier` - The whole body of every profile's `modify_settings.json.tmpl` (all four are the identical line `includeTemplate "claude-settings-modifier" .`). It reads the sibling `.claude-settings.json` — that profile's managed settings in `settings.json`'s own shape; edit that file, not the templates — and merges it into the live `settings.json` (objects by key, arrays as an order-preserving union, so runtime additions survive), retracting whatever was removed from source via the string `_chezmoiManaged`. Its header is the full user guide: where to edit, what apply does, and what not to do. Tested by `tests/test-claude-settings-ledger.sh`; see `openspec/specs/claude-settings-ledger/`.
- `claude-pattern-a` / `claude-pattern-b` / `claude-pattern-c` - Three flat `permissions`-only JSON blocks — approval-first (deny-heavy), curated allow-list, and sandboxed full-auto (`bypassPermissions`) respectively — stamped into the *current project repo's* `.claude/settings.local.json` by `apply-claude-pattern` (`home/dot_local/bin/executable_apply-claude-pattern.tmpl`), a second axis independent of profile selection and the settings ledger above. See `openspec/specs/claude-repo-permission-patterns/`.
- `claude-pattern-c-devcontainer` - Companion `devcontainer.json` + `Dockerfile` for Pattern C: non-root user, working-tree-only mount, no host credential paths. Defines the container only; copying it into a repo's `.devcontainer/` and launching it is a manual, separate step. See `openspec/specs/claude-repo-permission-patterns/`.

**Periodic re-execution with time-bucket:**
```go-template
# re-run trigger - changes or every 7 days: {{ includeTemplate "time-bucket" (dict "days" 7) }}
```
Used to force `chezmoi apply` to rerun a script on a schedule even when source files haven't changed.

**Access machine config:**
```go-template
{{- $brewfilePath := includeTemplate "machine-brewfile-path" . }}
{{- $sshEntry := includeTemplate "machine-config" (merge (dict "setting" "secret_entries.ssh") .) }}
```

See `openspec/specs/machine-config/` for complete machine configuration system documentation.

## External Dependencies (`.chezmoiexternal.toml.tmpl`)

Not in this directory, but governed by the same "edit the source, not the deployed copy" discipline: `home/.chezmoiexternal.toml.tmpl` (oh-my-zsh plugins/theme, `zsh-llm-suggestions`/`freshbooks-mcp-server`/`zsh-functions`) and `home/dot_claude/.chezmoiexternal.toml.tmpl` (`jev-model-router` mod files). Every entry there is executable or sourced content (shell plugins, hook scripts, an MCP server), so each is pinned to a commit SHA in its URL, never a mutable branch (`master`/`main`) — a plain `chezmoi apply` must not be able to pull in an unreviewed upstream change. `git-repo`-type externals have no native ref-pinning field in chezmoi v2.72.2 (and a periodic `git pull` on `refreshPeriod` would fast-forward past a manual checkout pin anyway), so those are vendored as pinned `archive` tarballs instead. To bump a pin: resolve the new HEAD SHA with `git ls-remote <repo-url> <branch>`, then replace the SHA segment in the affected URL(s). See `openspec/specs/external-dependency-pinning/` for the full requirement.
