# setup-memory-workflow changelog

Starts fresh at v8. Earlier versions (v1–v7) predate this file and are not backfilled —
reconstructing accurate detail for all of them isn't reliably possible, and fabricating
detail would be worse than omitting it.

## v26 (2026-12-03)
Unifies the backlog with the Basic Memory Task schema the `basic-memory` Claude Code
plugin already seeds, retiring `open-items/`'s own parallel `open-item` schema. OpenSpec
change `unify-smw-tasks-schema`.

New `assets/task-schema.md.template`: the version-2 extended Task schema (`stale` status,
`category`, `found_session`, `last_touched_session`, `severity`, `relates_to`), seeded into
each project's Basic Memory store (never into the checkout's `.claude/` tree, no
`SMW_VERSION` substitution — bump its own `version:` field instead). `SKILL.md` gains a
"Seed the Task schema" step. `executable_check-drift.sh` gains a read-only schema-status
report line (`MISSING`/`DRIFT`/`UP-TO-DATE`).

The backlog read path repoints from `open-items/` to `tasks/`: `lib-open-items.sh`'s
`resolve_open_items_dir()` is now `resolve_tasks_dir()`, reading `status: active`/`blocked`
from `tasks/*.md` instead of `status: open` from `open-items/*.md`. Staleness
(`stale_open_items()`) now flips the Task note's own `status` to `stale` in place, instead
of appending to a separate Stale Open Items Index note. `lib-status-note.sh`'s
`extract_open_excerpt()` synthesizes its excerpt from `tasks/*.md` frontmatter instead of
`awk`-scraping the status note's `## Open` section — the status note carries no
hand-maintained Open section at all now; "what's open" is a live read of `tasks/*.md`.

`save-session-skill.md.template`'s new-item, touch-tracking and resolution steps write
`tasks/Task: <slug>.md` notes directly (no paired `open-items/` note, no status-note
pointer line), and resolution sets `status` to `done` or `abandoned` instead of a single
`resolved` state. `save-session-maintenance-skill.md.template`'s Stale Open Items Index
rollup and on-request legacy-conversion path are removed — stale is now a direct status
flip with no separate index note to maintain.

`SMW_VERSION` moves to 26 to ship these template and script changes to existing v25
installs via `check-drift.sh update`. This version does not migrate an existing project's
already-created `open-items/`/`tasks/` twin pairs itself — that was done by hand, once per
enrolled project (chezmoi, oh-my-spec), per the change's own migration tasks.

## v25 (2026-11-17)
The status note's `## Open` section grew without bound: live evidence showed Open items,
not Status Summary narrative, were the real bloat driver, so this version targets them
directly. Design: `docs/superpowers/specs/2026-11-17-status-note-open-items-bloat-design.md`.

`executable_check-drift.sh` gains an `open-staleness` subcommand, backed by a new
`lib-open-items.sh`. It flags Open items that have gone a session-count threshold without
being touched. Separately, `executable_session-reminder.sh`'s SessionStart check now also
warns when the Open section's live-item count exceeds a cap (`check_open_section_overflow()`,
same new `lib-open-items.sh`). Covered by `tests/setup_memory_workflow_open_items_test.sh`.

`save-session-skill.md.template` now creates new Open items as forward-only pointers: a
short Open line that links to a detail note, instead of inline prose. Touch updates the
item note's own frontmatter (`last_touched_session`), not the pointer line itself; resolve
removes the pointer line and marks the note resolved. Two review fixes documented the
3-state `status` enum (`open`/`stale`/`resolved`) and strengthened a regression test
guarding the rollup's status transition.

`save-session-maintenance-skill.md.template` gains a Stale Open Items Index rollup: a
single index of stale pointers. After the rollup is written, a read-only
`bm_schema validate` pass over `open-item` notes reports any findings without auto-fixing
them, so drift surfaces instead of silently accumulating. A
template placeholder left undefined in the rollup line was also resolved. Covered by
additional cases in `tests/setup_memory_workflow_templates_test.sh`.

Legacy inline Open items are not converted automatically. The maintenance skill now offers
an on-request conversion path that moves one or more specific items, named by the user,
into the pointer shape, so existing notes are never rewritten in bulk without the user
asking for it.

`SMW_VERSION` moves to 25 to ship these template and script changes to existing v24
installs via `check-drift.sh update`.

