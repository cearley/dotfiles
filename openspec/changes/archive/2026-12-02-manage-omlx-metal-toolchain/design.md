# Design

## Context

See `proposal.md` for motivation. Three existing pieces this design builds on
directly:

- `home/.chezmoitemplates/package-layer-items` already resolves per-category
  eligible items for any `packages.yaml` key, including map-valued keys
  (`brew_env`), and passes the value through unmodified — it needs **no
  changes** to also serve `brew_args` (a map of string lists).
- `run_onchange_before_darwin-23-install-packages.sh.tmpl` already merges
  `brew_env` across active categories into a flat `$allEnv` dict (last-active
  category wins) and exports it before `brew bundle`. `brew_args` follows the
  identical merge shape, just keyed by formula name with a list value instead
  of a scalar.
- The repo has several `run_onchange_before_darwin-*` scripts that use a
  TTY-gated `read -p` confirmation before an optional heavy action,
  defaulting to skip under CI/no-TTY (e.g. `darwin-23`, `darwin-28`). The new
  Metal-toolchain script reuses that exact confirmation pattern rather than
  inventing a new one, though its top-level gate is formula presence rather
  than a tag check (see Decisions).

## Goals / Non-Goals

**Goals:**
- Let `packages.yaml` declare `jundot/omlx/omlx` like any other formula, with
  its `--with-custom-kernel` build flag declared data, not a manual step.
- Make the Metal-toolchain prerequisite self-healing on a fresh machine,
  without forcing a multi-GB Xcode component download onto a machine that
  doesn't actually have a Metal-dependent formula declared.
- Keep `brew_args` a general, reusable mechanism (like `brew_env`) rather than
  a one-off special case wired only to `omlx`.

**Non-Goals:**
- Teaching the `package-layer-items` partial anything new — it already
  supports this shape of data.
- Validating `brew_args` values against Homebrew's actual option set for a
  given formula. If a declared arg is invalid, `brew install` reports that
  itself; this feature only renders what's declared.
- Making the Metal toolchain check robust to every possible Xcode
  installation state (e.g. mid-upgrade, license not yet accepted). It handles
  the two states observed in practice (stale `xcrun` cache, component never
  downloaded) and otherwise fails soft with a clear message.

## Decisions

### brew_args is keyed by formula name, not merged into a flat scalar map like brew_env
`brew_env` exports flat `KEY=VALUE` pairs that apply to the whole `brew
bundle` invocation — order and ownership don't matter past the merge.
`brew_args` has to attach to one specific `brew` line, so the merged
structure is `{"formula-name": ["arg1", "arg2"], ...}` rather than
`{"ENV_VAR": "value", ...}`. The rendering step then does a map lookup by
formula name when emitting each `brew "<name>"` line, instead of a single
block of `export` statements up front.

**Alternative considered**: extend `brews` list entries to optionally be a
YAML mapping (`{name: ..., args: [...]}`) instead of a plain string. Rejected
because `package-management`'s existing "Uniform String Format for Package
Lists" requirement explicitly forbids dict-format entries in `brews`/`casks`/
`taps`, specifically to keep those lists simple and `grep`-able. Mirroring
`brew_env`'s sibling-key pattern avoids a conflicting requirement and keeps
the precedent consistent: two features, two sibling keys, same collection
partial.

### brew_args scoped to brews only, not casks/taps/mas
Homebrew Bundle's Brewfile DSL only supports `args:` on `brew` stanzas —
casks install pre-built binaries and have no build flags, taps have no
install-time options, and `mas` entries are app-store IDs. Scoping the schema
to formulae avoids promising behavior Homebrew itself doesn't have a hook
for.

### Metal toolchain script placed at position 22, gated on formula presence
`darwin-23` (package management proper) depends on the toolchain being ready
first, and the 20-29 range is explicitly "Package Management" in this repo's
script-numbering convention. 22 is the only unused slot between `21-install-
uv` and `23-install-packages`.

