#!/usr/bin/env bash
# Behaviour tests for checks/lint-personal-details, run through .githooks and through the hook in
# the global Git config. Commits and pushes only in scratch repos, with fake `chezmoi` and `sops` commands supplying made-up settings.
#
# Usage: tests/test-personal-details.sh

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

mkdir -p "$scratch/home" "$scratch/bin" "$scratch/repo/checks"
# Rendered before the fake chezmoi is on the PATH.
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_gitconfig.tmpl" >"$scratch/gitconfig"
"$REPO_ROOT/tests/run-template" "$REPO_ROOT/home/dot_gitconfig-personal-details.tmpl" >"$scratch/home/.gitconfig-personal-details"
owner=$("$REPO_ROOT/tests/run-template" --inline '{{ .gh_username }}')
cat >"$scratch/bin/chezmoi" <<'JSON'
#!/bin/sh
echo '{"fullname":"Pat Doe","gh_username":"patdoe","gh_packages_owner":"patdoe","work_org_display_name":"Initech","azure_acr_registries":"acrone, acrtwo","azure_devops_org":"","tags":["work"]}'
JSON
chmod +x "$scratch/bin/chezmoi"
export HOME="$scratch/home" GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 PATH="$scratch/bin:$PATH"
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.com GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.com
unset ALLOW_PERSONAL_DETAILS

# In two parts, so this file doesn't trip the check itself.
email="pat@""doe-family.net"

repo="$scratch/repo"
git init -q "$repo"
cp -R "$REPO_ROOT/.githooks" "$repo/"
cp "$REPO_ROOT/checks/lint-personal-details" "$REPO_ROOT/checks/lint-hidden-unicode" "$repo/checks/"
printf '# comment\nHooli\noes.\n' >"$repo/.private-names.sops"
printf '#!/bin/sh\nexec cat "$2"\n' >"$scratch/bin/sops"
chmod +x "$scratch/bin/sops"
git -C "$repo" config core.hooksPath .githooks

try_commit() { # <file> <content>
    printf '%s\n' "$2" >"$repo/$1"
    git -C "$repo" add "$1"
    rc=0
    out=$(git -C "$repo" commit -m "${3:-test}" 2>&1) || rc=$?
}

try_commit notes.md "first
contact $email"
check "an email address is blocked" test "$rc" -ne 0
check "its file and line are shown" has "$out" "notes.md:2: email address"
check "the address isn't printed" lacks "$out" "$email"
ALLOW_PERSONAL_DETAILS=1 try_commit notes.md "contact $email"
check "the owner can allow it" test "$rc" -eq 0
try_commit notes.md "contact $email
another line"
check "a line that was already there is ignored" test "$rc" -eq 0
try_commit notes.md "removed"
check "removing an address works" test "$rc" -eq 0
try_commit notes.md "git@github.com me@example.com 1+x@users.noreply.github.com noreply@anthropic.com checkout@v4.2.1"
check "placeholder and noreply addresses work" test "$rc" -eq 0

# Split by an empty string for the same reason as the email.
for phone in "(212) 7""36-5000" "(212)7""36-5000" "212-7""36-5000" "212.7""36.5000" "212 7""36 5000" "+1 212 7""36 5000" \
    "1-212-7""36-5000" "+1212""7365000" "+44 20 ""7946 0958" "+4420""79460958" "+49 (30) ""901820"; do
    try_commit notes.md "call $phone."
    check "a phone number is blocked: $phone" has "$rc $out" "1 notes.md:1: phone number"
done
check "the phone number isn't printed" lacks "$out" "$phone"
for address in "42 ""Elm Street" "1600 ""Pennsylvania Ave NW" "7 N. ""Oak Hill Rd." "221B ""Baker St" "350 ""5th Avenue" "P.O. ""Box 12" "po ""box 12"; do
    try_commit notes.md "at $address, Springfield"
    check "a street address is blocked: $address" has "$rc $out" "1 notes.md:1: street address"
