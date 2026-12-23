#!/bin/bash
# Shared utility functions for chezmoi scripts
# Source this file in your scripts with: source "{{ .chezmoi.sourceDir -}}/scripts/shared-utils.sh"

# Print messages with consistent formatting and optional emoji support
# Messages are sent to stderr by default to avoid interfering with function return values
print_message() {
    local level="$1"
    local message="$2"
    
    # Check if UTF-8 is supported for emoji rendering
    if [ "${LANG}" != "${LANG%UTF-8*}" ]; then
        case "$level" in
            "info") echo "🔵 $message" >&2 ;;
            "success") echo "✅ $message" >&2 ;;
            "warning") echo "⚠️  $message" >&2 ;;
            "error") echo "❌ $message" >&2 ;;
            "skip") echo "⏭️ $message" >&2 ;;
            "tip") echo "💡 $message" >&2 ;;
        esac
    else
        case "$level" in
            "info") echo "[INFO] $message" >&2 ;;
            "success") echo "[SUCCESS] $message" >&2 ;;
            "warning") echo "[WARNING] $message" >&2 ;;
            "error") echo "[ERROR] $message" >&2 ;;
            "skip") echo "[SKIP] $message" >&2 ;;
            "tip") echo "[TIP] $message" >&2 ;;
        esac
    fi
}

# Check if a command exists and is executable
command_exists() {
    command -v "$1" >/dev/null 2>&1
}

# Check if we're running with sudo/root privileges
is_root() {
    [ "$(id -u)" -eq 0 ]
}

# Cleanup function that can be used with trap
cleanup_temp_dir() {
    local temp_dir="$1"
    if [ -d "$temp_dir" ]; then
        print_message "info" "Cleaning up temporary files: $temp_dir"
        rm -rf "$temp_dir"
    fi
}

# Check if a directory exists and create it if it doesn't
ensure_directory() {
    local dir="$1"
    local use_sudo="${2:-false}"
    
    if [ ! -d "$dir" ]; then
        print_message "info" "Creating directory: $dir"
        if [ "$use_sudo" = "true" ]; then
            sudo mkdir -p "$dir"
        else
            mkdir -p "$dir"
        fi
    fi
}

# Download file with progress indication
download_file() {
    local url="$1"
    local output_path="$2"
    local description="${3:-file}"
    
    print_message "info" "Downloading $description..."
    print_message "info" "URL: $url"
    
    if command_exists curl; then
        if ! curl -L -o "$output_path" "$url"; then
            print_message "error" "Failed to download $description from: $url"
            return 1
        fi
    else
        print_message "error" "curl is required but not installed"
        return 1
    fi
    
    # Verify download
    if [ ! -f "$output_path" ] || [ ! -s "$output_path" ]; then
        print_message "error" "Downloaded file is missing or empty: $output_path"
        return 1
    fi
    
    local file_size
    file_size=$(wc -c < "$output_path" | tr -d ' ')
    print_message "success" "Downloaded $description successfully (${file_size} bytes)"
    
    return 0
}

# Check if a package/application is installed
is_app_installed() {
    local app_path="$1"
    [ -d "$app_path" ]
}

# Get macOS architecture in a consistent format
get_macos_arch() {
    local arch
    arch=$(uname -m)
    case "$arch" in
        "arm64") echo "arm64" ;;
        "x86_64") echo "x64" ;;
        *) echo "x64" ;;  # fallback
    esac
}

