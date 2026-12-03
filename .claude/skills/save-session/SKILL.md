---
name: save-session
description: Save curated session findings, decisions and a checkpoint to basic-memory. Run proactively only with valid project-local standing consent and meaningful activity; a direct save request authorizes one save. Generic wrap-up language triggers an offer. No maintenance or transcript recovery without its own explicit request.
---
<!-- setup-memory-workflow-version:26 -->
<!-- setup-memory-workflow-project:chezmoi -->

## Preflight — before activity filtering or any marker write

1. Resolve this checkout's physical root (`git rev-parse --show-toplevel`, then `cd`
   and `pwd -P`; outside Git use `pwd -P`). Identity is verified by `authorize`
   below; a directory name or the mere presence of a skill is insufficient.
2. For automatic recording, run
   `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/check-drift.sh authorize chezmoi auto`.
   This checks the current installed skill identity, resolved project and consent bound
   to this physical checkout. Missing, revoked, invalid, unsupported or mismatched
   `.basic-memory-workflow.json` denies automatic recording. Stop before notes AND
   `.claude/.last-saved-session`; offer a one-time save or scoped enrollment.
   Only if the user directly requested this save, use `authorize chezmoi once`
   instead. That explicit request is sufficient; do not ask again or create standing
   consent. “I'm done” alone is an offer trigger, not permission. Never use `once`
   merely to get past a denied automatic check.

All note and search calls below pass `project="chezmoi"` explicitly. Reads need no
recording consent. Recovery of another transcript needs an explicit request naming that
transcript and covering recovery/save; a standing grant is insufficient. Read and curate
only that transcript, never mining other transcripts or broad session-index content, and
never advance `.claude/.last-saved-session` from it — recovered work must not mark the
current conversation as covered. Maintenance is separate and manual.

## Step 0 — Meaningful activity

After authorization, automatic saves require more than a trivial lookup or a couple of
exchanges AND a persistable decision, resolved item, finding or convention. File edits
are not required. If nothing qualifies, report a no-op and record an evaluated checkpoint
using “On success” below. Direct save requests skip the activity pre-filter, but do not
invent content.

## BM 1.x write contract — applies to every step

Use `output_format="json"` for reads whose checksums are consumed and all writes.
Immediately before each mutable-note edit, obtain a fresh `bm_read` of that identifier
and pass its checksum as `expected_checksum` to `bm_edit(command=...)`. Use the returned
path/identifier for subsequent operations. `bm_edit` never creates missing notes.
Create only confirmed-missing notes with `bm_write(..., overwrite=false)`; valid forms
include `identifier` or `title` plus `directory` and `note_type`.

For a targeted edit, the replacement argument is named `content` — never guess a
different name for it:

```
bm_edit(command="find_replace", identifier=<path>, find_text=<exact existing text>, content=<replacement text>, expected_checksum=<fresh checksum>, project="chezmoi", output_format="json")
```

`bm_read` paginates via `start_line`, `end_line` and `max_tokens` only — it has no
`page` argument.

Verify each structured receipt against the installed contract: a documented successful
`action` for the requested operation, the intended returned `file_path`/identifier and a
nonempty checksum. A missing `project` field is fine; an explicitly conflicting project
or qualified path is a failure. Treat `isError`, typed refusals, missing/malformed
receipts and uncertain outcomes as failures. On `REVISION_CONFLICT`, stop and report it
(see On failure). A success-looking text message alone is insufficient.

## Step 1 — Read status and resolve the active log

Read `status/chezmoi-current-status.md` with `bm_read`. On confirmed `NOT_FOUND`,
prepare a new status note at that canonical path; other read failures stop the save.
A size/token-limit failure needs explicit maintenance, not improvised trimming.

From the most recent dated Status Summary entry, resolve the **last wikilink** to the
active session log. Use its returned identifier. If no link exists, use scoped
`bm_search(query="chezmoi session", project="chezmoi")`
and inspect credible session-log candidates. More than one plausible candidate requires
a user choice; do not guess. Search errors are not an empty result. If successful scoped
discovery finds no log, create `sessions/chezmoi-session-log.md` with `bm_write`,
`overwrite=false`, a session-log title and initial banner. Retain the receipt's exact
identifier for the status link and Step 2; do not derive it from the title. If that path
already exists, stop and resolve it instead of overwriting it.

Before drafting the new Status Summary entry, run
`${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/check-drift.sh status-bloat`. A nonzero
exit means the note already meets or exceeds its oversized thresholds (≥8,000 characters,
≥200 lines, or any single line ≥800 characters): write only a short pointer line — noting
that the save occurred and that `/save-session-maintenance` is needed — instead of a full
entry, and add no further narrative content until maintenance has run. On exit 0, write a
normal capped entry as described below.

