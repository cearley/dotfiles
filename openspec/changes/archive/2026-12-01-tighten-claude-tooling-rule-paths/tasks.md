# Tasks

## 1. `claude-tooling-rule-paths` partial

- [x] 1.1 Create `home/.chezmoitemplates/claude-tooling-rule-paths`: build the target list from `includeTemplate "claude-profile-not-shared-categories" .` plus `skills/` and `rules/` appended (design D2); for each of the default profile and each `claude_envs` entry, emit one literal path per target anchored on `{{ .chezmoi.homeDir }}` (a bare filename as-is, a `/`-suffixed entry with `**` appended); then emit the chezmoi source-tree lines anchored on `{{ .chezmoi.sourceDir }}` (`dot_claude/**`, one `dot_claude-<name>/**` per profile, `.chezmoidata/packages.yaml`); return `toJson` of the full flat array. Verify with `tests/run-template --inline '{{ includeTemplate "claude-tooling-rule-paths" . }}' | jq .` — confirm valid JSON, no `**` or `$HOME` substrings in any entry (`jq -r '.[]' | grep -E '\*\*|\$HOME'` returns nothing), and no entry for a target that isn't one of the seven.
- [x] 1.2 Document `claude-tooling-rule-paths` in `home/.chezmoitemplates/CLAUDE.md`'s partial catalog, following the existing bullet format (name, purpose, example usage). Verify `grep -n "claude-tooling-rule-paths" home/.chezmoitemplates/CLAUDE.md` finds the new entry.

## 2. `claude-tooling.md.tmpl`

- [x] 2.1 Replace the ten hand-written `paths:` frontmatter lines with the generated form from design D4 (`{{- range includeTemplate "claude-tooling-rule-paths" . | fromJson }}  - "{{ . }}"\n{{- end }}`). Verify `tests/run-template home/dot_claude/rules/claude-tooling.md.tmpl` renders frontmatter that parses as valid YAML (pipe the frontmatter block through `python3 -c "import sys,yaml;yaml.safe_load(sys.stdin)"` or equivalent) and contains no `**` segment.
- [x] 2.2 Remove the `chezmoi add`/`re-add` and settings.json-edit-target prose from the Profiles section (now covered by the live `chezmoi-tooling-guard` mod's deny-reason text). Verify the rendered file no longer contains the string `chezmoi add` and that every other Profiles-section fact (shared vs. not-shared categories, baseline file location) is still present.
- [x] 2.3 Verify the full rendered file still covers every `claude-tooling-rule` Content Coverage topic (checklist diff against the spec's list) and still contains no hardcoded `/Users/` path (`grep -c '/Users/' home/dot_claude/rules/claude-tooling.md.tmpl` returns 0 — only `.chezmoi.homeDir`/`.chezmoi.sourceDir` references).

## 3. `global-preferences.md.tmpl`

- [x] 3.1 Remove the `## Code Style` and `## Strategic Analysis Framework` sections. Verify the rendered file no longer contains either heading and that `## Git Workflow` now directly follows `# Global Preferences`.
- [x] 3.2 Switch the `claude_envs` lookup from `includeTemplate "machine-settings" . | fromJson` + `index $settings "claude_envs"` to `includeTemplate "profile-list" . | fromJson`, filtering out the `"default"` entry for the named-profiles bullet, and display each profile's bare `.name` (e.g. `work`) instead of the raw `claude_envs` string (e.g. `~/.claude-work`). Verify `tests/run-template home/dot_claude/rules/global-preferences.md.tmpl` on a machine config with named profiles shows bare names with no `~/.claude-` prefix in the rendered bullet, and that the `{{ if $claudeEnvs }}` conditional (now driven by the filtered `profile-list` result) still suppresses the bullet when no named profiles exist.

## 4. Integration check

- [x] 4.1 Run `tests/run-template` on both edited templates together and confirm: `claude-tooling.md.tmpl`'s frontmatter and `global-preferences.md.tmpl`'s body both render with no template errors, no leftover `{{`, and no `/Users/`-style hardcoded path. Then run `chezmoi apply` in an interactive terminal (KeePassXC needs a TTY) and confirm `~/.claude/rules/claude-tooling.md`'s frontmatter lists literal per-profile paths (spot-check one `CLAUDE.md` line per configured profile) and that `~/.claude/rules/global-preferences.md` no longer contains `## Code Style`.
