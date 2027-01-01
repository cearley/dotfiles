# Secret Management System

## Purpose
The secret management system integrates with KeePassXC to provide secure credential storage and retrieval, eliminating hardcoded secrets from the repository.

## Requirements

### Requirement: KeePassXC Integration
The system SHALL integrate with KeePassXC for secret storage and retrieval via chezmoi template functions.

#### Scenario: Secret retrieval during template execution
- **WHEN** a template uses `keepassxcAttribute "entry-name" "attribute-name"`
- **THEN** chezmoi SHALL query KeePassXC for the specified attribute
- **AND** SHALL inject the secret value into the template

#### Scenario: Attachment retrieval during template execution
- **WHEN** a template uses `keepassxcAttachment "entry-name" "attachment-name"`
- **THEN** chezmoi SHALL query KeePassXC for the specified file attachment on that entry
- **AND** SHALL inject the attachment's raw file contents into the template output
- **AND** the containing template file SHALL use the `private_` prefix so the resulting file receives restrictive permissions

#### Scenario: KeePassXC unavailable
- **WHEN** KeePassXC is not running or accessible during template execution
- **THEN** templates SHOULD fail with an error indicating KeePassXC is required
- **OR** scripts MAY gracefully skip secret-dependent operations

### Requirement: No Hardcoded Secrets
The repository SHALL NOT contain any hardcoded secrets, credentials, or sensitive data.

#### Scenario: Git credential storage
- **WHEN** git configuration requires authentication tokens
- **THEN** tokens SHALL be retrieved from KeePassXC via templates
- **AND** SHALL NOT be committed to the repository

#### Scenario: SSH key passphrases
- **WHEN** SSH keys require passphrases
- **THEN** passphrases SHALL be stored in KeePassXC
- **AND** SHALL be retrieved during SSH configuration

#### Scenario: API tokens
- **WHEN** configuration files require API tokens (AWS, GitHub)
- **THEN** tokens SHALL be retrieved from KeePassXC entries
- **AND** SHALL be injected at template execution time

### Requirement: Secret scan before every commit
The global Git config SHALL define a `secret-scan` hook that runs gitleaks on the staged changes before each commit in every repository, in addition to the repository's own hooks. gitleaks SHALL be a `core` package.

#### Scenario: Staged secret
- **WHEN** a commit in any repository stages a secret that gitleaks recognizes
- **THEN** the commit SHALL be rejected
- **AND** the file, line and rule SHALL be printed with the secret redacted

#### Scenario: Repository with its own hooks
- **WHEN** a repository sets `core.hooksPath` or has its own `pre-commit` hook
- **THEN** both the scan and that hook SHALL run

#### Scenario: Scanner missing
- **WHEN** gitleaks is not installed
- **THEN** the commit SHALL be rejected

### Requirement: Personal details check before every commit
This repository's hooks, and a `personal-details` hook in the global Git config for every repository with a remote under the owner's GitHub account, SHALL reject a commit whose added lines, file names or message contain an email address, other than placeholder and noreply addresses, a phone number, other than the reserved 555-0100 to 555-0199 range, a street address, a private value from the chezmoi config, or a name listed in the SOPS-encrypted `.private-names.sops`, or that adds a risky file. The private values and names SHALL NOT be in the repository in plaintext.

#### Scenario: Personal detail staged
- **WHEN** a staged change adds a personal email address or a private config value
- **THEN** the commit SHALL be rejected
- **AND** the file, line and kind of detail SHALL be printed without the value

#### Scenario: Risky file staged
- **WHEN** a staged file is named like a KeePassXC database, a `.env` file, a key, a SQLite database, a sync-conflict copy or a cloudflared credentials file, or is a new file over 500 KB
- **THEN** the commit SHALL be rejected, and the file and the reason SHALL be printed
- **AND** files in a `fixtures` folder, files ending in `.sops` and `.env` examples or templates SHALL be allowed