done
check "the street address isn't printed" lacks "$out" "$address"
try_commit notes.md "message test" "Ask at 42 ""Elm Street"
check "a commit message is checked for addresses" has "$rc $out" "1 commit message:1: street address"
for text in "202-555-0143 (202) 555-0100 +1 202 555 0199 +12025550143" "6746771292 1767225600 1767225600123" \
    "2026-12-31 23:38:51 +0000 2026-12-31T23:38:51-05:00" "+2026-12-31 10:20" "127.0.0.1:8080 192.168.100.2000 v212.736.5000.1" \
    "sha 2127365000abcdef 0dd0c0de-0000-4000-8000-000000000000" "1 for s in st" "2 steps in the way" "3 Google Drive files" \
    "Step 2 Open the Street View" "minimumReleaseAge = 604800"; do
    try_commit notes.md "$text"
    check "ordinary text works: $text" test "$rc" -eq 0
done

try_commit notes.md "we work at INITECH"
check "a private setting is blocked in any case" has "$rc $out" "1 notes.md:1: work_org_display_name"
try_commit notes.md "push to acrtwo.azurecr.io"
check "each comma-separated value counts" has "$out" "notes.md:1: azure_acr_registries"
try_commit notes.md "github.com/patdoe"
check "a value that is also public works" test "$rc" -eq 0
try_commit initech.md "nothing"
check "a file name is checked" has "$rc $out" "1 initech.md:0: work_org_display_name"
git -C "$repo" rm -qf initech.md

try_commit notes.md "a hooli-portal"
check "a listed name is blocked" has "$rc $out" "1 notes.md:1: private name"
try_commit notes.md "it does. follows."
check "a listed name inside a word works" test "$rc" -eq 0
try_commit notes.md "message test" "Fix it for Hooli"
check "a commit message is checked" has "$rc $out" "1 commit message:1: private name"

# Risky files. Each is unstaged again after a blocked commit.
try_file() { # <path> [<size in bytes>]
    mkdir -p "$(dirname "$repo/$1")"
    head -c "${2:-10}" /dev/zero >"$repo/$1"
    git -C "$repo" add -f "$1"
    rc=0
    out=$(git -C "$repo" commit -m test 2>&1) || rc=$?
    [[ "$rc" -eq 0 ]] || git -C "$repo" rm -qf --cached "$1"
}
uuid=0dd0c0de-0000-4000-8000-0000000000f1
for file in "my data.kdbx" sub/A.PEM a.p12 a.key a.sqlite a.sqlite3 a.db .env .env.local private_dot_env \
    notes.sync-conflict-20260101-000000-ABC.md "$uuid.json" "private_$uuid.json"; do
    try_file "$file"
    check "risky file is blocked: $file" has "$rc $out" "1 $file: risky file type"
done
for file in .env.example .env.local.example sub/.env.sops a.key.sops tests/fixtures/a.db "$uuid.json.tmpl" keyboard.md .envrc; do
    try_file "$file"
    check "ordinary file works: $file" test "$rc" -eq 0
done
try_file big.bin 500001
check "a new file over 500 KB is blocked" has "$rc $out" "1 big.bin: new file over 500 KB"
try_file big.bin 500000
check "a new file of 500 KB works" test "$rc" -eq 0
try_file big.bin 500001
check "a file that was already there may grow" test "$rc" -eq 0
ALLOW_PERSONAL_DETAILS=1 try_file a.db
check "the owner can allow a risky file" test "$rc" -eq 0
git -C "$repo" rm -q a.db
try_commit notes.md "removed a.db"
check "deleting a risky file works" test "$rc" -eq 0

printf 'new\n' >"$repo/new.md"
git -C "$repo" add new.md
rc=0
out=$(cd "$repo" && PATH="$scratch/bin:/usr/bin:/bin" checks/lint-personal-details 2>&1) || rc=$?
check "the system's own Python can run it" test "$rc $out" = "0 "

mv "$repo/.private-names.sops" "$scratch/names"
try_commit notes.md "no list"
check "a missing list blocks the commit" has "$rc $out" "can't read .private-names.sops"
mv "$scratch/names" "$repo/.private-names.sops"

