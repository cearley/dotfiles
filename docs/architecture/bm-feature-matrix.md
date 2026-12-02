# Feature Matrix — setup-memory-workflow vs. Native Basic Memory Claude Code Plugin

**Status:** living document, updated as the BM 1.0 staged review's Stage 4/5 work
progresses. See the `chezmoi` Basic Memory project's decision trail (starting at
`BM 1.0 Review — Staged Handoff`) for the research and decisions behind each row.

**Last updated:** 2026-12-02

## Sources compared

- **Ours:** [`docs/architecture/setup-memory-workflow.md`](./setup-memory-workflow.md)
  — explicitly scoped to **Stage 1 only** ("this stage... does not install native
  BM plugins/hooks, enable cloud capture or redesign logs"). It predates Stage 2,
  which is already live as of this writing (native hooks enabled locally,
  `outputStyle: basic-memory` on) — several rows below are "not in this doc's
  scope" because of that, not because the capability is absent from this project.
- **Upstream:** the Basic Memory Claude Code plugin's
  [`architecture.md`](https://github.com/basicmachines-co/basic-memory/blob/main/plugins/claude-code/docs/architecture.md),
  read from the locally-installed plugin copy (confirmed this session to track
  true upstream `main` for plugin-marketplace content, independent of the
  PyPI-pinned hook *logic*, which lags behind).

## Matrix

| # | Feature | Ours (setup-memory-workflow, Stage 1 doc) | Upstream (bm Claude Code plugin, architecture.md) |
|---|---|---|---|
| 1 | Session-start content briefing | Not in this doc's scope — session-reminder.sh's Open-items excerpt lives in CHANGELOG/scripts, not described here | Core feature: parallel `type=task/status=active` + `type=decision/status=open` queries, primary + shared projects, <10k chars stdout, best-effort/fail-open, first-run setup nudge |
| 2 | Compaction/crash checkpoint write | Not in this doc's scope (crash-recovery-hook.sh exists but isn't described here) | Core feature: PreCompact hook writes `type: session` note; no-ops if `primaryProject` unset; extractive today (confirmed this session: "summarized" is undocumented-as-default *and* unimplemented in code, despite DESIGN.md calling it planned) |
| 3 | Ambient capture during normal work | Not covered — this doc is about install/consent machinery, not in-conversation capture behavior | Core feature: opt-in output style — search-before-answering and inline `type:decision` capture reflexes |
| 4 | Deliberate/slash-command capture | `save-session` / `save-session-maintenance` skills (rendered, versioned, identity-baked) | `/basic-memory:bm-claude-code-setup`, `bm-remember`, `bm-share`, `bm-status` (this doc's "four surfaces" diagram; README lists more: `bm-checkpoint`, `bm-orient`, `bm-decide`, `bm-writing`) |
| 5 | Team/shared-project model | Not applicable — no team/cloud concept in setup-memory-workflow at all | Explicit model: read-only `secondaryProjects`/`teamProjects` in brief; `/bm-share` is the only write path to a team project; auto-capture never crosses to team |
| 6 | Project identity resolution | `.claude/basic-memory-project.txt` override, or checkout name; explicit conflict reporting, never silent overwrite | `.claude/settings.json` → `basicMemory.primaryProject`; confirmed this session: no awareness of any override file, fails safe (default-project fallback or visible notice) on mismatch, never silent wrong-project write |
| 7 | Consent/opt-in gating for automatic writes | Core feature: `.basic-memory-workflow.json` v1 schema, strict validation, deny-by-default, scoped to physical root + BM project, revocable, explicit-save ≠ standing consent | Not in this doc's scope; confirmed this session there's no per-project consent-gate equivalent anywhere upstream — `outputStyle`/`captureEvents` are coarse on/off switches only |
| 8 | Versioning & drift detection of the tooling itself | Core feature: `check-drift.sh`'s `check`/`update`/`apply` pieces, version markers, foreign-hook preservation | Not a thing upstream — no versioned "pieces," no drift-detection of the plugin's own installed state (confirmed this session: `bm doctor` is index/materialization health only) |
| 9 | Install/rollout process | 5-step reviewed rollout: scratch verify → chezmoi deploy → per-checkout `check-drift.sh install`/`update`/`apply` → explicit consent grant → exercise one save | `bm install claude-code` (user/project/local scope), restart Claude Code; no per-project consent step (none exists) |
| 10 | Rollback procedure | Documented: revoke consent → restore from backup → re-inspect; explicit no-auto-downgrade | Not documented in this doc (plugin uninstall is presumably just `claude plugin` removal, not covered here) |
| 11 | Testing/verification harness | `tests/test-bm1-contract.py` — sandboxed, network-denied, exercises check→install→consent→authorize boundary and real BM tool-call shapes | Not in this doc; plugin ships its own `test_claude_session_start.py`/`test_claude_pre_compact.py` (seen locally this session, not described in this architecture doc) |
| 12 | BM runtime/dependency management | `basic-memory>=1,<2` via uv, MCP launches the same installed executable (no second unpinned uvx env) | Hooks resolve their own `basic-memory>=<floor>` via `uv run --script` independently (confirmed this session: this is why the hook logic can lag true upstream — pinned to a PyPI release, currently 135 commits behind) |
| 13 | Write-path safety | Core feature: PreToolUse write-guard denies direct Bash/Edit/Write into BM's notes store; heuristic, not a sandbox | Not applicable — the plugin's own writes never go through Claude's tool-call pipeline at all (confirmed this session: in-process ASGI client + atomic file write, no shell/subprocess) |
| 14 | State ownership | Config in `.claude/settings.json` + `.basic-memory-workflow.json` (repo-local); content in BM projects | Explicitly stateless plugin — "configuration lives in `.claude/settings.json`, content lives in your Basic Memory projects" |

## Reading the matrix

Rows 7, 8, 9, 10, 11, 13 show *our* doc covering real machinery upstream's
architecture doc doesn't even attempt — consistent with this session's broader
findings that consent-gating, drift-management, and write-guarding are
genuinely custom-only, not just undocumented upstream. Rows 1-5 show the
reverse: upstream's actual runtime *flows* (briefing, checkpointing, reflexes,
teams) aren't this doc's subject at all — our doc is about the scaffolding
around saves, not the save content itself. Rows 6 and 12 are the two
genuinely head-to-head comparisons, and both held up fine for this project in
this session's findings.
