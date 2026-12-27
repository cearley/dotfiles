# Package Audit

## Purpose
The package audit system provides an on-demand, read-only report of packages that are installed on the machine but not declared in `packages.yaml`. It covers all six package management ecosystems (Homebrew, UV, Bun, Cargo, SDKMAN) plus Claude Code skills, plugins, and marketplaces. The report respects the active chezmoi tag set so only packages that the install scripts would actually manage on this machine are considered "declared".

## Requirements

### Requirement: On-Demand Audit Script Location
The system SHALL provide an on-demand audit script, chezmoi-templated and deployed directly to a PATH-resident directory, that the user invokes manually by short name to discover installed-but-not-declared packages.

#### Scenario: Script source lives under home/dot_local/bin/
- **WHEN** the user inspects the repository
- **THEN** a chezmoi-templated executable SHALL exist at `home/dot_local/bin/executable_audit-packages.tmpl`
- **AND** it SHALL source `{{ .chezmoi.sourceDir }}/scripts/shared-utils.sh` for `print_message`, `command_exists`, and `require_tools`

#### Scenario: Script is not run by chezmoi apply
- **WHEN** the user runs `chezmoi apply`
- **THEN** the audit script SHALL NOT execute automatically
- **AND** running `chezmoi apply` SHALL produce no audit output

### Requirement: PATH-Accessible Invocation
The system SHALL deploy the audit script directly to a PATH-resident directory so that the user can invoke it by short name from any working directory.

#### Scenario: Script rendered on apply
- **WHEN** the user runs `chezmoi apply`
- **THEN** an executable file SHALL exist at `~/.local/bin/audit-packages`, rendered from `home/dot_local/bin/executable_audit-packages.tmpl`

#### Scenario: Short-name invocation
- **WHEN** `~/.local/bin` is on the user's PATH
- **AND** the user runs `audit-packages` from any working directory
- **THEN** the audit script SHALL execute the same as if invoked by its full path
- **AND** `audit-packages --help` SHALL print the usage message

### Requirement: Active-Tag-Aware Declared Set
The audit SHALL compute the "declared" set of packages using only the chezmoi tags that are active on the invoking machine. For Homebrew formulae, casks, and taps specifically, the declared set SHALL be the union of `packages.yaml`'s tag-gated entries and the machine-specific Brewfile's entries (the Brewfile that `run_onchange_before_darwin-28-brew-bundle-install.sh.tmpl` installs), since both are legitimate declaration sources for what the install scripts actually manage on this machine.

#### Scenario: Tags read from chezmoi config
- **WHEN** the audit script runs
- **THEN** it SHALL read the active tag list from `chezmoi data --format=json` (the `.tags` field)
- **AND** it SHALL NOT treat packages under inactive tags as declared

#### Scenario: Inactive-tag packages flagged as orphans
- **WHEN** a package is installed on the machine
- **AND** the package appears in `packages.yaml` only under a tag that is NOT in the active tag set
- **THEN** the audit SHALL list that package as an orphan

#### Scenario: Active-tag packages not flagged
- **WHEN** a package is installed on the machine
- **AND** the package appears under at least one active tag in `packages.yaml`
- **THEN** the audit SHALL NOT list it as an orphan

#### Scenario: Machine Brewfile entries are not reported as orphans
- **WHEN** a Homebrew formula, cask, or tap is declared only in the machine-specific Brewfile (not in `packages.yaml`)
- **AND** that Brewfile is the one installed for the invoking machine
- **THEN** the audit SHALL NOT report that package as an orphan

### Requirement: Per-Manager Audit Coverage
The audit SHALL produce orphan reports for each of the following package managers when its CLI is available: Homebrew (taps, formulae, casks), UV tools, Bun global packages, Cargo crates, SDKMAN candidates, Claude Code plugins, Claude Code plugin marketplaces, Claude Code MCP servers, and Claude Code skills. The Claude Code sections SHALL be computed by a shared library, deployed to `~/.local/lib/audit-claude-code.sh` from `home/dot_local/lib/audit-claude-code.sh.tmpl`, sourced by both `audit-packages` and any other script needing the same declared-vs-installed facts, rather than duplicated independently.

