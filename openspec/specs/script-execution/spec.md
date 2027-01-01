# Script Execution System

## Purpose
The script execution system provides structured, ordered execution of setup and maintenance scripts for macOS environment bootstrapping and updates.

## Requirements

### Requirement: Script Naming Convention
Scripts in `home/.chezmoiscripts/` SHALL follow the naming pattern: `{frequency}_{timing}_{os}-{order}-{description}.sh.tmpl`

#### Scenario: Script name parsing
- **WHEN** a script is named `run_once_before_darwin-15-install-example.sh.tmpl`
- **THEN** chezmoi SHALL execute it once, before applying dotfiles, on darwin (macOS) systems, with execution order 15

#### Scenario: Invalid script name
- **WHEN** a script does not follow the naming convention
- **THEN** the script SHALL be ignored by chezmoi's automatic execution system

### Requirement: Execution Frequency Control
Scripts SHALL support two frequency modes: `run_once_` for initialization tasks and `run_onchange_` for maintenance tasks.

#### Scenario: Run-once initialization
- **WHEN** a script is prefixed with `run_once_`
- **THEN** the script SHALL execute only on the first chezmoi apply
- **AND** SHALL NOT execute on subsequent applies unless state is reset

#### Scenario: Run-onchange maintenance
- **WHEN** a script is prefixed with `run_onchange_`
- **THEN** the script SHALL execute whenever its content hash changes
- **AND** SHALL re-execute after modifications to the script

### Requirement: Execution Timing
Scripts SHALL execute either before or after dotfile application based on timing prefix.

#### Scenario: Before-timing execution
- **WHEN** a script includes `_before_` in its name
- **THEN** the script SHALL execute before chezmoi applies dotfiles to the target directory

#### Scenario: After-timing execution
- **WHEN** a script includes `_after_` in its name
- **THEN** the script SHALL execute after chezmoi applies dotfiles to the target directory

### Requirement: Platform Targeting
Scripts SHALL be conditionally executed based on operating system using template guards.

#### Scenario: Darwin platform script
- **WHEN** a script is wrapped in `{{- if eq .chezmoi.os "darwin" -}}`
- **THEN** the script SHALL only execute on macOS systems
- **AND** SHALL be skipped on other operating systems

#### Scenario: Missing platform guard
- **WHEN** a darwin-targeted script lacks the platform conditional template
- **THEN** the script MAY fail on non-macOS systems

### Requirement: Execution Order
Scripts SHALL execute in ascending numerical order defined by the order component.

#### Scenario: Sequential execution
- **WHEN** multiple scripts exist with orders 05, 10, 15, 20
- **THEN** scripts SHALL execute in numerical order: 05 → 10 → 15 → 20

#### Scenario: Same execution order
- **WHEN** multiple scripts have the same order number
- **THEN** execution order between those scripts is undefined but deterministic

### Requirement: Execution Order Categories
Scripts SHALL use 10-point range grouping (00-09, 10-19, 20-29, etc.) for logical categorization, with flexible spacing within each range.

#### Scenario: System foundation stage (00-09)
- **WHEN** scripts are numbered 00-09
- **THEN** they SHALL handle system-level foundations like Rosetta 2 installation

#### Scenario: Development toolchains stage (10-19)
- **WHEN** scripts are numbered 10-19
- **THEN** they SHALL handle language runtime installations (Rust, Java/JVM)

#### Scenario: Package management stage (20-29)
- **WHEN** scripts are numbered 20-29
- **THEN** they SHALL handle package manager installations and Homebrew bundles
- **AND** SHALL include the uv package manager installer

#### Scenario: Environment managers stage (30-39)
- **WHEN** scripts are numbered 30-39
- **THEN** they SHALL handle language-specific environment managers (nvm)
- **NOTE**: uv is NOT in this range; it is in the package management stage

#### Scenario: Environment setup stage (40-49)
- **WHEN** scripts are numbered 40-49
- **THEN** they SHALL handle authentication, conda initialization, and shell plugins

