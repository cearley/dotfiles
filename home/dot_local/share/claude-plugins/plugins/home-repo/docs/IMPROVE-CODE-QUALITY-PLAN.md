# Improve Code Quality Plan

## Context
Started 2026-12-15. home-repo is a Claude Code mod (plugin): a "home" orchestrator session
reads `.claude/home.json` and coordinates Claude sub-agents it starts in sibling repos
(`hc run` children, Herdr spaces, or plain added directories), tracks a shared cross-repo
task file, guards which files the home session may edit, notifies repos of shared-contract
changes, and shows a status line/pane. Stack: TypeScript on Bun's test runner, against the
Claude Code mod SDK (the `$` engine object) — no framework, no ORM, no database. Outbound
dependencies are local only: the `hc` (herdr-core) CLI transport and the filesystem; no
third-party APIs, payments, email, or queues. Not in production and has no concurrent users —
it is single-developer local tooling (confirmed from README.md's own framing). Worst-case
failure is a guard bug letting a child SendMessage/edit outside its own repo, or home editing
a repo file it shouldn't; blast radius is contained (one user, git-reversible).

The module already carries 115 passing tests (`claude plugin test .`, 6 files), a layered
`domain/` (pure) → `services/` (orchestration) → `adapters/` (thin hook registration) → `ui/`
architecture, a clean typecheck/lint, and — earlier the same day — a Pragmatic Programmer
review (scored 9/10, one DRY fix applied) and a `ponytail-review` pass (one dead-field finding,
fixed). Given that starting state, the user scoped this journey to Phase 1 (confirm the
existing safety net actually pins behavior at the right seams) and Phase 6 (lock in habits —
DRY/broken-windows/reversibility) only. Phases 2-5 and 7-9 are skipped as not applicable: the
module is already readable/refactored/deep-moduled/boundary-clean by the reviews just run, and
phases 7-9 assume production load, outbound APIs needing hardening, and a database, none of
which this module has.

Starting module for Phase 1: `hooks/register.ts`, the composition root and the highest-churn
file in this plugin's history (8 touches in the last 50 commits affecting this directory) —
picked by the three-axis heuristic (core domain + high churn; nothing is "changing next" since
no new feature is queued).

## Phase Status
| Phase | Skill | Status | Artifact | Date |
|---|---|---|---|---|
| 1 — Build the safety net | working-with-legacy-code | done | TESTING.md + TECH-DEBT.md (GATE) | 2026-12-15 |
| 2 — Make the code readable | clean-code | skipped: readability already covered by today's pragmatic-programmer (9/10) and ponytail-review passes; user scoped journey to 1+6 | — | 2026-12-15 |
| 3 — Apply named refactorings | refactoring-patterns | skipped: no smells identified by today's reviews needing named refactoring; user scoped journey to 1+6 | — | 2026-12-15 |
| 4 — Reduce complexity | software-design-philosophy | skipped: module set is already small (~40 files) with deep, single-purpose layers (domain/services/adapters/ui); user scoped journey to 1+6 | — | 2026-12-15 |
| 5 — Draw the architecture boundary | clean-architecture | skipped: the domain/services/adapters/ui split already enforces the Dependency Rule (domain has no `$` I/O); no ORM/framework to extract from; user scoped journey to 1+6 | — | 2026-12-15 |
| 6 — Lock in the habits | pragmatic-programmer | done | TECH-DEBT.md | 2026-12-15 |
| 7 — Make it survive production | release-it | skipped: no production deployment, no outbound third-party calls to harden (local `hc` CLI + filesystem only) | — | 2026-12-15 |
| 8 — Size for real load | system-design | skipped: no real load — single-developer local tool, not a service with traffic | — | 2026-12-15 |
| 9 — Get the data layer right | ddia-systems | skipped: no database; state is local JSON/Markdown files under git, no concurrent writers | — | 2026-12-15 |
| Optional — Domain language | domain-driven-design | skipped: no business-logic/domain-language tangle found | — | 2026-12-15 |
Statuses: pending · in-progress · awaiting-evidence · done · deferred: <reason> · skipped: <reason>

## Key Decisions
| Date | Phase | Decision | Rationale |
|---|---|---|---|
| 2026-12-15 | Intake | Run Phases 1 and 6 only; skip 2-5 and 7-9 | Module already tested (115 tests), reviewed (9/10 pragmatic-programmer + ponytail-review), layered, and not a production service — the skipped phases' preconditions don't hold |

## Next Actions
- [x] Phase 1: confirm the Safety Net Map covers `hooks/register.ts`'s real change points — done, one low-risk test-infra gap logged in TECH-DEBT.md
- [x] Phase 6: run a pragmatic-programmer pass across the whole codebase for duplicated knowledge / untracked hacks — done, zero new findings; existing DRY fix and `eslint-suppressions.json` ratchet confirmed as the module's broken-windows policy

Journey scoped to Phases 1 and 6 is complete. Remaining items for a future journey, if real
load or a database/outbound API ever materializes for this module: Phases 2-5 and 7-9, all
currently `skipped: reason` above with the reason each would need to re-trigger.