#### Scenario: Homebrew brews section
- **WHEN** the `brew` command is available
- **THEN** the audit SHALL list installed-on-request formulae not declared under any active tag's `brews` list

#### Scenario: Homebrew casks section
- **WHEN** the `brew` command is available
- **THEN** the audit SHALL list installed casks not declared under any active tag's `casks` list

#### Scenario: Homebrew taps section
- **WHEN** the `brew` command is available
- **THEN** the audit SHALL list active taps not declared under `packages.darwin.taps` or any active tag's `taps` list

#### Scenario: UV tools section
- **WHEN** the `uv` command is available
- **THEN** the audit SHALL list installed UV tools not declared under any active tag's `uv` list
- **AND** comparison SHALL normalize entries by stripping installer options (`--python 3.13`), quotes, extras (`[mcp]`), version constraints (`==X.Y.Z`, `>=1,<2`), git URLs (`git+...`), and version suffixes (`@latest`)

#### Scenario: Bun global packages section
- **WHEN** the `bun` command is available
- **THEN** the audit SHALL list globally-installed Bun packages not declared under any active tag's `bun` list
- **AND** comparison SHALL ignore installer options and version suffixes, and keep the leading `@` of a scoped name

#### Scenario: Cargo crates section
- **WHEN** the `cargo` command is available
- **THEN** the audit SHALL list crates from `cargo install --list` not declared under any active tag's `cargo` list
- **AND** comparison SHALL normalize `--git <url>` cargo specs to their resulting crate name

#### Scenario: SDKMAN candidates section
- **WHEN** the `sdk` command is available
- **THEN** the audit SHALL list installed SDKMAN candidate versions not declared under `packages.darwin.dev.sdkman`
- **AND** SHALL only run when the `dev` tag is active

#### Scenario: Claude Code MCP servers section
- **WHEN** the `claude` command is available
- **AND** the `ai` tag is active
- **THEN** the audit SHALL list user-scope MCP servers from every profile's `.claude.json` not declared in `packages.yaml`
- **AND** SHALL NOT list servers scoped to a single project

#### Scenario: Claude Code plugins section
- **WHEN** the `claude` command is available
- **AND** the `ai` tag is active
- **THEN** the audit SHALL list installed Claude plugins not declared under any active tag's `plugins` list
- **AND** SHALL NOT list `@builtin` plugins, which ship with Claude Code, or `@skills-dir` plugins, which the skills section covers

#### Scenario: Chezmoi-personal plugins are not orphans
- **WHEN** an installed plugin's `id` ends `@chezmoi-personal`
- **THEN** the audit SHALL treat it as declared regardless of whether it also appears in `packages.yaml`'s `plugins` list
- **AND** it SHALL NOT be reported as a Claude Code plugins orphan, since the chezmoi-personal marketplace manifest (`~/.local/share/claude-plugins/.claude-plugin/marketplace.json`) is its own legitimate declaration source, independent of `packages.yaml`

#### Scenario: Multi-scope plugin installs are deduplicated
- **WHEN** the same plugin `id` is installed at more than one scope (e.g. `user` and `project`)
- **AND** that `id` is declared exactly once (in `packages.yaml` or via the chezmoi-personal marketplace)
- **THEN** the audit SHALL NOT report that plugin as an orphan
- **AND** this SHALL hold regardless of how many scopes the plugin is installed in

#### Scenario: Claude Code marketplaces section
- **WHEN** the `claude` command is available
- **AND** the `ai` tag is active
- **THEN** the audit SHALL list registered Claude plugin marketplaces not declared under any active tag's `plugin_marketplaces` list

#### Scenario: Claude Code skills section — deterministic mapping
- **WHEN** the skills installation directory exists
- **AND** the `ai` tag is active
- **THEN** the audit SHALL derive a skill name from each declared spec using deterministic rules:
  - A spec of the form `<owner>/skills/<name>` (path-style) SHALL map to skill name `<name>` (last path segment)
  - A spec containing `--skill <name>` SHALL map to skill name `<name>`
  - A spec that matches neither rule SHALL be treated as a **collection wildcard**
