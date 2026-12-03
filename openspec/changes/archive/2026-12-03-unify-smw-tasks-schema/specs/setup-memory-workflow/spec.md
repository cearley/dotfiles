# Spec Delta

## MODIFIED Requirements

### Requirement: SessionStart reminder hook reads the status-note excerpt live
The `SessionStart` reminder hook SHALL produce its open-backlog excerpt by reading `tasks/*.md` Task notes directly off disk when the session starts, never from a value stored in `.claude/settings.local.json` and never via an MCP call, and SHALL fall back to an instruction-only message when no excerpt can be produced.

#### Scenario: Status note readable and under the excerpt size cap
- **WHEN** a session starts and the resolved set of Task notes with `status: active` or `status: blocked` is at or under the fixed excerpt size cap
- **THEN** the injected reminder includes a synthesized line per such Task note, captured as of the current session's start

#### Scenario: Excerpt exceeds the size cap
- **WHEN** more active/blocked Task notes exist than the fixed excerpt size cap allows
- **THEN** the hook truncates the excerpt to the cap with a visible truncation indicator

#### Scenario: Status note missing or unreadable
- **WHEN** no `tasks/` directory can be resolved for the project, or it contains no readable Task notes
- **THEN** the hook emits an instruction-only reminder message, with no error surfaced beyond that

#### Scenario: Excerpt is never read from settings.local.json or an MCP call
- **WHEN** the excerpt is produced
- **THEN** it comes from a direct read of `tasks/*.md` files on disk, not from any value written into `.claude/settings.local.json` and not from any MCP tool call

#### Scenario: The hook command itself never varies with note content
- **WHEN** `check-drift.sh check` or `update` compares the installed reminder hook entry against canonical
- **THEN** it compares a single fixed command string, unaffected by the current set or content of Task notes

## ADDED Requirements

### Requirement: Backlog items are tracked as Task notes
The workflow SHALL create new backlog items as `tasks/Task: <slug>.md` notes (`note_type: task`) directly, rather than as `open-items/` notes paired with a separately created Task-note twin.

#### Scenario: A new backlog item is found during a session
- **WHEN** `save-session` identifies a new backlog item to record
- **THEN** it writes a single `tasks/Task: <slug>.md` note carrying that item, with no corresponding `open-items/` note created

### Requirement: Project-local Task schema extension
The workflow SHALL rely on a project-local extension of the `schemas/Task.md` note that adds a `stale` status value alongside the stock `active`/`blocked`/`done`/`abandoned` values, and optional `category` (`problem`/`fact`), `found_session`, `last_touched_session`, `severity`, and `relates_to` fields, such that Task notes created by the basic-memory plugin or by the `memory-tasks` skill without these fields remain valid.

#### Scenario: A plugin- or memory-tasks-created Task note omits the extension fields
- **WHEN** a Task note exists with only the stock fields set
- **THEN** it remains a valid Task note and is unaffected by the schema extension

#### Scenario: An SMW-created Task note is resolved as stale
- **WHEN** `save-session`'s staleness check marks a backlog Task note as past the staleness threshold
- **THEN** its `status` is set to `stale`, which is outside the basic-memory plugin's hardcoded `status=="active"` SessionStart/`bm-orient`/`bm-status` query, so the note silently stops appearing in the native briefing without being moved or deleted

### Requirement: setup-memory-workflow seeds and updates its own Task schema extension
The workflow SHALL be able to seed or update the project-local Task schema extension itself, independent of whether the basic-memory plugin or its `bm-claude-code-setup` skill is installed, using the same agent-driven check-then-write mechanism `bm-claude-code-setup` uses for its own schema seeding (no scriptable local CLI command exists for writing a Basic Memory note).

#### Scenario: Target project has no Task schema note yet
- **WHEN** `setup-memory-workflow` installs or updates against a project with no `schemas/Task.md` note
- **THEN** it writes one from its own canonical extended-schema template

#### Scenario: Target project already has a Task schema note at an older version
- **WHEN** an existing `schemas/Task.md` note's `version` is older than the workflow's canonical template
- **THEN** the workflow updates it to the canonical version

#### Scenario: Target project already has a Task schema note at the current version
- **WHEN** an existing `schemas/Task.md` note's `version` already matches the canonical template
- **THEN** the workflow leaves it unchanged

### Requirement: Open-backlog live-item cap counts Task notes, not status-note bullets
The workflow SHALL warn when the count of Task notes with `status: active` or `status: blocked` exceeds a fixed cap, in place of the retired check that counted hand-typed bullets in the current-status note's `## Open` section.

#### Scenario: Active/blocked Task note count exceeds the cap
- **WHEN** the number of Task notes with `status` in `active` or `blocked` exceeds the fixed cap
- **THEN** the SessionStart reminder prints a warning directing the user to run maintenance

#### Scenario: Active/blocked Task note count is at or under the cap
- **WHEN** that count is at or under the fixed cap
- **THEN** no warning is printed

### Requirement: Session-count staleness is a status flag, not a separate index note
The workflow's session-count staleness check SHALL evaluate Task notes with `status: active` under `tasks/`, using the same `last_touched_session` field and threshold previously applied to `open-items/` notes, and SHALL mark a stale note's `status` as `stale` in place rather than rolling it into a separate index note.

#### Scenario: A task crosses the staleness threshold
- **WHEN** a Task note's `last_touched_session` is at or past the session-count staleness threshold
- **THEN** maintenance sets its `status` to `stale` and leaves the note at its existing path

#### Scenario: A stale task is touched again
- **WHEN** a session references, updates, or reaffirms a Task note currently at `status: stale`
- **THEN** its `status` is set back to `active` and `last_touched_session` is updated

### Requirement: Existing open-items and Task-twin notes are migrated, not left dual-tracked
For a project with pre-existing `open-items/` notes and their separately created `tasks/` twins, the workflow SHALL provide for a one-time, per-project, agent-driven merge into the unified Task shape, rather than leaving both tracked indefinitely.

#### Scenario: An open-item has an existing Task twin
- **WHEN** a project's `open-items/<slug>.md` note has a matching pre-existing `tasks/Task: <slug>.md` note
- **THEN** the migration merges them into one Task note carrying the extension fields, and the `open-items/` note is retired

#### Scenario: An open-item has no Task twin and is not task-shaped
- **WHEN** a migrated `open-items/` note's content is a standing fact rather than actionable work
- **THEN** the migration places it outside `tasks/` (for example, under `reference/`) instead of forcing it into the Task schema

### Requirement: Backlog visibility does not depend on the basic-memory plugin being installed
All of the workflow's own reads of backlog/task state (the SessionStart excerpt, the live-item cap, the staleness check) SHALL be produced by reading Task note files directly from the local Basic Memory store, and SHALL produce the same result whether or not the basic-memory Claude Code plugin is installed.

#### Scenario: The basic-memory plugin is not installed
- **WHEN** the basic-memory Claude Code plugin's skills and hooks are absent from the current environment
- **THEN** the workflow's SessionStart excerpt, live-item cap warning, and staleness check all still function, reading `tasks/*.md` directly