#### Scenario: Repository under another account
- **WHEN** a repository has no remote under the owner's GitHub account
- **THEN** the global hook SHALL NOT check it, because work repositories contain client names legitimately

#### Scenario: Owner allows the detail
- **WHEN** the commit is made with `ALLOW_PERSONAL_DETAILS=1`
- **THEN** this check SHALL be skipped

#### Scenario: Config unreadable
- **WHEN** the chezmoi config or `.private-names.sops` can't be read
- **THEN** the commit SHALL be rejected

### Requirement: Personal details and history check before every push
The global `personal-details` hook SHALL also run before every push in the same repositories. It SHALL reject a push whose outgoing commits contain anything the commit check rejects, and a push of archived or unrelated history, so that history removed from a public repository doesn't return.

#### Scenario: Detail in an outgoing commit
- **WHEN** a commit that the remote's default branch doesn't have contains a personal detail or a risky file, in its changes, message, author or committer, even if a later commit removes it
- **OR** the name of a pushed branch or tag, or a tag's message, contains a personal detail
- **THEN** the push SHALL be rejected
- **AND** the commit, the place and the kind of detail SHALL be printed without the value

#### Scenario: Unrelated history
- **WHEN** a pushed branch or tag reaches a first commit that the remote's default branch doesn't have
- **THEN** the push SHALL be rejected, even with `ALLOW_PERSONAL_DETAILS=1`

#### Scenario: Archived ref
- **WHEN** a pushed ref is under `refs/old-history` locally or on the remote
- **THEN** the push SHALL be rejected, even with `ALLOW_PERSONAL_DETAILS=1`

#### Scenario: Clone that is behind the remote
- **WHEN** the clone doesn't have the latest commit of the remote's default branch
- **THEN** the push SHALL be rejected with the advice to fetch first, because its own record of the remote can still be the old history

#### Scenario: Empty remote
- **WHEN** the remote has no default branch yet
- **THEN** any first commit SHALL be accepted, and every outgoing commit SHALL be checked for details

#### Scenario: Deleting a branch or tag
- **WHEN** a push only deletes refs
- **THEN** it SHALL be accepted

### Requirement: Machine-Specific Secret Entries
The system SHALL support machine-specific secret entry names via the machine configuration system, using a manager-agnostic `secret_entries` map. Each entry maps a logical secret name (e.g. `ssh`) to the true entry/item name for that secret on the current machine; which secret-storage backend retrieves that entry is a decision made by the consuming template (which function it calls), not by this map.

#### Scenario: SSH key entry mapping
- **WHEN** a machine configuration defines `secret_entries.ssh: "SSH (MacBook Pro)"`
- **THEN** templates SHALL retrieve SSH credentials using the "SSH (MacBook Pro)" entry name

#### Scenario: Shared KeePassXC database
- **WHEN** multiple machines share the same secret store (e.g. a single KeePassXC database)
- **THEN** each machine MAY use different entry names for the same logical credential type
- **AND** SHALL map entry names via `config.yaml` configuration

### Requirement: Template-Time Secret Injection
Secrets SHALL be injected during template execution, not stored in target files.

#### Scenario: Private file generation
- **WHEN** a template with `private_` prefix includes KeePassXC attributes
- **THEN** the resulting file SHALL contain the secret values
- **AND** SHALL be marked as private by chezmoi

#### Scenario: Secret file permissions
- **WHEN** chezmoi applies a file containing secrets
- **THEN** the file SHALL have restrictive permissions (typically 600 or 700)

### Requirement: Graceful Degradation
Scripts requiring secrets SHALL gracefully skip operations when secrets are unavailable.

#### Scenario: Optional secret-dependent feature
- **WHEN** a script requires a KeePassXC entry that doesn't exist
- **THEN** the script SHALL display a skip message
- **AND** SHALL continue with non-secret-dependent operations

#### Scenario: Required secret missing
- **WHEN** a critical operation requires a secret that's unavailable
- **THEN** the script SHALL exit with an error
- **AND** SHALL display instructions for configuring the required secret

