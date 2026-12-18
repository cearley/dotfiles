# shellcheck shell=bash
# Literal shell expressions below are hook command data, never evaluated here.
# shellcheck disable=SC2016
# Hook piece table and per-piece handler; sourced by check-drift.sh.
HOOK_PIECE_NAMES=(hook-config write-guard-hook crash-recovery-hook)
HOOK_PIECE_EVENTS=(SessionStart PreToolUse SessionStart)
HOOK_PIECE_MATCHERS=("" 'Bash|Edit|Write' "")
HOOK_PIECE_SCRIPTS=(session-reminder.sh basic-memory-write-guard.sh crash-recovery-hook.sh)
HOOK_BASE='${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/'
HOOK_PIECE_CMDS=("\"${HOOK_BASE}session-reminder.sh\"" "\"${HOOK_BASE}basic-memory-write-guard.sh\"" "\"${HOOK_BASE}crash-recovery-hook.sh\"")

settings_valid() {
    [ -e "$1" ] || return 0
    jq -se 'length == 1 and (.[0] | type == "object" and
      ((.hooks // {}) | type == "object" and all(.[]; type == "array" and
        all(.[]; type == "object" and (.hooks | type == "array" and
          all(.[]; type == "object"))))))' "$1" >/dev/null 2>&1
}

# Exact known script invocations, not filename/product-name substring matches.
# The canonical command is quoted; v19's unquoted invocation is explicitly recognized.
hook_owned_commands() {
    local script="$1" canonical="$2" base literal old old_quoted_chain quoted
    base='${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/'
    literal="$base$script"
    quoted="\"$literal\""
    old="$literal"
    old_quoted_chain=""
    if [ "$script" = session-reminder.sh ]; then
        old="$literal; ${base}check-drift.sh drift-warn 2>/dev/null || true"
        # v20-v22's actual combined command quoted each path segment
        # individually, unlike the unquoted $old form above.
        old_quoted_chain="$quoted; \"${base}check-drift.sh\" drift-warn 2>/dev/null || true"
    fi
    printf '%s\n' "$canonical" "$old" "$old_quoted_chain" "$literal" "$quoted" \
        "$HOME/.claude/skills/setup-memory-workflow/scripts/$script" \
        "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/skills/setup-memory-workflow/scripts/$script" |
        jq -Rs 'split("\n") | map(select(length > 0)) | unique'
}

hook_piece_status() {
    local file="$1" event="$2" matcher="$3" script="$4" cmd="$5" owned
    [ -f "$file" ] || {
        echo MISSING
        return
    }
    settings_valid "$file" || {
        echo INVALID
        return
    }
    owned=$(hook_owned_commands "$script" "$cmd")
    jq -r --argjson owned "$owned" --arg ev "$event" --arg mt "$matcher" --arg cmd "$cmd" '
      [(.hooks // {} | to_entries[]) as $e | $e.value[] as $g | $g.hooks[] |
        select(.command as $c | $owned | index($c)) |
        {event:$e.key, matcher:($g.matcher // ""), hook:.}] as $hits |
      if ($hits | length) == 0 then "MISSING"
      elif ($hits | length) == 1 and $hits[0].event == $ev and
        $hits[0].matcher == $mt and $hits[0].hook.type == "command" and
        $hits[0].hook.command == $cmd then "UP-TO-DATE"
      else "DRIFT" end' "$file"
}

hook_piece_apply() {
    local file="$1" event="$2" matcher="$3" script="$4" cmd="$5" owned tmp
    settings_valid "$file" || {
        print_message error "Invalid hook settings: $file"
        return 1
    }
    [ "$(hook_piece_status "$file" "$event" "$matcher" "$script" "$cmd")" = UP-TO-DATE ] && return 0
    owned=$(hook_owned_commands "$script" "$cmd")
    mkdir -p "$(dirname "$file")"
    tmp=$(mktemp "$file.tmp.XXXXXX") || return 1
    # Drop only owned hooks. Keep foreign siblings, group metadata, and relative order.
    if jq -n --argjson data "$(cat "$file" 2>/dev/null || echo '{}')" \
        --argjson owned "$owned" --arg ev "$event" --arg mt "$matcher" --arg cmd "$cmd" '
      def ours: .command as $c | ($owned | index($c)) != null;
      $data | .hooks = ((.hooks // {}) | with_entries(.value |= map(
        . as $before | .hooks |= map(select(ours | not)) |
        select((.hooks | length) > 0 or ($before.hooks | any(ours) | not))))) |
      .hooks[$ev] = ((.hooks[$ev] // []) + [{matcher:$mt, hooks:[{type:"command", command:$cmd}]}])' >"$tmp" &&
        mv -f "$tmp" "$file"; then
        echo "APPLIED: $script"
    else
        rm -f "$tmp"
        return 1
    fi
}

hook_handle() {
    local mode="$1" i="$2" state file=.claude/settings.local.json
    state=$(hook_piece_status "$file" "${HOOK_PIECE_EVENTS[$i]}" "${HOOK_PIECE_MATCHERS[$i]}" "${HOOK_PIECE_SCRIPTS[$i]}" "${HOOK_PIECE_CMDS[$i]}")
    printf '%s: %s\n' "$state" "${HOOK_PIECE_NAMES[$i]}"
    if [ "$state" = INVALID ]; then return 1; fi
    if [ "$mode" != check ] && { [ "$state" = MISSING ] || { [ "$mode" = update ] && [ "$state" = DRIFT ]; }; }; then
        hook_piece_apply "$file" "${HOOK_PIECE_EVENTS[$i]}" "${HOOK_PIECE_MATCHERS[$i]}" "${HOOK_PIECE_SCRIPTS[$i]}" "${HOOK_PIECE_CMDS[$i]}"
    fi
    # Familiar names alone never establish ownership; surface retained ambiguity.
    if [ -f "$file" ] && jq -e --arg s "${HOOK_PIECE_SCRIPTS[$i]}" \
        --argjson owned "$(hook_owned_commands "${HOOK_PIECE_SCRIPTS[$i]}" "${HOOK_PIECE_CMDS[$i]}")" \
        '[.hooks[][]?.hooks[]?.command // empty | select(contains($s)) |
          select(. as $c | ($owned | index($c)) == null)] | length > 0' "$file" >/dev/null; then
        print_message warning "AMBIGUOUS: familiar ${HOOK_PIECE_SCRIPTS[$i]} text preserved."
    fi
}
