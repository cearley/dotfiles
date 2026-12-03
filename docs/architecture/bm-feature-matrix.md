# Feature Matrix — setup-memory-workflow vs. Basic Memory Claude Code Plugin

**Status:** living document, updated as the tooling on either side changes. See the
`chezmoi` Basic Memory project's decision trail (starting at `BM 1.0 Review — Staged
Handoff`) for the research and decisions behind each row.

**Version:** v6. See [Version history](#version-history) below.

**Last updated:** 2026-12-03

## Sources compared

- **setup-memory-workflow:** [`docs/architecture/setup-memory-workflow.md`](./setup-memory-workflow.md)
  — the install/consent/drift machinery that runs on every project, plus the shell
  hooks and skills it owns: `session-reminder.sh`, `crash-recovery-hook.sh`,
  `save-session`/`save-session-maintenance`, `check-drift.sh`, and the PreToolUse
  write-guard. An earlier, narrower version of this doc covered only the
  install/consent/drift machinery and is archived at
  [`archive/setup-memory-workflow-v1-stage1.md`](./archive/setup-memory-workflow-v1-stage1.md).
- **Basic Memory Claude Code plugin:** the upstream, third-party plugin from
  basicmachines-co, via its own
  [`architecture.md`](https://github.com/basicmachines-co/basic-memory/blob/main/plugins/claude-code/docs/architecture.md)
  and `hook.py` source, read from the locally-installed marketplace copy, which
  tracks true upstream `main` for plugin-marketplace content independently of the
  PyPI-pinned hook *logic*, which lags behind it.

**Deployment note:** these are two independent systems, compared here on their own
merits. One chezmoi project happens to run both side by side — setup-memory-workflow
on every project, plus the plugin enabled at local scope on this one. A ✗ in a column
means that system doesn't itself provide the feature; it says nothing about whether a
project running both side by side has access to it anyway, via the other system.

## Matrix

**Support key:** <span class="ok">✓</span> supported &nbsp;·&nbsp; <span class="partial">⚠</span> partially supported &nbsp;·&nbsp; <span class="no">✗</span> not supported

| # | Feature | setup-memory-workflow | Basic Memory Claude Code plugin |
|---|---|---|---|
| 1 | Session-start content briefing | <span class="ok">✓</span> `session-reminder.sh`: a shell hook that prints a bounded excerpt of active/blocked Task notes (`tasks/*.md`) at SessionStart, reading local files directly — no BM query involved. (Read the status note's hand-maintained Open-items section until `unify-smw-tasks-schema`, 2026-12-03, repointed it at Task notes — see row 15) | <span class="ok">✓</span> SessionStart hook queries Basic Memory for `type=task,status=active` and `type=decision,status=open` notes, plus up to 5 recent `session`/`coding_session` checkpoints (primary project plus any shared/team projects, capped at `MAX_SHARED = 6`); hardcoded query filters, capped at <10k chars total, fences graph content as data, fails open if BM is unreachable (`hook.py`) |
| 2 | Compaction checkpoint write | <span class="no">✗</span> No compaction-time checkpoint mechanism of our own | <span class="ok">✓</span> PreCompact hook writes a `type: session` note (or `type: coding_session` when `basicMemory.sessionProfile: coding` is configured); no-ops if `primaryProject` isn't set, or if the transcript has no human turn. Writes extractive summaries only — DESIGN.md documents a planned "summarized" mode, not yet implemented in the hook code (`hook.py`) |
| 3 | Unsaved-session detection | <span class="ok">✓</span> `crash-recovery-hook.sh` (SessionStart): compares the last-saved marker's session ID and turn count against the latest prior transcript; 5+ turns unsaved (`UNSAVED_TURN_THRESHOLD`) prints a catch-up instruction. Never rebuilds the transcript itself | <span class="no">✗</span> No equivalent — the PreCompact checkpoint (row 2) only covers sessions that actually reach compaction, not ones that end abruptly before that |
| 4 | Ambient capture during normal work | <span class="no">✗</span> No ambient capture mechanism of our own | <span class="ok">✓</span> An opt-in output style: search-before-answering and inline `type:decision` capture reflexes, toggled as one coarse on/off switch |
| 5 | Deliberate/slash-command capture | <span class="ok">✓</span> `save-session`/`save-session-maintenance` skills we built: rendered per project, versioned, identity-baked | <span class="ok">✓</span> `/basic-memory:bm-claude-code-setup`, `bm-remember`, `bm-share`, `bm-status` (`architecture.md`); the plugin also ships `bm-checkpoint`, `bm-orient`, `bm-decide`, `bm-writing` skills, not documented in `architecture.md` itself |
| 6 | Team/shared-project model | <span class="no">✗</span> No team/cloud concept exists in this workflow at all | <span class="ok">✓</span> Read-only `secondaryProjects`/`teamProjects` surfaced in the briefing; `/bm-share` is the only write path to a team project; automatic capture never crosses into a team project |
| 7 | Project identity resolution | <span class="ok">✓</span> `.claude/basic-memory-project.txt` override, or the checkout name as fallback; a mismatch is reported explicitly, never silently overwritten | <span class="ok">✓</span> `.claude/settings.json` → `basicMemory.primaryProject`. No awareness of any override file; fails safe on mismatch (default-project fallback or a visible notice), never a silent wrong-project write |
| 8 | MCP registration/scope inspection | <span class="ok">✓</span> Resolves local → project → user `.mcp.json` precedence and reports identity/routing conflicts explicitly, rather than silently overwriting an existing registration (`setup-memory-workflow.md`, "Runtime and configuration") | <span class="no">✗</span> Not covered in `architecture.md` |
| 9 | Consent/opt-in gating for automatic writes | <span class="ok">✓</span> `.basic-memory-workflow.json`: a strict versioned schema, deny-by-default, scoped to the physical checkout root plus BM project, revocable, and distinct from a one-off explicit-save request | <span class="no">✗</span> No per-project consent-gate equivalent exists. Nothing upstream respects setup-memory-workflow's gate either: the PreCompact checkpoint (row 2), `outputStyle` ambient capture (row 4), and `captureEvents` lifecycle logging (row 10, on by default — `DEFAULT_CAPTURE_EVENTS = True`) all bypass it whenever both systems are co-installed on the same project |
| 10 | Lifecycle-event capture | <span class="no">✗</span> No equivalent mechanism | <span class="ok">✓</span> `captureEvents`, on by default, appends bounded SessionStart/PreCompact metadata to an inbox write-ahead log, inspected via `bm hook flush`/`bm hook status` |
| 11 | Versioning & drift detection of the tooling itself | <span class="ok">✓</span> `check-drift.sh`'s `check`/`update`/`apply` commands track version markers per installed piece and preserve foreign hooks during repair | <span class="no">✗</span> No versioned "pieces" and no drift-detection of the plugin's own installed state; `bm doctor` checks index/materialization health only, not installation drift |
| 12 | BM runtime/dependency management | <span class="ok">✓</span> `basic-memory>=1,<2` installed via uv; the MCP server launches that same installed executable — no second, unpinned uvx environment | <span class="ok">✓</span> Hooks are thin `uv run --script` launchers pinned to `basic-memory>=1.0.0` plus `fastmcp==4.2.6`, independent of the installed `basic_memory-1.0.0` executable — which is why hook *logic* can lag behind the marketplace plugin copy. Confirmed lagging: `hook.py` still nudges `/basic-memory:bm-setup`, a skill upstream has since renamed to `/basic-memory:bm-claude-code-setup` |
| 13 | Write-path safety | <span class="ok">✓</span> A PreToolUse hook denies direct Bash/Edit/Write calls into BM's notes store — a heuristic guard, not a sandbox | <span class="no">✗</span> No guard construct exists, but none is needed: both the PreCompact checkpoint and `outputStyle` ambient capture write via the plugin's own `bm_write` MCP tool call (`basic_memory.mcp.tools.bm_write`), not raw Bash/Edit/Write — so the guard's target doesn't apply here |
| 14 | State ownership | <span class="ok">✓</span> `.basic-memory-workflow.json` (repo-local consent record), `.claude/basic-memory-project.txt` (identity override), `.claude/.last-saved-session` (save-evaluation marker), the rendered `save-session`/`save-session-maintenance` skills, and the hook/`.mcp.json` entries that wire them up; actual content lives in BM projects | <span class="ok">✓</span> Explicitly stateless: "configuration lives in `.claude/settings.json`, content lives in your Basic Memory projects" |
| 15 | Typed task/decision knowledge representation | <span class="partial">⚠</span> As of `unify-smw-tasks-schema` (2026-12-03), Task notes (`schemas/Task.md`, extended by setup-memory-workflow itself to `version: 2` — adds a `stale` status plus optional `category`/`found_session`/`last_touched_session`/`severity`/`relates_to`) are the sole backlog record for every `save-session`-created item; no more dual-tag bridge, no more `open-items/` notes. Task-only: no typed Decision representation of its own — `[decision]`-tagged content remains plain prose inside the status note | <span class="ok">✓</span> Native schema notes (`type:task`/`type:decision` with a `status` field), queried directly by the SessionStart briefing and `bm-orient`. setup-memory-workflow's Task notes satisfy this query directly now, since both sides extend the same plugin-seeded schema — no project-local bridge needed. No relation-linking convention of its own |
| 16 | Multi-harness support | <span class="no">✗</span> Claude Code only | <span class="ok">✓</span> The same `bm hook` verbs serve Claude Code, Codex, and Pi (`hook.py`'s `PROFILES`) |

## Install, rollback & testing

These are process differences in how each side is set up, undone, and verified — not
runtime capabilities, so they sit here rather than in the matrix above.

**Install/rollout.** setup-memory-workflow: a reviewed, multi-step rollout — verify in
a scratch environment with stubbed BM/Claude commands, deploy source through chezmoi,
run the drift-check script per checkout (install missing pieces, repair version drift,
or apply targeted fixes), verify the rendered skills, then explicitly grant consent
from that checkout. The plugin itself was installed directly via
`bm install claude-code --scope local` on this one repo — deliberately not declared in
chezmoi's package manifest, confined to this checkout's untracked
`.claude/settings.local.json`. The plugin: `bm install claude-code` at user, project,
or local scope, then restart Claude Code; there's no consent step to run, because none
exists.

**Rollback.** setup-memory-workflow: documented per piece — revoke consent, restore
from backup, and re-inspect for the install/consent/drift machinery. Since
`unify-smw-tasks-schema` (2026-12-03), Task notes are the sole backlog record rather
than an additive dual-tag copy; recovering a note the migration deleted needs restoring
it from a Basic Memory backup/export, not a code rollback. The plugin: disable it
(`/plugin uninstall` or removing the `enabledPlugins` entry),
then separately revert the committed `basicMemory`/`outputStyle` keys for a full
rollback; not documented in `architecture.md` itself.

**Testing/verification harness.** setup-memory-workflow: `tests/test-bm1-contract.py`
— sandboxed, network-denied, exercises the check → install → consent → authorize
boundary and real BM tool-call shapes for the install/consent/drift machinery. The
plugin-dependent rows (1–4, 9, 10, 15) have no automated harness of their own yet. The
plugin: not covered in `architecture.md`; it ships its own
`test_claude_session_start.py`/`test_claude_pre_compact.py` tests, seen locally but not
described in that doc.

## Reading the matrix

Five rows are setup-memory-workflow-only, where the plugin has no equivalent at all,
or doesn't need one: 3 (unsaved-session detection), 8 (MCP registration/scope
inspection), 9 (consent gating), 11 (versioning & drift detection), and 13 (write-path
safety — see that row for why the plugin needs no guard of its own). Five rows are
plugin-only, where setup-memory-workflow has nothing of its own: 2 (compaction
checkpoints), 4 (ambient capture), 6 (team/shared-project model), 10 (lifecycle-event
capture), and 16 (multi-harness support). The remaining six — 1, 5, 7, 12, 14, 15 —
are head-to-head: both systems solve the same problem, independently and differently.
Row 15 moved into this group 2026-12-03, once `unify-smw-tasks-schema` retired the
project-local dual-tag bridge that had been standing in for a setup-memory-workflow
feature of its own.

Row 9 is worth calling out on its own: setup-memory-workflow's consent gate is real
and complete, but it has no reach into the plugin at all — the plugin's compaction
checkpoint (row 2), ambient capture (row 4), and lifecycle-event logging (row 10, on
by default) all bypass it whenever both systems are co-installed on the same project,
as they are on this one.

Row 15 is the one row currently in the <span class="partial">⚠</span>
partially-supported state: setup-memory-workflow covers Task but not Decision. Every
other row resolved cleanly to one system, the other, or both.

## Regenerating the PDF

```sh
./render-pdf.sh
```

Markdown → HTML goes through pandoc (`pdf-template.html` supplies the A4-
landscape/dark-header styling, recovered from the original 2026-12-02 hand-
built version); HTML → PDF goes through headless Chrome's print-to-pdf. This
combination was adopted 2026-12-02 after `pandoc --pdf-engine=typst` produced
a much worse result on this table: typst wraps a markdown table in a
non-breakable figure, which overflows and overlaps once the table is too tall
for one page, and its justify/line-breaking also mis-renders at least one
cell regardless of that fix. Chrome's print layout breaks this table cleanly
at row boundaries across pages instead.

Also avoid putting two or more `→`/similar symbols back-to-back with no
surrounding spaces inside a long cell — with no legal word-wrap point, a
renderer can overflow that line across the whole table width instead of
wrapping it (seen 2026-12-02; fixed by spacing the arrows in that row's cell).

The <span class="ok">✓</span>/<span class="partial">⚠</span>/<span class="no">✗</span>
support-key glyphs are plain Unicode (`✓`/`⚠`/`✗`) wrapped in `<span class="ok|partial|no">`,
colored via `pdf-template.html`'s `.ok`/`.partial`/`.no` CSS classes rather than color
emoji, so they render as consistent, print-friendly colored glyphs instead of
font-dependent emoji art.

## Version history

- **v1 (2026-12-02):** initial 14-row matrix, written when `setup-memory-workflow.md`
  covered only the install/consent/drift machinery, with no native-plugin involvement.
- **v2 (2026-12-02):** updated rows 1–4, 7, 9, 10, 11, 14 and added row 15, once
  `setup-memory-workflow.md` grew to cover the native plugin's SessionStart/PreCompact
  hooks and ambient capture (enabled, local scope, this project only) and the
  Task/Decision dual-tagging convention. Rewrote "Reading the matrix" accordingly. No
  upstream research re-run — upstream cells unchanged from v1 except where directly
  quoted for contrast.
- **v3 (2026-12-02):** dropped "Stage N" references throughout in favor of plain
  capability/scope descriptions, since that numbering is a project-rollout artifact
  that won't mean anything once the rollout is finished. Moved install/rollout,
  rollback, and testing-harness content out of the matrix into their own section.
  Dropped "confirmed this session"-style verification narrative from cells; kept
  brief inline provenance pointers (commit hashes, source-file citations). Matrix was
  12 rows.
- **v4 (2026-12-02):** clarified rows where "Ours" previously described the native
  plugin's own mechanism at length. Added a ✓/⚠/✗ support-key glyph to the front of
  every cell. Narrowed the `#` column.
- **v5 (2026-12-02):** corrected systemic misattribution — several rows credited
  setup-memory-workflow with capabilities actually provided entirely by the
  co-installed plugin on this one project. Verified every row fresh against
  `setup-memory-workflow.md`, the plugin's `architecture.md`, and its `hook.py`
  source (fact-checked via an `oh-my-claudecode:verifier` agent). Dropped the
  "Ours"/"Upstream" framing in favor of the two systems' actual names — this matrix
  compares two systems as designed, not one project's particular deployment of both
  side by side. Split `crash-recovery-hook.sh` out of the compaction row into its own
  "Unsaved-session detection" row — it's a SessionStart heuristic, not a compaction
  mechanism. Added three more previously-missing rows: lifecycle-event capture, MCP
  registration/scope inspection, and multi-harness support. Fixed two stale/unsupported
  plugin claims (compaction note-type when `sessionProfile: coding` is set; the write-
  path mechanism, which is an MCP `bm_write` tool call, not an "atomic file write").
  Dropped an unverifiable "135 commits behind" claim in favor of a directly-sourced
  lag example. Matrix is now 16 rows; no row currently needs the ⚠ partial-support
  state once misattribution was fixed.
- **v6 (2026-12-03):** `unify-smw-tasks-schema` retired the Stage 3 project-local
  dual-tag bridge — updated rows 1 and 15. Row 15 flips from plugin-only to
  head-to-head and is now the matrix's one ⚠ partial-support row (setup-memory-workflow
  covers Task but not Decision). Updated the rollback section and "Reading the matrix"
  counts accordingly. No upstream (plugin-side) research re-run.