### Requirement: KeePassXC Entry Naming Convention
KeePassXC entries SHALL follow a clear naming convention for easy identification.

#### Scenario: Machine-specific entries
- **WHEN** entries are specific to a machine
- **THEN** they SHALL include the machine identifier in the name (e.g., "SSH (MacBook Pro)")

#### Scenario: Service-specific entries
- **WHEN** entries are for external services
- **THEN** they SHALL be named after the service (e.g., "GitHub Token", "AWS Credentials")

### Requirement: Secure File Marking
Files containing secrets SHALL be prefixed with `private_` in the chezmoi source directory.

#### Scenario: Private file identification
- **WHEN** a file contains secrets retrieved from KeePassXC
- **THEN** the source file SHALL be named with `private_` prefix (e.g., `private_dot_aws_credentials.tmpl`)

#### Scenario: Private file exclusion
- **WHEN** sharing or backing up the chezmoi source directory
- **THEN** `private_` files SHALL be excluded or encrypted
- **AND** SHALL NOT be shared in plaintext

### Requirement: Bootstrap Dependency
KeePassXC SHALL be installed before secret-dependent operations execute.

#### Scenario: Pre-hook KeePassXC installation
- **WHEN** chezmoi's pre-hook runs
- **THEN** it SHALL verify KeePassXC is installed
- **AND** SHALL install it if missing before proceeding

#### Scenario: KeePassXC database access
- **WHEN** templates require KeePassXC access
- **THEN** the KeePassXC database SHALL be unlocked
- **AND** SHALL be accessible to chezmoi's KeePassXC integration

### Requirement: Azure DevOps Multi-Account Authentication
The system SHALL support automated authentication to Azure DevOps Services for multiple accounts (work and personal) using Personal Access Tokens stored in KeePassXC. The work account's KeePassXC entry name SHALL be templated from the `work_org_display_name` chezmoi value rather than hardcoding a specific employer name.

#### Scenario: Work account PAT retrieval
- **WHEN** work account Azure DevOps authentication script executes
- **THEN** the PAT SHALL be retrieved from KeePassXC entry `"Azure DevOps ({{ .work_org_display_name }})"` attribute "Access Token"
- **AND** SHALL be used for git, Azure CLI, ACR, and Artifacts authentication

#### Scenario: Personal account PAT retrieval
- **WHEN** personal account Azure DevOps authentication script executes
- **THEN** the PAT SHALL be retrieved from KeePassXC entry "Azure DevOps (Business)" attribute "Access Token"
- **AND** SHALL be used for git and optionally Azure CLI authentication

#### Scenario: Git credential helper for work repositories
- **WHEN** git operations access dev.azure.com or *.visualstudio.com from ~/work/ directory
- **THEN** work account credentials SHALL be retrieved from a `git-credential-cache` daemon with a 30-day timeout, not macOS Keychain
- **AND** SHALL have been pre-populated from KeePassXC entry `"Azure DevOps ({{ .work_org_display_name }})"`

#### Scenario: Git credential helper for personal repositories
- **WHEN** git operations access dev.azure.com or *.visualstudio.com from ~/personal/azure/ directory
- **THEN** personal account credentials SHALL be retrieved from a `git-credential-cache` daemon with a 30-day timeout, not macOS Keychain
- **AND** SHALL have been pre-populated from KeePassXC entry "Azure DevOps (Business)"

#### Scenario: Directory-based credential routing
- **WHEN** git operations occur in directories other than ~/work/ or ~/personal/azure/
- **THEN** work account credentials SHALL be used as the global default

#### Scenario: Azure CLI DevOps extension authentication for work account
- **WHEN** Azure DevOps CLI commands execute for work organization
- **THEN** the work PAT SHALL be available via `AZURE_DEVOPS_EXT_PAT` environment variable
- **AND** SHALL authenticate to the configured work Azure DevOps organization