## v24 (2026-11-17)
Fixes hardcoded `~/.claude/...` paths in `SKILL.md` and `save-session-skill.md.template`'s
`check-drift.sh` invocations to `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/...` instead, matching
every other path in the skill — on a non-default profile, the literal `~/.claude` path both
resolves to the wrong profile's copy and gets blocked by a profile-mismatch guard. Found by
another agent (different `CLAUDE_CONFIG_DIR`) hitting the block live. `SMW_VERSION` moves to
24 to ship the template fix to existing v23 installs via `check-drift.sh update`.

## v23 (2026-11-17)
An audit of session transcripts since 2026-11-13 found concrete, evidenced friction in
the save path and the `SessionStart` hook. Four independent fixes:

`save-session-skill.md.template`'s BM 1.x write contract now shows a concrete, correctly
shaped `bm_edit(command="find_replace", ..., content=...)` example (the replacement
argument is `content`, not `replace_text`, which the model guessed wrong twice in one
live session) and documents `bm_read`'s real pagination arguments
(`start_line`/`end_line`/`max_tokens`; it has no `page` argument). A new bashunit suite
(`tests/setup_memory_workflow_templates_test.sh`) greps the rendered template for both
patterns so a future edit can't silently reintroduce either bug.

`save-session-skill.md.template`'s Preflight no longer calls `check-drift.sh check`,
keeping only `authorize`, which already re-derives and checks the same
version/project-identity markers for the save path. `check`'s broader
installed-piece/tool-contract report remains available through `/setup-memory-workflow`
and through `save-session-maintenance-skill.md.template`'s own Step 0, both unchanged.

Each new dated Status Summary entry is now written as explicit short lines (a date line,
1-3 content lines/bullets, a `Detail: [[...]]` line) capped at 5 physical lines, instead
of one flowing paragraph — full narrative stays in the session log, which almost every
existing entry already links to. `executable_check-drift.sh` gains a new `status-bloat`
subcommand wrapping `lib-status-note.sh`'s existing `check_status_note_bloat()` (exit 0
under all three thresholds, exit 1 if any is met or exceeded); Step 1 calls it before
drafting a new entry and writes only a short pointer line when the note is already
oversized, per `specs/setup-memory-workflow/spec.md`'s new requirements. Covered by
`tests/setup_memory_workflow_status_bloat_test.sh` (four fixtures, one per threshold
signal).

The `SessionStart` hook chain (`session-reminder.sh`, then a second
`check-drift.sh drift-warn` subprocess) is collapsed to one invocation. The drift-warn
check moves into a new shared `lib-drift-warn.sh` (`check_drift_warn()`, alongside the
single `SMW_VERSION` marker, now sourced by both scripts instead of hardcoded in
`check-drift.sh`), called in-process by `executable_session-reminder.sh` and still
exposed unchanged as the standalone `check-drift.sh drift-warn` command. Both scripts
now re-source each shared library only once per `SessionStart`, instead of twice. Output
parity (including the old hook command's `2>/dev/null`, which already discarded
drift-warn's stderr output before this change, so that lack of visible output carries
over unchanged) is covered by `tests/setup_memory_workflow_drift_warn_test.sh`.

Dogfooding this version in this repo's own checkout surfaced a fifth, latent bug in
`lib-pieces.sh`'s `hook_owned_commands()`: its recognized "old" `session-reminder.sh`
signature used unquoted path segments, but the combined command actually deployed since
v20 quotes each path segment individually. Nothing exercised that mismatch before now,
because the quoted-combined form was itself always canonical until this version retired
it — `check-drift.sh update` ran clean but left both the old and new `SessionStart`
commands in `settings.local.json` (`session-reminder.sh` firing twice), reported only as
an `AMBIGUOUS: familiar session-reminder.sh text preserved` warning rather than a DRIFT
it would repair. Fixed by also recognizing the quoted-combined form as owned. Covered by
`tests/setup_memory_workflow_hook_migration_test.sh`, which reproduces the exact fixture
and asserts a clean single-command result after `apply`/`update`.

`SMW_VERSION` moves to 23 to ship these template, hook, and script changes to existing
v22 installs via `check-drift.sh update`.

