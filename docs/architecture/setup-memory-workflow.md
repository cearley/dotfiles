# Session memory workflow

**Version:** v3 (2026-12-03). See [Version history](#version-history) below. The v1 text
(Stage 1 only, 2026-11-14) is archived at
[`archive/setup-memory-workflow-v1-stage1.md`](./archive/setup-memory-workflow-v1-stage1.md).

`home/dot_claude/skills/setup-memory-workflow/` owns the shared helpers and rendered
project skills described in Stage 1 below. That stage stabilized the existing workflow
on Basic Memory 1.x: one mutable current-status note, an append-only session log, and
no native BM plugin/hook involvement. Stage 1 is still accurate and still the whole
story for most projects on this machine. **This project (`chezmoi`) is no longer Stage-1-
only**: Stage 2 (native plugin pilot) and Stage 3 (typed knowledge adoption) are now
partly live here, described in their own sections below, after the architecture review's
[Staged Handoff](https://github.com/basicmachines-co/basic-memory) plan (tracked in the
`chezmoi` Basic Memory project's decision trail — see
[`bm-feature-matrix.md`](./bm-feature-matrix.md) for the full upstream comparison).

## Stage 1 — bounded stabilization (stable, every project)

### Runtime and configuration

The `ai` package manifest installs `basic-memory>=1,<2` through uv. Managed local
MCP registrations launch that installed executable with `basic-memory mcp`, avoiding
a second unpinned uvx environment. A supported local CLI does not prove that a
connected MCP server exposes the same contract: setup/save must inspect the actual
connected tools and `bm_man` before writes. Missing/incompatible dependencies stop
the operation; the workflow does not automatically upgrade them.

BM calls use explicit `project`, with `bm_search`, `bm_read`,
`bm_project(command="recent")`, `bm_write`, `bm_edit(command=...)` and `bm_move`.
Do not translate old examples into nonexistent `bm_recent` or `bm_project_list`
aliases. Consult installed manuals for arguments and result schemas. Valid
`bm_write` title/directory/note_type arguments remain supported. Mutable edits read
structured content and checksum immediately before passing `expected_checksum`.
Validate success actions, paths and checksums; an absent receipt project field is
acceptable, contradictory qualified scope is not. Typed refusals, `isError`, malformed
receipts and uncertain outcomes stop success reporting. Two-note saves are not atomic:
report partial progress, retain the marker and inspect before retrying an append.

The four upstream memory-defrag/lifecycle/notes/schema skills remain declared.
Their existing installer source is retained until the canonical main-repository
`/skills` source syntax can be verified. Upstream examples may still use retired tools:
apply the local BM 1.x contract above to each actionable example, including explicit
scope, receipt checks and fresh checksums. Do not edit downloaded skills, install the
whole toolkit or infer that a source move alone fixes incompatible examples.

Inspect only the active profile's supported configuration and project `.mcp.json`.
A name in `claude mcp list` does not establish scope or compatibility. For CLI
configuration, resolve local → project → user precedence; a project entry cannot
override a local entry ([official scope reference](https://code.claude.com/docs/en/mcp#scope-hierarchy-and-precedence)). Reuse existing
BM registration and custom storage paths; report identity/routing conflicts rather
than overwriting them. Customized/cloud entries are preserved for explicit review.
Profile settings/plugins/history are independent, even when skills/rules are shared.

### Project artifacts and commands

Project identity resolves from a nonblank `.claude/basic-memory-project.txt` override
or the checkout name. Rendered `save-session` and manual-only
`save-session-maintenance` skills bake this identity and a version marker. Shared
reminder, recovery-detection and write-guard scripts inspect live checkout state at
runtime; they are deliberate exceptions to template identity baking. Project hook
commands and `.mcp.json` connect these shared pieces. `.claude/.last-saved-session`
tracks an authorized save evaluation; it is not proof that an earlier process ended
cleanly.

| Command | Effect |
| --- | --- |
| `check` | Read-only report of prerequisites, registration, pieces and consent |
| `drift-warn` | Local-only, fail-open startup observation |
| `install` | Explicit registration of a missing local project and creation of missing pieces |
| `update` | Explicit repair of existing version drift; preserve identity mismatches |
| `apply <piece>` | Explicit targeted replacement after identity/customization review |
| `consent status` | Read-only grant diagnosis for this physical root and BM project |
| `consent grant` | Persist checkout-specific standing consent after explicit authorization |
| `consent revoke` | Disable automatic recording without deleting notes or artifacts |

Inspection never migrates, creates pieces, registers BM projects or writes consent.
Only explicit mutating operations migrate positively owned legacy content. Supported
signatures are enumerated with migration fixtures; generic product-name matches are
insufficient. Preserve native `bm hook` commands, unfamiliar scripts, foreign siblings
and group order. Ambiguous content needs manual review; targeted apply must not sweep
unrelated pieces. No setup/repair command grants consent as a side effect.

### Consent and save boundaries

The workflow owns `<project-root>/.basic-memory-workflow.json` with this strict v1
schema (illustrative only; this example is not a grant):

```json
{
  "version": 1,
  "project": "example",
  "repository_root": "/physical/path/to/example",
  "automatic_recording": true,
  "granted_at": "2026-11-13T00:00:00Z"
}
```

Require exact JSON types/fields, supported version, resolved BM project and canonical
physical checkout root. Missing, false, invalid or mismatched records deny automatic
recording. `granted_at` records provenance, not expiry or proof against malicious local
edits. Unknown fields/malformed records require review rather than silent rewriting.
Recommend keeping this file local and gitignored; setup does not silently edit
`.gitignore`. A new worktree, moved checkout or changed BM identity requires a new
authorized grant. Revocation atomically sets `automatic_recording` false, preserving
grant history; regrant refreshes its timestamp after new authorization.

A grant covers routine curated findings, decisions and session checkpoints. Reads
remain automatic under global startup lookup rules. An explicit save request permits
that save without granting standing consent; a generic wrap-up is only an offer trigger.
Recovering a named prior transcript and knowledge maintenance each require their own
explicit request, even with a grant. Bounded metadata/turn counting may identify
potentially unsaved work; it does not authorize reconstructing that transcript.

Save authorization precedes meaningful-activity checks and marker writes. Denial leaves
notes and markers untouched. Log selection follows the status note's credible link;
first use creates a log and retains its returned identifier, while ambiguous fallback
results require a choice. Maintenance handles rollover/triage only on explicit invocation.

Host tool approvals are independent: managed profile `bm_write` and `bm_edit` ask
entries remain in force. Standing consent removes redundant model questions, not host
approval prompts. The direct-write guard is a heuristic agent safeguard directing
writes through BM tools; it is not a security sandbox and does not prohibit external
human edits. **Native capture (Stage 2 below) has its own runtime, its own on/off switch
(`outputStyle`), and no equivalent per-project consent gate — see the gap called out at
the end of the Stage 2 section.**

### Deployment and re-enrollment

1. Verify source in scratch projects with stubbed BM/Claude commands and mock homes.
   Render affected chezmoi templates with `tests/run-template` and mock secrets.
2. Deploy the source through the normal reviewed chezmoi process to the intended
   profile. Source deployment updates shared helpers; it does not refresh every
   project's rendered skills or grant recording consent.
3. In each intended checkout, run `check-drift.sh check`, review identity, custom
   routing, ownership and version diagnostics. Use explicit `install` for missing
   pieces, `update` for version drift or confirmed `apply <piece>` for targeted repair.
   Bulk update follows the same inspection-first procedure and never enrolls consent.
4. Verify the updated rendered skills before relying on standing consent. Explain
   the exact project and physical checkout root, obtain explicit authorization, then
   run `check-drift.sh consent grant` from that root. `consent status` verifies scope.
   Existing installations receive no inferred consent. Use `consent revoke` to opt out.
5. Exercise an explicitly requested save and review its receipts. Maintenance and
   prior-transcript recovery remain separately invoked; no native/cloud rollout is
   implied by these checks.

These are rollout instructions, not actions performed by the source change. Never
run grant examples in a real checkout merely to test them.

### Opt-in runtime contract verification

With Basic Memory 1.x already installed, run:

```bash
python3 tests/test-bm1-contract.py --run
```

The test selects the installed executable's Python interpreter, creates a disposable
HOME/config/database/notes tree, clears inherited credentials and denies socket
connections in the worker and Python subprocesses. Offline model/telemetry settings prevent downloads; dependencies are
never installed. It runs the production `check` → `install` → consent grant →
`authorize fixture auto` boundary before actual BM tool calls, reusing an existing
scratch registration at a custom path. After the tool cases it revokes consent,
observes authorization failure and verifies notes/config/a preexisting marker remain
byte-identical. The direct caller obeys the authorizer; this does not demonstrate
model compliance or execute a model save skill.

It calls the actual BM tools through their CLI adapter and checks
first status/log creation with overwrite disabled, explicit project scope, receipts
without a project field, fresh checksums, targeted Open-item preservation, typed
revision conflicts and a successful status edit followed by a refused log append
without duplicate mutation. This tests the BM contract, not a fabricated executable
save workflow. Authorization/marker fixtures and review of model instructions remain
separate checks. Run without `--run` to skip the installed-runtime integration.

## Stage 2 — native plugin pilot (live, local scope, this project only)

The upstream Basic Memory Claude Code plugin (`basic-memory@basicmachines-co`) is
installed on this one checkout at **local scope**: `bm install claude-code --scope local`
registered it in this repo's own untracked `.claude/settings.local.json`
(`enabledPlugins`, `extraKnownMarketplaces`) — not committed, not chezmoi-managed, and
not rolled out to any other project or machine. `/basic-memory:bm-claude-code-setup`
(renamed from `bm-setup` upstream on 2026-12-01) then provisioned three schema notes in
this BM project (`schemas/Task.md`, `schemas/Decision.md`, `schemas/Coding Session.md`).

Separately, this project's **tracked** `.claude/settings.json` carries a committed
`basicMemory` block (`primaryProject`, `sessionProfile: coding`, `repository`,
`placementConventions`) and `outputStyle: "basic-memory"` (commit `43bb734`). That turns
on two native runtime behaviors that Stage 1 explicitly did not touch:

- **Session-start briefing.** A native "Basic Memory — session context" block now fires
  at every `SessionStart` alongside (not instead of) the existing `session-reminder.sh`
  excerpt from Stage 1 — confirmed coexisting cleanly, no errors, in a real session.
- **Ambient capture reflex.** `outputStyle: basic-memory` is an opt-in, coarse on/off
  switch for in-conversation search-before-answering and inline `type:decision` capture —
  independent of, and with no equivalent to, Stage 1's per-project consent gate (see the
  note at the end of the Consent and save boundaries section above).
- **Compaction checkpoint.** The plugin's `PreCompact` hook writes an extractive (not
  summarized, despite upstream's own DESIGN.md calling that planned) `type: session` note.
  Confirmed firing cleanly alongside this repo's four pre-existing `PreCompact` hooks
  (`session-topic-capture`, `pre-compact.mjs`, `project-memory-precompact.mjs`,
  `wiki-pre-compact.mjs`) in a real `/compact` run.
- **Structured `/basic-memory:bm-checkpoint`.** With the `basicMemory` config in place,
  a deliberate checkpoint now produces genuine structured `coding_session` frontmatter
  (`repository`, `repo_root`, `branch`, `git_sha`) instead of falling back to prose.

A real taxonomy gap was found and is now **partly closed**: the native briefing's
active-task/open-decision queries are hardcoded to `note_types=["task"]`/`["decision"]`
with `status=active`/`open` — non-configurable, confirmed in upstream `hook.py` — and this
project's backlog lived entirely as `[problem]`/`[decision]`/`[fact]`-tagged observations
inside one running status note, so those queries came back empty regardless of real
backlog size. See Stage 3 below for how that's being addressed. Stage 2's pilot
deliberately narrowed scope to Claude Code only (not Codex) and to this one project (not
a machine-wide rollout); both remain explicit future decisions, not implied by keeping
the pilot enabled here.

**Recommendation in force:** keep native hooks enabled on this project past the pilot —
the coexistence risk that would have justified reverting didn't materialize. Do not
extend scope to Codex or to other projects without a separate explicit decision.

## Stage 3 — typed knowledge adoption (resolved)

Decision (2026-12-02): dual-tag the existing backlog and adopt the Task/Decision schemas
going forward, rather than migrating existing notes wholesale or leaving the native
briefing permanently blind. A wholesale retype would have broken
`lib-open-items.sh`'s staleness tracking (`found_session`/`last_touched_session`,
`STALE_SESSION_THRESHOLD`) and `bm_schema validate note_type=open-item` — exactly the
kind of mass rewrite Stage 1 and the original Stage 3 plan both warned against.

What actually happened: 16 new `tasks/Task: <slug>.md` notes (`status: active`), one per
`[problem]` item in the status note's Open section as of 2026-12-02, each `relates_to`
its original `open-items/Open: <slug>.md` note, which is left unchanged and still the
system of record for staleness tracking. The one `[fact]` item has no Task/Decision
equivalent and was left as-is. This is why the native briefing now shows real content
(e.g. "Active tasks (N)") instead of coming back empty.

**Resolved (2026-12-02, commit `04a0a6c`):** new Task/Decision notes are created
automatically, without asking, whenever a project's standing consent is GRANTED (this
project's); projects without standing consent keep the existing offer-and-wait behavior.
This ties into `save-session`'s existing consent-gated save authorization rather than
adding a second independent policy — see "Decision: automatic BM writes when consent is
GRANTED" in the `chezmoi` Basic Memory project.

## Stage 4 — backlog unified on the Task schema (resolved)

Decision and implementation (OpenSpec change `unify-smw-tasks-schema`, archived
2026-12-03): retire the Stage 3 dual-tag bridge entirely. `open-items/` notes and their
separately created Task-note twins are merged into one Task note per backlog item,
extended with optional `category`/`found_session`/`last_touched_session`/`severity`/
`relates_to` fields and a `stale` status value — `stale` sits outside the plugin's own
hardcoded `status=="active"` SessionStart/`bm-orient`/`bm-status` query, so a stale task
silently drops out of the native briefing without being moved or deleted. The merge is a
one-time, per-project, agent-driven operation, not an ongoing dual-write.

What changed mechanically:

- `setup-memory-workflow` now seeds and updates this schema extension itself
  (`schemas/Task.md`, bumped to `version: 2`), independent of whether the basic-memory
  plugin or its `bm-claude-code-setup` skill is installed — using the same agent-driven
  check-then-write mechanism that skill uses for its own schema seeding (there is no
  scriptable local CLI command for writing a Basic Memory note).
- `session-reminder.sh`'s SessionStart excerpt, the open-backlog live-item cap, and
  `check-drift.sh open-staleness` all read `tasks/*.md` directly now, replacing every
  read of `open-items/*.md` or the status note's hand-maintained `## Open` section. All
  three were confirmed to work with zero dependency on the basic-memory plugin being
  installed — run as bare bash+jq subprocesses against real project data, outside the
  Claude Code hook/plugin pipeline entirely.
- `save-session`'s new-item, touch-tracking and resolution steps now write/update the
  Task note directly (`status: active`/`stale`/`done`/`abandoned`), rather than an
  `open-items/` note plus a separately created, silently-drifting Task twin.
- `SMW_VERSION` moved to 26.
- Migrated this project's own backlog (and `oh-my-spec`'s — the only other project with
  an `open-items/` folder found on this machine) by hand, once per project: `open-items/`
  is now empty and deleted in both. The rendered-skill version bump alone does not
  perform this migration for a project already enrolled before v26 — it is a separate,
  explicit, per-project step, still pending on at least one other machine (the MacBook
  Pro's own local BM stores for these two projects — tracked as a Basic Memory Task note,
  not in this doc).

