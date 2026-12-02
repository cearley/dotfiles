# Feature Matrix — setup-memory-workflow vs. Native Basic Memory Claude Code Plugin

**Status:** living document, updated as the BM 1.0 staged review's Stage 4/5 work
progresses. See the `chezmoi` Basic Memory project's decision trail (starting at
`BM 1.0 Review — Staged Handoff`) for the research and decisions behind each row.

**Version:** v2. See [Version history](#version-history) below.

**Last updated:** 2026-12-02

## Sources compared

- **Ours:** [`docs/architecture/setup-memory-workflow.md`](./setup-memory-workflow.md)
  — now v2: Stage 1 (stable on every project — install/consent/drift machinery; no
  native plugin involvement) **plus** Stage 2 (live on this `chezmoi` project only,
  local scope: native SessionStart/PreCompact hooks and `outputStyle` ambient capture,
  piloted and kept enabled) **plus** Stage 3 (in progress: Task/Decision schema
  dual-tagging). v1 was explicitly scoped to Stage 1 only and is archived at
  [`archive/setup-memory-workflow-v1-stage1.md`](./archive/setup-memory-workflow-v1-stage1.md).
  Rows below that previously read "not in this doc's scope" because of that v1 scoping
  are updated to describe actual current status on this project, not absence of the
  capability.
- **Upstream:** the Basic Memory Claude Code plugin's
  [`architecture.md`](https://github.com/basicmachines-co/basic-memory/blob/main/plugins/claude-code/docs/architecture.md),
  read from the locally-installed plugin copy (confirmed this session to track
  true upstream `main` for plugin-marketplace content, independent of the
  PyPI-pinned hook *logic*, which lags behind).

## Matrix

| # | Feature | Ours (setup-memory-workflow, v2) | Upstream (bm Claude Code plugin, architecture.md) |
|---|---|---|---|
| 1 | Session-start content briefing | **Live on this project (Stage 2, local scope):** the native SessionStart briefing fires alongside Stage 1's `session-reminder.sh` Open-items excerpt — confirmed coexisting cleanly, no errors. Its active-task/open-decision queries came back empty until Stage 3's dual-tagging gave them real content | Core feature: parallel `type=task/status=active` + `type=decision/status=open` queries, primary + shared projects, <10k chars stdout, best-effort/fail-open, first-run setup nudge — hardcoded, non-configurable query filters (confirmed this session against `hook.py`) |
| 2 | Compaction/crash checkpoint write | **Live on this project (Stage 2):** the plugin's native PreCompact hook confirmed firing cleanly alongside this repo's four other PreCompact hooks (`session-topic-capture`, `pre-compact.mjs`, `project-memory-precompact.mjs`, `wiki-pre-compact.mjs`) in a real `/compact` run. Stage 1's `crash-recovery-hook.sh` is a separate, SessionStart-based, turn-count unsaved-work heuristic — not a compaction hook, still active unchanged | Core feature: PreCompact hook writes `type: session` note; no-ops if `primaryProject` unset; extractive today (confirmed this session: "summarized" is undocumented-as-default *and* unimplemented in code, despite DESIGN.md calling it planned) |
| 3 | Ambient capture during normal work | **Live on this project (Stage 2):** `outputStyle: "basic-memory"` is committed in `.claude/settings.json` (`43bb734`) — the coarse on/off switch upstream ships is turned on here, with no equivalent to Stage 1's per-project consent gate (row 7) | Core feature: opt-in output style — search-before-answering and inline `type:decision` capture reflexes |
| 4 | Deliberate/slash-command capture | `save-session` / `save-session-maintenance` skills (rendered, versioned, identity-baked); plus, since Stage 2, `/basic-memory:bm-checkpoint` now produces structured `coding_session` frontmatter (repo, branch, SHA) on this project, because `basicMemory.sessionProfile: coding` is configured | `/basic-memory:bm-claude-code-setup`, `bm-remember`, `bm-share`, `bm-status` (this doc's "four surfaces" diagram; README lists more: `bm-checkpoint`, `bm-orient`, `bm-decide`, `bm-writing`) |
| 5 | Team/shared-project model | Not applicable — no team/cloud concept in setup-memory-workflow at all | Explicit model: read-only `secondaryProjects`/`teamProjects` in brief; `/bm-share` is the only write path to a team project; auto-capture never crosses to team |
| 6 | Project identity resolution | `.claude/basic-memory-project.txt` override, or checkout name; explicit conflict reporting, never silent overwrite | `.claude/settings.json` → `basicMemory.primaryProject`; confirmed this session: no awareness of any override file, fails safe (default-project fallback or visible notice) on mismatch, never silent wrong-project write |
| 7 | Consent/opt-in gating for automatic writes | Core feature: `.basic-memory-workflow.json` v1 schema, strict validation, deny-by-default, scoped to physical root + BM project, revocable, explicit-save ≠ standing consent. **Gap confirmed live on this project:** Stage 2's `outputStyle` switch (row 3) bypasses this gate entirely — it's a global on/off, not a project-scoped consent record | Not in this doc's scope; confirmed this session there's no per-project consent-gate equivalent anywhere upstream — `outputStyle`/`captureEvents` are coarse on/off switches only |
| 8 | Versioning & drift detection of the tooling itself | Core feature: `check-drift.sh`'s `check`/`update`/`apply` pieces, version markers, foreign-hook preservation | Not a thing upstream — no versioned "pieces," no drift-detection of the plugin's own installed state (confirmed this session: `bm doctor` is index/materialization health only) |
| 9 | Install/rollout process | 5-step reviewed rollout (Stage 1). Stage 2's pilot used `bm install claude-code --scope local` directly — deliberately **not** rolled into chezmoi's declared package manifest, confined to this one checkout's untracked `.claude/settings.local.json` | `bm install claude-code` (user/project/local scope), restart Claude Code; no per-project consent step (none exists) |
| 10 | Rollback procedure | Documented per stage: Stage 1 (revoke consent → restore from backup → re-inspect), Stage 2 (disable plugin; separately revert the committed `basicMemory`/`outputStyle` keys for a full rollback), Stage 3 (additive notes, no rollback needed) | Not documented in this doc (plugin uninstall is presumably just `claude plugin` removal, not covered here) |
| 11 | Testing/verification harness | `tests/test-bm1-contract.py` — sandboxed, network-denied, exercises check → install → consent → authorize boundary and real BM tool-call shapes. Stage 2/3 have no equivalent automated harness yet — verified manually this session (real SessionStart, real `/compact`, real checkpoint) | Not in this doc; plugin ships its own `test_claude_session_start.py`/`test_claude_pre_compact.py` (seen locally this session, not described in this architecture doc) |
| 12 | BM runtime/dependency management | `basic-memory>=1,<2` via uv, MCP launches the same installed executable (no second unpinned uvx env) | Hooks resolve their own `basic-memory>=<floor>` via `uv run --script` independently (confirmed this session: this is why the hook logic can lag true upstream — pinned to a PyPI release, currently 135 commits behind) |
| 13 | Write-path safety | Core feature: PreToolUse write-guard denies direct Bash/Edit/Write into BM's notes store; heuristic, not a sandbox | Not applicable — the plugin's own writes never go through Claude's tool-call pipeline at all (confirmed this session: in-process ASGI client + atomic file write, no shell/subprocess) |
| 14 | State ownership | Config split three ways on this project: committed `.claude/settings.json` (`basicMemory.*`, `outputStyle` — Stage 2) + untracked `.claude/settings.local.json` (`enabledPlugins`, `extraKnownMarketplaces` — Stage 2 plugin registration, local-scope pilot only) + `.basic-memory-workflow.json` (repo-local, Stage 1 consent); content in BM projects | Explicitly stateless plugin — "configuration lives in `.claude/settings.json`, content lives in your Basic Memory projects" |
| 15 | Typed task/decision knowledge representation | Backlog lives as `[problem]`/`[decision]`/`[fact]`-tagged observations inside one running status note (`lib-open-items.sh` staleness tracking). Since Stage 3 (2026-12-02): dual-tagged into 16 separate `Task`/`Decision` notes, each `relates_to` its original status-note item — both representations now coexist, by deliberate decision rather than migration | Native schema notes (`type:task`/`type:decision`, `status` field) queried directly by the SessionStart briefing and `bm-orient`; no relation-linking convention of its own — the dual-tag relation is a local `chezmoi`-project convention, not an upstream feature |

## Reading the matrix

Rows 7, 8, 9 (the rollout-scope half), 10, 11, 13 still show *our* doc covering real
machinery upstream's architecture doc doesn't even attempt — consent-gating,
drift-management, and write-guarding remain genuinely custom-only. Row 5 is still a
clean "not applicable" — no team/cloud concept exists on our side at all. Rows 6 and 12
remain the two genuinely head-to-head comparisons, and both still hold up fine for this
project.

Rows 1–3 changed character from v1: they used to show upstream flows our doc simply
didn't cover. On this one project they're no longer hypothetical — Stage 2 turned the
native briefing, PreCompact checkpoint, and ambient `outputStyle` capture on, and all
three are now confirmed live and described in our own v2 doc. Row 15 is new: it's the
concrete trace of the taxonomy gap rows 1 and 4 used to gesture at (upstream's briefing
query vs. our tagged-observation convention) now actually being bridged, deliberately
and reversibly, rather than left as a permanent blind spot.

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
wrapping it (seen 2026-12-02, row 11; fixed by spacing the arrows in that
row's Ours cell).

## Version history

- **v1 (2026-12-02):** initial 14-row matrix against the Stage-1-only `setup-memory-workflow.md`.
- **v2 (2026-12-02):** updated rows 1–4, 7, 9, 10, 11, 14 and added row 15, to reflect
  `setup-memory-workflow.md` v2 (Stage 2 native-plugin pilot kept enabled on this project,
  Stage 3 Task/Decision dual-tagging). Rewrote "Reading the matrix" accordingly. No upstream
  research re-run — upstream cells unchanged from v1 except where directly quoted for contrast.
