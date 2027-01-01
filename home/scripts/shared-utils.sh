#!/bin/bash
# Shared utility functions for chezmoi scripts
# Source this file in your scripts with: source "{{ .chezmoi.sourceDir -}}/scripts/shared-utils.sh"

# uv, claude and codex install here. On a new Mac's first apply the folder isn't on PATH yet, so
# later scripts couldn't find them. Last, so it doesn't change which copy of a tool is used.
export PATH="$PATH:$HOME/.local/bin"

# Print messages with consistent formatting and optional emoji support
# Messages are sent to stderr by default to avoid interfering with function return values
print_message() {
    local level="$1" message="$2" emoji label
    case "$level" in
        info) emoji="🔵 " label="[INFO] " ;;
        success) emoji="✅ " label="[SUCCESS] " ;;
        warning) emoji="⚠️  " label="[WARNING] " ;;
        error) emoji="❌ " label="[ERROR] " ;;
        skip) emoji="⏭️ " label="[SKIP] " ;;
        tip) emoji="💡 " label="[TIP] " ;;
        *) return ;;
    esac

    # Check if UTF-8 is supported for emoji rendering
    if [ "${LANG}" != "${LANG%UTF-8*}" ]; then
        echo "${emoji}${message}" >&2
    else
        echo "${label}${message}" >&2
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
    file_size=$(wc -c <"$output_path" | tr -d ' ')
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
        *) echo "x64" ;; # fallback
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
    local timeout="${3:-1800}" # Default 30 minutes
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
            trap - INT # Remove trap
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
# listed and removed by the end-of-apply summary (report-script-failures). Only .pending holds the
# detail, e.g. which items failed.
# Usage: record_script_failure <name> [<detail>]
record_script_failure() {
    local stamp_dir="$HOME/.local/state/chezmoi-scripts"
    local now
    now=$(date -u +%Y-%m-%dT%H:%M:%SZ)
    mkdir -p "$stamp_dir"
    echo "$now" >"$stamp_dir/$1.last-failure"
    echo "$now${2:+ ($2)}" >"$stamp_dir/$1.pending"
    print_message "warning" "Recorded failure — this script will run again on the next 'chezmoi apply'"
}

# From here on, a failure that ends the script is recorded (see record_script_failure) and the script
# exits 0, so the apply continues. Ctrl-C and a terminate signal still stop the apply.
# macOS's Bash 3.2 tells the trap 0 after an unset variable (ShellCheck finds those, SC2154) and after
# a `source` of a file that is missing or has a syntax error (so test that the file exists first).
# Usage: retry_on_failure <name>   (the name of the script's "failure-stamp")
retry_on_failure() {
    _retry_name="$1"
    _failed_items=""
    # Without these two, the exit trap can get 0 for a signal.
    trap 'exit 130' INT
    trap 'exit 143' TERM
    trap '_finish_script $?' EXIT
}

_finish_script() {
    case "$1" in 130 | 143) exit "$1" ;; esac
    if [ "$1" -ne 0 ] || [ -n "$_failed_items" ]; then
        record_script_failure "$_retry_name" "$_failed_items"
        exit 0
    fi
}

# Run one item of a list. If it fails, warn, remember it for retry_on_failure and carry on.
# Usage: try <command...>
try() {
    local rc=0
    "$@" || rc=$?
    case "$rc" in
        0) return 0 ;;
        130 | 143) exit "$rc" ;; # the command was stopped by a signal
    esac
    print_message "warning" "Failed: $*"
    _failed_items="${_failed_items:+$_failed_items; }$*"
}

# Record a non-fatal warning for the end-of-apply summary (report-script-failures), without marking
# the script for retry (unlike record_script_failure's .pending stamp). Only the message is shown;
# the name just keeps scripts from overwriting each other's warning.
# Usage: record_script_warning <name> <message>
record_script_warning() {
    local stamp_dir="$HOME/.local/state/chezmoi-scripts"
    mkdir -p "$stamp_dir"
    echo "$2" >"$stamp_dir/$1.warning"
}

# On an Intel Mac, list a Brewfile's missing formulae and make every later `brew bundle` in the
# calling script ignore its formulae. Homebrew stopped building Intel bottles in September 2026,
# so installing or upgrading one can mean compiling it for hours. Does nothing on Apple silicon.
# shortcut: a cask that depends on a formula can still compile it; skip that cask if it happens.
# Usage: skip_formulae_on_intel <brewfile> <warning name>
skip_formulae_on_intel() {
    [ "$(get_macos_arch)" = "x64" ] || return 0
    local missing
    missing=$(brew bundle check --no-upgrade --verbose --file="$1" 2>&1 | # the list goes to stderr
        sed -n 's/^→ Formula \([^ ]*\) .*/\1/p' | tr '\n' ' ') || true
    HOMEBREW_BUNDLE_BREW_SKIP=$(sed -n 's/^brew "\([^"]*\)".*/\1/p' "$1")
    export HOMEBREW_BUNDLE_BREW_SKIP

    print_message "skip" "Intel Mac: not installing or updating Homebrew formulae, to avoid compiling them"
    if [ -n "$missing" ]; then
        record_script_warning "$2" "Homebrew formulae not installed on this Intel Mac: ${missing% }. To install one anyway, run 'brew install <name>' (it may compile for hours)."
    fi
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
