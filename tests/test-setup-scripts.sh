#!/usr/bin/env bash
# Behaviour tests for these setup scripts, and for the bootstrap hook in hooks/pre:
# install-packages and brew-bundle-install (Homebrew on Intel Macs), install-bicep-cli,
# setup-age-key and setup-github-auth (which tags need what), setup-ssh-github (commit signing
# check only), login-atuin, update-hosts, install-sdks, setup-remote-login, and the waiting period
# for new releases (install-bun-packages, install-tools, ~/.npmrc and ~/.bunfig.toml).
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

# --- update-hosts -----------------------------------------------------------------------------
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
        ".chezmoiscripts/*-update-hosts.sh.tmpl" |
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

# --- login-atuin ------------------------------------------------------------------------------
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
    ".chezmoiscripts/*-login-atuin.sh.tmpl" >"$scratch/atuin-script"
stamp="$scratch/home/.local/state/chezmoi-scripts/atuin.last-failure"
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

# --- install-bicep-cli ------------------------------------------------------------------------
bicep="$scratch/home/.azure/bin/bicep"
stamp="$scratch/home/.local/state/chezmoi-scripts/bicep.last-failure"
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
        ".chezmoiscripts/*-install-bicep-cli.sh.tmpl" >"$scratch/bicep-script"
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

