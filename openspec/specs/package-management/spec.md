# Package Management System

## Purpose
The package management system provides a unified approach for installing packages across different ecosystems, all defined in a single `packages.yaml` file:
- **Homebrew**: System packages, applications, and CLI tools (essential tag-based + machine-specific)
- **UV Tools**: Python-based CLI tools and utilities (tag-based, within `packages.yaml`)
- **Bun Global Packages**: JavaScript/TypeScript CLI tools and utilities (tag-based, within `packages.yaml`)
- **SDKMAN SDKs**: JVM ecosystem SDKs and build tools (tag-based, within `packages.yaml`, requires `dev` tag)
## Requirements
### Requirement: Central Package Definition
All packages SHALL be defined in `home/.chezmoidata/packages.yaml` organized by platform and tag.

#### Scenario: Platform-based package organization
- **WHEN** packages are defined for the darwin platform
- **THEN** the YAML structure SHALL include `packages.darwin` with nested tag categories

#### Scenario: Tag-based package categories
- **WHEN** packages are categorized by tags (core, dev, ai, work, personal, datascience, mobile)
- **THEN** each tag SHALL contain separate lists for `taps`, `brews`, `casks`, `mas`, `sdkman`, `uv`, and `bun` packages

### Requirement: Tag-Based Package Selection
Package installation SHALL be controlled by user-selected tags during chezmoi initialization.

#### Scenario: Core packages always installed
- **WHEN** chezmoi applies configuration
- **THEN** packages in the `core` tag SHALL be installed regardless of other selected tags

#### Scenario: Optional tag packages
- **WHEN** a user selects the `dev` tag
- **THEN** only packages in `core` and `dev` tags SHALL be installed
- **AND** packages in unselected tags SHALL be skipped

#### Scenario: Multiple tag selection
- **WHEN** a user selects tags `core,dev,ai,personal`
- **THEN** packages from all four tag categories SHALL be installed

### Requirement: Homebrew Package Types
The system SHALL support all Homebrew package types: taps, brews (formulae), casks, and Mac App Store apps.

#### Scenario: Homebrew tap installation
- **WHEN** a tap is defined in `packages.yaml` under the `taps` key
- **THEN** the tap SHALL be added via `brew tap` before installing packages from that tap

#### Scenario: Formula installation
- **WHEN** a package is listed under `brews`
- **THEN** it SHALL be installed via `brew install <package>`
- **AND** the package name MAY be a fully-qualified `owner/tap/formula` string when formula-level trust is required

#### Scenario: Cask installation
- **WHEN** an application is listed under `casks`
- **THEN** it SHALL be installed via `brew install --cask <package>`
- **AND** the cask name MAY be a fully-qualified `owner/tap/cask` string when formula-level trust is required

#### Scenario: Mac App Store installation
- **WHEN** an app is listed under `mas` with format `"App Name", id: 123456`
- **THEN** it SHALL be installed via `mas install 123456`

### Requirement: Homebrew Tap Trust Declarations
The `packages.yaml` file SHALL include a `packages.darwin.trusted` list identifying which tap names, formula names, and cask names require `, trusted: true` in the generated Brewfile.

#### Scenario: Trusted set defined at darwin level
- **WHEN** `packages.yaml` is parsed
- **THEN** `packages.darwin.trusted` SHALL exist as a flat list of strings
- **AND** each entry SHALL be either a tap name (`owner/tap`) or a fully-qualified formula/cask name (`owner/tap/formula`)

#### Scenario: Tap-level trust covers all formulae from that tap
- **WHEN** a tap name appears in `packages.darwin.trusted`
- **THEN** the generated Brewfile SHALL output `tap "<name>", trusted: true` for that tap
- **AND** formulae and casks from that tap SHALL NOT require individual entries in the trusted set

#### Scenario: Formula-level trust for unmanaged taps
- **WHEN** a formula is installed from a tap that is not declared as a standalone tap entry
- **THEN** the fully-qualified formula name (`owner/tap/formula`) SHALL appear in `packages.darwin.trusted`
- **AND** the generated Brewfile SHALL output `brew "<owner/tap/formula>", trusted: true`

#### Scenario: Cask-level trust using fully-qualified name
- **WHEN** a cask requires formula-level trust
- **THEN** its entry in the `casks` list SHALL use the fully-qualified name (`owner/tap/cask`)
- **AND** that fully-qualified name SHALL appear in `packages.darwin.trusted`
- **AND** the generated Brewfile SHALL output `cask "<owner/tap/cask>", trusted: true`

#### Scenario: Untrusted entry produces no annotation
- **WHEN** an entry does not appear in `packages.darwin.trusted`
- **THEN** the generated Brewfile SHALL output the entry without `, trusted: true`

### Requirement: Uniform String Format for Package Lists
All entries in `taps`, `brews`, and `casks` lists in `packages.yaml` SHALL be plain strings. Dict-format entries (`{name: ..., trusted: true}`) SHALL NOT be used.

#### Scenario: Taps list contains only strings
- **WHEN** `packages.yaml` is read
- **THEN** every entry in any `taps` list SHALL be a plain YAML string
- **AND** no entry SHALL be a YAML mapping

#### Scenario: Brews list contains only strings
- **WHEN** `packages.yaml` is read
- **THEN** every entry in any `brews` list SHALL be a plain YAML string

#### Scenario: Casks list contains only strings
- **WHEN** `packages.yaml` is read
- **THEN** every entry in any `casks` list SHALL be a plain YAML string

### Requirement: Brewfile Trust Annotation in Generated Output
The Brewfile heredoc generated by `install-packages` SHALL append `, trusted: true` to any tap, brew, or cask line whose name appears in `packages.darwin.trusted`.

#### Scenario: Trust annotation appended to tap line
- **WHEN** the template renders a tap entry
- **AND** the tap name is in `packages.darwin.trusted`
- **THEN** the output line SHALL be `tap "<name>", trusted: true`

#### Scenario: Trust annotation appended to brew line
- **WHEN** the template renders a brew entry
- **AND** the brew name is in `packages.darwin.trusted`
- **THEN** the output line SHALL be `brew "<name>", trusted: true`

#### Scenario: Trust annotation appended to cask line
- **WHEN** the template renders a cask entry
- **AND** the cask name is in `packages.darwin.trusted`
- **THEN** the output line SHALL be `cask "<name>", trusted: true`

#### Scenario: Pre-tap bash section omits trust
- **WHEN** the pre-tap section runs `brew tap` commands before `brew bundle`
- **THEN** no trust flag SHALL be appended to `brew tap` commands
- **AND** the `brew tap` CLI output SHALL be unaffected by the trusted set

### Requirement: Machine-Specific Brewfiles
Additional packages SHALL be defined in machine-specific Brewfiles located in the `brewfiles/` directory.

#### Scenario: Machine-specific Brewfile location
- **WHEN** the machine configuration specifies `brewfile: mbp-brewfile`
- **THEN** the system SHALL use `brewfiles/mbp-brewfile` for additional packages

#### Scenario: Brewfile symlinking
- **WHEN** chezmoi applies configuration
- **THEN** the machine-specific Brewfile SHALL be symlinked to `~/Brewfile`
- **AND** SHALL be accessible for manual `brew bundle` operations

### Requirement: User Confirmation for Additional Packages
Installing a missing package declared in `packages.yaml` SHALL proceed unconditionally and silently in `install-packages`, regardless of package type. Installing a missing package declared in a machine-specific Brewfile SHALL require explicit user confirmation in `brew-bundle-install`, gated on a missing-only `brew bundle check --no-upgrade` against that Brewfile. Upgrading a package that is already installed but outdated SHALL require explicit user confirmation in both scripts. Each script SHALL gate its upgrade prompt on a `brew bundle check` run against its full declared package set after the missing-item step completes, not on whether any package category is non-empty, and SHALL offer that prompt only when a `brew bundle check --no-upgrade` against the same set passes (nothing still missing).

#### Scenario: Confirmation prompt for core casks
- **WHEN** `packages.yaml` resolves one or more cask entries for the active tag set
- **THEN** the script SHALL install them via `brew bundle install --no-upgrade` without displaying a dedicated cask confirmation prompt
- **AND** any such cask found outdated (already installed, not current) by the combined `brew bundle check` SHALL be covered only by `install-packages`'s single combined upgrade prompt, shared with taps, formulae, and mas — not an independent cask-only prompt
- **AND** WHEN that combined check instead passes (nothing in any category outdated) THEN no prompt SHALL be displayed at all

#### Scenario: Confirmation prompt for core mas
- **WHEN** `packages.yaml` resolves one or more `mas` entries for the active tag set
- **THEN** the script SHALL install them via `brew bundle install --no-upgrade` without displaying a dedicated `mas` confirmation prompt
- **AND** any such `mas` entry found outdated by the combined `brew bundle check` SHALL be covered only by `install-packages`'s single combined upgrade prompt, shared with taps, formulae, and casks — not an independent mas-only prompt

