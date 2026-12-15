# Technical Debt

## Debt Ledger
| Item | Location | Type | Risk | Effort | Priority | Status |
|---|---|---|---|---|---|---|
| `plugin.register`'s `loaded.set(...)` effect has no direct test (harness can't raise that event) | `hooks/adapters/session-lifecycle.ts` | test-infra gap | low (informational message only) | small, needs harness support first | low | open |

## Smell Inventory
| Smell | Location | Refactoring | Status |
|---|---|---|---|

## Sprout / Wrap Register
None — no legacy host code is being grown around in this journey; the whole module already
carries its own test suite.

## Debt Budget & Broken-Windows Policy
Phase 6 (pragmatic-programmer) swept the whole codebase (`hooks/`, `tests/`, `README.md`,
`schema/`, `dot_claude-plugin/plugin.json.tmpl`) for duplicated knowledge and untracked hacks:

- **Untracked hacks:** none. No `TODO`/`FIXME`/`HACK`/`XXX` markers anywhere in the module.
- **Shortcut markers:** none. No `shortcut:`/`ponytail:` comments either — nothing has been
  deliberately deferred.
- **Duplicated knowledge beyond the fix already applied:** none found. The one real DRY
  violation this module had (the child prompt text duplicated between `prompt.ts`'s
  `childSection` and `argv.ts`'s `childPrompt`) was already extracted into shared
  `childIntro`/`onlyHcClause` helpers earlier the same day (commit `f501d9a`). A second
  similar-looking pair — `edit-guard.ts`'s `forms()` (as-written, folded, and
  `physicalWalk`-resolved forms, for denying an in-flight edit against arbitrary `..`/symlink
  paths) and `edit-notice.ts`'s simpler `[logical, physical]` pair (for matching an
  already-applied edit against contract globs) — looks similar but encodes different
  knowledge for different problems; merging them would couple two call sites that have no
  reason to change together, so it's left alone per DRY's own "don't DRY coincidental
  similarity" rule.
- **Existing broken-windows containment already in place:** `eslint-suppressions.json` is a
  per-file, per-rule count-based baseline for `complexity`/`max-lines` — new violations fail
  lint, existing ones are grandfathered by exact count, so the baseline can only shrink, never
  silently grow. This is already the module's broken-windows policy; no change needed.

**Policy going forward:** zero tolerance for new untracked hacks — a deferred shortcut gets a
`shortcut:` comment naming its limit (per this repo's own convention) or a `TECH-DEBT.md` row,
never a bare `// TODO`. The `eslint-suppressions.json` baseline is a ratchet: shrink it when
touching a listed file, never add a new entry to make a lint failure go away.

## Adopted Conventions
- Layering is the load-bearing convention: `domain/` is pure (no `$` I/O), `services/` is the
  only layer that wires domain logic to the engine (`$`), `adapters/` are thin
  `register*(on)` wrappers with no business logic, `ui/` is presentation/polling, and
  `register.ts` is a pure composition root. Phase 6 found no violations of this split.
- Engine hook handlers wrap their body in `.catch(($, e, next) => (next.called ? next(e) :
  <fail-closed-or-ask default>))` — a thrown error inside a guard denies or asks rather than
  silently passing the action through. This pattern repeats across every file in
  `hooks/adapters/access-guards.ts` and is itself the module's answer to Design by Contract: a
  broken guard crashes safe, not open.
- Shared knowledge (prompt text, path-resolution, role/manifest types) is threaded through
  typed pure functions in `domain/`, imported by whichever `services/`/`adapters/` modules need
  it, rather than re-derived at each call site.