# --- setup-ssh-github: commit signing check ---------------------------------------------------
# Only this function runs; the rest of the script changes keys and the GitHub account.
"$REPO_ROOT/tests/run-template" "$REPO_ROOT"/home/.chezmoiscripts/*-setup-ssh-github.sh.tmpl |
    sed -n '/^verify_commit_signing() {/,/^}/p' >"$scratch/signing-fn"
check "signing: the check was found in setup-ssh-github" test -s "$scratch/signing-fn"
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

# --- first apply on a new Mac: install-sdks, setup-github-auth, setup-remote-login,
# shared-utils and the config template
new_mac="$scratch/new-mac"
stamps="$new_mac/.local/state/chezmoi-scripts"
mkdir -p "$new_mac/bin" "$new_mac/.local/bin"
data="(dict \"tags\" (list \"dev\") \"chezmoi\" (dict \"os\" \"darwin\" \"homeDir\" \"$new_mac\" \"sourceDir\" \"$REPO_ROOT/home\"))"
printf '#!/bin/sh\n' >"$new_mac/.local/bin/only-in-local-bin"
printf '#!/bin/sh\necho "Test MacBook Pro"\n' >"$new_mac/bin/scutil"
# shellcheck disable=SC2016 # the stubs expand these
printf '#!/bin/sh\ncat >/dev/null\nexit "$DOCKER_RC"\n' >"$new_mac/bin/docker"
# shellcheck disable=SC2016
printf '#!/bin/sh\nexit "$SUDO_RC"\n' >"$new_mac/bin/sudo"
cp "$new_mac/.local/bin/only-in-local-bin" "$new_mac/bin/systemsetup"
chmod +x "$new_mac"/bin/* "$new_mac"/.local/bin/*
on_new_mac() { # <command...>
    rc=0
    out=$(HOME="$new_mac" PATH="$new_mac/bin:/usr/bin:/bin" "$@" 2>&1) || rc=$?
}
# shellcheck disable=SC2016
on_new_mac bash -c 'source "$1"; require_tools only-in-local-bin' _ "$REPO_ROOT/home/scripts/shared-utils.sh"
check "new Mac: tools in ~/.local/bin are found" test "$rc" -eq 0

render "$data" ".chezmoiscripts/*-install-sdks.sh.tmpl" >"$scratch/sdk-script"
on_new_mac bash "$scratch/sdk-script"
check "new Mac: install-sdks fails without SDKMAN" test "$rc" -ne 0
mkdir -p "$new_mac/.sdkman/bin"
# shellcheck disable=SC2016
echo 'sdk() { echo "sdk $*"; }' >"$new_mac/.sdkman/bin/sdkman-init.sh"
on_new_mac bash "$scratch/sdk-script"
check "new Mac: install-sdks finds SDKMAN installed after rendering" has "$rc $out" "sdk install"

# Only the GHCR function of setup-github-auth runs; the rest writes to the Keychain.
render "$data" ".chezmoiscripts/*-setup-github-auth.sh.tmpl" |
    sed -n '/^setup_ghcr_login() {/,/^}/p' >"$scratch/ghcr-fn"
run_ghcr() {
    rm -rf "$stamps"
    # shellcheck disable=SC2016
    DOCKER_RC="$1" on_new_mac bash -c 'set -euo pipefail; GH_PAT=x GITHUB_USERNAME=y
        source "$1"; source "$2"; setup_ghcr_login; echo continued' _ "$REPO_ROOT/home/scripts/shared-utils.sh" "$scratch/ghcr-fn"
}
run_ghcr 1
check "new Mac: a failed Docker login continues" has "$out" continued
check "new Mac: a failed Docker login is retried" test -e "$stamps/github-auth.last-failure"
run_ghcr 0
check "new Mac: a working Docker login records no failure" test "$rc" -eq 0 -a ! -e "$stamps"

# --- a Mac without the dev tag must not need tools that only dev installs ---
personal="${data/(list \"dev\")/(list \"personal\")}"
check "no dev tag: setup-age-key is empty, so chezmoi skips it" test -z "$(render "$personal" ".chezmoiscripts/*-setup-age-key.sh.tmpl")"
check "dev tag: setup-age-key installs the key" has "$(render "$data" ".chezmoiscripts/*-setup-age-key.sh.tmpl")" "AGE_KEY_EOF"
auth=$(render "$personal" ".chezmoiscripts/*-setup-github-auth.sh.tmpl")
check "no dev tag: setup-github-auth doesn't need Docker" lacks "$auth" docker
check "no dev tag: setup-github-auth still sets up the GitHub CLI" has "$auth" "gh auth setup-git"
check "dev tag: setup-github-auth needs Docker" has "$(render "$data" ".chezmoiscripts/*-setup-github-auth.sh.tmpl")" "require_tools git gh docker"
check "gh is a core package" test "$(yq '.packages.darwin.core.brews | contains(["gh"])' "$REPO_ROOT/home/.chezmoidata/packages.yaml")" = true

PATH="$new_mac/bin:$PATH" render "$data" ".chezmoiscripts/*-setup-remote-login.sh.tmpl" >"$scratch/ssh-script"
SUDO_RC=1 on_new_mac bash "$scratch/ssh-script"
check "new Mac: a refused Remote Login continues and is retried" test "$rc" -eq 0 -a -e "$stamps/remote-login.last-failure"
rm -rf "$stamps"
SUDO_RC=0 on_new_mac bash "$scratch/ssh-script"
check "new Mac: enabling Remote Login records no failure" has "$rc $out" "Remote Login enabled"

# --- install-packages and brew-bundle-install: Homebrew formulae on Intel Macs ---
# The stub brew has nothing installed, honours the skip variable, and logs what it would install.
intel="$scratch/intel"
mkdir -p "$intel/bin" "$intel/tmp"
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\necho "$TEST_ARCH"\n' >"$intel/bin/uname"
printf '#!/bin/sh\n' >"$intel/bin/scutil"
cat >"$intel/bin/brew" <<STUB
#!/bin/bash
[ "\$1" = bundle ] || exit 0
action="\$2"
for arg in "\$@"; do
    case "\$arg" in --file=*) file="\${arg#--file=}" ;; esac
done
rc=0
while read -r type name; do
    name="\${name#\\"}" name="\${name%%\\"*}"
    case "\$type" in brew) label=Formula ;; cask) label=Cask ;; *) continue ;; esac
    if [ "\$type" = brew ] && [[ " \$(echo \$HOMEBREW_BUNDLE_BREW_SKIP) " == *" \$name "* ]]; then continue; fi
    if [ "\$action" = install ]; then echo "\$type \$name" >>"$intel/installed"; continue; fi
    grep -qxF "\$type \$name" "$intel/installed" && continue
    echo "→ \$label \$name needs to be installed." >&2
    rc=1
done < <(cat "\$file")
exit "\$rc"
STUB
chmod +x "$intel"/bin/*
printf 'brew "own-formula"\nbrew "own/tap/other", trusted: true\ncask "own-cask"\n' >"$intel/Brewfile"
intel_data="(dict \"chezmoi\" (dict \"os\" \"darwin\" \"sourceDir\" \"$REPO_ROOT/home\") "'"tag_choices" (list "unused") "packages" (dict "darwin" (dict "core" (dict "brews" (list "some-formula" "some/tap/other") "casks" (list "some-cask")))))'
render "$intel_data" ".chezmoiscripts/*-install-packages.sh.tmpl" >"$intel/install-packages"
render "$intel_data" ".chezmoiscripts/*-brew-bundle-install.sh.tmpl" |
    sed "s|^brewfile=.*|brewfile=\"$intel/Brewfile\"|" >"$intel/brew-bundle-install"
run_brew_script() { # <script> <arch> <stamp name>
    : >"$intel/installed"
    rm -rf "$intel/.local"
    rc=0
    # brew-bundle-install asks first and needs a terminal, so the test answers yes and drops the terminal check.
    sed 's/\[ -t 0 \]/true/' "$intel/$1" >"$intel/script"
    # shellcheck disable=SC2016 # the inner bash expands it
    out=$(TEST_ARCH="$2" HOME="$intel" TMPDIR="$intel/tmp" PATH="$intel/bin:$PATH" bash -c \
        'unset HOMEBREW_BUNDLE_BREW_SKIP; read() { if [ "$1" = -p ]; then REPLY=y; else builtin read "$@"; fi; }; source "$1"' \
        _ "$intel/script" 2>&1) || rc=$?
    installed=$(sort -u "$intel/installed" | tr '\n' ',')
    warning=$(cat "$intel/.local/state/chezmoi-scripts/$3.warning" 2>/dev/null) || true
}
while read -r script name stamp_name; do
    run_brew_script "$script" x86_64 "$stamp_name"
    check "Intel: $script installs casks but no formulae" test "$rc $installed" = "0 cask $name-cask,"
    check "Intel: $script lists the missing formulae" has "$warning" "this Intel Mac: $name-formula $name/tap/other."
    check "Intel: $script doesn't count them as missing or failed" test -z "$(grep 'still missing' <<<"$out")" -a ! -e "$intel/.local/state/chezmoi-scripts/$stamp_name.pending"
    run_brew_script "$script" arm64 "$stamp_name"
    check "Apple silicon: $script installs formulae" test "$rc $installed" = "0 brew $name-formula,brew $name/tap/other,cask $name-cask,"
    check "Apple silicon: $script lists nothing" test -z "$warning"
done <<<$'install-packages some homebrew-packages\nbrew-bundle-install own machine-brewfile'

# omlx's custom kernel needs the full Xcode app.
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\necho "$TEST_XCODE"\n' >"$intel/bin/xcode-select"
chmod +x "$intel/bin/xcode-select"
render "${intel_data/some\/tap\/other/jundot/omlx/omlx}" ".chezmoiscripts/*-install-packages.sh.tmpl" >"$intel/install-omlx"
TEST_XCODE=/Library/Developer/CommandLineTools run_brew_script install-omlx arm64 homebrew-packages
check "omlx: without Xcode, only omlx is skipped" test "$rc $installed" = "0 brew some-formula,cask some-cask,"
check "omlx: without Xcode, a tip says how to get it" has "$out" "omlx needs the full Xcode app"
check "omlx: without Xcode, nothing counts as missing or failed" test -z "$(grep 'still missing' <<<"$out")" -a ! -e "$intel/.local/state/chezmoi-scripts/homebrew-packages.pending"
TEST_XCODE=/Applications/Xcode.app/Contents/Developer run_brew_script install-omlx arm64 homebrew-packages
check "omlx: with Xcode, it is installed" test "$installed" = "brew jundot/omlx/omlx,brew some-formula,cask some-cask,"
check "omlx: with Xcode, there is no tip" lacks "$out" "full Xcode app"
TEST_XCODE="" run_brew_script install-omlx x86_64 homebrew-packages
check "omlx: on an Intel Mac, there is no Xcode tip" lacks "$out" "full Xcode app"

# --- waiting period for new releases ----------------------------------------------------------
wait_data="(dict \"chezmoi\" (dict \"os\" \"darwin\" \"sourceDir\" \"$REPO_ROOT/home\") "'"tag_choices" (list "unused") "packages" (dict "darwin" (dict "core" (dict "bun" (list "--ignore-scripts pkg") "uv" (list "tool")))))'
mkdir -p "$scratch/wait"
# shellcheck disable=SC2016 # the stub expands it
printf '#!/bin/sh\necho "$(basename "$0") $* [$UV_EXCLUDE_NEWER]"\n' >"$scratch/wait/bun"
cp "$scratch/wait/bun" "$scratch/wait/uv"
chmod +x "$scratch/wait/bun" "$scratch/wait/uv"
run_wait_script() { # <script>
    render "$wait_data" ".chezmoiscripts/*-$1.sh.tmpl" >"$scratch/wait/script"
    out=$(env -u UV_EXCLUDE_NEWER HOME="$scratch/home" PATH="$scratch/wait:$PATH" /bin/bash "$scratch/wait/script" 2>&1) || true
}
run_wait_script install-bun-packages
check "bun: updates use the waiting period" has "$out" "bun update -g --config=$REPO_ROOT/home/dot_bunfig.toml"
check "bun: installs use the waiting period" has "$out" "bun add -g --config=$REPO_ROOT/home/dot_bunfig.toml --ignore-scripts pkg"
check "bun: the waiting period is 7 days" grep -qx "minimumReleaseAge = $((7 * 24 * 60 * 60))" "$REPO_ROOT/home/dot_bunfig.toml"
run_wait_script install-tools
check "uv: updates use the waiting period" has "$out" "uv tool update --all [7 days]"
check "uv: installs use the waiting period" has "$out" "uv tool install tool [7 days]"
for keepassxc in true false; do
    out=$(render "(dict \"has_keepassxc_db\" $keepassxc)" private_dot_npmrc.tmpl)
    check "npm: the waiting period is set (secrets: $keepassxc)" grep -qx "min-release-age=7" <<<"$out"
done

render_config() { # <database path>
    sed "s|keepassxc_db = .*|keepassxc_db = \"$1\"|" "$REPO_ROOT/tests/fixtures/ci-chezmoi.toml" >"$scratch/config.toml"
    rc=0
    out=$(chezmoi --config "$scratch/config.toml" --source "$REPO_ROOT" execute-template --init --no-tty \
        <"$REPO_ROOT/home/.chezmoi.toml.tmpl" 2>&1) || rc=$?
}
# shellcheck disable=SC2088 # a literal ~ is the mistake being tested
render_config "~/missing.kdbx"
check "config: a wrong database path stops with a message" test "$rc" -ne 0
check "config: the message names the path" has "$out" "No KeePassXC database at"
render_config ""
check "config: an empty path turns secrets off" has "$rc $out" "has_keepassxc_db = false"
touch "$scratch/db.kdbx"
render_config "$scratch/db.kdbx"
check "config: an existing database turns secrets on" has "$rc $out" "has_keepassxc_db = true"

echo "---"
echo "$pass passed, $fail failed"
[[ "$fail" -eq 0 ]]
