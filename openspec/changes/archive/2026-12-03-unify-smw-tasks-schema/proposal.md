# Proposal

## Why

`setup-memory-workflow` (SMW) tracks its backlog as `open-items/` notes in each
project's Basic Memory store, then separately hand-creates a matching `tasks/`
note for each one so the basic-memory Claude Code plugin's native queries
(`bm-orient`, `bm-status`, its SessionStart hook) can see them. That dual-tag is
a manual, one-way copy with no sync-back: SMW's own `save-session` skill only
ever updates the `open-items/` original on touch or resolution, never its
`tasks/` twin, so twins silently go stale. This has already happened in
practice — one chezmoi open item was resolved in substance weeks ago but never
flipped to resolved or removed — and the same pattern exists in at least one
other enrolled project (`oh-my-spec`, 12 open items). Unifying onto one schema
removes the duplication and the drift it causes, while keeping SMW's own reads
independent of whether the plugin is even installed.

## What Changes

- SMW writes new backlog items directly as `tasks/Task: <slug>.md` notes
  (`note_type: task`) going forward, retiring `open-items/` plus the separate
  Task-twin dual-tag for new items. **BREAKING** for any project already
  running SMW with existing `open-items/` notes.
- The Task schema (`schemas/Task.md`, seeded project-locally either by the
  basic-memory plugin or by SMW itself) is extended with a `stale` status
  value, a `done`/`abandoned` split replacing SMW's single `resolved` state,
  and optional `category`, `found_session`, `last_touched_session`,
  `severity`, and `relates_to` fields — a superset of the stock schema, so
  plain plugin- or `memory-tasks`-created tasks remain valid.
- SMW gains its own schema-seeding step (agent-prose, mirroring the plugin's
  own mechanism) so the extended schema is present whether or not the
  basic-memory plugin, or its `bm-claude-code-setup` skill, is installed.
- The current-status note's hand-maintained `## Open` bullet list is retired.
  "What's open" becomes a live, local-file read of `tasks/*.md` — no MCP call,
  no dependency on the plugin being installed, same read-only philosophy
  SMW's SessionStart hook already uses for everything else it surfaces.
- The 15-item live-item cap and the session-count staleness check move from
  counting/reading the status note's bullets and `open-items/*.md` to
  counting/reading `tasks/*.md` with the new status vocabulary.
- Existing `open-items/` notes and their already-created `tasks/` twins (23 in
  chezmoi, 12 in `oh-my-spec`) are merged into the unified shape in a one-time,
  per-project, agent-driven pass — not a bash script, since no scriptable
  `bm` CLI write/create-note command exists.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `setup-memory-workflow`: backlog items are tracked as Task notes instead of
  `open-items/` notes; the current-status note's Open section is no longer
  hand-maintained but live-read from Task notes; the workflow gains its own
  Task-schema seeding/update mechanism, independent of the basic-memory
  plugin.

## Impact

- `home/dot_claude/skills/setup-memory-workflow/scripts/lib-open-items.sh`,
  `lib-status-note.sh`, `session-reminder.sh`, `check-drift.sh`,
  `save-session-skill.md.template`, `save-session-maintenance-skill.md.template`
- New chezmoi-managed asset:
  `home/dot_claude/skills/setup-memory-workflow/assets/task-schema.md.template`
- `home/dot_claude/skills/setup-memory-workflow/SKILL.md` (new schema-seeding
  section)
- Each project enrolled in SMW needs its own one-time migration pass against
  its live Basic Memory store (confirmed affected: `chezmoi`, `oh-my-spec`;
  several other `.basic-memory-workflow.json`-enrolled repos exist but don't
  currently resolve to any registered Basic Memory project, so their state is
  unconfirmed and out of scope until verified)
- Affected tag: `ai` (Claude Code tooling). No package, script-ordering,
  secret, permission, or SIP impact — this only touches chezmoi-managed skill
  source and each project's own local Basic Memory notes store
  (`~/.local/share/basic-memory/<project>/`), never system configuration or
  credentials.

## Non-goals

- Fixing `sessions/`'s three uncoordinated note generators (SMW's own session
  log, the plugin's automatic PreCompact captures, deliberate
  `bm-checkpoint` captures) — a related but separate problem, out of scope
  here.
- Changing the basic-memory Claude Code plugin itself, or enabling any of its
  native `SessionStart`/`PreCompact` hooks — the existing requirement
  forbidding that is unaffected and unchanged by this proposal.
- Bulk-migrating every SMW-enrolled project in one coordinated action. Each
  project's migration is a separate, deliberate, agent-driven pass; this
  proposal only guarantees the mechanism, not a scheduled rollout.
- Changing how `memory-tasks` or the plugin's own skills create Task notes —
  this only adds fields they may leave unset, never requires them to.
