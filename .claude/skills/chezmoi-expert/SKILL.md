---
name: chezmoi-expert
description: Repo-specific chezmoi workflow and troubleshooting for this dotfiles repo — resolving "has changed since chezmoi last wrote it?" drift warnings, choosing between create_/modify_/template-edit, adding a package or external, template testing, and this repo's KeePassXC/non-interactive quirks. Use for chezmoi apply/diff/status/update questions, drift or "set up a new machine" questions, and when adding, removing or updating a package (Homebrew, App Store, uv, bun, cargo, SDKMAN) or a chezmoi external in this repo. Does NOT cover generic chezmoi command syntax or flags.
---

# Chezmoi Expert (this repo)

This skill covers only what's specific to **this repo's** chezmoi setup. For generic
chezmoi behavior — command syntax and flags, attribute-prefix meanings (`private_`,
`dot_`, `executable_`, `symlink_`, ...), encryption basics, or a transient "file has
changed since last read" during a single run — use `chezmoi --help` / `chezmoi help
<command>` or general chezmoi knowledge. Verify against `--help` when unsure of exact
syntax rather than guessing; chezmoi's flags change between versions.

## Non-interactive limitations (this repo's secret backend)

Secrets render from two sources: KeePassXC (default, needs an interactive unlock —
`keepassxcAttribute` calls fail outside a TTY with "could not open a new TTY") and
SOPS+age (repo-scoped secrets only, no TTY needed). When `chezmoi diff`/`apply`
fails or hangs non-interactively, check which backend the failing template uses
before assuming the command itself is broken:

- `chezmoi diff` fails without a TTY — use `chezmoi status` or `chezmoi managed`
  instead, or scope `apply`/`status` to a non-secret target.
- `chezmoi apply --exclude=templates` also skips `.tmpl` *scripts* (e.g.
  `run_onchange_*`), not just file templates — don't use it when a script needs to
  run.
- shellcheck false positives on `.tmpl` files are expected (Go template syntax
  misread as shell) — safely ignored.

This applies below too: a template rendered while diagnosing drift (e.g.
`tests/run-template known_hosts.tmpl`) can hit the same KeePassXC/TTY failure if it
calls `keepassxcAttribute` — that's this limitation, not a broken procedure.

## Resolving "`<file> has changed since chezmoi last wrote it?`"

This warning on `apply`/`update` means something external wrote to a chezmoi-managed
target after chezmoi last rendered it. It is not benign drift to leave alone — it
recurs on every apply until the source is updated. Standard fix (worked example:
commit `eedca58`, which did this for `.gitconfig` and `known_hosts`):

1. Diff the rendered source against the live file:
   `tests/run-template <file>.tmpl` (works with or without `keepassxcAttribute`
   calls) piped against `diff - <live path>`.
2. **If the diff is deterministic** (e.g. a script that runs `gh auth setup-git`
   writes the same content every run), fold that exact content into the template so
   the render matches the live file byte-for-byte. Use `lookPath` for anything
   machine-specific (a binary's resolved path) so it stays correct across machines.
   Re-diff to confirm clean — watch for trailing whitespace specifically; a diff that
   looks identical in a terminal can still differ by a trailing space chezmoi treats
   as real content.
3. **If the diff is organic/ever-growing** (e.g. `known_hosts` gaining host-key
   rotations or new hosts from real `ssh` use), don't try to pin the content — it'll
   just drift again. Switch the source file's management mode instead: the `create_`
   prefix ("creates file if absent; never overwrites") seeds it once on a fresh
   machine and leaves it alone after.
4. `chezmoi re-add` does **not** work on `.tmpl` sources ("chezmoi will not overwrite
   templates") — hand-edit the template instead.
5. Verify with `chezmoi apply --dry-run --verbose <target>`, one target at a time —
   a full-tree dry-run in this repo can hit the KeePassXC/no-TTY limitation below on
   an unrelated file before it reaches the one you're checking.

## Picking `create_` vs `modify_` vs a plain template edit

All three exist in this repo today — use whichever matches the actual shape of the
drift, not whichever is most familiar:

- **Plain template, hand-edit the content in** — the external writer is
  deterministic (same output every time). Example: `home/dot_gitconfig.tmpl`'s
  `gh auth setup-git` credential-helper block.
- **`create_` prefix** — content grows or mutates from real usage and has no fixed
  "correct" value to pin. Example: `home/private_dot_ssh/create_private_known_hosts.tmpl`.
- **`modify_<name>.tmpl`** — only specific keys are chezmoi's to manage; the rest of
  the file is legitimately owned by another app at runtime. The script receives the
  current file on stdin, outputs the merged result (`jq` for JSON). Examples already
  in this repo: `modify_claude_desktop_config.json.tmpl` (manages only `mcpServers`),
  `home/private_dot_ssh/modify_private_authorized_keys.tmpl`.

## Adding a package or external

**Package:** edit `home/.chezmoidata/packages.yaml`; don't write a new install script
for something an existing key can install.

1. Pick the category: `core` installs everywhere; the others (`dev`, `ai`, `work`, ...)
   install only on machines with that tag. For a package only one machine needs, edit
   its file in `home/brewfiles/` instead.
2. Add a plain string under the matching key: `brews`, `casks`, `mas`, `uv`, `bun`,
   `cargo` or `sdkman` (put these last two under `dev`, not `core`). Copy the format of a neighbouring entry, including its comment.
3. For a third-party Homebrew tap, add the tap to that category's `taps`, use the full
   `owner/tap/name` for the formula or cask, and add **both** strings to
   `packages.darwin.trusted`. CI checks this after a push; nothing checks it locally.
4. Claude Code skills, MCP servers and plugins go under
   `packages.darwin.ai.agents.claude_code`.
5. Check the result with `tests/run-template` on the script that reads the key (`install-packages`
   for Homebrew and App Store). It renders with this machine's tags, so an entry
   for a tag this machine lacks won't appear.

**External** (an upstream repo unpacked into the home directory): edit
`home/.chezmoiexternal.toml.tmpl`.

1. Get the commit: `git ls-remote <url> <branch>`. To update an existing external,
   replace the SHA in its URL and stop here.
2. Copy a neighbouring `archive` entry and use
   `https://github.com/<owner>/<repo>/archive/<sha>.tar.gz`. Never use a branch URL for
   anything that runs or is sourced by a shell, and don't use the `git-repo` type,
   which can't be pinned.
3. Check it with `tests/run-template home/.chezmoiexternal.toml.tmpl`.

For anything beyond this, search `openspec/specs/package-management/spec.md` by
requirement heading (it's over 1,200 lines) and see
`openspec/specs/external-dependency-pinning/`.

## Working with templates in this repo

- Render any template (with or without secrets): `tests/run-template <path>.tmpl`,
  or `tests/run-template --inline '{{ ... }}'` for a one-off expression.
- Raw `chezmoi execute-template < file.tmpl` only works for templates with **no**
  `keepassxcAttribute` calls — it has no KeePassXC context.
- Lint every shell file/template you touch: `checks/lint-shell <file>`. Line numbers
  in its output refer to the **rendered** output, not the template source.
- **Never** run `shfmt` on a `.tmpl` file directly — it corrupts template syntax. Fix
  template whitespace with `{{-`/`-}}` instead.