#### Scenario: Azure CLI DevOps extension authentication for personal account
- **WHEN** Azure DevOps CLI commands execute for personal organization
- **THEN** the personal PAT MAY be available via `AZURE_DEVOPS_EXT_PAT_PERSONAL` environment variable
- **AND** MAY authenticate to the configured personal Azure DevOps organization

#### Scenario: Azure Container Registry authentication
- **WHEN** users pull or push container images to Azure Container Registry
- **THEN** authentication SHALL use `az acr login` with Azure AD credentials
- **AND** SHALL require one-time `az login` for Azure AD authentication

#### Scenario: Azure Artifacts package authentication
- **WHEN** package managers (npm, NuGet, Maven, pip) access Azure Artifacts feeds
- **THEN** the PAT SHALL be injected into package manager configuration files
- **AND** SHALL authenticate automatically without prompts

#### Scenario: Work account PAT rotation
- **WHEN** the work Azure DevOps PAT is updated in KeePassXC entry `"Azure DevOps ({{ .work_org_display_name }})"`
- **THEN** running `chezmoi apply` SHALL detect the change via hash comparison
- **AND** SHALL re-execute the work authentication setup script automatically
- **AND** SHALL NOT trigger re-execution of the personal authentication script

#### Scenario: Personal account PAT rotation
- **WHEN** the personal Azure DevOps PAT is updated in KeePassXC entry "Azure DevOps (Business)"
- **THEN** running `chezmoi apply` SHALL detect the change via hash comparison
- **AND** SHALL re-execute the personal authentication setup script automatically
- **AND** SHALL NOT trigger re-execution of the work authentication script

#### Scenario: Independent script execution
- **WHEN** either work or personal PAT changes
- **THEN** only the corresponding authentication script SHALL re-execute
- **AND** the other account SHALL remain unaffected

#### Scenario: Cached credential expiry
- **WHEN** 30 days pass without a git operation refreshing the cached Azure DevOps credential, or the `git-credential-cache--daemon` process exits (e.g. on reboot)
- **THEN** the next git operation against dev.azure.com or *.visualstudio.com SHALL prompt for the PAT interactively
- **AND** SHALL NOT fail with a Keychain interaction error regardless of the terminal session's Window Server binding

