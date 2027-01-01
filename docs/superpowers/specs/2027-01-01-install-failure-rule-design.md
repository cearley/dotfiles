# One failure rule for install scripts

Status: approach and rule approved 2027-01-01.

## Why

The setup scripts that install or build something handle a failure in three ways: 15 stop the whole
`chezmoi apply`, 4 record it and carry on, and `install-claude-plugins` carries on without recording
it. Eight of the 15 run before any file is written, so a failed `uv self update` blocks every dotfile
update. On a new Mac, one bad Claude skill blocks GitHub and SSH setup.

## The rule

A failed install or build never stops the apply. It is listed at the end of the apply, and the script
runs again on the next one.

- A script that installs a list tries every item, then names the ones that failed.
- Ctrl-C and a terminate signal still stop the apply.
- A missing tool counts as a failure too. On a new Mac an earlier failed script is the usual cause.

## Approaches considered

1. **One shared exit trap (chosen).** One call per script catches every failure, including ones nobody
   thought of.
2. **`chezmoi apply --keep-going`.** No code, but it isn't a config setting, so it has to be typed every
   time. It also continues past real file errors.
3. **Handle each command by hand.** More code, and easy to miss one.

## Scope

Changed: `install-rosetta`, `install-rust`, `install-sdkman`, `install-uv`, `install-sdks`,
`install-tools`, `install-bun-packages`, `install-cargo-packages`, `install-nvm`, `install-claude-code`,
`install-claude-skills`, `install-claude-mcp-servers`, `install-claude-plugins`, `install-codex-cli`,
`build-hcom-from-source`, `build-freshbooks-mcp-server`.

Not changed:
- `install-packages`, `brew-bundle-install`, `install-herdr-core` and `install-bicep-cli` already follow
  the rule. Without Homebrew the first two still stop, as `package-management` requires.
- `ensure-metal-toolchain` has its own rule in `metal-toolchain-provisioning`.
- Scripts that set something up (GitHub, SSH, Azure, hosts, tunnel and so on).
- `uv tool update --all` and `bun update -g` still only warn or stay quiet, because they fail in normal use.

## Consequences

- **The Remote install workflow** notices failures only because scripts stop. It must check for recorded
  failures instead.
- **`install-nvm`** asks GitHub's API for the latest version. That call is rate limited and already fails
  silently in the workflow. It must use the `releases/latest` redirect, which isn't.
- **macOS's Bash 3.2** reports success to an exit trap after an unset variable. The trap can't see that
  bug. ShellCheck can (SC2154), so every changed script leaves `checks/lint-shell-exclude.txt`.
- **`install-sdks`** has Homebrew's Bash in its first line. If that is missing, chezmoi can't start the
  script and the apply stops, so it must start in `/bin/bash` and switch.
- Every changed script runs once on each Mac at the first apply after this.
- Something that can never install is retried on every apply until it is fixed or removed from the list.