- **AND** the audit SHALL report as orphans only the installed skills that are not matched by any deterministic mapping AND are not covered by any collection wildcard's org-derived prefix

#### Scenario: Claude Code skills section — wildcard prefix coverage
- **WHEN** at least one declared spec is a collection wildcard (matches neither path-style nor `--skill` pattern)
- **AND** an installed skill's name starts with a prefix derived from that wildcard spec's org component
  (the org name with known company suffixes stripped, e.g. `specstoryai` → `specstory`)
- **THEN** that skill SHALL be attributed to the wildcard (not reported as orphan)
- **AND** the audit SHALL emit a `print_message "info"` note naming the wildcard spec(s) that covered at least one skill

#### Scenario: Claude Code skills section — orphan detection
- **WHEN** an installed skill cannot be matched by any deterministic mapping
- **AND** the skill's name does not start with any collection wildcard's org-derived prefix
- **THEN** the audit SHALL report that skill as an orphan

#### Scenario: Claude Code skills section — chezmoi-managed skills
- **WHEN** `chezmoi managed` lists a skill under `.claude/skills/`, from `dot_claude/skills/` or from an external
- **THEN** the audit SHALL NOT report that skill as an orphan
- **AND** if `chezmoi managed` fails or lists no skills, the audit SHALL skip the skills section rather than report orphans

#### Scenario: Claude Code skills section — no orphans
- **WHEN** all installed skills are accounted for (by direct match or wildcard)
- **THEN** the audit SHALL emit `print_message "success" "No orphans"` for the skills section

#### Scenario: Claude Code skills section — output format
- **WHEN** the skills audit runs
- **THEN** orphan skill names SHALL be printed as plain lines on stdout (no `print_message` wrapper)
- **AND** the dual-list "Declared / Installed" display SHALL NOT appear

### Requirement: Missing-CLI Graceful Skip
The audit SHALL skip — not error — any section whose package manager CLI is unavailable on the machine.

#### Scenario: Cargo missing on non-dev machine
- **WHEN** the audit runs on a machine without `cargo` on PATH
- **THEN** the cargo section SHALL emit `print_message "skip"` with a message naming the missing CLI
- **AND** the audit SHALL continue with remaining sections

#### Scenario: All optional CLIs missing
- **WHEN** the audit runs on a `core`-only machine (no `uv`, `bun`, `cargo`, `sdk`, `claude`)
- **THEN** only the Homebrew sections SHALL produce orphan reports
- **AND** all other sections SHALL emit skip messages
- **AND** the script SHALL exit successfully

### Requirement: Read-Only Operation
The audit SHALL NOT install, uninstall, upgrade, or otherwise modify any package or package-manager state.

#### Scenario: No modification under any flag
- **WHEN** the audit runs with any combination of flags
- **THEN** no `install`, `uninstall`, `remove`, `tap`, `untap`, `upgrade`, or write operations SHALL be invoked against any package manager
- **AND** no files outside the user's terminal output SHALL be modified

### Requirement: Output Formatting via Shared Utilities
The audit SHALL use `print_message` from `shared-utils.sh` for status, header, and summary messages.

#### Scenario: Section headers via print_message
- **WHEN** each manager's section begins
- **THEN** the script SHALL emit a header via `print_message "info"` naming the manager

#### Scenario: Empty section reports success
- **WHEN** a manager's installed set is a subset of its declared set
- **THEN** the script SHALL emit `print_message "success" "No orphans"` for that section

#### Scenario: Orphan list is plain stdout
- **WHEN** orphans are found in a section
- **THEN** each orphan SHALL be printed as one plain line on stdout (no `print_message` wrapper)
- **AND** the output SHALL be greppable and pipe-friendly

#### Scenario: Final summary
- **WHEN** the audit completes
- **THEN** the script SHALL emit a summary line via `print_message "info"` reporting the total number of orphans and the number of managers with at least one orphan

### Requirement: Exit Code Behavior
The audit SHALL exit `0` by default regardless of orphan count, and SHALL exit non-zero only when the user requests strict mode.