## Conservative rollback

**Stage 1:** first revoke standing consent in each affected checkout while the setup-
memory-workflow helper is available. Restore the reviewed source and project artifacts
from known backups, preserving notes, custom registrations, foreign hooks and unrelated
settings. Retain explicit-save-only global instructions: older rendered skills do not
enforce this consent policy and must not resume automatic recording. A runtime downgrade
needs separate BM compatibility review; do not automatically downgrade notes/data or
blindly replay partially completed saves. Re-inspect the restored configuration before
use.

**Stage 2:** disabling the plugin (`/plugin uninstall` or removing the `enabledPlugins`
entry from this checkout's untracked `.claude/settings.local.json`) stops native hooks
firing; it does not touch the committed `basicMemory`/`outputStyle` keys in
`.claude/settings.json`, which must be reverted separately (and independently disable
the ambient capture reflex) if the goal is a full rollback rather than just stopping the
plugin's own hooks.

**Stage 3:** the dual-tagged `Task`/`Decision` notes were additive and relation-linked,
not a replacement — deleting them (or leaving them stale) had no effect on the
`open-item` notes or `lib-open-items.sh`'s tracking. Superseded by Stage 4, below, which
retired the bridge this described.

**Stage 4:** the migration deleted the `open-items/` notes it merged, so recovering a
specific one needs restoring it from a Basic Memory backup/export, not a code rollback.
Reverting `SMW_VERSION` or the `save-session` template alone does not restore deleted
`open-items/` notes or undo the Task-note merge — rollback of this stage is a BM content
operation, not a tooling one.

## Version history

- **v1 (2026-11-14):** Stage 1 only. Archived at
  [`archive/setup-memory-workflow-v1-stage1.md`](./archive/setup-memory-workflow-v1-stage1.md).
- **v2 (2026-12-02):** Adds Stage 2 (native `basic-memory@basicmachines-co` plugin piloted
  and kept enabled, local scope, this project only — SessionStart briefing, ambient
  `outputStyle` capture, PreCompact checkpoint, structured `bm-checkpoint`) and Stage 3
  (Task/Decision dual-tagging decision and its 16-note consequence). Conservative rollback
  section split per stage. No Stage 1 content changed.
- **v2 correction (2026-12-02):** Stage 3's automatic-vs-manual Task/Decision creation
  question had already been resolved (commit `04a0a6c`, an ancestor of this doc's own
  `7a94df1`) by the time v2 was first written, but the text still said "Not yet decided."
  Fixed in place rather than bumping to v3, since nothing about the doc's scope changed —
  only a stale claim.
- **v3 (2026-12-03):** adds Stage 4 (OpenSpec change `unify-smw-tasks-schema`, archived
  2026-12-03) — retires Stage 3's dual-tag bridge; Task notes (schema extended to
  `version: 2` by setup-memory-workflow itself) become the sole backlog record, with a
  `stale` status replacing the separate staleness index; `SMW_VERSION` moves to 26;
  `open-items/` deleted in this project and `oh-my-spec` after a one-time per-project
  migration. Conservative rollback section gets a Stage 4 entry and a superseded note on
  Stage 3's. No Stage 1 or 2 content changed.
