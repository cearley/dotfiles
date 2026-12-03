# shellcheck shell=bash
# lib-open-items.sh — sourced by session-reminder.sh after lib-status-note.sh.
# Detects when the open backlog (tasks/*.md with status active/blocked) has
# grown past a live-item cap, and flags Task notes that have gone stale.
#
# Contract: no arguments, relies on $PROJECT/$HOME already set by the
# caller, and on resolve_status_note_path() from lib-status-note.sh already
# being sourced. Read-only, never errors — degrades to no-op on any missing
# file or directory. Add a CHANGELOG.md entry alongside any new or changed
# function here.

# Open-backlog live-item cap: past this many active/blocked Task notes, the
# backlog is growing unboundedly and stale items should be flagged.
OPEN_LINE_CAP=15

# Session-count staleness threshold: a Task note whose last_touched_session
# is this many (or more) status-note sessions in the past is stale.
STALE_SESSION_THRESHOLD=5

# Open-backlog overflow signal: counts tasks/*.md notes with
# status active or blocked and warns only when that count exceeds
# OPEN_LINE_CAP. No-op if no tasks directory resolves.
check_open_section_overflow() {
    local tasks_dir
    tasks_dir=$(resolve_tasks_dir)
    [ -n "$tasks_dir" ] || return 0

    local f status count=0
    for f in "$tasks_dir"/*.md; do
        [ -f "$f" ] || continue
        status=$(sed -n 's/^status:[[:space:]]*//p' "$f" | head -n1 | tr -d "\"'[:space:]")
        case "$status" in
            active | blocked) count=$((count + 1)) ;;
        esac
    done

    if [ "$count" -gt "$OPEN_LINE_CAP" ] 2>/dev/null; then
        echo "[setup-memory-workflow] Open backlog has $count active/blocked tasks (cap $OPEN_LINE_CAP) — run /save-session-maintenance to flag stale ones."
    fi
}

# Resolves the on-disk tasks directory for $PROJECT. Prints nothing if it
# doesn't exist (no Task notes have ever been created).
resolve_tasks_dir() {
    local dir="$HOME/.local/share/basic-memory/$PROJECT/tasks"
    [ -d "$dir" ] || return 0
    printf '%s\n' "$dir"
}

# Session-count staleness: for every tasks/*.md note with "status: active",
# counts how many status-note sessions have passed since its
# "last_touched_session" date and prints "<path>\t<count>" for every note at
# or past STALE_SESSION_THRESHOLD. Prints nothing (and always exits 0) if
# the tasks directory is missing/empty, the status note is missing/
# unreadable, or its Status Summary section has no dated entries. The
# caller (save-session-maintenance) sets a flagged note's own `status` to
# `stale` in place — there is no separate rollup/index note to append to;
# a `stale` Task simply stops matching the basic-memory plugin's hardcoded
# `status=="active"` briefing query on its own.
#
# Session dates are collected from the status note's "## Status Summary"
# section only (same bounded-section idiom as extract_open_excerpt()), in
# file order (top = newest), without deduplicating same-day entries — each
# matched "**YYYY-MM-DD" line counts as one session. An item's
# sessions-untouched count is how many collected dates are strictly newer
# than its last_touched_session (i.e. appear above the first collected
# date that is <= it). If last_touched_session doesn't match any
# collected date, it's treated as older than all of them (count = total
# collected dates) — the conservative fallback for a date condensed away
# by a prior maintenance run.
stale_open_items() {
    local items_dir note dates
    items_dir=$(resolve_tasks_dir)
    [ -n "$items_dir" ] || return 0

    note=$(resolve_status_note_path)
    [ -n "$note" ] && [ -r "$note" ] || return 0

    dates=$(awk '
    /^## Status Summary[[:space:]]*$/ { found=1; next }
    found && /^##/ { exit }
    found && /^\*\*[0-9]{4}-[0-9]{2}-[0-9]{2}/ { print substr($0, 3, 10) }
  ' "$note" 2>/dev/null) || true
    [ -n "$dates" ] || return 0

    local total
    total=$(printf '%s\n' "$dates" | wc -l | tr -d ' ')

    # Pin collation for the [[ > ]] string date comparison below so a
    # non-C locale can't reorder "YYYY-MM-DD" strings unexpectedly.
    local LC_ALL=C
    local f status last_touched count d matched
    for f in "$items_dir"/*.md; do
        [ -f "$f" ] || continue
        # Basic Memory can re-serialize these as YAML-quoted strings
        # (e.g. 'active', "2026-11-17") on a note that goes through a
        # bm_write/bm_edit path that re-serializes metadata; strip quotes
        # along with whitespace or a quoted value never matches/sorts right.
        status=$(sed -n 's/^status:[[:space:]]*//p' "$f" | head -n1 | tr -d "\"'[:space:]")
        [ "$status" = active ] || continue
        last_touched=$(sed -n 's/^last_touched_session:[[:space:]]*//p' "$f" | head -n1 | tr -d "\"'[:space:]")
        [ -n "$last_touched" ] || continue

        count=0
        matched=0
        while IFS= read -r d; do
            if ! [[ "$d" > "$last_touched" ]]; then
                matched=1
                break
            fi
            count=$((count + 1))
        done <<<"$dates"
        [ "$matched" -eq 1 ] || count=$total

        if [ "$count" -ge "$STALE_SESSION_THRESHOLD" ]; then
            printf '%s\t%s\n' "$f" "$count"
        fi
    done
    return 0
}
