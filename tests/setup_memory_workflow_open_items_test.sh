#!/usr/bin/env bash
# bashunit coverage for lib-open-items.sh: check_open_section_overflow(),
# the SessionStart signal that fires when tasks/ holds more than
# OPEN_LINE_CAP active or blocked Task notes, and stale_open_items() /
# `check-drift.sh open-staleness`, which flags active Task notes that have
# gone STALE_SESSION_THRESHOLD or more status-note sessions untouched.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SKILL_DIR="$REPO_ROOT/home/dot_claude/skills/setup-memory-workflow/scripts"

function set_up() {
    SCRATCH="$(bashunit::temp_dir)"
    HOME="$SCRATCH"
    PROJECT="proj"
    STATUS_DIR="$SCRATCH/.local/share/basic-memory/proj/status"
    mkdir -p "$STATUS_DIR"
    NOTE="$STATUS_DIR/proj-current-status.md"
    # shellcheck source=home/dot_claude/skills/setup-memory-workflow/scripts/lib-status-note.sh
    source "$SKILL_DIR/lib-status-note.sh"
    # shellcheck source=home/dot_claude/skills/setup-memory-workflow/scripts/lib-open-items.sh
    source "$SKILL_DIR/lib-open-items.sh"
}

function write_tasks() {
    # args: count, status
    local i
    for ((i = 0; i < $1; i++)); do write_task "$2-$i" "$2" 2026-11-17; done
}

function test_at_cap_prints_nothing() {
    write_tasks 15 active
    local out
    out=$(check_open_section_overflow)
    assert_empty "$out"
}

function test_over_cap_counts_active_and_blocked() {
    write_tasks 12 active
    write_tasks 4 blocked
    local out
    out=$(check_open_section_overflow)
    assert_contains "16" "$out"
    assert_contains "save-session-maintenance" "$out"
}

function test_closed_and_stale_tasks_do_not_count() {
    write_tasks 15 active
    write_tasks 3 'done'
    write_tasks 3 abandoned
    write_tasks 3 stale
    local out
    out=$(check_open_section_overflow)
    assert_empty "$out"
}

function test_no_tasks_dir_prints_nothing() {
    local out
    out=$(check_open_section_overflow)
    assert_empty "$out"
}

CHECK_DRIFT="$REPO_ROOT/home/dot_claude/skills/setup-memory-workflow/scripts/executable_check-drift.sh"

function write_status_summary() {
    # args: one or more dates, newest first, written as separate dated entries
    {
        printf '## Status Summary\n\n'
        for d in "$@"; do printf '**%s**\nentry\n\n' "$d"; done
        printf '## Open\n'
    } >"$NOTE"
}

function write_task() {
    # args: slug, status, last_touched_session
    mkdir -p "$SCRATCH/.local/share/basic-memory/proj/tasks"
    cat >"$SCRATCH/.local/share/basic-memory/proj/tasks/$1.md" <<EOF
---
type: task
status: $2
last_touched_session: $3
---
EOF
}

function run_open_staleness() {
    (cd "$PROJECT_DIR" && HOME="$SCRATCH" bash "$CHECK_DRIFT" open-staleness)
}

function set_up_project_dir() {
    # Named "proj" (not e.g. "repo") because `check-drift.sh` resolves
    # $PROJECT from this directory's basename when it isn't a git repo
    # (lib-project.sh's resolve_project() fallback) — it must match the
    # "proj" used in every fixture path below, or PROJECT mismatches and
    # every fixture note resolves as missing.
    PROJECT_DIR="$SCRATCH/proj"
    mkdir -p "$PROJECT_DIR"
}

function test_no_tasks_dir_exits_zero() {
    set_up_project_dir
    write_status_summary 2026-11-17
    local ec=0
    run_open_staleness >/dev/null 2>&1 || ec=$?
    assert_same "0" "$ec"
}

function test_below_threshold_not_stale() {
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14
    write_task itemA active 2026-11-15
    local out ec=0
    out=$(run_open_staleness) || ec=$?
    assert_same "0" "$ec"
    assert_empty "$out"
}

function test_at_threshold_is_stale() {
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14 2026-11-13
    write_task itemA active 2026-11-12
    local out ec=0
    out=$(run_open_staleness) || ec=$?
    assert_same "1" "$ec"
    assert_contains "itemA" "$out"
}

function test_same_day_entries_each_count() {
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-17 2026-11-17 2026-11-17 2026-11-17
    write_task itemA active 2026-11-16
    local ec=0
    run_open_staleness >/dev/null 2>&1 || ec=$?
    assert_same "1" "$ec"
}

function test_last_touched_not_found_is_conservatively_stale() {
    set_up_project_dir
    # 5 dates, item's last_touched_session (2026-01-01) is older than all
    # of them, so it never matches a collected date and the conservative
    # fallback counts = total = 5 — update this fixture's date count
    # alongside STALE_SESSION_THRESHOLD if it changes.
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14 2026-11-13
    write_task itemA active 2026-01-01
    local out ec=0
    out=$(run_open_staleness) || ec=$?
    assert_contains "itemA" "$out"
}

function test_quoted_frontmatter_values_are_stripped() {
    # Pins Important 8: Basic Memory can re-serialize frontmatter values as
    # YAML-quoted strings (e.g. 'active', "2026-11-17"). Without stripping
    # quotes, a quoted status never matches "active" (never counted as
    # stale) and a quoted date sorts below every unquoted date (falsely
    # maximally stale) — this fixture uses a quoted status AND a quoted
    # last_touched_session that should legitimately be at-threshold stale.
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14 2026-11-13
    mkdir -p "$SCRATCH/.local/share/basic-memory/proj/tasks"
    cat >"$SCRATCH/.local/share/basic-memory/proj/tasks/itemA.md" <<'EOF'
---
type: task
status: 'active'
last_touched_session: "2026-11-12"
---
EOF
    local out ec=0
    out=$(run_open_staleness) || ec=$?
    assert_same "1" "$ec"
    assert_contains "itemA" "$out"
}

function test_done_task_never_counted() {
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14 2026-11-13
    write_task itemA 'done' 2026-01-01
    local ec=0
    run_open_staleness >/dev/null 2>&1 || ec=$?
    assert_same "0" "$ec"
}

function test_already_stale_item_never_recounted() {
    # Maintenance sets a reported task to "stale"; if it stayed "active",
    # it would be reported again on every later run.
    set_up_project_dir
    write_status_summary 2026-11-17 2026-11-16 2026-11-15 2026-11-14 2026-11-13
    write_task itemA stale 2026-01-01
    local ec=0
    run_open_staleness >/dev/null 2>&1 || ec=$?
    assert_same "0" "$ec"
}