## v22 (2026-11-13)
Both skill templates were reviewed for trimmable guidance (each rule stated once per
file, not duplicated across sections) with an explicit instruction not to narrow any
behavioral guarantee — consent checks, checksum/receipt discipline and scope boundaries
were left alone even where verbose. No behavior change.

`save-session-skill.md.template`: the recovery-transcript rule, previously stated in
four places, now lives once in Preflight, with the other three sites either removed or
shortened to a pointer. The `once`-authorization restriction, the oversized-note rule,
and the no-blind-retry rule were each deduplicated the same way. Preflight's manual
identity check now defers to what `check`/`authorize` already verify mechanically. A
dead reference to a "recent" call, left over from the session-index step v20 removed,
is gone. 124→122 lines, 1,074→1,018 words.

`save-session-maintenance-skill.md.template`: Step 0's rationale (already in the v21
CHANGELOG entry) was trimmed from the skill text itself; the completion section keeps
one line pointing at it. The "don't advance the marker" and link-repair rules were each
deduplicated. Receipt verification is now a two-row table instead of one dense
paragraph, trading a couple of lines for readability. 108→104 lines, 968→898 words.

## v21 (2026-11-13)
`save-session-maintenance-skill.md.template` gains a new Step 0, run unconditionally before
the existing Step 1/Step 2: a read-only `bm doctor --skip-self-test --json --project
__PROJECT__` health check, with its findings (or a clean result) folded into the completion
summary. The step never acts on a finding's suggested fix `command` — per `memory-doctor`'s
own skill contract, running a fix needs the user's separate, later agreement, which stays
outside this bounded maintenance scope. Existing Step 1/Step 2 content is unchanged.

`SMW_VERSION` moves to 21 to ship this template change to existing v20 installs via
`check-drift.sh update`, the same mechanism already used for the v19→v20 bump.

## v20 (2026-11-13)
**Breaking:** `check` is read-only and `drift-warn` is local-only. Use explicit
`install` to register a missing project/create missing pieces, `update` for existing
version drift, and `apply <piece>` for targeted repair. Migration recognizes owned
legacy signatures and preserves unfamiliar/native hooks and mixed-group siblings.

Require Basic Memory `>=1,<2`, launch the installed `basic-memory mcp`, and use the
BM 1.x tool contract with explicit project scope, structured receipts and fresh-read
checksums for mutable edits. Saves handle first-log creation and uncertain/partial
writes without claiming completion or blindly replaying appends.

Automatic curated recording requires explicit per-checkout consent in
`.basic-memory-workflow.json`; existing installations receive no inferred grant.
Direct save requests authorize one save, while prior-transcript recovery and knowledge
maintenance require separate explicit requests. Denied authorization never advances
the evaluated-session marker. Host `bm_write` and `bm_edit` approvals remain separate.

Update the setup/bulk-update instructions and architecture with staged deployment,
project update, re-enrollment and rollback guidance. This release changes source only;
it does not enroll projects, enable native plugins or cloud features, or deploy profiles.

## v19 (2026-11-08)
Fixes a bake-at-update-time problem in the `SessionStart` reminder hook, splits
`check-drift.sh` into a thin orchestrator plus two generic sourced libraries, pins the
status note to a canonical path, and adds a session-index consultation step to
`save-session-skill` — four changes bundled under one version bump because all four touch
canonical rendered content or `check-drift.sh` itself and shipped together.

`canonical_hook_cmd()` used to bake a live snapshot of the status note's Open-items excerpt
into a literal `echo '...'` `SessionStart` hook command, written into
`.claude/settings.local.json` on every `check-drift.sh update` — frozen, stale content that
regrows on every run. Measured on chezmoi's own real install: 6,344 bytes baked, vs. 894
bytes with no excerpt. The hook's command is now a single, fixed, non-templated string
pointing at a new static script,
`${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/session-reminder.sh`,
which reads the status note's Open section live, at session start, every time — never baked
into `settings.local.json` again. The `STALE-EXCERPT` check-drift state (introduced in v18
for exactly this baked-excerpt problem) is removed entirely — there's no more excerpt that
can go stale.