#### Scenario: System configuration stage (80-99)
- **WHEN** scripts are numbered 80-99
- **THEN** they SHALL handle security setup, VPN configuration, authentication services, system defaults, and validation

### Requirement: Script Templates
All scripts SHALL be templates (`.tmpl` suffix) to enable dynamic configuration.

#### Scenario: Template variable access
- **WHEN** a script uses `{{ .chezmoi.os }}` or `{{ .chezmoi.arch }}`
- **THEN** chezmoi SHALL substitute the appropriate runtime values during template execution

#### Scenario: Conditional script content
- **WHEN** a script uses `{{- if has "dev" .tags -}}`
- **THEN** the script content SHALL be conditionally included based on user-selected tags

### Requirement: Script Utilities Integration
Scripts SHALL source shared utilities for consistent functionality and messaging.

#### Scenario: Sourcing shared utilities
- **WHEN** a script includes `source "{{ .chezmoi.sourceDir -}}/scripts/shared-utils.sh"`
- **THEN** the script SHALL have access to `print_message()`, `command_exists()`, and other shared functions

#### Scenario: Consistent messaging
- **WHEN** a script calls `print_message "info" "Installing package"`
- **THEN** output SHALL use consistent emoji formatting (💡 for info)

### Requirement: Error Handling
A failed install or build SHALL NOT stop `chezmoi apply`. Scripts named `install-*` or `build-*` SHALL record the failure, exit 0 and run again on the next apply, using `retry_on_failure` and `try` from `shared-utils.sh`, or `record_script_failure`. Every other script SHALL exit non-zero when it fails, unless its own specification says otherwise, because chezmoi runs a `run_onchange_` script again only after a failed exit or a change in its content.

#### Scenario: An install script fails
- **WHEN** a command fails in a script that called `retry_on_failure <name>`, or the script exits non-zero, for example because a tool is missing
- **THEN** the failure SHALL be recorded under `<name>` and the script SHALL exit 0
- **AND** the script SHALL embed the `failure-stamp` template with the same name, so the recorded failure makes chezmoi run it again on the next apply

#### Scenario: One item of a list fails
- **WHEN** a script installs a list and an item run through `try` fails
- **THEN** the script SHALL warn and continue with the remaining items
- **AND** SHALL record one failure that names every failed item

#### Scenario: The user stops the apply
- **WHEN** an install script receives Ctrl-C or a terminate signal, or the command it runs was stopped by one
- **THEN** the script SHALL exit 130 or 143 and record nothing, so the apply stops

#### Scenario: Homebrew is missing
- **WHEN** `brew` is not installed
- **THEN** `install-packages` and `brew-bundle-install` SHALL exit non-zero, as `package-management` requires

#### Scenario: Another script fails
- **WHEN** a script that sets something up hits a critical error, or one of several operations fails
- **THEN** the script SHALL display an error or warning, and its final exit status SHALL be non-zero

#### Scenario: Non-critical error continuation
- **WHEN** a script encounters an error that doesn't affect its result
- **THEN** the script SHALL log a warning and continue execution

### Requirement: Strict Error Mode in run_onchange Scripts
All `run_onchange_` scripts SHALL begin with `set -euo pipefail` immediately after the shebang line. Scripts SHALL NOT use partial error modes such as `set -e` alone or `set -uo pipefail` alone.

#### Scenario: Script fails fast on unexpected error
- **WHEN** any command in a `run_onchange_` script exits with a non-zero status and is not guarded by `if`, `||`, `&&`, or `while`
- **THEN** the script SHALL end immediately, with the exit status that the Error Handling requirement sets
- **AND** shall NOT continue executing subsequent commands

#### Scenario: Unset variable is caught
- **WHEN** a shell variable is referenced that has not been assigned a value
- **THEN** the script SHALL exit immediately with an error
- **AND** SHALL NOT silently expand to an empty string

#### Scenario: Pipeline failure is caught
- **WHEN** any command in a pipeline (e.g., `cmd1 | cmd2`) exits with a non-zero status
- **THEN** the pipeline's exit status SHALL reflect that failure
- **AND** if the pipeline result is used as a simple command, the script SHALL exit

