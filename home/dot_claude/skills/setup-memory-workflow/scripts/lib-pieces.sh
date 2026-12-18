# shellcheck shell=bash
# Literal shell expressions below are hook command data, never evaluated here.
# shellcheck disable=SC2016
# Pure status functions; only explicit apply functions write.
render() {
    local content
    content=$(cat "$1")
    content=${content//__PROJECT__/$PROJECT}
    content=${content//__SMW_VERSION__/$SMW_VERSION}
    printf '%s\n' "$content"
}

piece_status() {
    local installed="$1" marker identity
    [ -f "$installed" ] || {
        echo MISSING
        return
    }
    marker=$(sed -n 's/.*setup-memory-workflow-version:\([0-9]*\).*/\1/p' "$installed")
    identity=$(sed -n 's/^<!-- setup-memory-workflow-project:\(.*\) -->$/\1/p' "$installed")
    # Pre-v20 pieces have no identity marker: accept only exact known project arguments.
    if [ -z "$identity" ]; then
        if grep -qF "project=\"$PROJECT\"" "$installed" || grep -qF "project: \"$PROJECT\"" "$installed"; then
            identity="$PROJECT"
        fi
    fi
    if [ "$identity" != "$PROJECT" ]; then
        echo NAME-MISMATCH
    elif [ "$marker" = "$SMW_VERSION" ]; then
        echo UP-TO-DATE
    else echo DRIFT; fi
}

# Task-schema extension status: compares the live `schemas/Task.md` note's
# own `version:` frontmatter against the canonical template's, by reading
# both directly off disk -- same no-MCP-call philosophy as every other
# read-only diagnostic here. Never writes; the actual seed/update is Step
# 2a's agent-prose, not this script (no scriptable `bm` CLI write/create-note
# verb exists).
task_schema_status() {
    local note="$HOME/.local/share/basic-memory/$PROJECT/schemas/Task.md"
    local canonical installed
    canonical=$(sed -n 's/^version:[[:space:]]*//p' "$ASSETS_DIR/task-schema.md.template" | head -n1 | tr -d "\"'[:space:]")
    [ -f "$note" ] || {
        echo MISSING
        return
    }
    installed=$(sed -n 's/^version:[[:space:]]*//p' "$note" | head -n1 | tr -d "\"'[:space:]")
    if [ "$installed" = "$canonical" ]; then
        echo UP-TO-DATE
    else echo DRIFT; fi
}

apply_templated_file() {
    local installed="$1" template="$2" tmp
    mkdir -p "$(dirname "$installed")"
    tmp=$(mktemp "$installed.tmp.XXXXXX") || return 1
    if render "$template" >"$tmp" && mv -f "$tmp" "$installed"; then
        echo "APPLIED: $installed"
    else
        rm -f "$tmp"
        return 1
    fi
}

report_templated_piece() {
    local state
    state=$(piece_status "$1")
    printf '%s: %s\n' "$state" "$1"
    case "$state" in
        DRIFT) echo '  repair with explicit update' ;;
        MISSING) echo '  create with explicit install' ;;
        NAME-MISMATCH) echo '  never auto-repaired; confirm identity before apply' ;;
    esac
}

update_templated_piece() {
    local name="$1" installed="$2" template="$3" mode="${4:-update}" state
    state=$(piece_status "$installed")
    case "$state:$mode" in
        MISSING:install | MISSING:update | DRIFT:update) apply_templated_file "$installed" "$template" ;;
        *) printf '%s: %s\n' "$state" "$name" ;;
    esac
}