`check-drift.sh` itself was split: 581 lines down to a ~99-line orchestrator. Two new
sourced libraries replace the old 6x-repeated `jq` check/update/apply blocks: `lib-project.sh`
(`resolve_project()` only) and `lib-pieces.sh` (a generic templated-file piece engine plus a
generic hook-command piece engine, parameterized by match-substring/canonical-command/
settings-path/event). `check-drift.sh` and its libraries now contain zero memory-content
logic (status note, session log, Open/Resolved, bloat thresholds) — `drift-warn` narrows back
to the save-session-skill version-staleness check only, same as pre-v17. It keeps firing
automatically on every `SessionStart`, same as before this change: the reminder hook's
canonical command is now a compound `session-reminder.sh; check-drift.sh drift-warn` chain
(mirroring the shape of the old baked-excerpt-era `canonical_hook_cmd()`), not just
`session-reminder.sh` alone — matching the historical v13 precedent of chaining `drift-warn`
onto the hook command, and scoped correctly against this change's "never writes to the
basic-memory notes tree" requirement (D2/D3), since `check-drift.sh`'s own migration
side effects touch only `.claude/settings.local.json` and `.claude/skills/`, never the notes
tree itself. `scripts/memory.sh` (154 lines,
extracted from `check-drift.sh` in v17/v18) is deleted outright: its status-note/session-log
reading logic moves into two new files, `lib-status-note.sh` and `lib-session-log.sh`, owned
exclusively by the new `session-reminder.sh` script — never sourced by `check-drift.sh`.
`assets/hook-message.txt.template` is also deleted — the reminder's static preamble is now a
literal string inside `session-reminder.sh` itself, so there's no more rendering step for hook
text.

