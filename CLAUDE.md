
# Chezmoi Dotfiles

Quick reference guide for AI assistants working with this chezmoi dotfiles repository.

## Quick Navigation

### Essential Files
- **Glossary**: `GLOSSARY.md` - Disambiguates overloaded terms (`profile`, `trusted`, script-ordering vocabulary, two-tier secret model)
- **OpenSpec specs**: `openspec/specs/` - Capability specifications and design
- **Claude Code profile settings**: `home/dot_claude*/.claude-settings.json`, next to each `modify_settings.json.tmpl`. It's plain JSON in `settings.json`'s shape; the header of `home/.chezmoitemplates/claude-settings-modifier` explains how it's applied. Never `chezmoi add` a profile `settings.json`.
- **`checks/` and `tests/`**: `checks/` holds the linters and commit checks that the Git hooks and `just lint` run. `tests/` holds only what `just test` runs, plus its harness (`run-template`, mocks, fixtures).
- **Code style examples**: "Code Style Quick Reference" note in the `chezmoi` basic-memory project - Extended cookbook

## Common Commands

Standard chezmoi commands (`apply`, `diff`, `status`, `add`, `managed`, ...) and file-attribute prefixes (`private_`, `dot_`, `executable_`, `symlink_`, `.tmpl`) are generic chezmoi knowledge — use `chezmoi --help`/`chezmoi help <command>`. For this repo's own chezmoi quirks (resolving "has changed since last wrote it" drift, `create_`/`modify_` choices, adding a package or external, KeePassXC/non-interactive gotchas), invoke the `chezmoi-expert` skill rather than duplicating that reference here. For the full package and external requirements, see `openspec/specs/package-management/` and `openspec/specs/external-dependency-pinning/`.

## Practical Quick Reference

Script naming, shared utilities, template testing, and template-editing gotchas moved to `.claude/rules/home-scripts.md` (loads automatically when working under `home/`).

### Reusable Templates

Catalog and usage examples moved to `home/.chezmoitemplates/CLAUDE.md` (loads automatically when working in that directory).

## Key Principles

1. **No hardcoded secrets** - Two-tier model: KeePassXC for secrets used outside chezmoi-rendered files (default), SOPS+age-encrypted repo files only for secrets that exist solely to render chezmoi-managed files — see `openspec/specs/secret-management/` and `openspec/specs/sops-age-encryption/`
2. **Consistent messaging** - Always use shared utilities for script output
3. **Platform wrapping** - Darwin scripts must use conditional templates
4. **Script ordering** - `brew-bundle-install` (the machine-specific Brewfile) must always be last in the package management group (20-29)
5. **`trusted` list invariant** - `packages.yaml` has a `packages.darwin.trusted` list used by the `install-packages` script to emit `trusted: true` in the Brewfile for third-party taps and formulae. **Every third-party tap or formula added to any category must also appear in `trusted:`**, or it will install without the trust flag. The lists must be kept in sync manually — CI (`lint_invariants`) fails if they differ, but nothing checks locally.

## Non-Interactive Operation
- `chezmoi diff` fails without a TTY (KeePassXC requires interactive prompt); use `chezmoi status` or `chezmoi managed` instead
- `chezmoi apply --exclude=templates` also skips `.tmpl` scripts — don't use this flag when scripts need to run
- shellcheck false positives on `.tmpl` files are expected (Go template syntax misread as shell errors; safely ignored)
- `cp`, `mv`, `rm`, `scp`, `ssh`, `apt-get` and `brew` may prompt or hang waiting on confirmation; always use their non-interactive forms (`cp -f`, `rm -rf`, `ssh -o BatchMode=yes`, `apt-get -y`, `HOMEBREW_NO_AUTO_UPDATE=1 brew ...`) instead of the bare command

## Claude Code Automations

### MCP Server Configuration
- GitHub MCP uses `gh auth token` for authentication — no PAT management needed

## When to Reference openspec/

- **Package management** → `openspec/specs/package-management/`
- **Machine config** → `openspec/specs/machine-config/`
- **Secret management** → `openspec/specs/secret-management/` (tiering) and `openspec/specs/sops-age-encryption/` (SOPS+age mechanism for repo-scoped secrets)
- **Shell linting** → `openspec/specs/shell-lint/`
- **Finished changes** → `openspec/changes/archive/` is ignored by Git, because the notes can name private projects. It may be missing on this machine.

> `openspec archive <name> --yes` — note: positional arg, not `--change` (that flag errors)

## Session Completion

End-of-session checklist (quality gates, push, save session notes, handoff) moved to the `session-completion` skill.
