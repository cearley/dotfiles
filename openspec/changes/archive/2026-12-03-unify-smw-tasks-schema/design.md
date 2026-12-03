# Design

## Context

See `proposal.md` - Why. Two additional constraints shape this design, both
confirmed against source rather than assumed:

- Every PIECE `check-drift.sh` currently manages (`TEMPLATED_PIECE_*`,
  `HOOK_PIECE_*`, `mcp-config`) is pure bash and writes only into the target
  repo's own `.claude/` filesystem tree — none of it ever touches the Basic
  Memory store (`~/.local/share/basic-memory/<project>/...`). Seeding or
  updating a schema note there is a new category of action for this skill.
- The local `bm` CLI (`bm --help`: `cat/head/grep/ls/find/tree/doctor/reindex/
  prune/format/import/cloud/ci/...`) has no write/create-note verb. Writing or
  editing note frontmatter is only possible through `bm_write`/`bm_edit`,
  which only an agent turn can call — confirmed this is also exactly how the
  basic-memory plugin's own `bm-claude-code-setup` seeds its schemas: its
  skill directory contains only `SKILL.md`, no `scripts/`, no shell/script
  invocation anywhere in it, and nothing in `hooks.json`/`plugin.json` touches
  schema notes. Schema seeding there is pure agent-prose, with no CLI or hook
  backing it anywhere in the codebase (independently confirmed against
  upstream/main by a separate Claude session with the plugin source open).

## Goals / Non-Goals

**Goals:**
- One schema, one note-creation path, for backlog items — no manual dual-tag.
- Every read `setup-memory-workflow` (SMW) performs to answer "what's open"
  stays a local file read, with identical output whether or not the
  basic-memory plugin is installed.
- SMW can seed/update its own schema extension without depending on the
  plugin's `bm-claude-code-setup` to have run first.

**Non-Goals:**
- Scripting the schema write itself in bash — established above as
  impossible without a `bm` CLI write verb; the design accepts an
  agent-prose step for this one piece, unlike every other PIECE.
- A fully automated, unattended bulk migration across every SMW-enrolled
  project. Each project's migration is deliberately a separate, reviewed,
  agent-driven pass (see Migration Plan).

## Decisions

### Extend the existing project-local `schemas/Task.md`, don't create a new schema note

Each project's `schemas/Task.md` is seeded once (by the plugin's
`bm-claude-code-setup`, or now also by SMW itself) and never rewritten by any
later plugin action — confirmed upstream: "skip if a schema note already
exists" is the entire rule, no version-check or migration path exists
anywhere in the plugin. A project-local customization is therefore permanently
safe from being clobbered by a plugin update. Extending it in place, rather
than introducing a second schema note, keeps one shape that both the plugin's
native queries and SMW's own reads agree on.

Canonical extended schema (`assets/task-schema.md.template`), version 2:

```yaml
---
title: Task
type: schema
entity: Task
version: 2
schema:
  description: string, what needs to be done
  status?(enum, current state):
  - active
  - blocked
  - stale
  - done
  - abandoned
  category?(enum, kind of item): [problem, fact]
  assigned_to?: string, who is working on this
  steps?(array): string, ordered steps to complete
  current_step?: integer, which step number we're on (1-indexed)
  context?: string, key context needed to resume after memory loss
  started?: string, when work began
  completed?: string, when work finished
  blockers?(array): string, what's preventing progress
  parent_task?: Task, parent task if this is a subtask
  found_session?: string, date (YYYY-MM-DD) the item was first identified
  last_touched_session?: string, date (YYYY-MM-DD) of the most recent session that touched or reaffirmed this item
  severity?: string, e.g. "low priority" -- omitted when not applicable
  relates_to?: Note, e.g. the project's current-status note
settings:
  validation: warn
---
```

`status` gains `stale` (replacing the retired Stale Open Items Index note —
see below); `done`/`abandoned` replace SMW's single `resolved`, resolving the
ambiguity a real note (`ci-lint-invariants-test-remote-install-failures`)
already hit — resolved in substance but never flipped, because "resolved"
didn't distinguish finished from dropped. `category`, `found_session`,
`last_touched_session`, `severity`, `relates_to` are new, all optional, so a
plain plugin- or `memory-tasks`-created Task note without them stays valid
(schema validation is advisory/`warn` only, never blocking). SMW's own skill
instructions, not the schema, are what require `found_session`/
`last_touched_session` on any Task note SMW itself writes.

`links_to?`, present in the old `open-item` schema, is dropped — confirmed via
`bm_search` that no existing note ever set it.

Alternative considered: a second, SMW-specific schema note (e.g.
`schemas/SMW-Task.md`) kept separate from the plugin's `Task` schema. Rejected
— that's the dual-schema problem this change exists to remove, just moved one
level down.

### Schema seeding is agent-prose, mirroring `bm-claude-code-setup` exactly

New section in SMW's own `SKILL.md`: read `assets/task-schema.md.template`,
check the target project's BM store for `schemas/Task.md` (`bm_read`/
`bm_find`), `bm_write` if missing, `bm_edit` if present at an older `version`
than the template. No bash PIECE, no `apply_templated_file`-style function —
there is nothing for bash to write, per the Context section above.