The status note's canonical location is now pinned mechanically: `status/<project>-current-
status.md`, matching `$PROJECT` exactly. A note found only via the old broader fallback glob
is flagged in the reminder output as non-canonical (never auto-moved).
`save-session-skill.md.template` documents this convention explicitly now, so a model
creating a project's first-ever status note creates it at the canonical path.

`save-session-skill.md.template` also gains a new step: consult `claude-session-index`
(`sessions recent` / `sessions context <id>`) as an input before writing the session-log
entry, narrowing it to curated decisions/facts/problems rather than a transcript recap.
`save-session-skill.md.template` and `save-session-maintenance-skill.md.template` were both
trimmed of verbosity (143→129 and 116→109 lines respectively), no behavior change.

Migration: a new `migrate_legacy_reminder_hook()` in `migrations.sh` removes any pre-v19
`SessionStart` hook entry whose command contains `basic-memory` and does not contain
`session-reminder.sh`, before the generic piece engine's CREATE path runs — so upgrading an
existing v18 install via `check-drift.sh update` replaces the old baked-excerpt entry cleanly,
with no duplicate.

Separately, a `set -e`/exit-code bug was found and fixed in `hook_piece_handle()`'s
`UP-TO-DATE` case arm: a bare `test && echo` whose false branch, under `set -e`, called as a
bare for-loop statement, aborted the whole script on a second `update` run once a hook piece
was already current. One-line fix — `; true` appended so the arm's exit status is always 0
regardless of mode.

`SMW_VERSION` moves to 19 to ship all of the above — `check-drift.sh` and its libraries, the
new `session-reminder.sh` and its libraries, the deleted `memory.sh`/
`hook-message.txt.template`, and the trimmed templates (including the new canonical-path
convention and session-index step) — to existing v18 installs via `check-drift.sh update`.

## v18 (2026-11-07)
Five independent changes, bundled under one version bump because all five touch
canonical rendered content or `check-drift.sh` itself and shipped together.

Extracts `resolve_status_note_path()` and `extract_open_excerpt()` (added in v17) out of
`check-drift.sh` into a new sourced file, `scripts/memory.sh` — mirrors the existing
`migrations.sh` precedent: no shebang, not executable, sourced only, degrades to
empty/no-op on any missing file or directory, never errors. Pure extraction, zero behavior
change, regression-verified against v17's rendered output.

Adds a session-log bloat signal to `drift-warn`, alongside the existing version-drift and
status-note-bloat lines: `resolve_active_session_log_path()` (identifies the active log as
the most recently modified `.md` file under `sessions/`, by mtime) and
`check_session_log_bloat()` (same 300-line rollover threshold
`save-session-maintenance-skill.md.template` already documents), both in `memory.sh`,
printing `[setup-memory-workflow] active session log looks oversized — run
/save-session-maintenance to roll it over.` when crossed. Closes the same "nothing nudges
a session to check" gap v17 closed for the status note, now for the session log too.

Splits `cmd_check()`'s SessionStart-hook reporting into three states instead of two:
`UP-TO-DATE` (unchanged), `STALE-EXCERPT: hook` (the version marker still matches
`SMW_VERSION`, but the rendered command string differs — i.e. only the baked
`__OPEN_EXCERPT__`/capture-date content changed since the note was last read), and
`DRIFT: hook` (the version marker itself is behind). `cmd_update()` repairs both
identically — an unconditional overwrite via the same `jq` patch — so no change was needed
there. `NAME-MISMATCH` still takes precedence over both, exactly as before.

Adds a capture-date stamp to the `SessionStart` reminder: `render()` now computes
`date '+%Y-%m-%d'` once per call and folds it into the excerpt block's header line
("Open items from the status note as of `<date>`...") — but only when the excerpt is
non-empty, so a project with no Open items still renders byte-identical to the no-excerpt
message.

Rewords `assets/hook-message.txt.template`'s instruction text from an imperative
"do this first" directive to background-context framing: the `search_notes`/
`recent_activity` call is now conditioned on the baked-in snapshot being
insufficient/stale/missing, rather than commanded unconditionally regardless of what the
excerpt already shows — while direct resume/status-request phrasing ("what's the current
status," "where did we leave off," "let's resume/continue") still forces the real call
regardless of snapshot freshness.

`SMW_VERSION` moves to 18 to ship the hook-message rewording and capture-date stamp (both
rendered-content changes) to existing installs via `check-drift.sh update`.

Separately, `executable_crash-recovery-hook.sh` replaces its pure session-ID-identity
comparison with a turns-since-last-save magnitude check: a new
`UNSAVED_TURN_THRESHOLD=5` constant, and `.claude/.last-saved-session` now stores
`SESSION_ID:TURN_COUNT` instead of a bare session ID (an old bare-ID marker has no `:` and
degrades to turn-count `0` rather than erroring, self-healing on the next save). The hook
now fires only when real user turns unsaved since the marker — computed via a `jq` filter
over the prior transcript (`select(.type=="user" and (.toolUseResult // null)==null and
(.isMeta // false)==false)`) — exceed the threshold, fixing both the `/clear` false-positive
(new session ID, same project, nothing actually lost) and the save-then-keep-going
false-negative (session ID matches the marker, but real work happened after the last save)
that the old identity-only comparison couldn't distinguish. `save-session-skill.md.template`'s
three marker-writing spots (Step 0's no-op path, Step 0's proactive-save path, and the
explicit "On success" path) all updated to write the new `SESSION_ID:TURN_COUNT` format.
The crash-recovery hook's own logic needed no `SMW_VERSION` bump — the script is static and
deployed machine-wide, not per-project templated content tracked by a version marker; only
`save-session-skill.md.template`'s marker-writing change is canonical rendered content, and
that change rides along with this entry's shared v18 bump.

Follow-up the same day (2026-11-08), also no `SMW_VERSION` bump for the same reason:
`executable_crash-recovery-hook.sh`'s reminder message hardcoded "killed, crashed, or terminal
closed" as the cause whenever a prior session's SessionEnd never got logged — confirmed false
for session `189b846d-18c7-4836-9504-bbe23373c1f8`, which ended via a plain `/clear` with no
crash at all. The hook now reads the new session's own `source` field (Claude Code's
`SessionStart` hook input: `"startup"|"resume"|"clear"|"compact"|"fork"`) and, when it's
`"clear"`, says so plainly ("ended via /clear, not a crash — but its SessionEnd was never
logged") instead of asserting a crash. Every other `source` value (including absent, for
forward/backward compatibility) falls back to a hedged generic phrasing — "most often ...
killed, crashed, or had its terminal closed, but it could also have been a clean exit that
simply wasn't recorded" — since that path still can't distinguish real crashes from an
unlogged `/exit` (already an open item from two 2026-11-07 false positives, `4d337cc5` and
`e7bbabe9`; still unresolved — only the `/clear` case is now disambiguated).

## v17 (2026-11-07)
Two independent additions, both responding to the same root cause: the `SessionStart`
reminder and `drift-warn` nudge were both purely instructional/mechanical with no visibility
into the status note's actual content or size, so a bloated note or a stale Open list could
sit unnoticed between sessions with nothing surfacing it.

Adds a new `extract_open_excerpt()` function plus `OPEN_EXCERPT_MAX_LINES=15` constant: a
cheap, best-effort local read of the current-status note's `## Open` section, truncated to 15
lines with a "N more open items" trailer when longer. `hook-message.txt.template` gains a new
`__OPEN_EXCERPT__` placeholder, filled by `render()` with this excerpt (or left empty,
rendering byte-identical to the no-excerpt message, on any missing file/section/read
failure) — so the `SessionStart` reminder now surfaces a size-bounded slice of open items
directly, rather than relying entirely on the model's own `search_notes`/`recent_activity`
retrieval judgment.

`cmd_drift_warn()` gains a second, independent signal alongside the existing save-session
version-drift line: it now also checks the current-status note itself for bloat, reusing the
same three thresholds `save-session-maintenance`'s own triage already documents (total size
≥8,000 chars, ≥200 lines, or any single line ≥800 chars) and prints
`[setup-memory-workflow] current-status note looks oversized — run /save-session-maintenance to triage it.`
when any is crossed. Closes the gap where drift and note-bloat could otherwise sit unnoticed
indefinitely between manual `/save-session-maintenance` runs, with nothing nudging a session
to check.

`SMW_VERSION` moves to 17 for both changes together — the rendered `hook-message.txt.template`
content changed (new placeholder), and `check-drift.sh` itself gained the second drift-warn
signal. No migration needed: this is additive/content-only, same as v13's staleness nudge.

## v16 (2026-11-06)
Retires `sync-memory` (the skill + script that distilled SpecStory session logs into a
separate basic-memory note via `--standalone` or cursor-tracked default mode) as a
capability entirely. Confirmed dormant for 3 months, it wrote to a note nobody read —
separate from the one `save-session` actually maintains — and never solved the real
"missed save" problem it was meant to mitigate; that's now addressed directly by the new
`crash-recovery-hook` piece (SessionStart-based, no external API calls) added separately.
`SMW_VERSION` moves to 16 since canonical content changed (one fewer rendered piece).

`check-drift.sh` no longer checks for, creates, repairs, or accepts `apply` for
`sync-memory-skill`/`sync-memory-script` in `cmd_check`/`cmd_update`/`cmd_apply`.
`assets/sync-memory-skill.md.template` and `scripts/executable_sync-memory.py.template`
are deleted outright.

For already-installed projects, no manual step is needed: a new `migrate_sync_memory()`
function in `migrations.sh`, wired in unconditionally alongside the existing
`migrate_hook_config()` call, removes `.claude/skills/sync-memory/` and
`.specstory/.sync-memory-state.json` automatically the next time `check-drift.sh`
runs `check`, `update`, or `apply` in that project.

## v15 (2026-11-02)
`save-session`'s Step 1 (now Step 2) used to find "the most recent session note" with a
fuzzy `search_notes` query. On a real project this just failed: several stale
`Session Log — DATE` notes from an earlier rotation scheme sat alongside the actually-
active session-log note, with nothing in the data or the instruction telling a search
apart from a false match. A title-mode search correctly found the right note; a
follow-up broader search plus an improvised `updated_at`-timestamp comparison across the
stale notes then picked the wrong one, and real content got appended to it before the
mistake was caught and undone.

Reorders the two steps and removes the search for the common case: the status note (now
read first, as Step 1) already ends every entry with a wikilink to wherever that
session's detail lives — Step 1 extracts the **last** wikilink in its most recent Status
Summary entry and hands that note name to Step 2 directly, with no `search_notes` call
at all. `search_notes` is now a fallback used only when the most recent entry has no
wikilink (a brand-new project's first-ever save, or a status note that predates this
convention). No migration needed — this is a content-only change to the rendered skill
body, not a schema/piece change, same as v13.

## v14 (2026-11-02)
Nothing previously stopped an agent from using Bash (or Edit/Write with an absolute
path) to write directly into `~/.local/share/basic-memory/<project>/`, bypassing the
basic-memory MCP server's SQLite index and the per-note checksums `bm_edit` relies on
for optimistic concurrency — a direct write there can make a later `bm_edit` silently
fail its checksum guard, or leave `bm_search`/`recent_activity` stale.

Adds a new `write-guard-hook` piece: a `PreToolUse` hook (matcher `Bash|Edit|Write`)
that denies any write-shaped call targeting the whole `~/.local/share/basic-memory/`
tree (not just the current project's subdirectory — the risk is identical regardless of
which project's notes are targeted) and points the model at `bm_write`/`bm_edit`
instead. Unlike every other managed piece, the guard script itself
(`scripts/executable_basic-memory-write-guard.sh`) is *not* `__PROJECT__`-templated —
it's a plain static script deployed machine-wide by chezmoi, exactly like
`check-drift.sh` itself, modeled directly on the existing
`home/dot_local/bin/executable_claude-tooling-write-guard.tmpl` hook's JSON contract and
Bash-detection heuristics. Only the hook *entry* pointing at its fixed global path is
managed per project (`canonical_write_guard_cmd()`, literal command-string comparison —
no version marker needed). No migration needed — purely additive, same as
`save-session-maintenance-skill` in v12.

## v13 (2026-10-22)
`save-session`'s Step 1/2 now explicitly tell the model to pass `project="__PROJECT__"` on
every basic-memory tool call and to check the result's own `project` field before the next
call. Root cause: basic-memory's `project` parameter is not session-sticky — the server
resolves it per call and silently falls back to a different project if it's omitted,
rather than erroring — so a model correctly passing `project` on earlier calls (e.g.
`search_notes`) can still drop it on a later `edit_note` call without any synchronous
signal beyond the (easily-missed) `project` field in that call's own result. This produced
a real incident: a `save-session` run created a duplicate "Chezmoi Session Notes" note in
the wrong project. No migration needed — this is a content-only change to the rendered
skill body, not a schema/piece change.

The SessionStart hook now also nudges on staleness. `check-drift.sh` gains a `drift-warn`
subcommand (silent and fast: one line if the installed `save-session` skill is behind this
script's own `SMW_VERSION`, nothing otherwise), and the rendered hook command — built by a
new shared `canonical_hook_cmd()` instead of duplicating the same `echo '...'` string in
three places — now calls it via `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/check-drift.sh
drift-warn`, redirected and `|| true`'d so a missing/broken script can never break the
primary reminder. Previously a project's deployed pieces could sit arbitrarily far behind
the canonical template with no discovery path short of someone remembering to re-run
`check` by hand.

## v12 (2026-08-27)
Split `save-session` into two skills with separate triggers.

`save-session` is now strictly append-only fast-path work: append to the session log, make a
targeted Open/Resolved edit to the status note, done. All size, rollover and triage logic moved
out into a new `save-session-maintenance` skill, invoked manually via
`/save-session-maintenance`. The two were previously one skill whose triage step (`Step 3b`)
ran opportunistically inside an ordinary save — mixing a mechanical append with a judgment-heavy
restructure of the same note, which is what caused the v8–v11 breakage.

`save-session` also gains two things. A project-root anchor: it resolves the repository root via
`git rev-parse` and verifies it before touching any `.claude/...` path, because Claude Code's
working directory can drift over a long session (an earlier `cd`, or entering a worktree) and
every relative path in the skill assumed the root. And an explicit Step 0 that lets the model run
it on its own initiative without asking for confirmation, gated on a cheap mechanical pre-filter
(non-trivial tool-call/exchange count) followed by judgment — deliberately not gated on whether
any file was edited, since a purely exploratory session can be entirely save-worthy while a
one-typo fix may not be.

`check-drift.sh` gains a sixth piece, `save-session-maintenance-skill`, managed exactly like its
siblings.

## v11 (2026-08-17)
v10's Step 3b triage trigger (≥200 lines) was itself confirmed insufficient the same day
it shipped: running `/save-session` against a real status note found it broke
`read_note`/`read_content` outright at 70,270 characters while sitting at only ~117
lines — comfortably under the trigger. Inspecting the raw content (via the local temp
file the MCP server's own error message pointed to) showed the actual failure mode:
a single "Last updated" line had grown to 9,196 characters by having a new "(latest:
...)" paragraph prepended every session instead of ever being condensed, with several
Resolved bullets showing the same pattern at 1,500–3,300 characters each. Line count
never catches "a few entries growing forever" — only "many distinct entries."

Step 3b now checks three independent signals instead of one: a failed read itself
(treated as the strongest signal, since a note past the read ceiling can't be inspected
to check any threshold), total size at or over ~8,000 characters (a conservative margin
below the ~70K point observed to break reads), and any single line/paragraph over ~800
characters (the direct anti-pattern signal, independent of overall note size). Step 3
also now tells the agent to skip straight to Step 3b's read-failure handling rather than
retrying a failed read.

## v10 (2026-08-17)
`assets/save-session-skill.md.template`'s Step 3 (current status note) had a rollover
guard for the session log (Step 2, 300-line trigger) but nothing analogous for the status
note itself — it was edited in place forever with no size check, and one real install's
status note grew to 69,086 characters before a `read_note` call hit the MCP server's
output-token ceiling and failed outright. Adds Step 3b: at or over 200 lines, triage the
note instead of just editing it — delegate to the `memory-defrag` skill when installed
(its audit → plan → execute → verify → log workflow already targets exactly this failure
mode), falling back to manual reference/known-issues/archive triage otherwise, and prefer
the `memory-lifecycle` skill's `move_note`-based archive-never-delete pattern (preserves
permalinks, so existing `[[wiki-links]]` keep resolving) over copy-and-delete when moving
content out. Both are optional companion skills, not new hard dependencies — Step 3b
degrades to manual triage if neither is installed.

## v9 (2026-08-17)
This skill briefly went dormant while a Claude Code plugin (`basic-memory-workflow`)
distributed this workflow instead — that plugin is now deprecated in favor of this
skill again (see `openspec/changes/deprecate-basic-memory-workflow-plugin`). The plugin
era's runtime `$PROJECT` resolution turned out to be silently skippable: a `SessionStart`
hook already announced the project name in prose before `save-session`/`sync-memory` ran,
so re-deriving it a second time read as redundant even though it was the only step that
also applied the identity override file. v9 restores apply-time resolution but keeps that
one genuine improvement from the plugin era — the `<project-root>/.claude/basic-memory-project.txt`
override file (introduced during the plugin's runtime-resolution design, in response to a
real basic-memory project mixup) is now consulted once, at apply-time, instead of on every
invocation. `check-drift.sh` gains a new `update` subcommand: unconditionally repairs every
piece currently reporting version-only `DRIFT` (OpenSpec's `openspec update` pattern —
no per-piece confirmation), while `NAME-MISMATCH` (an identity change, not just a version
change) stays confirm-gated via `apply <piece>` exactly as before — and now takes
precedence over version drift, closing a latent bug where a piece that was simultaneously
version-stale and identity-mismatched would have been silently auto-correctable as if it
were only a version issue. Project registration (`basic-memory project add`) stays a
`check`-time-only action, matching v8's original behavior — the plugin's move to an
idempotent per-invocation check inside `save-session`/`sync-memory` is not carried back,
since removing the plugin restores the one natural place (this skill's own check/apply
step) for it to live. `assets/save-session-skill.md.template` gains the session-log
auto-rollover logic (past 300 lines) added during the plugin era; `assets/sync-memory-skill.md.template`
and `scripts/sync-memory.py.template` gain the plugin era's cursor-data-loss fix (an
explicit two-phase `--mark-synced` commit, replacing an auto-advance-on-print cursor) and
the explicit `project=` MCP-call warnings — all ported forward so migrating off the plugin
doesn't regress functionality gained while it was active.

## v8 (2026-08-06)
Hook trigger moved from `UserPromptSubmit` to `SessionStart`. The prior hook fired
alongside the user's first message, so when that message was a skill invocation the
skill's instruction text outcompeted the one-line basic-memory reminder for context
attention. SessionStart fires before the first message, giving the reminder clean
context. The new `SessionStart` hook itself is managed as ordinary canonical-shape
content in `check-drift.sh` (create/update via version marker, same as every other
piece). Separately, `migrate_hook_config` in `scripts/migrations.sh` cleans up any
leftover `basic-memory` hook still sitting under `UserPromptSubmit` from a pre-v8
install — this runs unconditionally on every `check-drift.sh` invocation, silently,
with no user confirmation needed, since it only ever removes this skill's own
prior artifact.
