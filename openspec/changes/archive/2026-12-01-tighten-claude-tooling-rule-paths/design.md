# Design

## Context

See proposal.md (Why) for the motivating problem. Current pieces this design touches:

- `home/dot_claude/rules/claude-tooling.md.tmpl`'s `paths:` frontmatter is ten hand-written
  lines, most using a leading `**/` wildcard (`**/.claude*/settings.json`,
  `**/dot_claude/**`, `**/.chezmoidata/packages.yaml`, ...).
- `home/.chezmoitemplates/profile-list` already turns this machine's `claude_envs` into
  `{name, dir, baseline}` triples, but `dir` is deliberately the literal bash-variable
  string `"$HOME/.claude-<name>"` (unexpanded), for shell scripts to `source` — not a real
  filesystem path usable inside YAML frontmatter.
- `home/.chezmoitemplates/claude-profile-not-shared-categories` already owns the canonical
  five-item list of what's not shared across profiles (`settings.json`, `.claude.json`,
  `plugins/`, `projects/`, `CLAUDE.md`). `skills/` and `rules/` are deliberately absent from
  it — they *are* shared via symlink — but each profile's symlinked copy still has its own
  literal path, and this session empirically confirmed (via the harness's own
  `[Match: glob: ...]` trace on a live Read) that path matching uses each profile's literal
  deployed path, not a resolved, de-duplicated symlink target. So `skills/` and `rules/`
  still need one literal entry per profile, same as the five not-shared categories.
