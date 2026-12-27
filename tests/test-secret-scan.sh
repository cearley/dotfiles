#!/usr/bin/env bash
# Behaviour tests for the global secret-scan hook in home/dot_gitconfig.tmpl.
# Commits only in scratch repos, with the rendered config as the global one. Needs gitleaks.
#
# Usage: tests/test-secret-scan.sh

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
command -v gitleaks >/dev/null || {
    echo "gitleaks is required" >&2
    exit 1
}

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

mkdir "$scratch/home"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_gitconfig.tmpl" >"$scratch/gitconfig"
git config --file "$scratch/gitconfig" commit.gpgsign false
export HOME="$scratch/home" GIT_CONFIG_GLOBAL="$scratch/gitconfig" GIT_CONFIG_NOSYSTEM=1

# In two parts, so this file doesn't trip the scan itself.
secret="ghp_""x7Kq2LmZ9vRt4WbN8cYd3HsJ6fGp1QaE5uTo"

try_commit() { # <repo> <file content> [<extra git commit args>...]
    printf '%s\n' "$2" >"$scratch/$1/file"
    git -C "$scratch/$1" add file
    rc=0
    out=$(git -C "$scratch/$1" commit -m test "${@:3}" 2>&1) || rc=$?
}

git init -q "$scratch/plain"
try_commit plain "token = $secret"
check "a secret in a first commit is blocked" test "$rc" -ne 0
check "the file and rule are shown" has "$out" "github-pat"
check "the secret isn't printed" lacks "$out" "$secret"
try_commit plain "nothing secret"
check "a clean commit works" test "$rc" -eq 0
check "a clean commit prints nothing from the scan" lacks "$out" "scanned"
try_commit plain "token = $secret # gitleaks:allow"
check "an allowed line works" test "$rc" -eq 0

printf 'token = %s\n' "$secret" >"$scratch/plain/file"
rc=0
git -C "$scratch/plain" commit -qam all >/dev/null 2>&1 || rc=$?
check "commit -a is scanned" test "$rc" -ne 0
git -C "$scratch/plain" reset -q --hard
git -C "$scratch/plain" worktree add -q "$scratch/linked" 2>/dev/null
try_commit linked "token = $secret"
check "a linked worktree is scanned" test "$rc" -ne 0

git init -q "$scratch/hooked"
mkdir "$scratch/hooked/.githooks"
printf '#!/bin/sh\necho own-hook-ran\n' >"$scratch/hooked/.githooks/pre-commit"
chmod +x "$scratch/hooked/.githooks/pre-commit"
git -C "$scratch/hooked" config core.hooksPath .githooks
try_commit hooked "nothing secret"
check "a repo's own hook still runs" has "$rc $out" "own-hook-ran"
try_commit hooked "token = $secret"
check "a repo with its own hook is scanned" test "$rc" -ne 0
git -C "$scratch/hooked" config hook.secret-scan.enabled false
try_commit hooked "token = $secret"
check "one repo can turn the scan off" test "$rc" -eq 0

sed 's/gitleaks git/no-such-scanner git/' "$scratch/gitconfig" >"$scratch/no-scanner"
GIT_CONFIG_GLOBAL="$scratch/no-scanner" try_commit plain "nothing secret again"
check "a missing scanner blocks the commit" has "$rc $out" "no-such-scanner"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
