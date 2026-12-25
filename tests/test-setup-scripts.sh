#!/usr/bin/env bash
# Behaviour tests for emergency-sync and setup scripts 83 (atuin) and 90 (hosts).
#
# Rendered scripts run with a scratch HOME, scratch git repos and stub sudo/atuin commands.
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

# --- emergency-sync ---------------------------------------------------------------------------
work="$scratch/work"
sync="$scratch/emergency-sync"
render "(dict \"gh_username\" \"tester\" \"emergency_sync_dirs\" (list \"$work\"))" \
    "bin/executable_emergency-sync.sh.tmpl" >"$sync"
grep -qF "REPO_DIRS=( \"$work\")" "$sync" || { echo "FAIL  scan path not overridden"; exit 1; }

export GIT_CONFIG_GLOBAL="$scratch/gitconfig" GIT_CONFIG_NOSYSTEM=1
git config --global user.name tester
git config --global user.email tester@example.com
git config --global init.defaultBranch main

new_repo() { # <name>: a pushed repo with one commit
    git init -q --bare "$scratch/remotes/$1"
    git init -q "$work/$1"
    git -C "$work/$1" remote add origin "$scratch/remotes/$1"
    echo one >"$work/$1/file"
    git -C "$work/$1" add -A
    git -C "$work/$1" commit -qm one
    git -C "$work/$1" push -qu origin main
}
remote_wip() { # <name>: the emergency branch on the remote, if any
    git -C "$scratch/remotes/$1" for-each-ref --format='%(refname:short)' 'refs/heads/tester-dev/emergency/'
}
run_sync() {
    rc=0
    out=$(HOME="$scratch/home" bash "$sync" "$@" 2>&1) || rc=$?
}

new_repo clean
new_repo dirty
echo two >"$work/dirty/new-file"
new_repo ahead
git -C "$work/ahead" commit -q --allow-empty -m "not pushed"
run_sync --dry-run
check "dry run pushes nothing" test -z "$(remote_wip dirty)$(remote_wip ahead)"
run_sync
check "success exits 0" test "$rc" -eq 0
check "clean repo is skipped" has "$out" "2 synced, 1 skipped (clean), 0 failed"
check "uncommitted file is on the remote" \
    git -C "$scratch/remotes/dirty" cat-file -e "$(remote_wip dirty):new-file"
check "unpushed commit is on the remote" \
    test "$(git -C "$scratch/remotes/ahead" rev-parse "$(remote_wip ahead)")" = "$(git -C "$work/ahead" rev-parse HEAD)"
check "says where the changes went" has "$out" "no longer in the working tree"
check "returns to the original branch" test "$(git -C "$work/dirty" branch --show-current)" = main

rm -rf "$work" "$scratch/remotes"
new_repo hooked
printf '#!/bin/sh\necho rejected by hook\nexit 1\n' >"$work/hooked/.git/hooks/pre-commit"
chmod +x "$work/hooked/.git/hooks/pre-commit"
echo two >"$work/hooked/new-file"
run_sync
check "rejected commit exits 1" test "$rc" -eq 1
check "rejected commit counts as failed" has "$out" "0 synced, 0 skipped (clean), 1 failed"
check "rejected commit shows the reason" has "$out" "rejected by hook"
check "rejected commit keeps the file" test -f "$work/hooked/new-file"
check "rejected commit leaves no branch" test "$(git -C "$work/hooked" branch --format='%(refname:short)')" = main

rm -rf "$work" "$scratch/remotes"
new_repo unreachable
rm -rf "$scratch/remotes/unreachable"
git -C "$work/unreachable" commit -q --allow-empty -m "not pushed"
run_sync
check "failed push of commits exits 1" test "$rc" -eq 1

# --- script 90: hosts -------------------------------------------------------------------------
hosts="$scratch/hosts"
# chown needs root, so the stub records it; everything else runs on scratch files.
cat >"$scratch/bin/sudo" <<STUB
#!/bin/bash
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

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
