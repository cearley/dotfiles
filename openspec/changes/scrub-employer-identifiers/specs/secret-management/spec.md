## MODIFIED Requirements

### Requirement: Azure DevOps Multi-Account Authentication
The system SHALL support automated authentication to Azure DevOps Services for multiple accounts (work and personal) using Personal Access Tokens stored in KeePassXC. The work account's KeePassXC entry name SHALL be templated from the `work_org_display_name` chezmoi value rather than hardcoding a specific employer name.

#### Scenario: Work account PAT retrieval
- **WHEN** work account Azure DevOps authentication script executes
- **THEN** the PAT SHALL be retrieved from KeePassXC entry `"Azure DevOps ({{ .work_org_display_name }})"` attribute "Access Token"
- **AND** SHALL be used for git, Azure CLI, ACR, and Artifacts authentication

#### Scenario: Personal account PAT retrieval
- **WHEN** personal account Azure DevOps authentication script executes
- **THEN** the PAT SHALL be retrieved from KeePassXC entry "Azure DevOps (CES)" attribute "Access Token"
- **AND** SHALL be used for git and optionally Azure CLI authentication

#### Scenario: Git credential helper for work repositories
- **WHEN** git operations access dev.azure.com or *.visualstudio.com from ~/work/ directory
- **THEN** work account credentials SHALL be retrieved from a `git-credential-cache` daemon with a 30-day timeout, not macOS Keychain
- **AND** SHALL have been pre-populated from KeePassXC entry `"Azure DevOps ({{ .work_org_display_name }})"`

#### Scenario: Git credential helper for personal repositories
- **WHEN** git operations access dev.azure.com or *.visualstudio.com from ~/personal/azure/ directory
- **THEN** personal account credentials SHALL be retrieved from a `git-credential-cache` daemon with a 30-day timeout, not macOS Keychain
- **AND** SHALL have been pre-populated from KeePassXC entry "Azure DevOps (CES)"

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
- **WHEN** the personal Azure DevOps PAT is updated in KeePassXC entry "Azure DevOps (CES)"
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