- The live `chezmoi-tooling-guard` mod (`tool.check` hook, this repo's marketplace) already
  denies direct edits to a profile's `settings.json` and `chezmoi add`/`re-add` on one,
  explaining both facts in its `deny` reason text at the moment they'd apply.
- No spec or capability governs `global-preferences.md.tmpl`'s content; its `## Code Style`
  and `## Strategic Analysis Framework` sections are being removed as plain cleanup, not a
  spec-level change.

## Goals / Non-Goals

**Goals:**
- Every `paths:` entry in `claude-tooling.md.tmpl` matches exactly one real, machine-specific
  location — never a pattern that could also match a project's own local `.claude*/`.
- Centralize the per-profile path derivation in one partial, so this stays correct as
  `claude_envs` changes, instead of re-deriving it by hand in the rule template.
- No hardcoded machine-specific strings (home directory, source directory) anywhere in the
  new partial or the edited templates.

**Non-Goals:**
- Changing how or whether the rule reaches subagents or survives compaction. That tradeoff
  was already weighed in the rejected `claude-tooling-plugin` proposal; this change doesn't
  reopen it.
- Verifying whether Bash-tool-call commands (e.g. `cat`/`sed` against a matching path) also
  trigger the rule's auto-load. Unresolved from this session's research, but orthogonal: the
  precision fix behaves identically for Bash-triggered matching, whatever the answer turns
  out to be, so it doesn't block this design.

## Decisions

### D1. New partial `claude-tooling-rule-paths`, not a `profile-list` extension
`profile-list`'s `dir` is intentionally a bash-variable-reference string for scripts to
`source`; overloading it to also return expanded filesystem paths would make every existing
caller re-check which form it's getting. A separate partial keeps `profile-list`'s contract
intact and gives this one one job: return the full `paths:` array content as a JSON array of
strings, ready to range over into frontmatter.

Internally it still calls `includeTemplate "machine-settings" .` for `claude_envs` (the same
source `profile-list` reads), so the two partials share their one upstream source of truth
even though neither calls the other directly.

*Alternative considered:* add an `expandedDir` field to `profile-list`'s existing output.
Rejected because every current consumer of `profile-list` expects the bash-reference form,
and a mixed-purpose return value invites a caller to grab the wrong field.

### D2. Target list built on `claude-profile-not-shared-categories`, plus two more
```
{{- $targets := includeTemplate "claude-profile-not-shared-categories" . | fromJson -}}
{{- $targets = append $targets "skills/" "rules/" -}}
```
This keeps `claude-profile-not-shared-categories` as the single source for the five
not-shared categories (unchanged, still correct for its own purpose — documenting what's
per-profile) while this partial adds the two shared-but-still-tooling-relevant directories
locally, since mixing "not shared" and "tooling-relevant to auto-load on" into one list would
couple two different concerns.

Each target maps to a frontmatter entry: a bare filename (`settings.json`, `.claude.json`,
`CLAUDE.md`) is used as-is; an entry ending in `/` (`plugins/`, `projects/`, `skills/`,
`rules/`) has `**` appended.

### D3. Two anchor roots: `.chezmoi.homeDir` for profiles, `.chezmoi.sourceDir` for source tree
Profile-directory entries are built as `{{ .chezmoi.homeDir }}/.claude/<target>` for the
unnamed default and `{{ .chezmoi.homeDir }}/.claude-<name>/<target>` for each `claude_envs`
entry (names derived the same way `profile-list` already does: `trimPrefix "~/.claude-"`).
Source-tree entries use `{{ .chezmoi.sourceDir }}/dot_claude/**`,
`{{ .chezmoi.sourceDir }}/dot_claude-<name>/**` per profile, and
`{{ .chezmoi.sourceDir }}/.chezmoidata/packages.yaml`. Both are chezmoi template variables
already idiomatic in this repo (`dot_zshrc.tmpl`, `.chezmoiignore.tmpl`, etc. use
`.chezmoi.homeDir`; `claude-tooling.md.tmpl` itself already uses `.chezmoi.sourceDir`) — no
hardcoded path ever appears in the partial or its callers.

*Alternative considered:* keep `**/dot_claude/**` as-is, since a literal directory named
`dot_claude` is unlikely to exist outside this repo's source tree. Rejected for consistency:
the whole point of this change is that "unlikely" isn't "impossible," and the exact form
costs nothing once the partial exists.

### D4. Frontmatter generation
`claude-tooling.md.tmpl`'s frontmatter becomes:
```
paths:
{{- range includeTemplate "claude-tooling-rule-paths" . | fromJson }}
  - "{{ . }}"
{{- end }}
```
replacing the ten hand-written lines. Line count grows with `len(claude_envs)+1` times the
seven per-profile targets, plus the source-tree lines — roughly 25-30 lines on a
three-profile machine, versus today's 10.

### D5. Profiles-section trim and `profile-list` adoption are plain content edits
Dropping the `chezmoi add`/`re-add` and settings.json-edit-target prose from
`claude-tooling.md.tmpl`, dropping `## Code Style` / `## Strategic Analysis Framework` from
`global-preferences.md.tmpl`, and switching `global-preferences.md.tmpl`'s `claude_envs`
lookup to `profile-list` are none of them spec-level behavior changes (no requirement in
`claude-tooling-rule` describes that prose, and no spec governs `global-preferences.md.tmpl`
at all) — they're carried as plain template edits in tasks.md, not a spec delta.
`claude-tooling.md.tmpl` has no pre-existing `claude_envs` lookup to switch; its only new
dependency is `claude-tooling-rule-paths` itself (D1-D4), which reads `claude_envs`
internally.

## Risks / Trade-offs

- **Frontmatter grows roughly 2.5-3x longer** → acceptable; `openspec`'s own target in the
  adjacent (rejected) `claude-tooling-plugin` design capped the *rendered rule body* at 80
  lines for token-cost reasons, but frontmatter isn't injected into context the way the body
  is — it's read once by the harness's own rule loader, not by the model.
- **A profile added to `claude_envs` without re-running `chezmoi apply`** → no different from
  today; the frontmatter is already only as current as the last apply.
- **Renaming a profile changes every line that names it** → correct; the frontmatter should
  track the live profile list exactly, and `profile-list`'s existing consumers have the same
  property.
- **The new partial's output must still be valid YAML once dropped into frontmatter** → each
  path is rendered through `{{ . }}` inside explicit double quotes, same quoting the current
  hand-written lines already use; `tests/run-template` on the rendered file is the task-level
  check (see tasks.md).

## Migration Plan

1. Add `home/.chezmoitemplates/claude-tooling-rule-paths` and its `CLAUDE.md` catalog entry.
2. Switch `claude-tooling.md.tmpl`'s frontmatter to the generated form; trim the Profiles
   section prose; switch its `claude_envs` lookup to `profile-list`.
3. Trim `global-preferences.md.tmpl`'s two generic sections; switch its `claude_envs` lookup
   to `profile-list` and its profile-name display to `profile-list`'s bare `.name` field.
4. `chezmoi apply` re-renders both files in place — no new deployed paths, no removed ones;
   this is a content-only change to two already-deployed files.

**Rollback:** revert the commit and `chezmoi apply`; both templates render exactly as they
did before.
