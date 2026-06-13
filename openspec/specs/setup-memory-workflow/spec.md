# setup-memory-workflow Specification

## Purpose
Bootstraps the basic-memory session workflow in any project: registers the project with basic-memory, installs the save-session skill, wires a UserPromptSubmit hook, and (if not already globally registered) adds the MCP server to `.mcp.json`.

## Requirements

### Requirement: Install-time project name detection
The skill SHALL detect the project name from `git rev-parse --show-toplevel` (falling back to `basename "$PWD"`) once during setup, and substitute it into all generated artifacts — not resolve it at runtime.

#### Scenario: Git repository
- **WHEN** the skill runs inside a git repository
- **THEN** `$PROJECT` is set to the basename of the git root and used verbatim in the save-session skill content and hook command

#### Scenario: Non-git directory
- **WHEN** the skill runs outside any git repository
- **THEN** `$PROJECT` falls back to `basename "$PWD"` and setup proceeds normally

### Requirement: basic-memory project registration
The skill SHALL register the project with basic-memory at `$HOME/.local/share/basic-memory/$PROJECT` before installing any other artifacts.

#### Scenario: First-time setup
- **WHEN** no basic-memory project with that name exists
- **THEN** `basic-memory project add "$PROJECT" "$HOME/.local/share/basic-memory/$PROJECT"` creates and registers the project

#### Scenario: Re-run on existing project
- **WHEN** the basic-memory project is already registered
- **THEN** `basic-memory project add` exits 0 with a notice; setup continues without error

### Requirement: Global MCP registration check
Before writing any MCP server config, the skill SHALL check whether basic-memory is already registered as a global MCP server using `claude mcp list`.

#### Scenario: basic-memory already globally registered
- **WHEN** `claude mcp list` output contains "basic-memory"
- **THEN** the skill skips writing any MCP server entry and reports that it is already globally registered

#### Scenario: basic-memory not globally registered
- **WHEN** `claude mcp list` does not contain "basic-memory" (or the command fails)
- **THEN** the skill proceeds to write the MCP server entry to `.mcp.json`

### Requirement: MCP server written to .mcp.json
When the MCP server entry is needed, the skill SHALL write it to `.mcp.json` at the project root, not to `.claude/settings.local.json`.

#### Scenario: .mcp.json absent
- **WHEN** `.mcp.json` does not exist at the project root
- **THEN** the skill creates it with a `mcpServers` object containing only the basic-memory entry

#### Scenario: .mcp.json already exists
- **WHEN** `.mcp.json` exists at the project root
- **THEN** the skill merges the basic-memory entry using `//=` idempotency, preserving all other entries

### Requirement: MCP server command uses uvx with Python 3.12
The MCP server entry written to `.mcp.json` SHALL invoke basic-memory via uvx with an explicit Python version.

#### Scenario: MCP server entry written
- **WHEN** the skill writes the basic-memory MCP server entry
- **THEN** the entry is `{"command": "uvx", "args": ["--python", "3.12", "basic-memory", "mcp"]}`

### Requirement: User decides .mcp.json gitignore status
The skill SHALL inform the user that `.mcp.json` may be committed or gitignored, without making that decision automatically.

#### Scenario: Confirm step mentions .mcp.json
- **WHEN** the skill reaches the confirm step after writing `.mcp.json`
- **THEN** the output notes that `.mcp.json` was created at the project root and reminds the user to decide whether to add it to `.gitignore` based on team preference

### Requirement: Idempotent hook installation via jq exit code
The skill SHALL use `jq -e` exit code to detect whether the UserPromptSubmit hook is already present, rather than capturing and string-comparing jq output.

#### Scenario: Hook absent
- **WHEN** no hook command in `settings.local.json` contains the string `"basic-memory"`
- **THEN** `jq -e` exits non-zero and the hook is appended

#### Scenario: Hook already present
- **WHEN** an existing hook command contains `"basic-memory"`
- **THEN** `jq -e` exits 0 and no duplicate hook is added

#### Scenario: Malformed JSON
- **WHEN** `settings.local.json` is malformed
- **THEN** `jq` exits non-zero; the outer guard prevents a corrupt append

### Requirement: Hook command built via jq --arg
The skill SHALL pass the hook command string to jq via `--arg`, keeping the command string and the jq filter syntactically separate.

#### Scenario: Hook command construction
- **WHEN** the hook is being written
- **THEN** the command string is assigned to a shell variable and passed as `jq --arg cmd "$hook_cmd"` — no `\\\"` escaping inside the filter

### Requirement: Settings file post-write verification
The skill SHALL verify `.mcp.json` (if written) and `.claude/settings.local.json` after all writes complete, in two separate checks.

#### Scenario: Successful verification of .mcp.json
- **WHEN** the MCP server entry was written to `.mcp.json`
- **THEN** a jq query verifies `mcpServers["basic-memory"]` is present in `.mcp.json` and shows the result to the user

#### Scenario: Successful verification of hook in settings.local.json
- **WHEN** all jq mutations to `.claude/settings.local.json` have completed
- **THEN** a jq query extracts all UserPromptSubmit hook commands and shows the result to the user

#### Scenario: MCP registration skipped (already global)
- **WHEN** the global registration check found basic-memory already registered
- **THEN** the `.mcp.json` verification step is skipped; the skill confirms the server was already present globally

#### Scenario: Malformed output file
- **WHEN** either verification jq call exits non-zero
- **THEN** the skill stops and reports the error without proceeding to the confirm step

### Requirement: basic-memory installed via uv tool install
The skill SHALL instruct users to install basic-memory with `uv tool install basic-memory`, not `uvx` or `pip`.

#### Scenario: basic-memory not found
- **WHEN** `which basic-memory` returns no result
- **THEN** the skill tells the user to run `uv tool install basic-memory` and stops