# Validate that required tools are available
require_tools() {
    local missing_tools=()
    
    for tool in "$@"; do
        if ! command_exists "$tool"; then
            missing_tools+=("$tool")
        fi
    done
    
    if [ ${#missing_tools[@]} -gt 0 ]; then
        print_message "error" "Required tools missing: ${missing_tools[*]}"
        print_message "info" "Please install missing tools and try again"
        return 1
    fi
    
    return 0
}

# Wait for an application to be installed, with timeout and progress updates
# Usage: wait_for_app_installation "/Applications/AppName.app" "AppName" [timeout_seconds]
# Returns: 0 (success) or 1 (skipped/timeout)
wait_for_app_installation() {
    local app_path="$1"
    local app_name="$2"
    local timeout="${3:-1800}"  # Default 30 minutes
    local elapsed=0
    local interval=10

    # Check if already installed
    if is_app_installed "$app_path"; then
        print_message "success" "$app_name is already installed"
        return 0
    fi

    print_message "info" "Waiting for $app_name installation to complete..."
    echo "This script will continue once $app_name is detected at: $app_path"
    echo "You can press Ctrl+C at any time to skip and continue with the rest of the setup."
    echo ""

    # Set up trap to handle Ctrl+C gracefully
    trap 'print_message "skip" "Skipping $app_name installation. You can install it manually later."; return 1' INT

    # Poll for the app installation with timeout
    while [ "$elapsed" -lt "$timeout" ]; do
        if is_app_installed "$app_path"; then
            trap - INT  # Remove trap
            print_message "success" "$app_name has been successfully installed!"
            return 0
        fi

        # Show progress every minute
        if [ $((elapsed % 60)) -eq 0 ] && [ $elapsed -gt 0 ]; then
            print_message "info" "Still waiting for $app_name installation... (${elapsed}s elapsed)"
        fi

        sleep $interval
        elapsed=$((elapsed + interval))
    done

    # Remove trap and handle timeout
    trap - INT
    print_message "warning" "Installation timeout reached ($((timeout / 60)) minutes)."
    print_message "skip" "Skipping $app_name installation. You can install it manually later."
    return 1
}

# Prompt user to press any key to continue, ensuring they see the message
# Usage: prompt_ready [custom_message]
prompt_ready() {
    local message="${1:-Press any key to continue...}"
    echo ""
    print_message "info" "$message"
    read -n 1 -s -r
    echo ""
}

# Record a script failure so the script re-runs on the next `chezmoi apply` without
# aborting this one. Pair with the "failure-stamp" template embedded in the script.
# <name>.last-failure is the retry trigger and is never removed; <name>.pending is
# listed and removed by the end-of-apply summary (darwin-99).
# Usage: record_script_failure <name>
record_script_failure() {
    local stamp_dir="$HOME/.local/state/chezmoi-scripts"
    local now
    now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    mkdir -p "$stamp_dir"
    echo "$now" > "$stamp_dir/$1.last-failure"
    echo "$now" > "$stamp_dir/$1.pending"
    print_message "warning" "Recorded failure — this script will run again on the next 'chezmoi apply'"
}

# Iterate over Claude environment directories, expanding ~ and skipping missing dirs.
# Usage: for_each_claude_env <callback_fn> [<raw_dir>...]
# The callback receives the fully-expanded directory path as $1.
for_each_claude_env() {
    local callback_fn="$1"
    shift
    local raw_dir env_dir
    for raw_dir in "$@"; do
        env_dir="${raw_dir/#\~/$HOME}"
        if [[ ! -d "$env_dir" ]]; then
            print_message "skip" "Skipping $(basename "$env_dir") — directory not found"
            continue
        fi
        "$callback_fn" "$env_dir"
    done
}

# Run the claude CLI against one Claude environment directory (as passed by for_each_claude_env).
# Usage: run_claude_in_env <env_dir> <claude args...>
# $HOME/.claude is the unnamed default: claude runs with CLAUDE_CONFIG_DIR removed (not just
# omitted — chezmoi apply inherits the shell's exported profile), because an explicit
# CLAUDE_CONFIG_DIR=$HOME/.claude puts .claude.json at $HOME/.claude/.claude.json instead of the
# $HOME/.claude.json that default sessions read. Any other directory is passed as CLAUDE_CONFIG_DIR.
run_claude_in_env() {
    local env_dir="$1"
    shift
    if [[ "$env_dir" == "$HOME/.claude" ]]; then
        env -u CLAUDE_CONFIG_DIR command claude "$@"
    else
        CLAUDE_CONFIG_DIR="$env_dir" command claude "$@"
    fi
}

# Scan a skill tree with `skillspector --no-llm --recursive`, write the full JSON report to
# disk, and print a condensed, colorized (CRITICAL in red, TTY only) summary instead of the
# raw terminal report. A flagged (CRITICAL) skill with a matching
# "$baseline_dir/<baseline_prefix->$name.yaml" baseline gets re-scanned alone with
# --baseline for its corrected post-triage severity, so an already-reviewed false positive
# doesn't show red on every run. Spinner + elapsed seconds while the scan runs (skipped off
# a terminal; a real percentage would need skillspector's noisy --verbose output).
# baseline_dir may be empty (no baseline concept for this caller) -- the recheck is then
# always skipped.
# Usage: skillspector_scan_and_summarize <label> <scan_path> <report_path> [baseline_dir] \
#            [baseline_prefix] [max_skills=32]
skillspector_scan_and_summarize() {
    local label="$1" scan_path="$2" report="$3" baseline_dir="${4:-}"
    local baseline_prefix="${5:-}" max_skills="${6:-32}"
    local RED='\033[0;31m' NC='\033[0m'

    skillspector scan "$scan_path" --recursive --no-llm --max-skills "$max_skills" \
        --format json --output "$report" >/dev/null 2>&1 &
    local pid=$! spin='-\|/' i=0
    if [ -t 1 ]; then
        while kill -0 "$pid" 2>/dev/null; do
            printf '\r%s Scanning %s... (%ds)' "${spin:i%4:1}" "$label" "$((i / 10))"
            i=$((i + 1))
            sleep 0.1
        done
        printf '\r\033[K'
    fi
    wait "$pid" || true

    [ -f "$report" ] || {
        print_message "info" "$label: no report produced."
        return
    }

    local severity recommendation summary_line
    severity="$(jq -r '.risk_severity' "$report")"
    recommendation="$(jq -r '.risk_recommendation' "$report")"
    summary_line="$label: $severity / $recommendation (full report: $report)"
    if [ -t 1 ] && [ "$severity" = "CRITICAL" ]; then
        print_message "info" "$(printf "${RED}%s${NC}" "$summary_line")"
    else
        print_message "info" "$summary_line"
    fi

    jq -r '.skills[] | select((.issues | length) > 0) |
        "\(.skill.name)\t\(.risk_assessment.severity)\t\(.risk_assessment.recommendation)\t\(.risk_assessment.score)\t\(.issues | length)\t" + ([.issues[].id] | join(", "))' \
        "$report" | while IFS=$'\t' read -r name sev rec score count ids; do
        local baseline="${baseline_dir:+$baseline_dir/${baseline_prefix:+${baseline_prefix}-}${name}.yaml}"
        if [ -n "$baseline_dir" ] && [ "$sev" = "CRITICAL" ] && [ -f "$baseline" ]; then
            local single_report
            single_report="$(dirname "$report")/$(basename "${report%.json}")-${name}-baselined.json"
            if skillspector scan "$scan_path/$name" --no-llm --format json --baseline "$baseline" --output "$single_report" >/dev/null 2>&1; then
                sev="$(jq -r '.risk_assessment.severity' "$single_report")"
                rec="$(jq -r '.risk_assessment.recommendation' "$single_report")"
                score="$(jq -r '.risk_assessment.score' "$single_report")"
                count="$(jq -r '.issues | length' "$single_report")"
                ids="$(jq -r '[.issues[].id] | join(", ")' "$single_report")"
            fi
        fi
        local line="  - $name: $sev/$rec (score $score, $count issue(s): $ids)"
        if [ -t 1 ] && [ "$sev" = "CRITICAL" ]; then
            printf "${RED}%s${NC}\n" "$line"
        else
            printf '%s\n' "$line"
        fi
    done
}