The gate itself checks whether a Metal-dependent formula is actually present
in the `brews` resolved for the machine's active tag set — via the same
`package-layer-items` partial `darwin-23` already uses for `brews` — rather
than checking `(has "ai" .tags)`. The set of Metal-dependent formula names is
a short explicit list in the script (today: just `jundot/omlx/omlx`), checked
by membership against the resolved items.

**Alternative considered (and initially chosen, then revised)**: gate on the
`ai` tag directly, matching this repo's existing convention of tag-gating
expensive optional setup (e.g. `darwin-36`'s Claude Code install, `darwin-
41`'s hcom build). Rejected on reflection: the tag is a proxy for "the `ai`
category happens to be where `omlx` lives today," not for "a Metal-dependent
formula is actually declared." If `omlx` were removed from `packages.yaml`
while `ai` stayed selected, a tag gate would still prompt for (or skip saying
why it isn't needed) the toolchain download for no reason; if it moved to a
different tag, a tag gate would silently stop checking even though the
formula still needs Metal. Checking formula presence directly ties the gate
to the actual prerequisite instead of to an incidental category boundary, and
costs the same one `package-layer-items` call `darwin-23` already pays for
in the exact same script family.

**Alternative considered (rejected again)**: detect the need by scanning
`brew_args` content for Metal-specific flags (e.g. "does any declared arg
look Metal-related"). Still rejected as overengineered — it would require
guessing which `brew_args` values imply a Metal dependency, when the actual
dependency is a property of the *formula*, not of whatever args happen to be
declared for it. An explicit formula-name allowlist says exactly what it
means and is a one-line addition when a second Metal-dependent formula shows
up.

### Stale-cache recovery before asking to download anything
The upstream Homebrew error for this exact failure explicitly calls out that
clearing `${TMPDIR:-/tmp}/xcrun_db` is a free, no-download fix worth trying
first when the component is actually already installed. The script performs
that recheck before ever reaching the confirmation prompt, so a machine that
already has the toolchain (just a stale cache) never gets asked anything.

### Download failure is non-fatal and does not try to improve the error
If `xcodebuild -downloadComponent MetalToolchain` fails or is declined, the
script exits 0 (per this repo's established `record_script_failure`-free,
non-blocking pattern for optional steps) and lets `jundot/omlx/omlx`'s own
build fail in `darwin-23` with Homebrew's own error. Duplicating Homebrew's
error message in two scripts would drift out of sync; one clear failure
point is enough.

## Risks / Trade-offs

- **[Risk]** A machine with only Command Line Tools (no full Xcode.app)
  can never satisfy this prerequisite from this script alone — `xcodebuild
  -downloadComponent` requires Xcode.app. → **Mitigation**: the `xcodebuild
  Availability Check` requirement makes this an explicit, explained skip
  rather than a confusing failure; installing full Xcode.app is out of scope
  (Non-goal) and left to the user.
- **[Risk]** `brew_args` silently no-ops for a mistyped formula name (the
  "brew_args key names a formula not present in any brews list" scenario) —
  someone could believe an arg is applied when it isn't. → **Mitigation**:
  this mirrors `brew_env`'s own silent-superset behavior (an env var with no
  matching formula just has no effect) and is a data-entry mistake visible
  on inspection of `packages.yaml`, not a correctness hazard; a future
  change could add a `tests/` check that cross-references `brew_args` keys
  against declared `brews` entries, but that's beyond this change's scope.
- **[Risk]** Declaring `with-custom-kernel` for `jundot/omlx/omlx` in
  `packages.yaml` means every machine that resolves this formula now
  attempts that build path, which is slower and has more failure surface
  (the Metal toolchain dependency) than a default install. → **Mitigation**:
  this is the explicitly requested behavior (the custom kernel is the reason
  for this change); the Metal-toolchain script exists specifically to make
  that trade-off work on a fresh machine, and `darwin-23`'s existing
  partial-failure resilience means this formula's build failure doesn't
  block other packages in the same bundle run.

## Migration Plan

No migration needed — this only adds new optional keys and one new script.
Existing `packages.yaml` categories without `brew_args` render identically to
today (empty-map scenario already covered in the spec). Rollback is deleting
the new script and the `brew_args`/`jundot/omlx` entries; nothing persists
state outside the repo itself.