#### Scenario: Confirmation prompt
- **WHEN** a machine-specific Brewfile contains entries that are not yet installed
- **THEN** `brew-bundle-install` SHALL print the missing entries reported by `brew bundle check --no-upgrade --verbose` and prompt the user to confirm installing them, via its own prompt independent of `install-packages`
- **AND** SHALL run `brew bundle install --no-upgrade` against that Brewfile only if the user confirms
- **AND** SHALL separately prompt for upgrade confirmation only when a subsequent `brew bundle check` against that Brewfile finds something already-installed but outdated

#### Scenario: Machine Brewfile install declined
- **WHEN** the user declines `brew-bundle-install`'s missing-package install prompt, or stdin is not a TTY
- **THEN** `brew-bundle-install` SHALL skip the missing-item install without invoking `brew bundle install`
- **AND** SHALL continue to the upgrade check

#### Scenario: Packages still missing after the install step
- **WHEN** a missing-only `brew bundle check --no-upgrade` still fails after the missing-item step, because an install failed or the user declined `brew-bundle-install`'s install prompt
- **THEN** the script SHALL skip the upgrade prompt and print a `print_message "skip"` notice that packages are still missing
- **AND** SHALL NOT describe the still-missing packages as having updates available

#### Scenario: Confirmation denied
- **WHEN** the user declines a script's confirmation prompt
- **THEN** the script SHALL skip only the step that prompt gated
- **AND** SHALL continue with other setup tasks
- **AND** SHALL exit 0 so chezmoi records the script as successfully run, not as failed

#### Scenario: Confirmation accepted
- **WHEN** the user confirms a script's upgrade confirmation prompt
- **THEN** the script SHALL run `brew bundle install --upgrade` against that script's full declared set

#### Scenario: No cask packages to install
- **WHEN** the resolved cask bundle for the active tag set is empty
- **THEN** the script SHALL skip the cask install step silently, without attempting a `brew bundle` invocation
- **AND** that empty bundle SHALL contribute nothing to the combined upgrade check

#### Scenario: No mas packages to install
- **WHEN** the resolved `mas` bundle for the active tag set is empty
- **THEN** the script SHALL skip the `mas` install step silently, without attempting a `brew bundle` invocation
- **AND** that empty bundle SHALL contribute nothing to the combined upgrade check

#### Scenario: Confirmation prompts are asked fresh every run
- **WHEN** a script runs on a subsequent `chezmoi apply` invocation
- **THEN** it SHALL display its confirmation prompts again if the corresponding `brew bundle check` still fails at that point
- **AND** SHALL NOT read or write any cached decision from a previous run

#### Scenario: No TTY attached
- **WHEN** stdin is not a TTY when a script reaches any of its confirmation prompts
- **THEN** `read` SHALL return an empty reply immediately
- **AND** the script SHALL treat that as a decline and skip the step that prompt gated
- **AND** SHALL NOT hang waiting for input

### Requirement: Mac App Store Authentication During Installation
The Homebrew installers (`install-packages` and `brew-bundle-install`) SHALL let `mas` report App Store authentication errors during `brew bundle` installation. They SHALL NOT infer App Store authentication from iCloud preferences, omit declared `mas` entries based on those preferences, or automatically set `HOMEBREW_BUNDLE_MAS_SKIP` based on iCloud sign-in state. Existing installation and upgrade confirmation rules SHALL still apply.

#### Scenario: Legacy iCloud preferences missing or empty
- **WHEN** `MobileMeAccounts.plist` is absent, empty, or lacks an `Accounts` or `AccountID` value
- **THEN** neither installer SHALL suppress declared App Store packages or print a signed-out warning based on that preference
- **AND** eligible installation steps SHALL attempt the declared App Store apps through `brew bundle`

#### Scenario: App Store signed in without iCloud
- **WHEN** the user is signed out of iCloud but signed into the App Store
- **THEN** the installers SHALL allow `mas` to install declared App Store apps subject to the existing confirmation rules

#### Scenario: App Store authentication failure
- **WHEN** a `brew bundle` installation invocation fails because `mas` cannot authenticate to the App Store
- **THEN** the installer SHALL retain the command's error output and print the existing bundle failure warning
- **AND** SHALL record the failure with `record_script_failure` so the script retries on the next `chezmoi apply`
- **AND** SHALL exit 0 so the rest of `chezmoi apply` continues

### Requirement: Homebrew Core Bundle Split
`install-packages` SHALL install taps, formulae (`brews`), casks, and `mas` packages via separate `brew bundle install --no-upgrade` invocations — taps+formulae unconditionally, casks only when the active tag set declares any, `mas` only when declared — none of them gated by a confirmation prompt. After those complete, it SHALL run one combined `brew bundle check` across everything declared, and conditionally one combined `brew bundle install --upgrade` across the same set, gated by the prompt defined in "User Confirmation for Additional Packages".

#### Scenario: Three independent bundle invocations
- **WHEN** the script resolves taps, brews, casks, and mas entries for the active tag set
- **THEN** it SHALL run one `brew bundle install --no-upgrade` invocation containing only tap and brew entries, unconditionally
- **AND** SHALL run a second `brew bundle install --no-upgrade` invocation containing only cask entries, when the cask bundle is non-empty
- **AND** SHALL run a third `brew bundle install --no-upgrade` invocation containing only `mas` entries, when the mas bundle is non-empty
- **AND** none of these three invocations SHALL be gated by a confirmation prompt

#### Scenario: Pre-tap step still precedes all three bundles
- **WHEN** the script's existing pre-tap loop runs
- **THEN** it SHALL continue to run before every `brew bundle` invocation — the three missing-item installs, the combined check, and the conditional combined upgrade — so taps are registered before any of them checks or installs casks from those taps

#### Scenario: Declared mas entries remain in every bundle
- **WHEN** the active tag set declares `mas` entries
- **THEN** those entries SHALL be included in the missing-item install, the combined check, and the conditional combined upgrade regardless of iCloud sign-in state

#### Scenario: Each bundle's partial failure is independent
- **WHEN** one of the script's `brew bundle` invocations (the three missing-item installs or the conditional combined upgrade) exits non-zero
- **THEN** the script SHALL emit a warning scoped to that invocation only
- **AND** SHALL NOT affect whether the other invocations run or how their outcomes are reported
- **AND** the combined `brew bundle check` exiting non-zero SHALL NOT itself be treated as a failure — that exit code only signals that the upgrade prompt should be shown

#### Scenario: Combined check runs after missing-item installs
- **WHEN** the script's missing-item install steps (taps+brews, casks, mas) have all completed
- **THEN** the script SHALL run one `brew bundle check --verbose` across the full combined declared set (taps+brews+casks+mas) before deciding whether to display the upgrade confirmation prompt

### Requirement: No Formula Installs on Intel Macs
Homebrew stopped building Intel bottles in September 2026, so installing or upgrading a formula on an Intel Mac can compile it from source. On an Intel Mac, `install-packages` and `brew-bundle-install` SHALL NOT install or upgrade the formulae they declare. This takes precedence over the install and upgrade rules in the other requirements of this spec. Taps, casks, `mas` apps and other Brewfile entries SHALL be handled as on Apple silicon.

#### Scenario: Missing formulae on an Intel Mac
- **WHEN** `install-packages` or `brew-bundle-install` runs on an Intel Mac and a declared formula isn't installed
- **THEN** the script SHALL record the missing formulae with `record_script_warning`, so the end-of-apply summary lists them
- **AND** SHALL NOT install them, count them as missing in its later checks, or record a failure

#### Scenario: Outdated formulae on an Intel Mac
- **WHEN** a declared formula is installed but outdated on an Intel Mac
- **THEN** the script SHALL NOT offer to upgrade it or upgrade it along with other packages

#### Scenario: Apple silicon
- **WHEN** either script runs on an Apple silicon Mac
- **THEN** formulae SHALL be installed and upgraded as the other requirements describe

### Requirement: Idempotent Package Installation
Package installation SHALL be idempotent and safe to re-run.

#### Scenario: Already installed package
- **WHEN** a package is already installed
- **THEN** `brew install` SHALL skip reinstallation
- **AND** SHALL display that the package is already installed

#### Scenario: Package updates
- **WHEN** a package declared in `packages.yaml` or a machine-specific Brewfile is already installed but outdated
- **THEN** it SHALL NOT be upgraded automatically as a side effect of installing missing packages
- **AND** SHALL only be upgraded after its script's combined upgrade confirmation prompt (defined in "User Confirmation for Additional Packages") is accepted

### Requirement: Homebrew Bundle Partial Failure Resilience
The Homebrew package installation script SHALL continue installing successfully-downloadable packages even when one or more packages fail to download or install.

