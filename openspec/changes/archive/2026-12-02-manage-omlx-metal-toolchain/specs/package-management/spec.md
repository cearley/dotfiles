# Spec Delta

## MODIFIED Requirements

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