#### Scenario: Intentional failure is explicitly handled
- **WHEN** a command is expected to sometimes fail (e.g., checking if a resource already exists)
- **THEN** the script SHALL use an explicit guard: `if !`, `|| true`, `|| { … }`, or capture via `cmd || exit_code=$?`
- **AND** SHALL NOT rely on silent continuation under no-strict-mode behavior

### Requirement: Third-party tools may suspend nounset mode
When a `run_onchange_` script must source or invoke a third-party tool whose internals are not nounset-safe, the script SHALL bracket the entire third-party section with `set +u` before the first interaction and `set -u` after the last. The suspension SHALL cover all invocations of the tool in that section (source, function calls, CLI calls). The `-e` and `-o pipefail` flags SHALL remain active throughout. The `set +u` line SHALL be preceded by an inline comment naming the tool and explaining why it is not nounset-safe.

#### Scenario: Third-party tool section references unset variables
- **WHEN** a `run_onchange_` script sources or calls a third-party tool (e.g., SDKMAN) that references variables not set in bash (e.g., `$ZSH_VERSION`, `$2`)
- **THEN** the script SHALL place `set +u` before the first interaction with the tool and `set -u` after the last
- **AND** SHALL include a comment before `set +u` naming the tool and the unguarded variables
- **AND** SHALL NOT suppress `-e` or `-o pipefail` during this window

#### Scenario: Suspension is not used for our own code
- **WHEN** code written in the script itself references a variable that might be unset
- **THEN** the script SHALL NOT use `set +u` as a workaround
- **AND** SHALL instead assign a default value or guard the reference explicitly

### Requirement: Idempotency
Scripts SHALL be safe to re-run without causing unintended side effects.

#### Scenario: Already installed check
- **WHEN** a script checks if a tool is already installed
- **THEN** the script SHALL skip installation if the tool exists
- **AND** SHALL display a skip message

#### Scenario: Multiple executions
- **WHEN** a run_once script is executed multiple times (after state reset)
- **THEN** the script SHALL produce the same result without breaking the system

### Requirement: Bootstrap Documentation Clarity
The bootstrap command example in README SHALL use placeholder text that does not conflict with shell metacharacters.

#### Scenario: Safe placeholder format
- **WHEN** the README shows the bootstrap command with a username placeholder
- **THEN** the placeholder SHALL use uppercase-no-brackets format (e.g., `YOUR_GITHUB_USERNAME`)
- **AND** SHALL NOT use angle-bracket format (`<your-github-username>`) which zsh interprets as a redirect operator

### Requirement: Template rendering SHALL NOT assume an unenforced script-ordering dependency
When a template's rendered content depends on a prerequisite that a `run_once_`/`run_onchange_` script normally installs (e.g. a decryption key), the template SHALL NOT rely solely on that script's numeric position to guarantee the prerequisite exists before the template renders. The template SHALL either (a) be skipped for that apply run when the prerequisite is absent, with the system remaining safe to re-run once the prerequisite exists, or (b) fail with an error that identifies the missing prerequisite and the script responsible for installing it — and in either case, the failure or skip SHALL NOT prevent unrelated files and scripts in the same `chezmoi apply` invocation from applying successfully.

#### Scenario: Prerequisite absent on a fresh machine
- **WHEN** `chezmoi apply` runs on a machine where a template's prerequisite (e.g. a decryption key installed by a script) has not yet been installed
- **THEN** the dependent template SHALL be skipped for that run, or SHALL fail with an actionable error naming the missing prerequisite and its installer script
- **AND** every other file and script in that same `chezmoi apply` invocation, including the script that installs the missing prerequisite, SHALL still apply/execute normally

#### Scenario: Re-running after the prerequisite is installed
- **WHEN** `chezmoi apply` is run again after the prerequisite script has executed
- **THEN** the previously skipped or failed template SHALL render successfully using the now-available prerequisite