#### Scenario: Single package download failure
- **WHEN** `brew bundle` exits with a non-zero status because one package fails to download
- **THEN** the script SHALL NOT abort
- **AND** all packages that were successfully downloaded SHALL be installed
- **AND** the script SHALL emit a warning via `print_message "warning"` indicating partial failure

#### Scenario: Warning message on partial failure
- **WHEN** `brew bundle` exits with a non-zero status
- **THEN** the script SHALL display a warning message using `print_message "warning"`
- **AND** the message SHALL direct the user to run `chezmoi apply` again after resolving the issue

#### Scenario: Clean run is unaffected
- **WHEN** all packages download and install successfully
- **THEN** `brew bundle` exits with status 0
- **AND** no warning is emitted
- **AND** behavior is identical to the previous implementation

### Requirement: Brew Bundle Failure Propagation
When a `brew bundle` (or `brew update`) invocation fails, `install-packages` and `brew-bundle-install` SHALL record the failure with `record_script_failure <name>` and exit 0, so `chezmoi apply` continues updating files and running later scripts. Each script SHALL embed the `failure-stamp` template for the same name in a comment, so a recorded failure changes the rendered script and chezmoi runs it again on the next apply. A successful run SHALL NOT modify the stamp.

#### Scenario: brew bundle exits non-zero
- **WHEN** `brew bundle` fails due to an invalid or unavailable package
- **THEN** the script SHALL write the current UTC timestamp to `~/.local/state/chezmoi-scripts/<name>.last-failure`
- **AND** SHALL emit a warning via `print_message "warning"`
- **AND** SHALL exit 0 so the remaining `chezmoi apply` work (target file updates, `after` scripts) still runs

#### Scenario: Retry on next apply
- **WHEN** `chezmoi apply` runs after a recorded failure
- **THEN** the rendered script SHALL differ from the previously run content because the embedded stamp value changed
- **AND** chezmoi SHALL run the script again

#### Scenario: brew bundle succeeds
- **WHEN** every `brew bundle` invocation exits with code 0
- **THEN** the script SHALL leave the stamp file unchanged and exit 0
- **AND** the next render SHALL match the content chezmoi last ran, so the script SHALL NOT run again solely because of the stamp

#### Scenario: Required tool missing
- **WHEN** `brew` (or another tool checked by `require_tools`) is not installed
- **THEN** the script SHALL still exit non-zero, since no later step can succeed

### Requirement: Valid Cask References
All cask identifiers in `packages.yaml` SHALL reference casks that exist in the configured taps.

#### Scenario: Invalid cask removed
- **WHEN** a cask identifier does not exist in any configured Homebrew tap
- **THEN** it SHALL be removed from `packages.yaml`
- **AND** a valid alternative identifier SHALL be substituted if one exists

#### Scenario: dotnet-sdk10 replaces dotnet-sdk10-0-200
- **WHEN** the `dev` tag packages are installed
- **THEN** `dotnet-sdk10` SHALL be the only .NET 10 cask installed
- **AND** `dotnet-sdk10-0-200` SHALL NOT appear in the cask list

### Requirement: Homebrew Bootstrap
Homebrew itself SHALL be installed via `remote_install.sh` if not already present. Detection SHALL use the absolute path `$HOMEBREW_PREFIX/bin/brew` rather than `command -v brew`, so the check is PATH-independent. The final `exec` to chezmoi SHALL also use an absolute path.

#### Scenario: Homebrew missing — first run
- **WHEN** `remote_install.sh` runs and `/opt/homebrew/bin/brew` (ARM) or `/usr/local/bin/brew` (Intel) does not exist
- **THEN** the script SHALL install Homebrew via the official installer
- **AND** SHALL add `eval "$(brew shellenv)"` to `~/.zprofile`

#### Scenario: Homebrew exists — repeated run
- **WHEN** `remote_install.sh` is invoked again in the same terminal session (before restarting the shell)
- **THEN** `test -x "$HOMEBREW_PREFIX/bin/brew"` SHALL succeed
- **AND** the script SHALL skip Homebrew installation entirely without re-running the installer

#### Scenario: chezmoi invocation uses absolute path
- **WHEN** `remote_install.sh` reaches the final exec
- **THEN** it SHALL exec `$HOMEBREW_PREFIX/bin/chezmoi` rather than relying on PATH resolution
- **AND** SHALL pass all arguments through unmodified

### Requirement: Package Categories
Packages SHALL be organized into logical categories based on their purpose. Each category MAY contain the following keys: `taps`, `brews`, `casks`, `mas`, `sdkman`, `uv`, `bun`, `cargo`, `brew_env`, and `brew_args`.

#### Scenario: Core packages
- **WHEN** packages are essential for basic system operation
- **THEN** they SHALL be placed in the `core` tag category

#### Scenario: Development packages
- **WHEN** packages are development tools (docker, IDEs, language tools)
- **THEN** they SHALL be placed in the `dev` tag category

#### Scenario: AI/ML packages
- **WHEN** packages are AI or machine learning related (Claude, Ollama, LM Studio)
- **THEN** they SHALL be placed in the `ai` tag category

#### Scenario: Work packages
- **WHEN** packages are enterprise or work-specific tools (Teams, Workspaces)
- **THEN** they SHALL be placed in the `work` tag category

#### Scenario: Personal packages
- **WHEN** packages are personal productivity tools
- **THEN** they SHALL be placed in the `personal` tag category

#### Scenario: Data science packages
- **WHEN** packages are data analysis tools (R, RStudio, csvkit)
- **THEN** they SHALL be placed in the `datascience` tag category

#### Scenario: Mobile/network packages
- **WHEN** packages are VPN or network tools (Tunnelblick, WireGuard)
- **THEN** they SHALL be placed in the `mobile` tag category

#### Scenario: brew_args scoped to brews only
- **WHEN** a category declares `brew_args`
- **THEN** its keys SHALL refer to entries in that category's or another active category's `brews` list
- **AND** `brew_args` SHALL NOT be used to attach install flags to `casks`, `taps`, or `mas` entries

### Requirement: Category-Level Brew Install Environment Variables
Any tag category in `packages.yaml` MAY declare an optional `brew_env` key containing a string-to-string map of environment variable names to values. These variables SHALL be exported into the shell environment before `brew bundle` runs, making them available to all Homebrew formula and cask installations in that bundle run.

#### Scenario: brew_env declared in an active category
- **WHEN** a tag category is active
- **AND** that category contains a `brew_env` key with one or more key-value pairs
- **THEN** each key-value pair SHALL be exported as a shell environment variable before `brew bundle` executes
- **AND** the variable SHALL apply to all formulae and casks installed in that bundle run

#### Scenario: brew_env absent from a category
- **WHEN** a tag category does not contain a `brew_env` key
- **THEN** no additional environment variables SHALL be exported for that category
- **AND** the category's brews, casks, and taps SHALL install exactly as before

#### Scenario: brew_env present in multiple active categories
- **WHEN** two or more active categories each declare `brew_env`
- **THEN** all key-value pairs from all active categories SHALL be collected
- **AND** if the same key appears in multiple categories, the value from the last active category in iteration order SHALL win
- **AND** the collected vars SHALL be exported before `brew bundle` runs

#### Scenario: brew_env values are properly quoted
- **WHEN** a `brew_env` value is exported into the shell environment
- **THEN** the value SHALL be shell-quoted to prevent word-splitting or globbing

#### Scenario: env vars are ephemeral to the script
- **WHEN** the `install-packages` script completes
- **THEN** all exported `brew_env` variables SHALL exist only in that script's process environment
- **AND** SHALL NOT be persisted to any shell profile or subsequent scripts

#### Scenario: brew_env for Microsoft SQL packages
- **WHEN** the `work` tag is active
- **AND** `packages.darwin.work.brew_env` contains `HOMEBREW_ACCEPT_EULA: "Y"`
- **THEN** `HOMEBREW_ACCEPT_EULA=Y` SHALL be exported before `brew bundle`
- **AND** `msodbcsql18` and `mssql-tools18` SHALL install without requiring manual EULA acceptance

### Requirement: Static Package Data File
The `packages.yaml` file SHALL be a static file, not a template.

#### Scenario: Pre-template availability
- **WHEN** chezmoi's template engine initializes
- **THEN** `packages.yaml` MUST exist and be parseable
- **AND** SHALL NOT require template processing

