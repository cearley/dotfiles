#!/usr/bin/env bash
# Behaviour tests for setup scripts 39 (bicep), 46 (commit signing check only), 83 (atuin) and
# 90 (hosts), and for the bootstrap hook in hooks/pre.
#
# Rendered scripts run with a scratch HOME and stub sudo/atuin/az commands.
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
    status) echo "\$ATUIN_STATUS"; exit "\$ATUIN_STATUS_RC" ;;
    login*) exit "\${ATUIN_LOGIN_RC:-0}" ;;
    key) echo "\$ATUIN_WORDS" ;;
    "key --base64") echo "\$ATUIN_BASE64" ;;
esac
STUB
chmod +x "$scratch/bin/atuin"
render "(dict \"chezmoi\" (dict \"os\" \"darwin\" \"homeDir\" \"$scratch/home\" \"sourceDir\" \"$REPO_ROOT/home\"))" \
    ".chezmoiscripts/*-83-login-atuin.sh.tmpl" >"$scratch/atuin-script"
stamp="$scratch/home/.local/state/chezmoi-scripts/atuin-83.last-failure"
run_atuin() { # <key as words> <key as base64> [<status exit code> <status output>]
    : >"$scratch/atuin.log"
    rm -f "$stamp"
    rc=0
    ATUIN_WORDS="$1" ATUIN_BASE64="$2" ATUIN_STATUS_RC="${3:-1}" \
        ATUIN_STATUS="${4:-Error: You are not logged in to a sync server}" HOME="$scratch/home" PATH="$scratch/bin:$PATH" \
        bash "$scratch/atuin-script" >/dev/null 2>&1 || rc=$?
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
check "atuin: a successful login records no failure" test ! -e "$stamp"
run_atuin other other 0 "Username: someone"
check "atuin: already logged in changes nothing" test "$log" = status
run_atuin other other 1 "Error: tcp connect error"
check "atuin: offline changes nothing" test "$log" = status
check "atuin: offline lets the apply continue and retries" test "$rc" -eq 0 -a -e "$stamp"
ATUIN_LOGIN_RC=1 run_atuin "$stored" other
check "atuin: a failed login lets the apply continue and retries" test "$rc" -eq 0 -a -e "$stamp"

# --- script 39: bicep -------------------------------------------------------------------------
bicep="$scratch/home/.azure/bin/bicep"
stamp="$scratch/home/.local/state/chezmoi-scripts/bicep-39.last-failure"
cat >"$scratch/bin/az" <<STUB
#!/bin/bash
echo "\$*" >>"$scratch/az.log"
mkdir -p "$scratch/home/.azure/bin"
[ "\$AZ_MODE" = fail ] || touch "$bicep"
[ "\$AZ_MODE" != ok ] || chmod +x "$bicep"
[ "\$AZ_MODE" != fail ]
STUB
chmod +x "$scratch/bin/az"
render_bicep() {
    PATH="$scratch/bin:$PATH" render \
        "(dict \"tags\" (list \"dev\") \"chezmoi\" (dict \"os\" \"darwin\" \"homeDir\" \"$scratch/home\" \"sourceDir\" \"$REPO_ROOT/home\"))" \
        ".chezmoiscripts/*-39-install-bicep-cli.sh.tmpl" >"$scratch/bicep-script"
}
run_bicep() { # <what az does: ok, partial (leaves a non-executable file) or fail>
    : >"$scratch/az.log"
    rm -f "$stamp"
    rc=0
    AZ_MODE="$1" HOME="$scratch/home" PATH="$scratch/bin:$PATH" bash "$scratch/bicep-script" >/dev/null 2>&1 || rc=$?
}
render_bicep
check "bicep: the trigger tracks the Azure CLI" grep -q "Azure CLI is present" "$scratch/bicep-script"
run_bicep fail
check "bicep: a failed install lets the apply continue and retries" test "$rc" -eq 0 -a -e "$stamp"
before=$(cat "$scratch/bicep-script")
render_bicep
check "bicep: a recorded failure changes the script, so it runs again" test "$(cat "$scratch/bicep-script")" != "$before"
run_bicep partial
check "bicep: a partial download counts as a failure" test "$rc" -eq 0 -a -e "$stamp"
run_bicep ok
check "bicep: a successful install records no failure" test "$rc" -eq 0 -a -x "$bicep" -a ! -e "$stamp"
run_bicep fail
check "bicep: an existing install is left alone" test "$rc" -eq 0 -a ! -s "$scratch/az.log"

# --- script 46: commit signing check ----------------------------------------------------------
# Only this function runs; the rest of the script changes keys and the GitHub account.
"$REPO_ROOT/tests/run-template" "$REPO_ROOT"/home/.chezmoiscripts/*-46-setup-ssh-github.sh.tmpl |
    sed -n '/^verify_commit_signing() {/,/^}/p' >"$scratch/signing-fn"
check "signing: the check was found in script 46" test -s "$scratch/signing-fn"
ssh-keygen -q -t ed25519 -N '' -f "$scratch/key"
run_signing() { # <git config lines>
    printf '[gpg]\n\tformat = ssh\n[user]\n\tsigningkey = %s\n%b' "$scratch/key.pub" "$1" >"$scratch/gitconfig"
    out=$(GIT_CONFIG_GLOBAL="$scratch/gitconfig" SSH_AUTH_SOCK='' bash -c \
        'set -euo pipefail; print_message() { echo "$1: $2"; }; source "$1"; verify_commit_signing' _ "$scratch/signing-fn" 2>&1)
}
run_signing '[commit]\n\tgpgsign = true\n'
check "signing: on is reported as verified" has "$out" "success: Commit signing verified"
run_signing ''
check "signing: unset warns" has "$out" "warning: The key can sign, but commit signing is off"
check "signing: unset isn't reported as verified" lacks "$out" "success"
run_signing '[commit]\n\tgpgsign = false\n'
check "signing: false warns" has "$out" "commit signing is off"

# --- hooks/pre: Homebrew bootstrap ------------------------------------------------------------
# The stub curl stands in for the download, so the real installer can't run.
hook="$scratch/hook"
mkdir -p "$hook/bin" "$hook/pre"
printf '#!/bin/sh\necho Darwin\n' >"$hook/bin/uname"
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\nprintf "%%s" "$INSTALLER"\n' >"$hook/bin/curl"
cp "$hook/bin/uname" "$hook/bin/git"
cp "$hook/bin/uname" "$hook/bin/clang"
chmod +x "$hook"/bin/*
run_brew_install() { # <what the downloaded installer does>
    rm -f "$hook/bin/brew"
    rc=0
    out=$(INSTALLER="$1" HOME="$hook" PATH="$hook/bin:/usr/bin:/bin" \
        sh "$REPO_ROOT/hooks/pre/install-package-manager.sh" 2>&1) || rc=$?
}
run_brew_install "exit 1"
check "bootstrap: a failed Homebrew install stops" test "$rc" -ne 0
check "bootstrap: a failed install isn't reported as a success" lacks "$out" successfully
run_brew_install ""
check "bootstrap: a failed download stops" test "$rc" -ne 0
run_brew_install "cp '$hook/bin/uname' '$hook/bin/brew'"
check "bootstrap: a working install succeeds" has "$rc $out" "0 Installing Homebrew"
check "bootstrap: ~/.zprofile is left to chezmoi" test ! -e "$hook/.zprofile"

cp "$REPO_ROOT/hooks/pre/bootstrap" "$hook/pre/"
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\nexit "$STEP1"\n' >"$hook/pre/install-package-manager.sh"
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\necho "step 2 PATH=$PATH"\n' >"$hook/pre/install-password-manager.sh"
chmod +x "$hook"/pre/*
out=$(STEP1=0 PATH="$hook/bin:/usr/bin:/bin" bash "$hook/pre/bootstrap" 2>&1)
check "bootstrap: Homebrew's folder is added to a short PATH" has "$out" ":/opt/homebrew/bin"
out=$(STEP1=1 PATH="$hook/bin:/usr/bin:/bin" bash "$hook/pre/bootstrap" 2>&1) || true
check "bootstrap: a failed first step skips the second" lacks "$out" "step 2"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
