# Testing

## Test Strategy
`claude plugin test .` runs 115 tests across 6 files via Bun's test runner, against a mock
`$` engine harness (`tests/harness.ts`) with a mock clock (`w.clock.advance`/`settle`) for
timer-driven behavior (the pane poll, the 1s post-start refresh). "Green" gates every commit
via the project's pre-commit hook: `bun install --frozen-lockfile`, `tsc --noEmit`, `eslint`,
`biome format`, then the full suite. `domain/` is tested as pure functions with no engine;
`services/`, `adapters/`, and `ui/` are tested through the harness end-to-end (hooks fired,
assertions on engine calls/writes/toasts/tool results), which is why most coverage below is by
scenario test name rather than by unit.

## Safety Net Map
| Module | Pinned behaviors | Test files | Gaps |
|---|---|---|---|
| `hooks/register.ts` (composition root) | Wires all 4 adapters unconditionally on `register(on)` | `tests/register.test.ts` (every scenario exercises it implicitly) | None — pure wiring, no branches to miss |
| `hooks/adapters/session-lifecycle.ts` | Role-conditional `/home` command registration (disabled vs. off-for-no-manifest vs. home vs. child); home-only tool registration, dev-plugin-dir warning, and delayed (`clock.after(1000, …)`) status refresh; `childStatus` status line; `session.end` stops the poll, resets the state line only on `clear`, and runs `endKillOnSessionEnd` for every end reason | `tests/register.test.ts`, `tests/guards.test.ts`, `tests/lifecycle.test.ts`, `tests/pane.test.tsx` (the delayed refresh is exercised via `clock.advance(1000)` in multiple pane tests, not a single dedicated test) | `plugin.register`'s `loaded.set(...)` effect can't be raised directly by the harness (noted in `tests/guards.test.ts:256`); its only consumer, the `devPluginDirs` "not live" message, is tested by seeding `loaded` state directly instead of firing the hook. Low risk: informational message only, no guard/edit/send logic depends on it. |
| `hooks/adapters/access-guards.ts` | SendMessage/SendFile/ListAgents scoped to this session's own agents; fail-closed when a guard check throws; edit deny under manifest repos; contract-peer notice after a successful edit; manifest-edit asks the user | `tests/guards.test.ts` | None found |
| `hooks/adapters/home-pane.ts` | `/home` command dispatch; pane render gated to the home role; poll stops on a person's close unless a status line still needs it; `mcp__home-repo__*` tool run/check gated to the home role | `tests/pane.test.tsx`, `tests/lifecycle.test.ts` | None found |
| `hooks/adapters/prompt-hooks.ts` | Prompt section composed and appended; one `home state: ...` line per change, committed only when not dropped; state line reset on `/compact` | `tests/guards.test.ts` (state line + `/compact`), `tests/golden.test.ts` (prompt section content) | None found |

## Characterization Backlog
- [ ] (optional, low priority) Give the `plugin.register` → `devPluginDirs` message path a
  dedicated test that fires `plugin.register` itself rather than seeding `loaded` state, if the
  harness ever gains a way to raise that event. Not blocking — current test already pins the
  consumer's behavior, just not the producer hook.

## CI Gates
`claude plugin test .` (bundled into the pre-commit hook alongside `tsc --noEmit`, `eslint`,
`biome format`) is already the gate for every module in this plugin — no additional CI-gate
scoping needed from this phase.