### Requirement: Non-destructive resource replacement
When a script replaces an existing managed resource (e.g. a registered MCP server, a registered configuration entry) with a new or updated version, it SHALL NOT remove the existing resource until the replacement has been confirmed to succeed. If the replacement attempt fails, the script SHALL leave the prior resource in place (or explicitly restore it) rather than leaving the system in a state with neither the old nor the new resource present.

#### Scenario: Replacement succeeds
- **WHEN** a script replaces an existing managed resource and the new registration succeeds
- **THEN** the old resource SHALL be removed and the new one SHALL be present

#### Scenario: Replacement fails
- **WHEN** a script attempts to replace an existing managed resource and the new registration fails
- **THEN** the prior resource SHALL still be present (either never removed, or explicitly restored)
- **AND** the script SHALL report the failure and handle it per the Error Handling requirement

### Requirement: Periodic Re-run Cadence Policy
A script SHALL use `run_onchange_` with a `home/.chezmoitemplates/time-bucket`-based trigger comment, instead of `run_once_`, when periodic re-execution provides real value: self-healing credential/session state, catching version drift, or re-asserting configuration that can be reset by external events (e.g. an OS upgrade). A script SHALL remain `run_once_` when it is a genuinely one-shot bootstrap step whose outcome does not spontaneously drift, or whose internal logic only ever installs and never re-checks/upgrades on re-run (converting such a script would add re-execution overhead with no behavioral effect).

#### Scenario: Script re-verifies credential or session state
- **WHEN** a script's own logic already re-validates a session, token, or credential and can self-heal (re-login, re-key) if that state has gone stale
- **THEN** the script SHALL be `run_onchange_` with a cadence comment, so that re-validation logic actually gets a chance to run again after the first successful apply

#### Scenario: Script re-asserts OS-level configuration
- **WHEN** a script applies idempotent configuration (e.g. `defaults write`) that can be reset by external events such as a macOS upgrade
- **THEN** the script SHALL be `run_onchange_` with a cadence comment long enough to avoid nuisance re-runs of any visible side effect (e.g. 90 days for settings that only drift across OS upgrades)

#### Scenario: Script only ever installs, never upgrades, on re-run
- **WHEN** a script's own logic exits early (skip) once its target is detected as installed, with no code path that would act differently on a later re-run
- **THEN** the script SHALL remain `run_once_`, since converting it to `run_onchange_` would not change its behavior on subsequent applies

#### Scenario: Script is an interactive, one-shot bootstrap step
- **WHEN** a script requires manual user interaction (e.g. a browser-driven installer with `wait_for_app_installation`/`prompt_ready`) and the resource it installs does not spontaneously go missing after installation
- **THEN** the script SHALL remain `run_once_`, and MAY carry a one-line comment stating why periodic re-run was not chosen

#### Scenario: Cadence choice is documented in the trigger comment
- **WHEN** a script is converted to `run_onchange_` for this reason
- **THEN** its trigger comment SHALL state the chosen cadence in days and SHALL use the `time-bucket` partial (`{{ includeTemplate "time-bucket" (dict "days" N) }}`), not a hand-rolled date calculation

#### Scenario: run_once_ rationale is documented
- **WHEN** a script remains `run_once_` after this policy is applied
- **THEN** it SHALL carry a one-line comment near the top of the file explaining why periodic re-run was not chosen

## Design Decisions

