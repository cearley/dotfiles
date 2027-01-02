# Dotfiles

[![CI](https://github.com/cearley/dotfiles/actions/workflows/ci.yml/badge.svg)](https://github.com/cearley/dotfiles/actions)
[![macOS](https://img.shields.io/badge/macOS-supported-success)](https://www.apple.com/macos/)
[![chezmoi](https://img.shields.io/badge/managed%20with-chezmoi-blue)](https://www.chezmoi.io/)
[![Homebrew](https://img.shields.io/badge/package%20manager-Homebrew-orange)](https://brew.sh/)
[![GitHub last commit](https://img.shields.io/github/last-commit/cearley/dotfiles)](https://github.com/cearley/dotfiles/commits)

Automated macOS development environment setup - dotfiles, packages, toolchains, and system configuration, managed with [chezmoi](https://chezmoi.io).

## Table of Contents

- [Quick Start](#quick-start)
- [Key Features](#key-features)
- [Using This Repository](#using-this-repository)
- [Before Forking](#before-forking)

## Quick Start

Bootstrap a new macOS machine with a single command (replace `YOUR_GITHUB_USERNAME`):

```sh
sh -c "$(curl -fsSL https://raw.githubusercontent.com/cearley/dotfiles/main/remote_install.sh)" -- init --apply YOUR_GITHUB_USERNAME
```

You can also pass arguments to chezmoi by appending them:

```sh
sh -c "$(curl -fsSL https://raw.githubusercontent.com/cearley/dotfiles/main/remote_install.sh)" -- init --apply YOUR_GITHUB_USERNAME --keep-going --verbose
```

This automatically installs all dependencies (chezmoi, Git, Homebrew, KeePassXC, etc.) and applies your dotfiles.

**Requirements:** 
- A KeePassXC database file is needed for password management

**Optional:**
- Machine-specific brewfiles for additional package management (will be symlinked to `$HOME/Brewfile` if present)

## Key Features

### Machine Configuration System
- **Pattern-based detection** - Automatically detects machine type via `config.yaml`
- **Reusable templates** - Cross-platform `machine-name` and `machine-config` templates
- **Dot-notation support** - Access nested settings (e.g., `secret_entries.ssh`)
- **Extensible design** - Add new machine-specific properties without template changes

### Script Execution Framework
Scripts in `home/.chezmoiscripts/` use structured naming: `{frequency}_{timing}_{os}-{order}-{description}.sh.tmpl`

**Execution order** (10-point range grouping for logical categorization):
- **00-09**: System Foundation (Rosetta 2)
- **10-19**: Development Toolchains (Rust)
- **20-29**: Package Management (SDKMAN, Homebrew packages, SDKs, UV tools, Bun packages, Cargo crates, machine-specific Brewfiles)
- **30-39**: Environment Managers & AI Tooling (nvm, Claude Code, skills, MCP servers, plugins, Codex CLI, herdr-core)
- **40-49**: Environment Setup (Claude LaunchAgent, hcom, GitHub/SSH/Azure auth)
- **80-99**: System Configuration (security, VPN, sync services, defaults, validation)

### Shared Utilities
- **Location**: `home/scripts/shared-utils.sh`
- **Functions**: `print_message()`, `command_exists()`, `require_tools()`, `download_file()`, `wait_for_app_installation()`, `prompt_ready()`, `warn_icloud_not_signed_in()`, etc.
- **Consistent patterns**: All installation scripts use identical messaging and error handling

### Development Environment

**Unified package management** (all in `packages.yaml`):
1. **Homebrew packages** - System packages, apps, CLI tools (`taps`, `brews`, `casks`, `mas`)
2. **UV tools** - Python CLI tools and utilities (`uv` key within tags)
3. **Bun packages** - JavaScript/TypeScript global tools (`bun` key within tags)
4. **SDKMAN SDKs** - JVM ecosystem (Java, Gradle, Maven) (`sdkman` key in `dev` tag)
5. **Cargo crates** - Rust CLI tools (`cargo` key within tags; requires `dev` tag)
6. **Claude Code skills** - AI assistant skills via `npx skills add` (`skills` key within tags; requires `ai` tag)
7. **Machine-specific Brewfiles** - Additional packages requiring confirmation

**Waiting period:** npm, bun and the uv tools installed by these scripts skip releases less than 7 days old, because most hijacked packages are found within days. For an urgent fix, use `npm install --min-release-age=0 <package>`, `bun add --minimum-release-age=0 <package>` or `uv tool install --exclude-newer false <tool>`. npm needs version 11.10 or later for this, so `install-nvm` updates the npm in each Node.js version under nvm, and warns about versions too old for it (before 20.17, 21, and 22 before 22.9). After `nvm install`, run `chezmoi apply`.

**Environment managers:**
- **SDKMAN**: Java/JVM toolchain management (requires `dev` tag)
- **uv**: Python package and tool management
- **nvm**: Node.js version management
- **conda**: Python environment management (Miniforge, requires `datascience` tag)

## Using This Repository

**Common operations:**
```sh
# Edit and apply dotfiles
chezmoi edit --apply ~/.bashrc

# Preview changes before applying
chezmoi diff

# Pull latest changes and apply
chezmoi update

# Add new dotfile
chezmoi add ~/.config/newfile
```

See the [chezmoi documentation](https://www.chezmoi.io/user-guide/daily-operations/) for more details.

**Shell linting:**
```sh
# One-time setup per clone: enable the pre-commit hook (core.hooksPath -> .githooks)
just hooks

just lint   # syntax, shellcheck, and shfmt checks on shell scripts and templates
just check  # lint plus the isolated shell test suites
just fmt    # rewrite plain home/**/*.sh with shfmt (templates are never touched)
```

The pre-commit hook runs `checks/lint-shell` on the staged files under `home/` (their working-tree contents) and blocks the commit on any failure; bypass it with `git commit --no-verify`. `just lint` skips the known-failing files listed in `checks/lint-shell-exclude.txt`, but the hook and `checks/lint-shell <file>` always check a file in full, so fix a file when you touch it and remove it from the list. The list only shrinks. `just fmt` only rewrites plain `*.sh` files, so fix `*.sh.tmpl` format differences by hand with whitespace control (`{{-` / `-}}`).

**Secret scan:** `~/.gitconfig` runs [gitleaks](https://github.com/gitleaks/gitleaks) on the staged changes before every commit, in every repo, and blocks the commit if it finds a secret. It runs alongside a repo's own hooks. For a false alarm, end the line with a `gitleaks:allow` comment, or add the finding's fingerprint to a `.gitleaksignore` file in that repo. To turn it off for one repo, run `git config hook.secret-scan.enabled false` there.

**Personal details:** in every repo with a remote under your own GitHub account, a commit is also blocked if its changes or message contain an email address, a phone number, a street address, a private value from the chezmoi config, such as the employer name, or a name from the encrypted list in `.private-names.sops`. Edit the list with `just private-names`. Phone numbers written as ten plain digits and street names in lower case aren't caught. It also blocks files that often hold secrets or private data (KeePassXC databases, `.env` files, keys, SQLite databases, sync-conflict copies and cloudflared credentials) and new files over 500 KB, except in `fixtures/` folders and files ending in `.sops`. If a detail or file is fine to publish, commit with `ALLOW_PERSONAL_DETAILS=1`. To turn it off for one repo, run `git config hook.personal-details.enabled false` there. A new repo isn't checked until its GitHub remote is added. The check needs this checkout, `sops` and your age key, and blocks the commit if it can't run.

The same check runs before every push, on the changes, messages, authors, committers, branch names and tags that the remote doesn't have yet. That catches commits made without the commit check, for example in a rebase. It also refuses to push anything under `refs/old-history`, and any commit or tag whose history isn't part of the remote's default branch, so history from before a repo was cleaned up can't return. `ALLOW_PERSONAL_DETAILS=1` doesn't skip that part; only `git push --no-verify` does. If it says "fetch first", run `git fetch` and push again.

**Hidden characters:** in this repo, the pre-commit hook and CI reject invisible Unicode characters, such as zero-width and text-direction marks, in any tracked file. They can hide instructions that an AI agent reads and you can't see.

## Before Forking

This is a personal configuration reflecting specific workflows and preferences. Consider it a **reference implementation** rather than something to use directly.

**What you'll need to customize:**
- **KeePassXC database** - Set up your own with required entries
- **Machine configurations** - Update `home/.chezmoidata/config.yaml` for your machines
- **Package selections** - Review `home/.chezmoidata/packages.yaml` and machine-specific Brewfiles
- **Personal tools** - Remove custom hosts management, etc.
- **SSH/Git settings** - Update for your accounts and preferences

**Initial setup prompts:**
- Full name, GitHub username, GitHub emails
- KeePassXC database path
- Microsoft email (optional, for subscription app installs)
- Machine tags (`ai`, `datascience`, `dev`, `mobile`, `personal`, `school`, `work`) - controls which tools get installed; `core` packages install on every machine regardless of selected tags

**Development focus:** Programming, Cloud (AWS, Azure), AI/ML, macOS-specific tools