`check-drift.sh check`/`install`/`update` gain one additional read-only report
line for visibility alongside every other piece's status: read
`~/.local/share/basic-memory/$PROJECT/schemas/Task.md` directly off disk,
`sed` its `version:` line, report `MISSING`/`DRIFT`/`UP-TO-DATE` the same way
`piece_status()` already does for templated pieces. This is report-only; the
actual repair is the agent-prose step above, not a new `apply_*` bash
function, since bash cannot perform the write.

### Status note's Open section becomes a live read of `tasks/*.md`, never an MCP call

Mechanical adaptation of existing, already-plugin-independent code — not a
new approach. `lib-open-items.sh`'s own code comment already states the
governing rule ("a cheap local read, never an MCP call"):

- `resolve_open_items_dir()` → `resolve_tasks_dir()`, pointed at
  `.../$PROJECT/tasks` instead of `.../open-items`.
- `stale_open_items()` keeps its existing `sed`-based frontmatter extraction;
  checks `status: active` (not `open`) against the same `last_touched_session:`
  field, and its caller now sets `status: stale` in place instead of
  appending to a separate index note — eliminating the Stale Open Items Index
  note entirely. A `stale` Task simply stops matching the plugin's hardcoded
  `status=="active"` query on its own; no physical move needed.
- `lib-status-note.sh`'s `extract_open_excerpt()` changes shape: instead of
  `awk`-scraping the status note's own `## Open` bullets, it loops
  `tasks/*.md` (same pattern `stale_open_items()` already uses) and
  synthesizes one line per `active`/`blocked` Task note from its
  `description`/`status` frontmatter.
- `lib-open-items.sh`'s `check_open_section_overflow()` (15-item cap) moves
  from counting bullets in the status note to counting Task notes in
  `tasks/` with `status` in `{active, blocked}`.
- `lib-status-note.sh`'s `check_status_note_bloat()` is unchanged — it's
  purely about the status note's own prose size.
- `save-session-skill.md.template`'s touch-tracking and resolution steps
  target Task notes with the new status enum instead of `open-items/` notes.

Alternative considered: shell out to the `bm` CLI's `bm find --meta
"type=task" --meta "status=active"` (verified working live against the
chezmoi project during design). Rejected in favor of the direct-file-read
approach above because it's the pattern this codebase already committed to,
needs no `bm` binary on `PATH`, and is strictly more robust (works even if
`bm` itself is missing, not just if the plugin is absent).

## Migration Plan

Per enrolled project (confirmed so far: `chezmoi` — 23 `open-items/` notes,
19 with an existing same-day Task twin; `oh-my-spec` — 12 `open-items/`
notes, twin status unconfirmed), as an agent-driven pass, not a script:

1. Seed/update the project's `schemas/Task.md` to version 2 (the mechanism
   above).
2. For each `open-items/<slug>.md` note:
   - If it has an existing `tasks/Task: <slug>.md` twin, merge: carry the
     twin's stock-field content forward, add `found_session`,
     `last_touched_session`, `severity`, `category` from the open-item
     original, map `status` per the table below, then retire the
     `open-items/` note.
   - If it has no twin and is task-shaped, write a new unified Task note
     directly and retire the `open-items/` note.
   - If it has no twin and is a standing fact rather than actionable work
     (the one known case: `end-of-apply-failure-summary-pointer`, a `[fact]`
     item), place it outside `tasks/` (e.g. under `reference/`) instead of
     forcing it into the Task schema — judged per item, not by a blanket
     rule.
3. Status mapping: `open` → `active`; `stale` → `stale`; `resolved` → `done`
   if the item was actually finished, `abandoned` if it was deliberately
   dropped without completing (the distinction the old single `resolved`
   state couldn't express).
4. Remove the now-redundant `## Open` bullet list from the project's
   current-status note once its items are confirmed migrated; leave the
   `## Status Summary` and bloat-check machinery untouched.
5. Verify: the live-item cap and SessionStart excerpt (both now reading
   `tasks/*.md`) match what the old hand-maintained Open section listed,
   before treating the migration as complete for that project.

Rollback: migration only adds fields to merged notes and retires
`open-items/` notes rather than deleting content outright (originals can be
restored from BM's note history if something is wrong), so rolling back a
single project means reverting SMW's skill version there and leaving that
project's unmigrated `open-items/`/`tasks/` notes as they were.

## Risks / Trade-offs

- [A merge step mis-maps `resolved` → `done` vs `abandoned`] → judged
  per-item during migration using the status note's own "Resolved" history
  and session-log prose as evidence, not guessed from the slug alone.
- [Schema validation is advisory only, so a malformed extension field
  wouldn't hard-fail] → mitigated by `bm_schema_validate()`-style spot checks
  after seeding/migration, not by the schema itself.
- [Other SMW-enrolled repos (`WES.ViewPoint.NYDSMF.API`, `viewpoint-home`,
  `WES.ViewPoint.Web`, `WES.ViewPoint.ExternalIntegration.FulcrumAppAPI`)
  have `.basic-memory-workflow.json` consent but don't resolve to any
  registered Basic Memory project under this account] → their real state is
  unconfirmed; excluded from this change's migration scope until verified
  separately (see proposal.md - Impact).

## Open Questions

- None that would change the specs, approach, or task breakdown. Whether the
  unconfirmed repos above ever had real backlog content is answerable later,
  independently, without affecting this design.