# The global hook: every repo with a remote under the owner's GitHub account, and no others.
git config --file "$scratch/gitconfig" commit.gpgsign false
git config --file "$scratch/gitconfig" hook.secret-scan.enabled false
printf '#!/bin/sh\necho Hooli\n' >"$scratch/bin/sops"
dotfiles_repo="$repo"
use_repo() { # <name> <remote url>
    repo="$scratch/$1"
    git init -q "$repo"
    git -C "$repo" remote add origin "$2"
}
export GIT_CONFIG_GLOBAL="$scratch/gitconfig"
for url in "https://github.com/$owner/thing.git" "git@github.com:$owner/thing.git"; do
    use_repo "own-${url%%[:@]*}" "$url"
    try_commit notes.md "a hooli-portal"
    check "global: a listed name is blocked (${url%%[:@]*})" has "$rc $out" "1 notes.md:1: private name"
    try_commit notes.md "nothing" "Fix it for Hooli"
    check "global: a commit message is checked (${url%%[:@]*})" has "$rc $out" "1 commit message:1: private name"
    try_commit notes.md "nothing private"
    check "global: a clean commit works (${url%%[:@]*})" test "$rc" -eq 0
    try_file a.kdbx
    check "global: a risky file is blocked (${url%%[:@]*})" has "$rc $out" "1 a.kdbx: risky file type"
done
git -C "$repo" config hook.personal-details.enabled false
try_commit notes.md "a hooli-portal"
check "global: one repo can turn it off" test "$rc" -eq 0
use_repo work "https://github.com/hooli/portal.git"
try_commit notes.md "a hooli-portal"
check "global: a repo under another account isn't checked" test "$rc" -eq 0
# Pushing. The remote is under the owner's account by name, and a scratch folder in practice.
git config --file "$scratch/gitconfig" "url.$scratch/remotes/.insteadOf" "https://github.com/$owner/"
git config --file "$scratch/gitconfig" init.defaultBranch main
new_remote() { # <name>
    git init -q --bare "$scratch/remotes/$1.git"
    use_repo "push-$1" "https://github.com/$owner/$1.git"
}
add_commit() { # <file> <content> [<message>], without the commit checks
    printf '%s\n' "$2" >"$repo/$1"
    git -C "$repo" add -f "$1"
    git -C "$repo" commit -q --no-verify -m "${3:-test}"
}
try_push() { # <git push argument...>
    rc=0
    out=$(git -C "$repo" push "$@" 2>&1) || rc=$?
}
# Undo the last commit, so the next test starts from what the remote has.
undo() { git -C "$repo" reset -q --hard origin/main; }

new_remote clean
add_commit notes.md "first"
try_push origin main
check "push: the first push to an empty remote works" test "$rc" -eq 0
add_commit notes.md "second"
try_push origin main
check "push: a clean commit works" test "$rc" -eq 0
try_push origin main
check "push: having nothing to push works" test "$rc" -eq 0
try_push --dry-run origin "main@{0 seconds ago}:refs/heads/spaces"
check "push: a source with spaces in it works" test "$rc" -eq 0

add_commit notes.md "a hooli-portal"
sha=$(git -C "$repo" rev-parse --short HEAD)
add_commit notes.md "removed again"
try_push origin main
check "push: a name in an earlier outgoing commit is blocked" has "$rc $out" "1 $sha:notes.md:1: private name"
check "push: the name isn't printed" lacks "$out" "hooli"
check "push: nothing reached the remote" test "$(git -C "$scratch/remotes/clean.git" rev-parse main)" = "$(git -C "$repo" rev-parse origin/main)"
export ALLOW_PERSONAL_DETAILS=1
try_push --dry-run origin main
unset ALLOW_PERSONAL_DETAILS
check "push: the owner can allow a detail" test "$rc" -eq 0
undo
add_commit notes.md "nothing" "Fix it for Hooli"
try_push origin main
check "push: a commit message is checked" has "$rc $out" "message:1: private name"
undo
add_commit notes.md "nothing" "#1 for Hooli"
try_push origin main
check "push: a message line starting with # is checked" has "$rc $out" "message:1: private name"
undo
GIT_AUTHOR_EMAIL="$email" add_commit notes.md "nothing"
try_push origin main
check "push: the author's address is checked" has "$rc $out" "author:0: email address"
check "push: the author's address isn't printed" lacks "$out" "$email"
undo
GIT_COMMITTER_NAME="Hooli Bot" add_commit notes.md "nothing"
try_push origin main
check "push: the committer's name is checked" has "$rc $out" "committer:0: private name"
undo
add_commit a.kdbx "x"
git -C "$repo" rm -q a.kdbx
git -C "$repo" commit -q --no-verify -m "remove it"
try_push origin main
check "push: a risky file that was removed again is blocked" has "$rc $out" "1 a.kdbx: risky file type"
undo
git -C "$repo" checkout -q -b side
add_commit side.md "side"
git -C "$repo" checkout -q main
add_commit main.md "main"
git -C "$repo" merge -q --no-commit side >/dev/null 2>&1
add_commit notes.md "a hooli-portal" "merge"
try_push origin main
check "push: a change made in a merge commit is checked" has "$rc $out" "notes.md:1: private name"
undo
try_push origin side:hooli-work
check "push: a branch name is checked" has "$rc $out" "branch or tag name:0: private name"
git -C "$repo" tag -a v1 -m "For Hooli" origin/main
try_push origin v1
check "push: a tag's message is checked" has "$rc $out" "tag:6: private name"
git -C "$repo" tag -f -a v1 -m "Release" origin/main >/dev/null
try_push origin v1
check "push: a clean tag works" test "$rc" -eq 0
try_push origin :v1
check "push: deleting a tag works" test "$rc" -eq 0

