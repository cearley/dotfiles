#!/usr/bin/env bash
# Behaviour tests for setup scripts 83 (atuin) and 90 (hosts).
#
# Rendered scripts run with a scratch HOME and stub sudo/atuin commands.
# Template data that names real paths is overridden, so nothing outside the scratch dir changes.
#
# Usage: tests/test-setup-scripts.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

pass=0
fail=0
check() { # <name> <command...>
    if "${@:2}"; then
        pass=$((pass + 1))
        echo "PASS  $1"
    else
        fail=$((fail + 1))
        echo "FAIL  $1"
    fi
}
has() { grep -qF -- "$2" <<<"$1"; }
lacks() { ! has "$1" "$2"; }

render() { # <template data overrides> <file under home/, may be a glob>
    # shellcheck disable=SC2086
    "$REPO_ROOT/tests/run-template" --inline "{{ with merge $1 . }}$(cat "$REPO_ROOT"/home/$2){{ end }}"
}

mkdir -p "$scratch/home" "$scratch/bin"

# --- script 90: hosts -------------------------------------------------------------------------
hosts="$scratch/hosts"
# chown needs root, so the stub records it; everything else runs on scratch files.
cat >"$scratch/bin/sudo" <<STUB
#!/bin/bash
if [ -n "\${SUDO_REFUSE:-}" ] && [ "\$1" = "\$SUDO_REFUSE" ]; then exit 1; fi
case "\$1" in
    chown) echo "\$2" >"$scratch/chown.log" ;;
    *) exec "\$@" ;;
esac
STUB
chmod +x "$scratch/bin/sudo"

run_hosts() {
    render "(dict \"chezmoi\" (dict \"os\" \"darwin\" \"homeDir\" \"$scratch/home\" \"sourceDir\" \"$REPO_ROOT/home\"))" \
        ".chezmoiscripts/*-90-update-hosts.sh.tmpl" |
        sed "s|\"/etc/hosts|\"$scratch/hosts|" >"$scratch/hosts-script"
    if grep -v '^#' "$scratch/hosts-script" | grep -q '"/etc/hosts'; then
        echo "FAIL  hosts path not overridden"
        exit 1
    fi
    PATH="$scratch/bin:$PATH" bash "$scratch/hosts-script" >/dev/null 2>&1
}

printf '127.0.0.1 localhost\n\n\n\n# chezmoi-managed entries - do not edit manually\n10.0.0.9 old # chezmoi-managed\n' >"$hosts"
echo '{"hosts":[{"address":"10.0.0.1","name":"router.test"}]}' >"$scratch/home/.hosts-data.json"
run_hosts
once=$(cat "$hosts")
run_hosts
check "hosts: content is right" test "$once" = "127.0.0.1 localhost

# chezmoi-managed entries - do not edit manually
10.0.0.1 router.test # chezmoi-managed"
check "hosts: second run changes nothing" test "$(cat "$hosts")" = "$once"
check "hosts: mode is 0644" test -n "$(find "$hosts" -perm 644)"
check "hosts: owner is set to root" test "$(cat "$scratch/chown.log")" = root:wheel
refused=0
SUDO_REFUSE="cat" run_hosts || refused=$?
check "hosts: a refused sudo stops the script" test "$refused" -ne 0
check "hosts: a refused sudo changes nothing" test "$(cat "$hosts")" = "$once"
rm "$scratch/home/.hosts-data.json"
run_hosts
check "hosts: entries are removed with the data file" test "$(cat "$hosts")" = "127.0.0.1 localhost"

# --- script 83: atuin -------------------------------------------------------------------------
cat >"$scratch/bin/atuin" <<STUB
#!/bin/bash
echo "\$*" >>"$scratch/atuin.log"
case "\$*" in
    key) echo "\$ATUIN_WORDS" ;;
    "key --base64") echo "\$ATUIN_BASE64" ;;
esac
STUB
chmod +x "$scratch/bin/atuin"
render "(dict \"chezmoi\" (dict \"os\" \"darwin\" \"homeDir\" \"$scratch/home\" \"sourceDir\" \"$REPO_ROOT/home\"))" \
    ".chezmoiscripts/*-83-login-atuin.sh.tmpl" >"$scratch/atuin-script"
run_atuin() { # <key as words> <key as base64>
    : >"$scratch/atuin.log"
    ATUIN_WORDS="$1" ATUIN_BASE64="$2" HOME="$scratch/home" PATH="$scratch/bin:$PATH" \
        bash "$scratch/atuin-script" >/dev/null 2>&1
    log=$(cat "$scratch/atuin.log")
}
stored="mock:atuin:key"
run_atuin "$stored" other
check "atuin: matching words skip the purge" lacks "$log" "store purge"
check "atuin: still logs in" has "$log" "login -u"
run_atuin other "$stored"
check "atuin: matching base64 skips the purge" lacks "$log" "store purge"
run_atuin other other
check "atuin: a different key is re-keyed" has "$log" "store rekey $stored"
run_atuin "" ""
check "atuin: no current key skips the purge" lacks "$log" "store purge"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
