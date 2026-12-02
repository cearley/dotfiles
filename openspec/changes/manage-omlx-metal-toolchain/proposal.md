# Proposal

## Why

`jundot/omlx/omlx` is an MLX-based CLI that can be built with a `--with-custom-kernel`
Homebrew option, but that option requires Apple's Metal compiler
(`xcrun metal`), which ships as a separate Xcode component
(`MetalToolchain`) rather than as part of Command Line Tools. On a machine
where that component has never been downloaded, `brew upgrade`/`brew
install jundot/omlx/omlx --with-custom-kernel` fails outright. Today the
formula isn't declared in `packages.yaml` at all (it was only installed
ad hoc, leaving a `$PATH` shim in `dot_zshrc.tmpl` as the sole trace), so
it doesn't get the install/upgrade handling every other Homebrew package
gets from `run_onchange_before_darwin-23-install-packages.sh.tmpl`, and
there's no repeatable way to request the custom-kernel build. Bringing it
under `packages.yaml` needs two things this repo doesn't have yet: a way
to ensure the Metal toolchain prerequisite exists before the formula
builds, and a way to declare a per-formula Homebrew install flag at all
(today's `brews:` entries are plain strings with no hook for `args:`).

## What Changes

- Add the `jundot/omlx` tap and `jundot/omlx/omlx` formula to the `ai`
  category in `home/.chezmoidata/packages.yaml`, so it is installed and
  upgraded through the existing `darwin-23` machinery like every other
  Homebrew package.
- Add a new optional `brew_args` key, scoped to `brews` entries only, that
  a category can declare in `packages.yaml` — a mapping from formula name
  to a list of Homebrew Bundle `args:` strings (e.g. `with-custom-kernel`).
  `darwin-23` collects it across active categories (same category-iteration
  and last-active-category-wins precedence as the existing `brew_env` key)
  and renders it as `, args: [...]` on that formula's line in the
  generated Brewfile, alongside any `, trusted: true` annotation. Use it to
  request `--with-custom-kernel` for `jundot/omlx/omlx`.
- Add a new `run_onchange_before_darwin-22-ensure-metal-toolchain.sh.tmpl`
  script that ensures `xcrun metal` is usable before `darwin-23` runs:
  check `xcrun metal --version`; on failure, clear the stale lookup cache
  (`rm -f "${TMPDIR:-/tmp}/xcrun_db"`) and recheck; if still failing, ask
  the user (TTY only — auto-skip under CI/no-TTY, matching every other
  confirmation prompt in this repo) before running
  `xcodebuild -downloadComponent MetalToolchain`, since that download is
  large and requires full Xcode.app rather than just Command Line Tools.
  The script only runs when a Metal-dependent formula (an explicit list,
  initially just `jundot/omlx/omlx`) is actually present in the `brews`
  resolved for the machine's active tag set — not when a particular tag
  (e.g. `ai`) is merely active — so it stays correct if the formula moves
  tags or is removed.

## Capabilities

### New Capabilities
- `metal-toolchain-provisioning`: ensuring the Xcode Metal compiler
  component (`xcrun metal`) is present before a Metal-dependent Homebrew
  build runs, with user confirmation before the large download and a
  stale-lookup-cache recovery step.
- `brew-install-args`: declaring per-formula Homebrew Bundle `args:` in
  `packages.yaml`, collecting them across active categories, and
  rendering them onto the matching `brew` line in the generated Brewfile.

### Modified Capabilities
- `package-management`: the "Package Categories" requirement's list of
  keys a category MAY contain gains `brew_args` alongside the existing
  `taps`, `brews`, `casks`, `mas`, `sdkman`, `uv`, `bun`, `cargo`, and
  `brew_env`.

## Impact

- `home/.chezmoidata/packages.yaml` — new tap/formula/`brew_args` entries
  under the `ai` category.
- `home/.chezmoiscripts/run_onchange_before_darwin-23-install-packages.sh.tmpl`
  — collect `brew_args` via the existing `package-layer-items` partial
  (same pattern already used for `brew_env`) and render `args:` on
  matching `brew` lines.
- `home/.chezmoiscripts/run_onchange_before_darwin-22-ensure-metal-toolchain.sh.tmpl`
  (new) — occupies the free 20-29 "Package Management" numbering slot
  between `21-install-uv` and `23-install-packages`; no existing script
  renumbers.
- `openspec/specs/script-execution/spec.md`'s informational "Current
  Script Inventory" design-decision note (not a requirement) should be
  updated to list the new `22` script, but no requirement there changes.
- No secrets are involved. The only permission-relevant action is
  `xcodebuild -downloadComponent MetalToolchain`, which is a standard
  Apple-signed Xcode component download gated behind the same
  interactive-confirmation pattern (skip under CI/no-TTY) every other
  optional heavy install in this repo already uses.

## Non-goals

- Not building general support for arbitrary `args:` on `casks`, `taps`,
  or `mas` entries — Homebrew Bundle's cask/tap/mas stanzas don't have a
  build-args concept, so `brew_args` is scoped to `brews` only.
- Not auto-installing full Xcode.app itself. If `xcodebuild` is missing
  entirely (only Command Line Tools present, no Xcode.app), the new
  script reports that and skips rather than attempting to install Xcode.
- Not changing how `--with-custom-kernel` or any other build flag behaves
  inside the `omlx` formula itself — that's upstream's concern.
- Not retrofitting `brew_env`'s implementation to share code with the new
  `brew_args` collection logic beyond reusing the existing
  `package-layer-items` partial; the two stay separate, parallel features.