# Old history: commits that share no first commit with the remote's default branch.
git -C "$repo" checkout -q --orphan old
add_commit old.md "old"
git -C "$repo" checkout -q main
refused="its history isn't part of the remote's default branch"
export ALLOW_PERSONAL_DETAILS=1
try_push origin old
check "push: unrelated history is refused, even if details are allowed" has "$rc $out" "1 refs/heads/old: $refused"
unset ALLOW_PERSONAL_DETAILS
git -C "$repo" tag v0 old
try_push origin v0
check "push: a tag on unrelated history is refused" has "$rc $out" "1 refs/tags/v0: $refused"
git -C "$repo" merge -q --no-edit --no-verify --allow-unrelated-histories old
try_push origin main
check "push: a merge of unrelated history is refused" has "$rc $out" "1 refs/heads/main: $refused"
undo
git -C "$repo" tag blob "$(git -C "$repo" rev-parse old:old.md)"
try_push origin blob
check "push: a tag on a file is refused" has "$rc $out" "1 refs/tags/blob: it isn't a commit"
git -C "$repo" update-ref refs/old-history/main main
try_push origin refs/old-history/main
check "push: an archived ref is refused" has "$rc $out" "1 refs/old-history/main: archived history"
try_push origin refs/old-history/main:refs/heads/new
check "push: an archived ref under a new name is refused" has "$rc $out" "1 refs/old-history/main: archived history"
try_push --mirror origin
check "push: a mirror push with an archived ref is refused" has "$out" "refs/old-history/main: archived history"

# A clone from before the remote was replaced, whose origin/main is still the old history.
git -C "$repo" push -q --no-verify "$scratch/remotes/clean.git" old:refs/heads/main --force
use_repo stale "https://github.com/$owner/clean.git"
git -C "$repo" fetch -q
git -C "$repo" checkout -q main
git -C "$scratch/push-clean" push -q --no-verify --force origin main
add_commit notes.md "nothing private"
try_push --force origin main
check "push: a clone that hasn't seen the remote's history is refused" has "$rc $out" "1 personal details: fetch first"
git -C "$repo" fetch -q
try_push --force origin main
check "push: old history is refused after a fetch" has "$rc $out" "1 refs/heads/main: $refused"
git -C "$repo" config hook.personal-details.enabled false
try_push --dry-run --force origin main
check "push: one repo can turn it off" test "$rc" -eq 0

mv "$scratch/remotes/clean.git" "$scratch/remotes/gone.git"
rc=0
out=$(cd "$scratch/push-clean" && echo "refs/heads/main $(git rev-parse main) refs/heads/main 0" |
    "$REPO_ROOT/checks/lint-personal-details" origin "$scratch/remotes/clean.git" 2>&1) || rc=$?
check "push: an unreachable remote blocks the push" has "$out exit $rc" "can't read the remote or the changes exit 1"
export GIT_CONFIG_GLOBAL=/dev/null
repo="$dotfiles_repo"

printf '#!/bin/sh\nexit 1\n' >"$scratch/bin/chezmoi"
try_commit notes.md "nothing private"
check "unreadable settings block the commit" has "$rc $out" "can't read chezmoi's settings"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