### 10-Point Range Grouping Rationale
The 10-point range system (00-09, 10-19, 20-29, etc.) provides:
- Clear categorical grouping of related scripts by tens digit
- Flexible spacing within each range (numbers don't have to be consecutive)
- Room for future insertions between existing scripts
- Visual clarity in directory listings

### Current Script Inventory
The following scripts are currently implemented, listed in execution order within each stage. The filenames in `home/.chezmoiscripts/` are authoritative:

**System Foundation (00-09):**
- `install-rosetta`: Install Rosetta 2 (Apple Silicon compatibility)

**Development Toolchains (10-19):**
- `install-rust`: Install Rust (programming language runtime, requires `dev` tag)

**Package Management (20-29):**
- `install-sdkman`: Install SDKMAN (Java SDK manager, requires `dev` tag)
- `install-uv`: Install uv (Python package manager)
- `ensure-metal-toolchain`: Ensure the Xcode Metal compiler toolchain is available, gated on a Metal-dependent formula being present in the resolved `brews` for the active tag set
- `install-packages`: Brew bundle install essential packages from packages.yaml
- `install-sdks`: Install SDKs via SDKMAN from packages.yaml (requires `dev` tag)
- `install-tools`: Install UV tools from packages.yaml
- `install-bun-packages`: Install Bun global packages from packages.yaml
- `install-cargo-packages`: Install Rust crates via Cargo from packages.yaml (requires `dev` tag)
- `brew-bundle-install`: Install machine-specific Homebrew packages (Brewfile)

**Environment Managers & AI Tooling (30-39):**
- `install-nvm`: Install nvm (Node Version Manager)
- `install-claude-code`: Install Claude Code (AI coding assistant, requires `ai` tag)
- `install-claude-skills`: Install Claude Code skills (requires `ai` tag)
- `install-claude-mcp-servers`: Install Claude Code MCP servers (requires `ai` tag)
- `install-claude-plugins`: Install Claude Code plugins (requires `ai` tag)
- `scan-claude-skills`: Scan Claude Code skills with SkillSpector (requires `ai` tag)
- `install-codex-cli`: Install Codex CLI (requires `ai` tag)
- `install-herdr-core`: Install herdr-core (requires `ai` tag)
- `install-bicep-cli`: Install the Bicep CLI through the Azure CLI (requires `dev` tag)

**Environment Setup (40-49):**
- `load-claude-launchagent`: Load Claude Code LaunchAgent
- `build-hcom-from-source`: Build hcom from source (requires `dev` tag)
- `build-freshbooks-mcp-server`: Build freshbooks-mcp-server (requires `ai`+`dev` tags, needs nvm from `install-nvm`)
- `setup-age-key`: Install the age private key that decrypts SOPS files (requires KeePassXC and `dev` tag)
- `migrate-claude-md-symlinks`: Remove legacy per-profile `CLAUDE.md` symlinks (requires `ai` tag)
- `setup-github-auth`: Setup GitHub authentication (git, GHCR, GitHub CLI; requires KeePassXC)
- `setup-ssh-github`: Setup SSH GitHub authentication (SSH key + commit signing; requires KeePassXC)
- `setup-azure-auth`: Setup Azure DevOps authentication for the work account (requires KeePassXC and `work` tag)
- `setup-azure-auth-personal`: Setup Azure DevOps authentication for the personal account (requires KeePassXC and `dev` tag)
- `setup-ccenv`: Bootstrap ccenv profile state

**System Configuration (80-99):**
- `setup-microsoft-defender`: Setup Microsoft Defender (security configuration, requires `work` tag)
- `setup-global-protect`: Setup Global Protect VPN (work tag, manual installation)
- `login-atuin`: Login to Atuin shell history sync (requires KeePassXC)
- `configure-system-defaults`: Configure system defaults (macOS preferences including iTerm2)
- `setup-remote-login`: Enable Remote Login (machine-specific)
- `update-hosts`: Update hosts file (system-level modifications)
- `setup-cloudflare-tunnel`: Setup Cloudflare Tunnel (machine-specific tunnel management)
- `setup-syncthing-folders`: Setup Syncthing folders (file synchronization service)
- `restart-syncthing`: Restart Syncthing (file synchronization service)
- `report-script-failures`: List the failures and warnings that scripts recorded during the apply

### Template-Based Scripts
All scripts are templates to enable:
- Platform-specific conditional logic
- Tag-based selective execution
- Access to chezmoi variables and functions
- Dynamic configuration based on machine state

### Separate Before/After Execution
Scripts can execute before or after dotfile application to:
- Install prerequisites before files are written (e.g., Homebrew)
- Configure applications after dotfiles are in place (e.g., system defaults)
- Ensure proper dependency ordering