#### Scenario: Terminal sessions without a Window Server session
- **WHEN** a git operation against dev.azure.com or *.visualstudio.com runs from a terminal session not bound to the macOS Window Server/Aqua session (for example, SSH, or the Herdr app's terminals)
- **THEN** credential retrieval SHALL succeed via the cache daemon without requiring any Keychain confirmation dialog

### Requirement: Azure DevOps PAT Scopes
The Azure DevOps Personal Access Token SHALL have appropriate scopes for all required operations.

#### Scenario: Required PAT scopes
- **WHEN** creating an Azure DevOps PAT for chezmoi usage
- **THEN** the PAT SHALL include Code (Read & Write) scope for git operations
- **AND** SHALL include Packaging (Read & Write) scope for Azure Artifacts
- **AND** MAY include Build (Read) scope for pipeline access
- **AND** MAY include Project and Team (Read) scope for az devops commands

#### Scenario: Insufficient PAT scopes
- **WHEN** operations fail due to insufficient PAT permissions
- **THEN** error messages SHALL indicate the operation attempted
- **AND** SHALL provide guidance on required scopes

### Requirement: Azure DevOps Configuration Gating
Azure DevOps work account authentication SHALL be gated by the `work` tag, while personal account authentication SHALL be gated by the `dev` tag.

#### Scenario: Work account requires work tag
- **WHEN** chezmoi applies configuration
- **THEN** work account authentication script SHALL only execute if the `work` tag is present
- **AND** SHALL skip execution on machines without the work tag

#### Scenario: Personal account requires dev tag
- **WHEN** chezmoi applies configuration on any machine
- **THEN** personal account authentication script SHALL only execute if the `dev` tag is present
- **AND** SHALL skip execution on machines without the dev tag

#### Scenario: Both accounts require KeePassXC
- **WHEN** either Azure DevOps authentication script executes
- **THEN** they SHALL only proceed if KeePassXC database is available
- **AND** SHALL gracefully skip if KeePassXC is not configured

#### Scenario: Staged account adoption
- **WHEN** only work account is configured (personal variables empty)
- **THEN** only work authentication script SHALL execute
- **WHEN** only personal account is configured (work tag not present)
- **THEN** only personal authentication script SHALL execute

### Requirement: Shell-safe interpolation of secrets in shell-execution contexts
A secret rendered into a shell-variable-assignment or shell-command-argument context (a `.sh.tmpl` script body, or a dotfile sourced by a shell such as `.zsh_secrets`) SHALL be escaped with shell-safe quoting that neutralizes command substitution and variable expansion within the value, not JSON-style quoting that leaves `$(...)`, backticks, and `$VAR` live.

#### Scenario: Secret value containing command substitution syntax
- **WHEN** a KeePassXC-sourced secret value contains `$(...)` or a backtick-delimited command substitution
- **THEN** the rendered shell script or shell-sourced file SHALL contain that value as an inert, single-quoted (or equivalently escaped) literal
- **AND** sourcing or executing the rendered file SHALL NOT execute the embedded command

#### Scenario: JSON/TOML rendering contexts are unaffected
- **WHEN** a secret or other value is rendered into a JSON or TOML data context (not a shell-execution context)
- **THEN** this requirement does not apply, and JSON-style quoting remains correct for that context

### Requirement: Two-Tier Secret Source of Truth
The system SHALL support two secret source-of-truth tiers: KeePassXC for secrets used outside chezmoi-rendered files, and SOPS+age-encrypted files committed to the repository for secrets that exist solely to render chezmoi-managed files.

#### Scenario: Broad-use secret sourced from KeePassXC
- **WHEN** a secret is used by a human, another CLI tool, or a system outside of what chezmoi renders
- **THEN** it SHALL be sourced from KeePassXC
- **AND** SHALL NOT be committed to the repository in any form, encrypted or otherwise

#### Scenario: Repo-scoped secret sourced from SOPS+age
- **WHEN** a secret exists solely to populate the contents of one or more chezmoi-managed files and is never used outside that context
- **THEN** it MAY be sourced from a SOPS+age-encrypted file committed to the repository instead of KeePassXC

### Requirement: Secret Tier Classification
Before a new secret is added to the repository's secret-management system, it SHALL be classified into the KeePassXC tier or the SOPS+age tier based on where it is used.

#### Scenario: Classification default
- **WHEN** it is unclear whether a secret is ever used outside of chezmoi-rendered files
- **THEN** the secret SHALL default to the KeePassXC tier until proven otherwise

#### Scenario: Reclassification
- **WHEN** a secret previously sourced from KeePassXC is confirmed to be used solely within chezmoi-rendered files
- **THEN** it MAY be migrated to the SOPS+age tier as a separate, deliberate change

## Design Decisions

### KeePassXC Choice
Using KeePassXC provides:
- Local secret storage (no cloud dependency)
- Open-source and auditable
- Cross-platform support (macOS, Linux, Windows)
- CLI and GUI access to secrets
- Native chezmoi integration via template functions

### Template-Time Injection
Injecting secrets during template execution ensures:
- Secrets never committed to git
- Secrets only exist in target files, not source
- Easy rotation: update KeePassXC, re-apply templates
- Different secrets per machine from same source

### Machine-Specific Entry Mapping
Mapping KeePassXC entries via machine configuration allows:
- Single database for multiple machines
- Different SSH keys per machine
- Clear identification of which machine uses which credentials
- Easy addition of new machines without template changes

### Graceful Degradation Strategy
Allowing scripts to skip secret-dependent operations enables:
- Testing configurations without full secret setup
- Partial bootstraps when some secrets are unavailable
- Clear error messages about missing credentials
- Non-blocking installation of non-secret features