Update the status using targeted `bm_edit(command="find_replace" or "replace_section")`
with a fresh checksum, or create the confirmed-missing canonical status via `bm_write`.
This note carries no hand-maintained Open section — "what's open" is a live read of
`tasks/*.md`, not a bullet list to edit here. Update only its dated Status Summary entry
and changed environment facts, and update "Last updated". Keep bd/OpenSpec as task
authority for code-level work and spot-check still-active work. Do not resize or
restructure the whole note.

### New backlog item

For a new backlog item found this session: on confirmed-missing `tasks/` directory or
schema note, seed `schemas/Task.md` using the mechanism in `setup-memory-workflow`'s own
`SKILL.md` (Step 2a). Create the note with title `Task: <slug>` and directory `tasks`,
via `bm_write(overwrite=false)`, carrying frontmatter:

```
---
type: task
status: active
description: <short description>
category: problem
found_session: 2026-11-17
last_touched_session: 2026-11-17
---
```

`category` is SMW's own addition (`problem` or `fact`) and optional — set it only when
the item fits one of those two kinds; `severity` is likewise optional, set only when
applicable. A plain plugin- or `memory-tasks`-created Task note (no `category`/
`found_session`/etc.) remains valid without any of these. No `open-items/` note and no
status-note pointer line: the Task note itself — read directly off disk by
`setup-memory-workflow`'s own hooks, and by the basic-memory plugin's native queries — is
the whole of backlog tracking now.

**Touch tracking**: if this session's work references, updates, or reaffirms an
*existing* backlog Task note, fresh-read it and update its `last_touched_session` field
to today's date via checksum-guarded `bm_edit`. If its `status` is currently `stale`, set
it back to `active` in the same edit — a task being worked again is active again,
regardless of how long it sat untouched.

**Resolving a task**: when a named backlog Task note is actually resolved this session,
update its `status` to `done` if the work was finished, or `abandoned` if it was
deliberately dropped without completing — the distinction a single `resolved` state
couldn't express — and set `completed` to today's date in the same edit. No pointer line
or index note to remove: a `done`/`abandoned` task already stops matching the
`status=="active"` queries that surface it.

Write the new dated Status Summary entry as explicit short lines, not one flowing
paragraph, capped at 5 physical lines: a date line, 1-3 short content lines or bullets,
and a `Detail: [[...]]` line pointing at the exact active log resolved above. Anything
that doesn't fit belongs in the session log, not a longer entry. Example:

```
**2026-11-17**
- Fixed the `bm_edit`/`bm_read` tool-call examples and added the status-bloat gate.
- Collapsed the SessionStart hook chain to one library-sourcing pass.
Detail: [[Session Log — chezmoi]]
```

Verify the receipt before continuing.

## Step 2 — Append to the resolved session log

Curate only from the current conversation and available current-session context — mining
other transcripts needs separate recovery authorization (see Preflight). Include today's
date, decisions/findings/changes and items resolved. New or updated backlog items belong
in Task notes (Step 1 above), not this log entry.

Freshly `bm_read` the resolved log and use `bm_edit(command="append", content=...,
expected_checksum=<fresh checksum>, project="chezmoi", output_format="json")`.
Never overwrite, roll over or triage it during a routine save. Verify the receipt.

## On success — authorized evaluation only

Only after both writes have confirmed receipts (or a legitimate authorized no-content
Step 0 evaluation), update the current session's checkpoint. Re-run the same `authorize`
mode used in Preflight 2 immediately before the marker write; if it fails, leave the
marker intact. From the verified project root, locate exactly one current-session
transcript:

```bash
[ -n "${CLAUDE_CODE_SESSION_ID:-}" ] || exit 1
TRANSCRIPT=$(find "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" -name "$CLAUDE_CODE_SESSION_ID.jsonl")
[ -f "$TRANSCRIPT" ] || exit 1
TURN_COUNT=$(jq -s '[.[] | select(.type=="user" and (.toolUseResult // null)==null and (.isMeta // false)==false)] | length' "$TRANSCRIPT") || exit 1
printf '%s:%s\n' "$CLAUDE_CODE_SESSION_ID" "$TURN_COUNT" > .claude/.last-saved-session
```

If the transcript cannot be identified/counting fails, report that the notes were saved
but the checkpoint was not advanced. Confirm both saved note titles and returned
permalinks/paths, or explicitly report no-op.

## On failure

Stop and identify the failed step/error and every already-confirmed write. The two notes
are not a transaction: if status succeeds but append fails or is uncertain, report a
partial save and leave the marker unchanged. Do not roll back unrelated edits, claim
coverage, or blindly replay a possibly successful append. Inspect its outcome before any
separately authorized retry.
