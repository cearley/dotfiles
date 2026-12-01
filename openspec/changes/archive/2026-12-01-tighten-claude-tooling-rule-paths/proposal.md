# Proposal

## Why

`claude-tooling.md.tmpl`'s `paths:` frontmatter uses globs like `**/.claude*/CLAUDE.md` and
`**/dot_claude/**`. `**/` matches any directory with that name at any depth, so these also
match an unrelated project's own local `.claude/` folder, triggering the rule (and loading
tooling-governance content) in sessions that have nothing to do with this machine's Claude
Code setup. The existing `claude-tooling-rule` spec only requires the frontmatter to "match"
the intended locations; it says nothing about also not matching unintended ones.

## What Changes

- **New partial** `claude-tooling-rule-paths`: expands this machine's `claude_envs` list
  (via the existing `profile-list` partial) across a fixed set of per-profile targets
  (`claude-profile-not-shared-categories`'s five, plus `skills/` and `rules/`, which are
  shared via symlink but still tooling-relevant to auto-load on) into literal paths anchored
  on `.chezmoi.homeDir` — never a hardcoded string. It also emits the chezmoi source-tree
  lines (`dot_claude/`, each `dot_claude-<name>/`, `.chezmoidata/packages.yaml`) anchored on
  `.chezmoi.sourceDir` instead of a leading `**/`.
- `claude-tooling.md.tmpl`'s `paths:` frontmatter is generated from that partial instead of
  hand-written wildcard globs, so every entry matches exactly one real location on this
  machine and nothing else.
- `claude-tooling.md.tmpl`'s Profiles section drops the `chezmoi add`/`re-add` and
  settings.json-edit-target prose. The live `chezmoi-tooling-guard` mod (`tool.check` hook)
  already denies both actions and explains the same facts inline, at the moment they'd
  apply; the rule no longer needs to teach it proactively.
- `global-preferences.md.tmpl` drops the `## Code Style` and `## Strategic Analysis
  Framework` sections. Neither carries chezmoi- or project-specific content; both restate
  either default model behavior or guidance the harness's own system prompt already gives.
- `global-preferences.md.tmpl` switches its `claude_envs` lookup from a hand-rolled
  `includeTemplate "machine-settings" . | fromJson` + `index $settings "claude_envs"` to the
  existing `profile-list` partial, which already centralizes that derivation. Its
  profile-name display changes from raw `claude_envs` strings (`~/.claude-work`) to
  `profile-list`'s bare `.name` field (`work`). (`claude-tooling.md.tmpl` has no existing
  `claude_envs` lookup of its own to switch — its only new dependency is the
  `claude-tooling-rule-paths` partial above, which reads `claude_envs` internally.)

## Non-goals

- Moving tooling-context delivery from a path-scoped rule to hook-injected content. That was
  already proposed and rejected (`claude-tooling-plugin`, 2026-11-17) for reasons unrelated
  to glob precision; this change keeps the rule mechanism and only fixes what it matches.
- Changing the `chezmoi-tooling-guard` mod itself.
- Relocating the Basic Memory guidance out of `global-preferences.md.tmpl` into its own rule
  file. Raised during exploration as an open organizational question, not decided.
- Changing `claude-profile-not-shared-categories`'s own five-item list; the new partial
  builds on it rather than modifying it.

## Capabilities

### Modified Capabilities
- `claude-tooling-rule`: adds a new requirement ("Path Precision — No False-Positive
  Matches") specifying that the frontmatter's paths must be literal, machine-resolved
  locations rather than unanchored wildcards, so the rule does not also match an unrelated
  project's own local `.claude*/` directory. The existing "Path-Scoped Auto-Load Trigger"
  requirement's set of covered locations is unchanged.

## Impact

- **New:** `home/.chezmoitemplates/claude-tooling-rule-paths`
- **Changed:**
  - `home/dot_claude/rules/claude-tooling.md.tmpl` (frontmatter generation, Profiles section
    trim, `profile-list` adoption)
  - `home/dot_claude/rules/global-preferences.md.tmpl` (Code Style / Strategic Analysis
    Framework removed, `profile-list` adoption)
  - `home/.chezmoitemplates/CLAUDE.md` (catalog entry for the new partial)
- **Tags:** darwin with the `ai` tag — unchanged scope from the files being edited.
- **Security:** none. No secrets involved; the change only affects which paths trigger a
  rule's auto-load and what prose that rule and `global-preferences.md.tmpl` contain.
