# Tasks

## 1. Schema asset and seeding mechanism

- [x] 1.1 Add `home/dot_claude/skills/setup-memory-workflow/assets/task-schema.md.template` with the version-2 extended schema from `design.md`, and verify `tests/lint-shell` and `tests/run-template` (mock secrets) both pass with the new file present
- [x] 1.2 Add the "Seed the Task schema" prose section to `setup-memory-workflow/SKILL.md` (read template, `bm_read`/`bm_find` existence+version check, `bm_write` if missing, `bm_edit` if older version), mirroring `bm-claude-code-setup`'s own seeding prose, and verify by re-reading the rendered section for the check/apply steps described in `design.md`
- [x] 1.3 Add a read-only schema-status report line to `check-drift.sh`'s `check`/`install`/`update` output (reads `schemas/Task.md` off disk, greps `version:`, reports `MISSING`/`DRIFT`/`UP-TO-DATE`) and verify with `check-drift.sh check` against a project with no schema note (expect `MISSING`), one at version 1 (expect `DRIFT`), and one at version 2 (expect `UP-TO-DATE`)

## 2. Backlog read path: repoint from open-items/ to tasks/

- [x] 2.1 Rename `lib-open-items.sh`'s `resolve_open_items_dir()` to `resolve_tasks_dir()`, pointed at `.../$PROJECT/tasks`, and verify `tests/lint-shell` passes
- [x] 2.2 Update `stale_open_items()` to read `status: active` (not `open`) from `tasks/*.md` via `resolve_tasks_dir()`, keeping its existing `last_touched_session:` extraction, and verify against a fixture `tasks/` directory with notes at varying `last_touched_session` dates that it flags exactly the ones at or past the threshold
- [x] 2.3 Change `stale_open_items()`'s caller (or `check-drift.sh open-staleness`) to set the flagged note's `status` to `stale` in place instead of appending to a separate index note, and verify no `Stale Open Items Index` write occurs and the note's `status:` line is updated in place
- [x] 2.4 Rewrite `lib-status-note.sh`'s `extract_open_excerpt()` to loop `tasks/*.md` (status `active`/`blocked`) and synthesize one excerpt line per note from its `description`/`status` frontmatter, instead of `awk`-scraping the status note's `## Open` section, and verify the size-cap truncation and "no tasks" fallback behavior described in the spec delta's scenarios
- [x] 2.5 Update `lib-open-items.sh`'s `check_open_section_overflow()` to count `tasks/*.md` notes with `status` in `{active, blocked}` against the existing cap, and verify it warns above the cap and stays silent at or under it
- [x] 2.6 Run `tests/lint-shell` across all of `lib-open-items.sh`, `lib-status-note.sh`, `session-reminder.sh`, `check-drift.sh` after the above changes and verify a clean pass

## 3. save-session skill template updates

- [x] 3.1 Update `save-session-skill.md.template`'s new-item step to write a `tasks/Task: <slug>.md` note directly (no paired `open-items/` note), and verify by re-rendering the template with `tests/run-template` and inspecting the rendered instructions
- [x] 3.2 Update the same template's touch-tracking step to update `last_touched_session` on the Task note (status `active`/`stale` → `active`) instead of an `open-items/` note, and verify against the rendered output
- [x] 3.3 Update the same template's resolution step to set the Task note's `status` to `done` or `abandoned` (per `design.md`'s distinction) instead of `resolved`, and verify against the rendered output
- [x] 3.4 Remove the now-superseded "pointer-ized Open item" bullet-list instructions from the template, and verify `tests/run-template` still renders cleanly

## 4. Per-project migration: chezmoi

- [x] 4.1 Seed/update chezmoi's own `schemas/Task.md` to version 2 using the mechanism from Task 1.2, and verify via `bm_read` that the live note matches the template
- [x] 4.2 Merge each of chezmoi's 19 `open-items/`+`tasks/`-twin pairs into one unified Task note per `design.md`'s Migration Plan, and verify each resulting note validates against the version-2 schema and carries `found_session`/`last_touched_session`/`category` from its `open-items/` original
- [x] 4.3 Resolve the 4 untwinned `open-items/` notes individually (2 already-resolved-before-dual-tag, the 1 `[fact]` item, the 1 confirmed-stale `ci-lint-invariants-test-remote-install-failures` zombie) per the case-by-case rules in `design.md`, and verify each lands in `tasks/` or `reference/` as appropriate, with no note left in both `open-items/` and `tasks/`
- [x] 4.4 Remove the migrated items' bullet lines from `Chezmoi Current Status`'s `## Open` section, and verify the live-item cap and SessionStart excerpt (now reading `tasks/*.md`) report the same open set the removed bullets did
- [x] 4.5 Retire chezmoi's `open-items/` directory and its `Schema: open-item` note once every note is confirmed migrated, and verify `bm_list(path="open-items")` returns empty

## 5. Per-project migration: oh-my-spec

- [x] 5.1 Seed/update oh-my-spec's `schemas/Task.md` to version 2, and verify via `bm_read`
- [x] 5.2 Migrate oh-my-spec's 12 `open-items/` notes into `tasks/` per the same rules as Task 4.2/4.3, noting its existing `note_type` inconsistency (`open_item` vs `open-item`) found during this session's research, and verify each resulting note validates against the version-2 schema
- [x] 5.3 Remove oh-my-spec's migrated bullets from its own current-status note and retire its `open-items/` directory, and verify as in Task 4.4/4.5

## 6. Integration verification

- [x] 6.1 Run a full `check-drift.sh check` against both migrated projects and verify every piece, including the new schema-status line, reports `UP-TO-DATE`
- [x] 6.2 Simulate a session start against a migrated project with the basic-memory plugin's skills/hooks absent (or disabled) and verify the SessionStart excerpt, live-item cap warning, and staleness check still function identically, per the spec delta's "does not depend on the plugin" requirement

## Workflow follow-up

- Confirm the real state of the unconfirmed SMW-enrolled repos (`WES.ViewPoint.NYDSMF.API`, `viewpoint-home`, `WES.ViewPoint.Web`, `WES.ViewPoint.ExternalIntegration.FulcrumAppAPI`) before deciding whether they need the same migration, as a separate follow-up — not blocking this change's archive.
- Basic Memory's note stores (`~/.local/share/basic-memory/<project>`) are local per machine, not chezmoi-managed or git-synced. Group 4/5's migration (checked off above) ran only against this machine's (Mac Studio's) local `chezmoi` and `oh-my-spec` BM stores. The MacBook Pro has its own separate local copies of both projects' BM stores, with their own original `open-items/` notes untouched by this change — confirmed 2026-12-03, not yet done. Re-run the same open-items→tasks migration (Group 4/5's steps, by hand — the tracked checkboxes above are already `[x]` from this machine and won't reflect that second run) against the MacBook Pro's BM store before considering either project's backlog fully unified across machines.
- Archive this change once all tracked tasks above are complete and both migrated projects have been used through at least one real `save-session` cycle.