### Requirement: Claude Code Native Installation
The system SHALL support native installation of Claude Code (Anthropic's AI coding assistant) when the `ai` tag is selected.

#### Scenario: Fresh Claude Code installation on macOS
- **WHEN** chezmoi applies configuration on macOS
- **AND** the `ai` tag is selected
- **AND** Claude Code is not already installed
- **THEN** the installation script SHALL execute `curl -fsSL https://claude.ai/install.sh | bash`
- **AND** SHALL verify installation by running `claude --version`
- **AND** SHALL display success message upon completion

#### Scenario: Claude Code already installed
- **WHEN** the installation script runs
- **AND** the `claude` command is already available in PATH
- **THEN** the script SHALL skip installation
- **AND** SHALL display a skip message indicating Claude Code is already present
- **AND** SHALL exit successfully without errors

#### Scenario: Installation without ai tag
- **WHEN** chezmoi applies configuration
- **AND** the `ai` tag is NOT selected
- **THEN** the Claude Code installation script SHALL not execute
- **AND** no Claude Code installation SHALL occur

#### Scenario: Platform detection for installation
- **WHEN** the installation script runs
- **AND** the platform is macOS (darwin)
- **THEN** the script SHALL use the native install command for Unix-like systems
- **AND** SHALL install the binary to `~/.local/bin/claude`

#### Scenario: Linux/WSL installation support
- **WHEN** the installation script runs
- **AND** the platform is Linux or WSL
- **THEN** the script SHALL use the same native install command
- **AND** SHALL support Ubuntu 20.04+, Debian 10+, and compatible distributions
- **AND** SHALL install the binary to `~/.local/bin/claude`

#### Scenario: Installation failure handling
- **WHEN** the Claude Code installation command fails
- **THEN** the script SHALL display an error message using `print_message "error"`
- **AND** SHALL record the failure and exit 0, per the Error Handling requirement in `script-execution`
- **AND** SHALL provide troubleshooting guidance

#### Scenario: Post-installation verification
- **WHEN** Claude Code installation completes successfully
- **THEN** the script SHALL verify the `claude` command is available
- **AND** SHALL run `claude --version` to confirm successful installation
- **AND** SHALL display the installed version number

### Requirement: Claude Code Script Execution Order
The Claude Code installation script SHALL execute in the proper sequence within the development toolchain setup.

#### Scenario: Script execution order
- **WHEN** chezmoi runs installation scripts
- **THEN** Claude Code installation SHALL execute:
  - **AFTER** nvm installation
  - **BEFORE** the environment setup stage (40-49), which includes authentication
- **AND** SHALL be positioned in the "Environment Managers" category (30-39)

#### Scenario: Installation dependencies
- **WHEN** the Claude Code installation script executes
- **THEN** the system SHALL have curl available (from core packages)
- **AND** SHALL have bash available (system default)
- **AND** SHALL NOT require Node.js or other language runtimes

### Requirement: Claude Code Integration with Shared Utilities
The Claude Code installation script SHALL use the shared utility functions for consistent messaging and behavior.

#### Scenario: Shared utility usage
- **WHEN** the Claude Code installation script executes
- **THEN** it SHALL source `scripts/shared-utils.sh`
- **AND** SHALL use `print_message()` for all user-facing output
- **AND** SHALL follow standard messaging conventions (info, success, warning, error, skip)

#### Scenario: Idempotent execution
- **WHEN** the Claude Code installation script runs multiple times
- **THEN** it SHALL safely detect existing installations
- **AND** SHALL not cause errors or duplicate installations
- **AND** SHALL maintain system stability

### Requirement: Claude Code Configuration Management
The system SHALL provide Claude Code with proper configuration and state management.

#### Scenario: Installation directory structure
- **WHEN** Claude Code is installed via the native method
- **THEN** the binary SHALL be placed at `~/.local/bin/claude`
- **AND** configuration SHALL be stored in `~/.claude-code/`
- **AND** user settings SHALL be stored in `~/.claude/`

#### Scenario: Auto-update behavior
- **WHEN** Claude Code is installed
- **THEN** auto-updates SHALL be enabled by default
- **AND** updates SHALL check on startup and periodically while running
- **AND** users MAY disable auto-updates via `DISABLE_AUTOUPDATER=1` environment variable

#### Scenario: PATH configuration
- **WHEN** Claude Code is installed to `~/.local/bin/`
- **THEN** the directory SHALL be included in the user's PATH
- **AND** the `claude` command SHALL be immediately accessible
- **AND** SHALL work without requiring shell restart

### Requirement: UV Installation
The `uv` package manager SHALL be installed before UV tools are installed.

#### Scenario: UV not present
- **WHEN** chezmoi applies configuration and `uv` is not installed
- **THEN** the system SHALL install `uv` via the official Astral.sh installer
- **AND** SHALL run before Homebrew package installation and UV tool installation

#### Scenario: UV already installed
- **WHEN** `uv` is already present on the system
- **THEN** the installation script SHALL skip reinstallation and self-update instead

### Requirement: UV Tool Definition
UV tools SHALL be defined within tag categories in `home/.chezmoidata/packages.yaml` using the `uv` key.

#### Scenario: Tool organization structure
- **WHEN** tools are defined in `packages.yaml`
- **THEN** the YAML structure SHALL include `packages.darwin.<tag>.uv` with lists of tool specifications

#### Scenario: Tool specification formats
- **WHEN** a tool is defined
- **THEN** it SHALL use one of these formats:
  - Simple package name: `"package-name"`
  - Git repository: `"git+https://github.com/org/repo@latest"`
  - Version-pinned: `"package-name==1.0.0"`

### Requirement: Tag-Based UV Tool Selection
UV tool installation SHALL be controlled by user-selected tags.

#### Scenario: Tag-conditional tools
- **WHEN** a user selects the `ai` tag
- **THEN** tools in the `ai` tag's `uv` list SHALL be installed
- **AND** tools in unselected tag categories SHALL be skipped

#### Scenario: Multiple tool categories
- **WHEN** a user selects tags `core,dev,ai`
- **THEN** UV tools from all three tag categories SHALL be installed via `uv tool install`

### Requirement: UV Tool Installation Script
UV tools SHALL be installed via a `run_onchange_before` script, `install-tools`.

#### Scenario: Tool installation execution
- **WHEN** the tool installation script runs
- **THEN** it SHALL execute `uv tool install <tool>` for each selected tool
- **AND** SHALL re-run whenever the script content or `packages.yaml` changes

#### Scenario: Tool installation idempotency
- **WHEN** a tool is already installed
- **THEN** `uv tool install` SHALL skip reinstallation or upgrade the tool
- **AND** SHALL continue with remaining tools

### Requirement: UV Tool Categories
UV tools SHALL be organized within the same tag categories as Homebrew packages in `packages.yaml`.

#### Scenario: AI tool category
- **WHEN** a tool is AI-related (claude-monitor, zsh-llm-suggestions)
- **THEN** it SHALL be placed under the `ai` tag's `uv` list in `packages.yaml`

#### Scenario: Development tool category
- **WHEN** a tool is development-related (linters, formatters, build tools)
- **THEN** it SHALL be placed under the `dev` tag's `uv` list in `packages.yaml`

#### Scenario: Core tool category
- **WHEN** a tool is essential for basic operations
- **THEN** it SHALL be placed under the `core` tag's `uv` list in `packages.yaml`

### Requirement: Bun Global Package Definition
Bun global packages SHALL be defined within tag categories in `home/.chezmoidata/packages.yaml` using the `bun` key.

#### Scenario: Package organization structure
- **WHEN** bun packages are defined in `packages.yaml`
- **THEN** the YAML structure SHALL include `packages.darwin.<tag>.bun` with lists of package names

#### Scenario: Package specification format
- **WHEN** a bun package is defined
- **THEN** it SHALL use a simple package name format: `"package-name"`

### Requirement: Tag-Based Bun Package Selection
Bun global package installation SHALL be controlled by user-selected tags.

#### Scenario: Tag-conditional packages
- **WHEN** a user selects the `ai` tag
- **THEN** packages in the `ai` tag's `bun` list SHALL be installed
- **AND** packages in unselected tag categories SHALL be skipped

#### Scenario: Multiple package categories
- **WHEN** a user selects tags `core,dev,ai`
- **THEN** bun packages from all three tag categories SHALL be installed via `bun add -g`

### Requirement: Bun Global Package Installation Script
Bun global packages SHALL be installed via a `run_onchange_before` script, `install-bun-packages`.

#### Scenario: Package installation execution
- **WHEN** the bun package installation script runs
- **THEN** it SHALL execute `bun add -g <package>` for each selected package
- **AND** SHALL re-run whenever the script content or `packages.yaml` changes

#### Scenario: Package installation idempotency
- **WHEN** a package is already installed globally
- **THEN** `bun add -g` SHALL skip reinstallation or upgrade the package
- **AND** SHALL continue with remaining packages

#### Scenario: Bun availability
- **WHEN** the bun package installation script runs
- **THEN** bun SHALL already be available via Homebrew (installed by `install-packages` as a core brew)
- **AND** the script SHALL validate bun is present using `require_tools`

### Requirement: Bun Package Categories
Bun packages SHALL be organized within the same tag categories as other package types in `packages.yaml`.

#### Scenario: AI package category
- **WHEN** a package is AI-related (ralph-tui)
- **THEN** it SHALL be placed under the `ai` tag's `bun` list in `packages.yaml`

#### Scenario: Development package category
- **WHEN** a package is development-related
- **THEN** it SHALL be placed under the `dev` tag's `bun` list in `packages.yaml`

#### Scenario: Core package category
- **WHEN** a package is essential for basic operations
- **THEN** it SHALL be placed under the `core` tag's `bun` list in `packages.yaml`

### Requirement: Cargo Package Definition
Cargo packages SHALL be defined within tag categories in `home/.chezmoidata/packages.yaml` using the `cargo` key.

#### Scenario: Package organization structure
- **WHEN** cargo packages are defined in `packages.yaml`
- **THEN** the YAML structure SHALL include `packages.darwin.<tag>.cargo` with lists of install specifications

#### Scenario: Package specification format — crates.io
- **WHEN** a cargo package from crates.io is defined
- **THEN** it SHALL use a bare package name: `"ripgrep"`

#### Scenario: Package specification format — git source
- **WHEN** a cargo package is sourced from a git repository
- **THEN** it SHALL use the full flag string: `"--git https://github.com/org/repo.git"`

### Requirement: Tag-Based Cargo Package Selection
Cargo package installation SHALL be controlled by user-selected tags, with `dev` as a hard prerequisite.

#### Scenario: Dev tag required for any cargo installation
- **WHEN** the `dev` tag is NOT selected
- **THEN** the cargo package installation script SHALL skip execution entirely
- **AND** no `cargo install` commands SHALL run

#### Scenario: Tag-conditional packages
- **WHEN** the `dev` tag is selected and the `ai` tag is also selected
- **THEN** packages in the `ai` tag's `cargo` list SHALL be installed
- **AND** packages in unselected tag categories SHALL be skipped

#### Scenario: Multiple cargo package categories
- **WHEN** a user selects tags `dev,ai,work`
- **THEN** cargo packages from both `ai` and `work` tag categories SHALL be installed
- **AND** packages from unselected categories SHALL be skipped

### Requirement: Cargo Package Installation Script
Cargo packages SHALL be installed via a `run_onchange_before` script, `install-cargo-packages`.

#### Scenario: Script execution timing
- **WHEN** chezmoi applies configuration
- **THEN** cargo package installation SHALL run BEFORE dotfiles are applied (`run_onchange_before`)
- **AND** SHALL execute between Bun packages and the machine-specific Brewfile

#### Scenario: Cargo environment initialization
- **WHEN** the cargo installation script runs
- **THEN** it SHALL source `~/.cargo/env` before invoking any `cargo` commands
- **AND** SHALL ensure the `cargo` binary is on PATH

#### Scenario: Package installation execution
- **WHEN** the cargo installation script runs with eligible packages
- **THEN** it SHALL execute `cargo install <spec>` for each selected package
- **AND** SHALL re-run whenever the script content or `packages.yaml` changes

#### Scenario: Cargo availability check
- **WHEN** the cargo installation script runs
- **THEN** it SHALL validate `cargo` is available using `require_tools cargo`
- **AND** SHALL exit cleanly with an error message if `cargo` is not found

#### Scenario: Package installation idempotency
- **WHEN** a cargo package is already installed at the current version
- **THEN** `cargo install` SHALL report already-installed status
- **AND** SHALL continue with remaining packages without error

### Requirement: Cargo Package Categories
Cargo packages SHALL be organized within the same tag categories as other package types in `packages.yaml`.

#### Scenario: AI package category
- **WHEN** a package is AI-workflow-related (e.g., beads_rust)
- **THEN** it SHALL be placed under the `ai` tag's `cargo` list in `packages.yaml`

#### Scenario: Development package category
- **WHEN** a package is a Rust development tool
- **THEN** it SHALL be placed under the `dev` tag's `cargo` list in `packages.yaml`

### Requirement: SDKMAN Installation
SDKMAN SHALL be installed before SDKs are installed, and only on machines with the `dev` tag. Because macOS ships Bash 3.2 and SDKMAN's installer requires Bash 4+, a modern Bash SHALL be provisioned inline before invoking the SDKMAN installer.

#### Scenario: SDKMAN installation with dev tag
- **WHEN** chezmoi applies configuration with the `dev` tag selected
- **THEN** the system SHALL install SDKMAN via the official installer
- **AND** SHALL run first in the package management stage (20-29)

#### Scenario: Modern bash provisioned before SDKMAN installer
- **WHEN** the SDKMAN install script runs on a fresh macOS machine
- **AND** `/opt/homebrew/bin/bash` does not exist
- **THEN** the script SHALL run `brew install bash` before invoking the SDKMAN installer
- **AND** SHALL pipe the SDKMAN installer to `/opt/homebrew/bin/bash`

#### Scenario: Modern bash already present
- **WHEN** `/opt/homebrew/bin/bash` already exists
- **THEN** the script SHALL skip `brew install bash`
- **AND** SHALL pipe the SDKMAN installer to `/opt/homebrew/bin/bash`

#### Scenario: SDKMAN skipped without dev tag
- **WHEN** the `dev` tag is not selected
- **THEN** SDKMAN installation SHALL be skipped entirely

#### Scenario: SDKMAN already installed
- **WHEN** SDKMAN is already present on the system
- **THEN** the installation script SHALL skip reinstallation

### Requirement: SDK Definition
SDKs SHALL be defined within the `dev` tag in `home/.chezmoidata/packages.yaml` using the `sdkman` key.

#### Scenario: SDK organization structure
- **WHEN** SDKs are defined in `packages.yaml`
- **THEN** the YAML structure SHALL include `packages.darwin.dev.sdkman` with a list of SDK specifications

#### Scenario: SDK specification format
- **WHEN** an SDK is defined
- **THEN** it SHALL use the format: `"sdk-name version-identifier"`
- **EXAMPLE**: `"java 25-tem"`, `"java 8.0.462-zulu"`, `"liquibase"`

### Requirement: Tag-Based SDK Selection
SDK installation SHALL require the `dev` tag.

#### Scenario: Dev tag required
- **WHEN** SDKs are being installed
- **THEN** the `dev` tag MUST be selected
- **AND** the installation script SHALL skip execution if `dev` tag is not present

#### Scenario: Development SDK category
- **WHEN** SDKs are listed under `packages.darwin.dev.sdkman`
- **THEN** they SHALL be installed when the `dev` tag is selected

### Requirement: SDK Installation Script
SDKs SHALL be installed via a `run_onchange_before` script, `install-sdks`.

#### Scenario: SDK installation execution
- **WHEN** the SDK installation script runs with `dev` tag
- **THEN** it SHALL execute `sdk install <sdk> <version>` for each defined SDK
- **AND** SHALL re-run whenever the script content or `packages.yaml` changes

#### Scenario: SDK installation idempotency
- **WHEN** an SDK version is already installed
- **THEN** `sdk install` SHALL skip reinstallation
- **AND** SHALL display that the SDK is already installed

### Requirement: SDKMAN Shell Integration
SDKMAN SHALL be initialized in shell profiles to make SDKs available in interactive sessions.

#### Scenario: Shell profile initialization
- **WHEN** a shell profile (.bash_profile, .zshrc) is loaded
- **THEN** it SHALL source `~/.sdkman/bin/sdkman-init.sh` if it exists
- **AND** SHALL set `SDKMAN_DIR` environment variable

#### Scenario: Conditional shell integration
- **WHEN** the `dev` tag is not selected
- **THEN** SDKMAN initialization SHALL NOT be included in shell profiles

### Requirement: Conda Shell Integration
Conda (installed via the `miniforge` cask under the `datascience` tag) SHALL be initialized in shell profiles only when the `datascience` tag is selected.

#### Scenario: Shell profile conda initialization
- **WHEN** the `datascience` tag is selected
- **THEN** `home/dot_zshrc.tmpl` SHALL initialize the Conda shell hook (source `conda.sh` or evaluate the `conda shell.zsh hook` output)

#### Scenario: Conditional shell integration
- **WHEN** the `datascience` tag is not selected
- **THEN** Conda initialization SHALL NOT be included in shell profiles
- **AND** this SHALL hold even when the `dev` tag is selected without `datascience`

### Requirement: SDK Categories
SDKs SHALL be defined under the `dev` tag's `sdkman` key in `packages.yaml`.

#### Scenario: Java SDK versions
- **WHEN** multiple Java versions are needed
- **THEN** they SHALL be defined separately under `packages.darwin.dev.sdkman`
- **EXAMPLE**: `"java 25-tem"` and `"java 8.0.462-zulu"`

#### Scenario: Build tools
- **WHEN** JVM build tools are needed (Liquibase, Gradle, Maven)
- **THEN** they SHALL be placed under `packages.darwin.dev.sdkman` in `packages.yaml`

### Requirement: Package Manager Installation Order
Package managers SHALL be installed before their respective packages, following the numbered script execution sequence.

#### Scenario: SDKMAN before SDKs
- **WHEN** scripts execute in order
- **THEN** SDKMAN installation SHALL run before SDK installation

#### Scenario: Homebrew before packages
- **WHEN** scripts execute in order
- **THEN** Homebrew installation (pre-hook) SHALL run before package installation

#### Scenario: UV before UV tools
- **WHEN** scripts execute in order
- **THEN** UV installation SHALL run before UV tool installation

#### Scenario: Bun global package installation timing
- **WHEN** scripts execute in order
- **THEN** Bun global package installation SHALL run after Homebrew package installation
- **NOTE**: Bun is installed via Homebrew as a core brew (`oven-sh/bun/bun`)

#### Scenario: Machine-specific Brewfile always last in before-phase
- **WHEN** scripts execute in order
- **THEN** machine-specific Brewfile installation SHALL be the last `run_onchange_before` script in the package management group (20-29)

#### Scenario: Cargo packages run in before-phase
- **WHEN** scripts execute in order
- **THEN** cargo package installation (`run_onchange_before`) SHALL run before chezmoi applies dotfiles, between Bun packages and the machine-specific Brewfile
- **AND** SHALL run only when the `dev` tag is selected

### Requirement: Complete Installation Sequence
The complete package installation sequence SHALL follow this order:

#### Scenario: Full installation order
- **WHEN** chezmoi applies configuration
- **THEN** the installation sequence SHALL be:
  1. `install-sdkman`: Install SDKMAN (if `dev` tag)
  2. `install-uv`: Install UV package manager
  3. `ensure-metal-toolchain`: Ensure the Metal compiler toolchain (if a Metal-dependent formula is declared)
  4. `install-packages`: Install Homebrew packages from packages.yaml
  5. `install-sdks`: Install SDKs via SDKMAN (if `dev` tag)
  6. `install-tools`: Install tools via UV
  7. `install-bun-packages`: Install global packages via Bun
  8. `install-cargo-packages`: Install Rust crates via Cargo (if `dev` tag)
  9. `brew-bundle-install`: Install additional machine-specific Homebrew packages

### Requirement: AI Coding Agent Configuration Namespace
The `packages.darwin.ai` section SHALL provide an `agents` sub-namespace for per-coding-agent configuration. Each direct child of `agents` SHALL be a coding-agent identifier (e.g. `claude_code`, `codex`, `gemini`), and its value SHALL be a mapping of agent-specific configuration keys to lists.

#### Scenario: Agents namespace exists under ai tag
- **WHEN** `packages.yaml` is parsed
- **THEN** the path `packages.darwin.ai.agents` SHALL exist
- **AND** SHALL contain at least one agent entry

#### Scenario: Agent identifier shape
- **WHEN** an agent is added under `agents`
- **THEN** the key SHALL be a lowercase snake_case identifier matching the agent's canonical name (e.g. `claude_code`, `codex`, `gemini`)
- **AND** the value SHALL be a mapping (not a list or scalar)

### Requirement: Claude Code Agent Configuration Keys
The `packages.darwin.ai.agents.claude_code` mapping SHALL accept the following keys, each containing a list:

- `mcp_servers` — Model Context Protocol server registrations, each item a mapping with a `name`, a `command` (the server launch command), an optional `scope` (default `user`), and an optional `env` map of environment-variable names to values — an empty-string value means the variable SHALL be read from the shell environment at runtime rather than declared inline, and registration SHALL be skipped with a warning if it's unset (e.g. `{name: playwright, command: npx @playwright/mcp@latest}`).
- `skills` — Skill collection specs consumed by `npx skills add` (e.g. `"specstoryai/agent-skills -all"`).
- `plugin_marketplaces` — Marketplace sources consumed by `claude plugins marketplace add` (GitHub `org/repo` references or full git URLs).
- `plugins` — Plugin identifiers consumed by `claude plugins install`, in `<plugin>@<marketplace>` form.

#### Scenario: Claude Code keys live under agents.claude_code
- **WHEN** Claude-Code-specific items are declared in `packages.yaml`
- **THEN** they SHALL appear under `packages.darwin.ai.agents.claude_code.<key>`
- **AND** SHALL NOT appear under `packages.darwin.dev.*` or directly under `packages.darwin.ai.*`

#### Scenario: Skills installation reads agent-scoped list and installs once
- **WHEN** the Claude Code skills installation script runs
- **AND** the `ai` tag is selected
- **THEN** it SHALL install every spec listed in `packages.darwin.ai.agents.claude_code.skills`
- **AND** SHALL target `~/.claude` as the single installation environment (i.e., `CLAUDE_CONFIG_DIR=~/.claude`)
- **AND** SHALL NOT loop over `claude_envs` entries to install skills per-environment
- **AND** SHALL NOT iterate over other tags looking for `skills` keys

#### Scenario: Skills are available in all environments without per-env installation
- **WHEN** npm skills are installed to `~/.claude/skills/`
- **AND** all declared Claude environment directories have `skills/` symlinked to `~/.claude/skills/`
- **THEN** every environment SHALL have access to the same installed skills
- **AND** no per-environment installation pass SHALL be required

#### Scenario: Plugin installation reads agent-scoped lists
- **WHEN** the Claude Code plugins installation script runs
- **AND** the `ai` tag is selected
- **THEN** it SHALL register every marketplace listed in `packages.darwin.ai.agents.claude_code.plugin_marketplaces`
- **AND** SHALL install every plugin listed in `packages.darwin.ai.agents.claude_code.plugins`
- **AND** SHALL NOT iterate over other tags looking for `plugin_marketplaces` or `plugins` keys

#### Scenario: Audit reads agent-scoped lists
- **WHEN** `audit-packages` runs
- **AND** the `ai` tag is active
- **THEN** the Claude Code sections SHALL compare installed state against `packages.darwin.ai.agents.claude_code.skills`, `plugin_marketplaces`, and `plugins`
- **AND** SHALL NOT scan other tags for those keys

### Requirement: Coding Agent Configuration Tag Gating
Per-agent configuration under `ai.agents.<agent>` SHALL be gated on the `ai` tag, regardless of whether `dev` is also selected.

#### Scenario: ai tag absent
- **WHEN** the `ai` tag is NOT selected
- **THEN** no script SHALL install any item declared under `packages.darwin.ai.agents.*`
- **AND** `audit-packages` SHALL skip the agent-specific audit sections

#### Scenario: ai tag selected without dev
- **WHEN** the `ai` tag is selected and the `dev` tag is NOT
- **THEN** every item declared under `packages.darwin.ai.agents.claude_code.*` SHALL be installable
- **AND** SHALL NOT require the `dev` tag

### Requirement: MCP Servers Key Naming
The Claude Code MCP server list SHALL use the key name `mcp_servers` (not `mcp`).

#### Scenario: Key name is mcp_servers
- **WHEN** MCP servers are declared
- **THEN** the key SHALL be `packages.darwin.ai.agents.claude_code.mcp_servers`
- **AND** the key `mcp` SHALL NOT appear anywhere in `packages.darwin.*`

### Requirement: Claude Code MCP Server Installation Script
The system SHALL install declared Claude Code MCP servers via a dedicated `run_onchange_after` script, `install-claude-mcp-servers`.

#### Scenario: Script exists and is gated
- **WHEN** chezmoi applies configuration on darwin
- **AND** the `ai` tag is selected
- **THEN** `install-claude-mcp-servers` SHALL execute
- **AND** SHALL skip cleanly when the `ai` tag is not selected

#### Scenario: Server registration command
- **WHEN** the script processes a server entry
- **THEN** the script SHALL invoke `claude mcp add --scope <scope> <name> [-e VAR=value ...] -- <command>` for each declared Claude environment, using the entry's `scope` (default `user`), `env` map (rendered as `-e` flags), and `command` fields

#### Scenario: Per-environment registration
- **WHEN** the user has multiple Claude environments configured via `claude_envs`
- **THEN** the script SHALL register every declared MCP server in every existing environment
- **AND** SHALL skip environments whose directory does not yet exist (with a `skip` message)

#### Scenario: Idempotent re-run
- **WHEN** the script runs again with the same server list
- **AND** `claude mcp add` reports an "already exists" condition
- **THEN** the script SHALL remove the existing registration (`claude mcp remove`) and re-add it, so the server's `env`/`command`/`scope` stay in sync with `packages.yaml`
- **AND** SHALL log a warning and continue with remaining entries if that re-add attempt also fails
- **AND** SHALL NOT abort the overall apply

#### Scenario: Order relative to other Claude scripts
- **WHEN** chezmoi orders `run_onchange_after` scripts
- **THEN** Claude MCP install SHALL run after Claude skills
- **AND** SHALL run before Claude plugins
- **AND** the Claude LaunchAgent script SHALL run after Claude plugins

### Requirement: Claude Code MCP Audit
The `audit-packages` script SHALL audit registered MCP servers against the declared list.

#### Scenario: MCP audit section present
- **WHEN** `audit-packages` runs with the `ai` tag active and `claude` available
- **THEN** it SHALL emit a section labeled "Claude Code MCP Servers"
- **AND** SHALL list any server registered in Claude config but not declared in `packages.darwin.ai.agents.claude_code.mcp_servers`

#### Scenario: Comparison is by name
- **WHEN** comparing installed and declared MCP entries
- **THEN** only the server name (first whitespace-delimited token of each declared entry) SHALL be used
- **AND** the launch command portion SHALL be ignored

### Requirement: Coding Agent Schema Documentation
The `ai.agents` namespace SHALL document the schema for not-yet-active coding agents via commented YAML stubs.

#### Scenario: Stubs for unimplemented agents
- **WHEN** an additional coding agent (e.g. `codex`, `gemini`) is anticipated but not yet wired up
- **THEN** `packages.yaml` SHALL include a commented placeholder block under `ai.agents` showing the expected keys for that agent
- **AND** the placeholder SHALL NOT contain live YAML keys (no empty `codex: {}`)

#### Scenario: Activating a stubbed agent
- **WHEN** the user starts using a previously-stubbed agent
- **THEN** uncommenting the placeholder block and populating its lists SHALL be the entire opt-in action at the data layer

### Requirement: Single Source of Category Eligibility Resolution
Category/tag eligibility resolution — determining which `packages.yaml` categories contribute items for a given key on this machine — SHALL be implemented in exactly one reusable template partial, `home/.chezmoitemplates/package-layer-items`. The partial SHALL accept a `key` parameter (the `packages.yaml` key to resolve, e.g. `bun`, `uv`, `sdkman`, `cargo`, `taps`, `brews`, `casks`, `mas`, `brew_env`) and an optional `coreAlwaysEligible` parameter (default `true`), and SHALL return a JSON array of `{"category": <name>, "items": <value>}` objects.

#### Scenario: Eligible categories resolved with core included
- **WHEN** the partial is invoked with `coreAlwaysEligible` true (or omitted)
- **THEN** it SHALL iterate `core` followed by `.tag_choices` in order
- **AND** SHALL include a category's entry when the category is `core` or is present in the machine's selected `.tags`
- **AND** SHALL include only categories where the requested key exists and its value is non-empty

#### Scenario: Core excluded for layers without core packages
- **WHEN** the partial is invoked with `coreAlwaysEligible` false
- **THEN** it SHALL iterate `.tag_choices` only
- **AND** SHALL include a category's entry only when the category is present in the machine's selected `.tags`

#### Scenario: Category order is deterministic
- **WHEN** the partial returns multiple category groups
- **THEN** the JSON array order SHALL match iteration order (`core` first when included, then `.tag_choices` order)
- **AND** items within each group SHALL preserve their `packages.yaml` order

#### Scenario: Values pass through unmodified
- **WHEN** the requested key holds a list (e.g. `brews`) or a mapping (e.g. `brew_env`)
- **THEN** the partial SHALL emit the value as-is in the `items` field without transforming entries

### Requirement: Package-Layer Scripts Consume the Shared Partial
All package-layer installation scripts, `install-packages` through `install-cargo-packages`, SHALL obtain their per-category package items exclusively via the `package-layer-items` partial. Scripts SHALL NOT inline the category/tag eligibility iteration. Per-layer concerns — install command, tool bootstrap, skip-layer gating, and output line format (including Brewfile `trusted:` annotations and `mas` entries) — SHALL remain in the individual scripts.

#### Scenario: Simple layers range over partial output
- **WHEN** the SDKMAN (`install-sdks`), UV (`install-tools`), Bun (`install-bun-packages`), or Cargo (`install-cargo-packages`) script renders install commands
- **THEN** it SHALL call the partial with its layer key (`cargo` with `coreAlwaysEligible` false; others with the default)
- **AND** SHALL render one install command per item from the returned groups, preserving the per-category comment headers

#### Scenario: Homebrew script uses the partial for every category iteration
- **WHEN** the Homebrew script (`install-packages`) renders category-scoped taps, brews, casks, mas entries, or merges `brew_env`
- **THEN** each of those sections SHALL consume the partial's output rather than an inline category loop
- **AND** layer-specific rendering (`trusted: true` annotations and Brewfile syntax) SHALL be applied by the script when ranging the returned items

#### Scenario: Refactor preserves rendered output
- **WHEN** the refactored scripts are rendered via `tests/run-template` for the machine's current tag set
- **THEN** the generated shell output SHALL be byte-identical to the pre-refactor baseline

### Requirement: Claude Registrations Reach the Unnamed Default Config

When a machine declares no `claude_envs`, the MCP-server and plugin install scripts SHALL register into the configuration that a Claude Code session with `CLAUDE_CONFIG_DIR` unset reads. Both scripts SHALL invoke `claude` only through `run_claude_in_env`.

#### Scenario: User-scope MCP server visible to a default session
- **WHEN** the MCP-server install script runs on a machine with no `claude_envs`
- **THEN** each declared user-scope MCP server SHALL appear in `~/.claude.json`
- **AND** `claude mcp list` run with `CLAUDE_CONFIG_DIR` unset SHALL list it

#### Scenario: No stray config file created
- **WHEN** either script runs on a machine with no `claude_envs`
- **THEN** it SHALL NOT create `~/.claude/.claude.json`

#### Scenario: Profile machines unchanged
- **WHEN** either script runs on a machine that declares `claude_envs`
- **THEN** each registration SHALL land in `~/.claude-<name>/` for each declared profile, exactly as before

### Requirement: Private package-index configuration SHALL NOT enable dependency confusion
When a package-manager configuration (e.g. `pip.conf`'s `extra-index-url`) adds a private, credential-bearing package index alongside a public default index, the configuration SHALL prevent a public package from being silently resolved in place of a same-named private package. This MAY be satisfied by scoping the private index to a specific package-name prefix, by using an index-priority/pinning mechanism the package manager supports, or by another mechanism that achieves the same guarantee.

#### Scenario: Private and public package names cannot collide
- **WHEN** a private package index is configured alongside the public default index
- **AND** a public package exists with the same name as a private package
- **THEN** the package manager SHALL NOT silently resolve the public package when the private one is requested

### Requirement: Waiting Period for New Releases
npm, bun and the packages installed by `install-tools` SHALL ignore releases less than 7 days old, because most hijacked packages are found within days.

#### Scenario: npm and bun
- **WHEN** npm or bun picks a version on a managed machine
- **THEN** `~/.npmrc` (`min-release-age`) and `~/.bunfig.toml` (`minimumReleaseAge`) SHALL make it skip releases less than 7 days old
- **AND** installs from an existing lock file SHALL NOT change

#### Scenario: npm inside nvm
- **WHEN** `install-nvm` runs and a Node.js version under `~/.nvm` has an npm older than 11.10, which ignores `min-release-age`
- **THEN** it SHALL update that npm to the newest 11.x release that is at least 7 days old
- **AND** if that Node.js version cannot run npm 11, it SHALL change nothing there and warn that its npm does not wait
- **AND** a newly installed Node.js version SHALL make the script run again on the next `chezmoi apply`

#### Scenario: New machine
- **WHEN** `install-bun-packages` runs before `~/.bunfig.toml` has been written
- **THEN** it SHALL use the same setting from the chezmoi source

#### Scenario: uv
- **WHEN** `install-tools` installs or upgrades uv tools
- **THEN** it SHALL set `UV_EXCLUDE_NEWER` for that script only
- **AND** no global uv setting SHALL be written, because it makes `uv sync --locked` fail and rewrites projects' lock files

### Requirement: End-of-Apply Script Failure Summary
`record_script_failure <name>` SHALL write, in addition to the `<name>.last-failure` retry stamp, a `<name>.pending` file containing the same UTC timestamp in `~/.local/state/chezmoi-scripts/`. A plain `run_after_` script, `report-script-failures`, SHALL run on every `chezmoi apply`, list each pending failure with its timestamp via `print_message "warning"`, and delete the `.pending` files it reported. It SHALL NOT modify `.last-failure` stamps, since those drive the retry trigger.

#### Scenario: Failures recorded during this apply
- **WHEN** one or more scripts call `record_script_failure` during a `chezmoi apply`
- **THEN** `report-script-failures` SHALL print one warning line per failed script, naming it, its failure time and any detail, such as the items that failed
- **AND** SHALL delete each reported `.pending` file
- **AND** SHALL exit 0

#### Scenario: Failure with a detail
- **WHEN** a script calls `record_script_failure <name> <detail>`
- **THEN** the `.pending` file SHALL hold the timestamp followed by the detail in parentheses, and `.last-failure` only the timestamp

#### Scenario: No failures pending
- **WHEN** no `.pending` files exist, including when the state directory itself does not exist
- **THEN** `report-script-failures` SHALL print nothing and exit 0

#### Scenario: Warnings recorded during this apply
- **WHEN** one or more scripts call `record_script_warning <name> <message>` during a `chezmoi apply`
- **THEN** `report-script-failures` SHALL print each message without its name, and delete the `.warning` files it reported

#### Scenario: Each failure reported once
- **WHEN** a later apply runs without any new failures
- **THEN** `report-script-failures` SHALL NOT repeat previously reported failures
- **AND** the `.last-failure` stamps SHALL remain unchanged

## Design Decisions

### Five-Layer Package Management Rationale
Using five complementary package management systems provides ecosystem-specific optimization:

#### Homebrew (System Layer)
- **Purpose**: System packages, GUI applications, fonts, CLI utilities
- **Strengths**: Native macOS integration, wide package availability, cask support for applications
- **Dual approach**: Essential tag-based packages + machine-specific Brewfiles
- **Flexibility**: Users can add machine-specific packages without modifying the main repository

#### UV Tools (Python Ecosystem)
- **Purpose**: Python-based CLI tools and utilities
- **Strengths**: Fast, modern Python package manager; isolated tool installations
- **Pattern**: Tag-based selection with `core` always installed
- **Use cases**: AI tools (claude-monitor), shell utilities (zsh-llm-suggestions), Python dev tools

#### Bun (JavaScript/TypeScript Ecosystem)
- **Purpose**: JavaScript/TypeScript CLI tools and utilities
- **Strengths**: Fast runtime, global package management via `bun add -g`
- **Pattern**: Tag-based selection with `core` always installed
- **Use cases**: AI tools (ralph-tui), development utilities

#### SDKMAN (JVM Ecosystem)
- **Purpose**: Java SDKs, build tools, and JVM-related packages
- **Strengths**: Version management for multiple Java installations, JVM ecosystem focus
- **Pattern**: Requires `dev` tag, platform-specific definitions
- **Use cases**: Multiple Java versions, Gradle, Maven, Liquibase, other JVM tools

#### Cargo (Rust Ecosystem)
- **Purpose**: Rust-based CLI tools and utilities installed via `cargo install`
- **Strengths**: Access to crates.io and git-hosted Rust crates; tools compile natively
- **Pattern**: Requires `dev` tag (Rust toolchain prerequisite); runs before dotfile apply
- **Use cases**: AI workflow tools (beads_rust), high-performance CLI utilities

### Ecosystem Separation Benefits
Separating package management by ecosystem provides:
- **Optimized tools**: Each package manager specializes in its ecosystem
- **Version isolation**: Multiple Java versions (SDKMAN), isolated Python tools (UV)
- **Reduced conflicts**: System packages don't interfere with language-specific tools
- **Clear responsibility**: Each layer has a well-defined purpose

### Tag-Based Installation
Using tags for package selection enables:
- Customized installations for different machine purposes (work vs. personal vs. development)
- Easy addition of new package categories
- Minimal setup reduces installation time and disk usage
- Clear categorization of package purposes

### Machine-Specific Brewfiles
Separate Brewfiles per machine allow:
- Machine-specific tools without cluttering the main package list
- User confirmation before installing potentially large or unwanted packages
- Easy experimentation with new tools on one machine
- Brewfile symlink enables manual `brew bundle` commands

### Static Data File
Making the package data file (`packages.yaml`) static ensures:
- Available before template engine runs
- Simple YAML editing without template syntax
- Clear separation between data and logic
- Easier for tools to parse and validate
- Single source of truth for all package definitions

### Script Execution Order Design
The numbered script execution order uses 10-point range grouping:
- **Categorical grouping**: Scripts in 20-29 range handle package management, 30-39 handle environment managers
- **Flexible spacing**: Within each range, scripts use 1-5 point spacing as needed
- **Future expansion**: Gaps within ranges allow inserting new scripts without renumbering
- **Dependency management**: Package managers install before their packages
- **Predictable order**: Clear, documented sequence for troubleshooting

## Tag Reference

### Tag Usage Across Package Managers

This table shows which tags control package installation across all package management systems:

| Tag | Homebrew | UV Tools | Bun | SDKMAN | Cargo | Description |
|-----|----------|----------|-----|--------|-------|-------------|
| `core` | ✅ Always | ✅ Always | ✅ Always | ❌ | ❌ | Essential packages for basic system operation |
| `dev` | ✅ Optional | ✅ Optional | ✅ Optional | ✅ **Required** | ✅ **Required** | Development tools, IDEs, language toolchains |
| `ai` | ✅ Optional | ✅ Optional | ✅ Optional | ❌ | ✅ Optional (needs `dev`) | AI/ML tools (Claude, Ollama, LM Studio) |
| `work` | ✅ Optional | ✅ Optional | ✅ Optional | ❌ | ✅ Optional (needs `dev`) | Enterprise/work tools (Teams, Workspaces) |
| `personal` | ✅ Optional | ✅ Optional | ✅ Optional | ❌ | ✅ Optional (needs `dev`) | Personal productivity |
| `datascience` | ✅ Optional | ✅ Optional | ✅ Optional | ❌ | ✅ Optional (needs `dev`) | Data analysis tools (R, RStudio, csvkit) |
| `mobile` | ✅ Optional | ✅ Optional | ✅ Optional | ❌ | ✅ Optional (needs `dev`) | VPN and network tools (Tunnelblick, WireGuard) |

### Tag Selection Behavior

#### Core Tag (Always Active)
- **Homebrew**: Core packages always installed
- **UV Tools**: Core tools always installed
- **Bun**: Core packages always installed
- **SDKMAN**: Not applicable (requires `dev` tag)
- **Cargo**: Not applicable (requires `dev` tag)

#### Development Tag (dev)
- **Homebrew**: Installs development packages (Docker, IDEs, etc.)
- **UV Tools**: Installs development tools
- **Bun**: Installs development packages
- **SDKMAN**: **Required** - SDKMAN itself and all SDKs only install with `dev` tag
- **Cargo**: **Required** - enables the cargo installation script to run; also installs any packages listed under `dev.cargo`

#### Other Tags (ai, work, personal, datascience, mobile)
- **Homebrew**: Each tag installs corresponding category packages
- **UV Tools**: Each tag installs corresponding category tools
- **Bun**: Each tag installs corresponding category packages
- **SDKMAN**: Not used (only `dev` category exists)
- **Cargo**: Each tag installs corresponding category crates (only when `dev` tag is also selected)

### Data File Structure

#### packages.yaml (Unified Package Definition)
```yaml
packages:
  darwin:
    taps:
    - 'isen-ng/dotnet-sdk-versions'
    - 'buo/cask-upgrade'

    core:
      taps: [...]
      brews: [...]
      casks: [...]
      mas: [...]

    dev:
      taps: [...]
      brews: [...]
      casks: [...]
      mas: [...]
      sdkman:       # SDKMAN SDKs (only in dev tag)
      - "java 25-tem"
      - "java 8.0.462-zulu"
      - "liquibase"

    ai:
      taps: [...]
      brews: [...]
      casks: [...]
      uv:           # UV Python tools (can be in any tag)
      - "basic-memory"
      - "claude-monitor"
      - "git+https://github.com/org/repo@latest"
      bun:          # Bun global packages (can be in any tag)
      - "ralph-tui"
      cargo:        # Rust crates via cargo install (can be in any tag; requires dev tag)
      - "--git https://github.com/org/repo.git"

    # ... other tags (work, personal, datascience, mobile)
```

### Installation Scripts

| Script | Frequency | Purpose |
|--------|-----------|---------|
| `install-sdkman` | On change | Install SDKMAN (requires `dev` tag) |
| `install-uv` | On change | Install UV package manager |
| `ensure-metal-toolchain` | On change | Ensure the Metal compiler toolchain (requires a declared Metal-dependent formula) |
| `install-packages` | On change | Install Homebrew packages from packages.yaml |
| `install-sdks` | On change | Install SDKs via SDKMAN from packages.yaml (requires `dev` tag) |
| `install-tools` | On change | Install UV tools from packages.yaml |
| `install-bun-packages` | On change | Install Bun global packages from packages.yaml |
| `install-cargo-packages` | On change | Install Rust crates via Cargo from packages.yaml (requires `dev` tag) |
| `brew-bundle-install` | On change | Install machine-specific Homebrew packages |