#### Scenario: Default exit code with orphans
- **WHEN** the audit runs without `--strict` and finds orphans
- **THEN** the script SHALL exit with status `0`

#### Scenario: Default exit code with no orphans
- **WHEN** the audit runs without `--strict` and finds no orphans
- **THEN** the script SHALL exit with status `0`

#### Scenario: Strict mode with orphans
- **WHEN** the audit runs with `--strict` and finds at least one orphan
- **THEN** the script SHALL exit with non-zero status

#### Scenario: Strict mode with no orphans
- **WHEN** the audit runs with `--strict` and finds no orphans
- **THEN** the script SHALL exit with status `0`

#### Scenario: Hard error exit
- **WHEN** the script cannot read `packages.yaml` or cannot run `chezmoi data`
- **THEN** the script SHALL emit `print_message "error"` and exit with non-zero status
- **AND** the failure SHALL NOT depend on `--strict`

### Requirement: YAML Parsing Dependency
The audit SHALL validate that `yq` is available before attempting to read `packages.yaml`.

#### Scenario: yq present
- **WHEN** `yq` is available on PATH
- **THEN** the audit SHALL parse `packages.yaml` using `yq`

#### Scenario: yq missing
- **WHEN** `yq` is not available on PATH
- **THEN** the audit SHALL emit `print_message "error"` instructing the user to `brew install yq`
- **AND** SHALL exit with non-zero status

### Requirement: Uninstall Hint Output
After listing orphans in any manager section, the audit SHALL print a suggested uninstall command so the user can copy, paste, and edit it without looking up each manager's syntax manually. Hints SHALL be emitted to stderr (same channel as `print_message`) so that stdout remains pipe-friendly and contains only plain orphan names.

#### Scenario: Hint follows orphan list immediately
- **WHEN** a manager section finds at least one orphan
- **THEN** the audit SHALL print a `💡 To remove:` hint to stderr immediately after the orphan list
- **AND** the hint SHALL appear before the next section header

#### Scenario: No hint when no orphans
- **WHEN** a manager section finds no orphans
- **THEN** the audit SHALL NOT print any uninstall hint for that section

#### Scenario: One-line hint for multi-arg managers
- **WHEN** the orphan-containing section is Homebrew formulae, Homebrew casks, UV tools, Bun global packages, or Cargo crates
- **THEN** the hint SHALL be a single command with all orphan names space-separated as arguments
- **AND** the command prefix SHALL be:
  - Homebrew formulae: `brew uninstall`
  - Homebrew casks: `brew uninstall --cask`
  - UV tools: `uv tool uninstall`
  - Bun global packages: `bun remove -g`
  - Cargo crates: `cargo uninstall`

#### Scenario: Per-line hint for per-arg managers
- **WHEN** the orphan-containing section is Homebrew taps, SDKMAN candidates, Claude Code plugins, Claude Code plugin marketplaces, Claude Code MCP servers, or Claude Code skills
- **THEN** the hint SHALL emit one command line per orphan
- **AND** the command prefix SHALL be:
  - Homebrew taps: `brew untap`
  - SDKMAN candidates: `sdk uninstall`
  - Claude Code plugins: `claude plugins uninstall`
  - Claude Code plugin marketplaces: `claude plugins marketplace remove`
  - Claude Code MCP servers: `env CLAUDE_CONFIG_DIR=<profile dir> claude mcp remove -s user`, or `env -u CLAUDE_CONFIG_DIR ...` for the default profile, one line per profile that has the server
  - Claude Code skills: `npx skills remove -g`

#### Scenario: Hint does not appear on stdout
- **WHEN** the user pipes `audit-packages` stdout to another command (e.g., `audit-packages | grep foo`)
- **THEN** the uninstall hint lines SHALL NOT appear in the piped output
- **AND** only the plain orphan names SHALL appear on stdout

#### Scenario: Non-UTF-8 locale fallback
- **WHEN** the `LANG` environment variable does not contain `UTF-8`
- **THEN** the hint prefix SHALL be `[TIP]` instead of `💡`
- **AND** the rest of the hint format SHALL be unchanged
